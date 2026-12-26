import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

// One set of rows behind every reader, filtered by date the way the database does.
const world = vi.hoisted(() => ({ property: null as any, bookings: [] as any[], blocks: [] as any[], paidGroups: [] as number[], nrms: [] as any[] }));
const db = vi.hoisted(() => {
  const meets = (row: any, where: any, s: string, e: string) => {
    const flat = Object.assign({}, where, ...(where.AND ?? []));
    return (!flat[s]?.lt || row[s] < flat[s].lt) && (!flat[e]?.gt || row[e] > flat[e].gt);
  };
  return {
    property: { findUnique: vi.fn(async () => world.property), findFirst: vi.fn(async () => world.property) },
    booking: { findMany: vi.fn(async ({ where }: any) => world.bookings.filter((b) => meets(b, where, "checkIn", "checkOut") && where.status.in.includes(b.status) && b.id !== where.id?.not)) },
    propertyAvailabilityBlock: { findMany: vi.fn(async ({ where }: any) => world.blocks.filter((b) => meets(b, where, "startDate", "endDate") && (where.migratedReservationId === undefined || (b.migratedReservationId ?? null) === where.migratedReservationId))) },
    groupBooking: { findMany: vi.fn(async ({ where }: any) => world.paidGroups.filter((id) => where.id.in.includes(id)).map((id) => ({ id }))) },
    roomType: { findMany: vi.fn(async () => (world.nrms.length ? [{ propertyId: 9, id: 5, name: "Single", sourceSpecKey: null }] : [])), findFirst: vi.fn(async () => null) },
    roomUnit: { findFirst: vi.fn(async () => null) },
    reservationRoomAllocation: { findMany: vi.fn(async ({ where }: any) => world.nrms.filter((r) => meets(r, where, "startDate", "endDate"))) },
    nrmsGroupBlock: { findMany: vi.fn(async () => []) },
    nrmsRateRestriction: { findMany: vi.fn(async () => []) },
  } as any;
});
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_q: any, _s: any, next: any) => next() }));
vi.mock("../middleware/auth.js", () => ({ maybeAuth: (_q: any, _s: any, next: any) => next(), requireAuth: (_q: any, _s: any, next: any) => next(), requireRole: () => (_q: any, _s: any, next: any) => next() }));
process.env.PUBLIC_LINK_SECRET ||= "test-only-secret-that-is-long-enough-000";
process.env.JWT_SECRET ||= "test-only-secret-that-is-long-enough-000";

import { calculateAvailability } from "../lib/availabilityCalculator";
import { computeDraftBookingAvailability } from "../lib/draftBookingAvailability";
import { boardUnits, dayDate, freeOn, loadBoardEntries } from "../lib/ownerRoomBoard";
import { getRoomTypesAvailability } from "../lib/nrmsAvailability";
import { checkStayAvailability } from "../lib/stayAvailability";
import bookings from "../routes/public.bookings";

const CODED = [
  { roomType: "Single", beds: { queen: 1 }, code: "Single 1 Queen", roomsCount: 3 },
  { roomType: "Single", beds: { king: 1 }, code: "Single 1 King", roomsCount: 2 },
  { roomType: "Family", code: "Family 2 Queen", roomsCount: 1 },
];
/** Saved before each option had its own code. */
const OLD = [{ roomType: "Single", beds: { queen: 1 }, roomsCount: 3 }, { roomType: "Family", beds: { queen: 2 }, roomsCount: 2 }];
const home = (roomsSpec: unknown, more = {}) => ({ id: 9, status: "APPROVED", roomsSpec, layout: null, rentalMode: "NIGHTLY", longStayListing: null, totalBedrooms: 1, maxGuests: null, ...more });
const from = "2027-03-10", to = "2027-03-12";
const block = (roomCode: string | null, more = {}) => ({ id: 3, propertyId: 9, startDate: dayDate(from), endDate: dayDate(to), roomCode, source: "OTHER", notes: null, bedsBlocked: 1, tenancyId: null, kind: null, ...more });

/** Rooms of one option free for a guest: on the stay page, and at the last check before paying. */
async function free(roomCode: string | null, start = from, end = to, roomsQty = 1) {
  const page = await checkStayAvailability(world.property, dayDate(start), dayDate(end), roomCode);
  const pay = await computeDraftBookingAvailability({ id: 1, propertyId: 9, property: world.property, roomCode, roomsQty, checkIn: dayDate(start), checkOut: dayDate(end) });
  return { page: page.summary.totalAvailableRooms, pay: pay.availableRooms, canPay: pay.available };
}
/** What a guest picks for an entry. */
const optionOf = (entry: any) => entry.code ?? entry.roomType;

beforeEach(() => { world.property = home(CODED); world.bookings = []; world.blocks = []; world.paidGroups = []; world.nrms = []; });

describe("a room the owner blocks", () => {
  for (const [name, spec] of [["coded rooms", CODED], ["rooms saved before codes", OLD], ["rooms inside a rooms list", { rooms: CODED }]] as const) {
    it(`closes exactly one room of its own kind everywhere: ${name}`, async () => {
      world.property = home(spec);
      const entries = (Array.isArray(spec) ? spec : (spec as any).rooms) as any[];
      let first = 0;
      const { units } = boardUnits(spec);
      for (const entry of entries) {
        for (const unit of units.slice(first, first + entry.roomsCount)) {
          world.blocks = [block(unit.holdCode)];
          for (const other of entries) {
            const left = other.roomsCount - (other === entry ? 1 : 0);
            expect([unit.holdCode, optionOf(other), await free(optionOf(other))]).toEqual([unit.holdCode, optionOf(other), { page: left, pay: left, canPay: left > 0 }]);
          }
          const search = await calculateAvailability(9, dayDate(from), dayDate(to), null, undefined, { marketplace: true });
          expect(search.summary.totalSellableRooms).toBe(units.length - 1);
        }
        first += entry.roomsCount;
      }
    });
  }

  it("the owner's board and the guest see the same number of free rooms", async () => {
    world.blocks = [block("Single 1 King-4"), block("Single 1 Queen-2", { id: 4 })];
    world.bookings = [{ id: 7, propertyId: 9, status: "CONFIRMED", checkIn: dayDate(from), checkOut: dayDate(to), roomCode: "Single 1 Queen", roomsQty: 1 }];
    const taken = (await loadBoardEntries(db, [world.property], from, to)).get(9)!;
    expect(freeOn(CODED, taken, from).free).toBe(3);
    expect((await free(null)).page).toBe(3);
  });

  it("leaves the nights around it open, and counts two short blocks one after the other as one room", async () => {
    world.blocks = [block("Family 2 Queen-1")];
    expect((await free("Family 2 Queen", "2027-03-08", from)).canPay).toBe(true);
    expect((await free("Family 2 Queen", to, "2027-03-14")).canPay).toBe(true);
    expect((await free("Family 2 Queen", "2027-03-11", "2027-03-14")).canPay).toBe(false);
    world.blocks = [block("Single 1 King-4", { endDate: dayDate("2027-03-11") }), block("Single 1 King-4", { id: 4, startDate: dayDate("2027-03-11") })];
    expect(await free("Single 1 King")).toEqual({ page: 1, pay: 1, canPay: true });
  });

  it("stops a guest who chose the room before it was blocked from paying", async () => {
    world.blocks = [block("Family 2 Queen-1")];
    const pay = await computeDraftBookingAvailability({ id: 1, propertyId: 9, property: world.property, roomCode: "Family 2 Queen", roomsQty: 1, checkIn: dayDate(from), checkOut: dayDate(to) });
    expect(pay).toMatchObject({ available: false, reason: "BLOCKED" });
  });

  it("a whole home that is blocked cannot be opened or paid for", async () => {
    for (const spec of [null, [{ roomType: "Villa", roomsCount: 1 }]]) {
      world.property = home(spec);
      world.blocks = [block(null)];
      expect(await free(null)).toEqual({ page: 0, pay: 0, canPay: false });
    }
  });
});

describe("the other holds a guest must not pay over", () => {
  it("a whole home under a monthly lease", async () => {
    world.blocks = [block(null, { source: "LONG_STAY", tenancyId: 2 })];
    expect(await free("Single 1 Queen")).toEqual({ page: 0, pay: 0, canPay: false });
    const desk = await getRoomTypesAvailability({ ...db, roomType: { findMany: async () => [{ id: 5, name: "Single", _count: { units: 5 } }] } }, 9, [5], dayDate(from), dayDate(to));
    expect(desk.get(5)!.available).toBe(0);
  });
  it("a front desk stay in a numbered room, counted once even when it began as a block", async () => {
    world.property = home([{ roomType: "Single", roomsCount: 2 }]);
    world.nrms = [{ id: 1, reservationId: 8, roomTypeId: 5, roomUnitId: 1, startDate: dayDate(from), endDate: dayDate(to), roomType: { name: "Single" }, roomUnit: { code: "101" }, reservation: { status: "CONFIRMED" } }];
    world.blocks = [block("Single-1", { migratedReservationId: 8 })];
    expect(await free("Single")).toEqual({ page: 1, pay: 1, canPay: true });
  });
  it("a group that has not paid holds nothing, for the guest and on the board", async () => {
    world.blocks = [block(null, { source: "GROUP_STAY", bedsBlocked: 2, notes: "Reserved for group stay request #12" })];
    const shown = async () => (await loadBoardEntries(db, [world.property], from, to)).get(9)!.length;
    expect([(await free("Family 2 Queen")).canPay, await shown()]).toEqual([true, 0]);
    world.paidGroups = [12];
    expect([(await free("Family 2 Queen")).canPay, await shown()]).toEqual([false, 1]);
  });
  it("a booking saved with the number of its option still takes that room", async () => {
    world.bookings = [{ id: 7, propertyId: 9, status: "CONFIRMED", checkIn: dayDate(from), checkOut: dayDate(to), roomCode: "2", roomsQty: 1 }];
    expect((await free("Family 2 Queen")).page).toBe(0);
    expect((await free("Single 1 King")).page).toBe(2);
  });
});

describe("the booking request itself", () => {
  const app = express().use(express.json()).use("/b", bookings);
  const book = (roomCode: string, rooms = 1) => request(app).post("/b").send({ propertyId: 9, checkIn: from, checkOut: to, guestName: "Test Guest", guestPhone: "+255700000000", roomCode, rooms });
  const saved = vi.fn(async (): Promise<any> => { throw new Error("reached the save"); });
  beforeEach(() => {
    saved.mockClear();
    world.property = home(CODED, { basePrice: 50000, currency: "TZS", services: { commissionPercent: 10 }, owner: { id: 5 } });
    Object.assign(db, { user: { findUnique: async () => null, findFirst: async () => null, create: async () => ({ id: 4 }) }, systemSetting: { findUnique: async () => null }, $executeRaw: async () => 1 });
    db.booking.create = saved;
    db.$transaction = vi.fn(async (run: any) => run(db));
  });

  it("saves a free room and refuses a blocked one", async () => {
    await book("Family 2 Queen");
    expect(saved).toHaveBeenCalledTimes(1);
    world.blocks = [block("Family 2 Queen-1")];
    expect((await book("Family 2 Queen")).status).toBe(409);
    expect(saved).toHaveBeenCalledTimes(1);
    world.blocks = [block("Single 1 King-4")];
    expect((await book("Single 1 King", 2)).status).toBe(409);
    await book("Single 1 King", 1);
    expect(saved).toHaveBeenCalledTimes(2);
  });
  it("refuses when the owner blocks the room between the first look and the save", async () => {
    let turn = 0;
    db.$transaction = vi.fn(async (run: any) => { if (++turn === 2) world.blocks = [block("Family 2 Queen-1")]; return run(db); });
    expect((await book("Family 2 Queen")).status).toBe(409);
    expect(turn).toBe(2);
    expect(saved).not.toHaveBeenCalled();
  });
});
