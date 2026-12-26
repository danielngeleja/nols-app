import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const db = vi.hoisted(() => {
  const it: any = {
    property: { findMany: vi.fn(), findFirst: vi.fn() },
    booking: { findMany: vi.fn() },
    propertyAvailabilityBlock: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    roomType: { findMany: vi.fn(async () => []) },
    reservationRoomAllocation: { findMany: vi.fn(async () => []) },
    nrmsGroupBlock: { findMany: vi.fn(async () => []) },
    groupBooking: { findMany: vi.fn(async () => [{ id: 12 }]) },
    $executeRawUnsafe: vi.fn(async () => 1),
  };
  it.$transaction = vi.fn(async (run: any) => run(it));
  return it;
});
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req: any, _res: any, next: any) => { req.user = { id: 5, role: "OWNER" }; next(); },
  requireRole: () => (_req: any, _res: any, next: any) => next(),
}));
process.env.PUBLIC_LINK_SECRET ||= "test-only-secret-that-is-long-enough-000";
process.env.JWT_SECRET ||= "test-only-secret-that-is-long-enough-000";

import { addNights, boardUnits, buildBoard, dayDate, freeOn, holdRefusal, type BoardEntry } from "../lib/ownerRoomBoard";
import { matchingRoomSelectionCodes } from "../lib/roomSelectionCode";
import { applyStayCapacity, eatDay } from "../lib/stayCapacity";
import router from "../routes/owner.availability";

// Three Singles with a Queen, two with a King, one Family room upstairs.
const SPEC = [
  { roomType: "Single", beds: { queen: 1 }, code: "Single 1 Queen", roomsCount: 3, floorDistribution: { 0: 1, 1: 2 } },
  { roomType: "Single", beds: { king: 1 }, code: "Single 1 King", roomsCount: 2 },
  { roomType: "Family", code: "Family 2 Queen", roomsCount: 1, floorDistribution: { 1: 1 } },
];
const entry = (start: string, end: string, ref: string | null, more: Partial<BoardEntry> = {}): BoardEntry => ({ kind: "booked", start, end, rooms: 1, ref, show: {}, ...more });

describe("rooms of a home", () => {
  it("numbers them as the floor plan does and keeps the option they sell as", () => {
    const { units, pools } = boardUnits(SPEC);
    expect(units.map((u) => [u.name, u.floor, u.holdCode])).toEqual([
      ["Single 1", 0, "Single 1 Queen-1"], ["Single 2", 1, "Single 1 Queen-2"], ["Single 3", 1, "Single 1 Queen-3"],
      ["Single 4", 0, "Single 1 King-4"], ["Single 5", 0, "Single 1 King-5"], ["Family 1", 1, "Family 2 Queen-1"],
    ]);
    expect(pools.map((p) => p.total)).toEqual([3, 2, 1]);
  });
  it("a hold on one King room closes a King for guests and never a Queen", () => {
    const keys = ["Single 1 Queen", "Single 1 King", "Family 2 Queen"];
    expect(matchingRoomSelectionCodes("Single 1 King-5", keys, SPEC)).toEqual(["Single 1 King"]);
    expect(matchingRoomSelectionCodes("Single-5", keys, SPEC)).toHaveLength(2);
  });
});

describe("the board", () => {
  it("keeps a named room and fits the others around it", () => {
    const b = buildBoard(SPEC, [entry("2026-12-26", "2026-12-29", "Single 1 King"), entry("2026-12-27", "2026-12-30", "Single 1 King-4"), entry("2026-12-29", "2026-12-31", "Single 1 King")], "2026-12-26", 14);
    const row = (name: string) => b.rooms.find((r) => r.name === name)!.stays.map((s) => [s.from, s.to, s.roomSet]);
    expect(row("Single 4")).toEqual([[1, 4, true]]);
    expect(row("Single 5")).toEqual([[0, 3, false], [3, 5, false]]);
    expect(b.waiting).toEqual([]);
  });
  it("lists a stay with no room instead of guessing one, unless the home has one kind", () => {
    expect(buildBoard(SPEC, [entry("2026-12-26", "2026-12-28", null)], "2026-12-26", 14).waiting).toHaveLength(1);
    expect(buildBoard([], [entry("2026-12-26", "2026-12-28", null)], "2026-12-26", 14).rooms).toMatchObject([{ name: "Whole home", holdCode: null, stays: [{ to: 2 }] }]);
    const whole = buildBoard([{ roomType: "Villa", roomsCount: 1 }], [entry("2026-12-26", "2026-12-28", null)], "2026-12-26", 14);
    expect(whole.rooms[0]).toMatchObject({ name: "Whole home", stays: [{ from: 0, to: 2, roomSet: true }] });
  });
  it("a booking of two rooms takes two lines, and tonight's count agrees", () => {
    const two = [entry("2026-12-26", "2026-12-28", "Single 1 Queen", { rooms: 2 })];
    expect(buildBoard(SPEC, two, "2026-12-26", 14).rooms.filter((r) => r.stays.length)).toHaveLength(2);
    expect(freeOn(SPEC, two, "2026-12-26")).toEqual({ rooms: 6, free: 4 });
    expect(freeOn(SPEC, two, "2026-12-28").free).toBe(6);
  });
});

describe("holding rooms", () => {
  const ask = (ref: string | null, start: string, end: string, rooms = 1) => ({ ref, start, end, rooms });
  it("allows a room of a kind that has another booking", () => {
    expect(holdRefusal(SPEC, [entry("2026-12-26", "2026-12-29", "Single 1 Queen")], ask("Single 1 Queen", "2026-12-26", "2026-12-28"))).toBeNull();
  });
  it("counts each night, not every stay in the range", () => {
    const back = [entry("2026-12-26", "2026-12-28", "Family 2 Queen"), entry("2026-12-29", "2026-12-31", "Family 2 Queen")];
    expect(holdRefusal(SPEC, back, ask("Family 2 Queen", "2026-12-28", "2026-12-29"))).toBeNull();
    const follow = [entry("2026-12-26", "2026-12-28", "Single 1 King"), entry("2026-12-28", "2026-12-30", "Single 1 King")];
    expect(holdRefusal(SPEC, follow, ask("Single 1 King", "2026-12-26", "2026-12-30"))).toBeNull();
  });
  it("refuses a full kind, a taken room and a room that is gone, and says the night", () => {
    const full = [entry("2026-12-27", "2026-12-28", "Family 2 Queen")];
    const no = holdRefusal(SPEC, full, ask("Family 2 Queen-1", "2026-12-26", "2026-12-29"))!;
    expect(no.body).toMatchObject({ error: "ROOMS_AT_CAPACITY", message: "Every Family room is taken on Sun 27 Dec.", roomsLeft: 0 });
    expect(holdRefusal(SPEC, [entry("2026-12-26", "2026-12-27", "Single 1 King-5")], ask("Single 1 King-5", "2026-12-26", "2026-12-27"))!.body.message).toMatch(/Single 5 is already taken/);
    expect(holdRefusal(SPEC, [], ask("Penthouse", "2026-12-26", "2026-12-27"))!.body.error).toBe("ROOM_NOT_FOUND");
  });
  it("a home with no rooms listed is held whole", () => {
    expect(holdRefusal([], [], ask(null, "2026-12-26", "2026-12-27"))).toBeNull();
    expect(holdRefusal([], [entry("2026-12-26", "2026-12-27", null)], ask(null, "2026-12-26", "2026-12-28"))).not.toBeNull();
  });
});

describe("the day of a hold", () => {
  const night = (start: string, end: string) => {
    const bucket = { totalBeds: 1, totalRooms: 1, bookedRooms: 0, bookedBeds: 0, blockedRooms: 0, blockedBeds: 0, availableRooms: 1, availableBeds: 1 };
    // Saved the old way: midnight in Tanzania, for 26 to 28 December.
    applyStayCapacity({ R: bucket }, [], [{ startDate: new Date("2026-12-26T00:00:00+03:00"), endDate: new Date("2026-12-28T00:00:00+03:00"), roomCode: "R" }], dayDate(start), dayDate(end), () => ["R"]);
    return bucket.availableRooms;
  };
  it("closes the last night and leaves the night before open", () => {
    expect(night("2026-12-27", "2026-12-28")).toBe(0);
    expect(night("2026-12-26", "2026-12-27")).toBe(0);
    expect(night("2026-12-25", "2026-12-26")).toBe(1);
    expect(night("2026-12-28", "2026-12-29")).toBe(1);
  });
  it("reads both ways of writing a day the same", () => {
    expect(eatDay("2026-12-26T00:00:00+03:00")).toBe("2026-12-26");
    expect(eatDay("2026-12-26")).toBe("2026-12-26");
  });
});

describe("the routes", () => {
  const app = express().use(express.json()).use("/a", router);
  const today = eatDay(new Date()), at = (n: number) => addNights(today, n);
  const home = { id: 9, title: "Sea View", status: "APPROVED", roomsSpec: SPEC, district: "Ilala", regionName: "Dar es Salaam" };
  const block = (more = {}) => ({ id: 3, propertyId: 9, ownerId: 5, startDate: dayDate(at(0)), endDate: dayDate(at(2)), roomCode: "Single 1 King-5", source: "AIRBNB", bedsBlocked: 1, tenancyId: null, kind: null, ...more });
  beforeEach(() => {
    vi.clearAllMocks();
    db.property.findMany.mockResolvedValue([home]);
    db.property.findFirst.mockResolvedValue(home);
    db.booking.findMany.mockResolvedValue([]);
    db.propertyAvailabilityBlock.findMany.mockResolvedValue([]);
    db.propertyAvailabilityBlock.findFirst.mockResolvedValue(block());
    for (const verb of ["create", "update"]) db.propertyAvailabilityBlock[verb].mockImplementation(async ({ data }: any) => ({ ...block(), ...data }));
  });
  const hold = (more = {}) => request(app).post("/a/blocks").send({ propertyId: 9, startDate: at(0), endDate: at(2), roomCode: "Single 1 King-5", source: "AIRBNB", ...more });

  it("shows the board without row ids of bookings and hides who a NoLSAF group is", async () => {
    db.booking.findMany.mockResolvedValue([{ id: 77, propertyId: 9, status: "CONFIRMED", checkIn: dayDate(at(1)), checkOut: dayDate(at(3)), guestName: "Asha", roomCode: "Single 1 Queen", roomsQty: 1 }]);
    db.propertyAvailabilityBlock.findMany.mockResolvedValue([block({ source: "GROUP_STAY", roomCode: null, notes: "Reserved for group stay request #12" })]);
    const res = await request(app).get("/a/board");
    expect(res.status).toBe(200);
    expect(res.body.homes[0]).toMatchObject({ title: "Sea View", rooms: 6, free: 5, place: "Ilala, Dar es Salaam" });
    expect(res.body.home.rooms[0].stays[0]).toMatchObject({ kind: "booked", from: 1, to: 3, show: { who: "Asha" } });
    expect(res.body.home.waiting[0].show).toEqual({ by: "group", who: null });
    expect(JSON.stringify(res.body)).not.toMatch(/"id":77|#12/);
  });
  it("only opens the owner's own home", async () => {
    expect((await request(app).get("/a/board?home=404")).status).toBe(404);
    expect(db.property.findMany.mock.calls[0][0].where.ownerId).toBe(5);
  });
  it("holds tonight, saves the hotel day, and leaves an unknown payment empty", async () => {
    const res = await hold({ startDate: `${at(0)}T00:00:00+03:00`, endDate: `${at(2)}T00:00:00+03:00` });
    expect(res.status).toBe(201);
    const { data } = db.propertyAvailabilityBlock.create.mock.calls[0][0];
    expect([data.startDate.toISOString(), data.endDate.toISOString()]).toEqual([`${at(0)}T00:00:00.000Z`, `${at(2)}T00:00:00.000Z`]);
    expect(data.amountPaid).toBeNull();
    expect(db.$executeRawUnsafe).toHaveBeenCalled();
  });
  it("refuses a full room, a past night, and a name only NoLSAF uses", async () => {
    db.propertyAvailabilityBlock.findMany.mockResolvedValue([block()]);
    expect((await hold()).body.error).toBe("ROOMS_AT_CAPACITY");
    expect((await hold({ startDate: at(-1) })).status).toBe(400);
    expect((await hold({ source: "GROUP_STAY", roomCode: null })).status).toBe(400);
    expect(db.propertyAvailabilityBlock.create).not.toHaveBeenCalled();
  });
  it("lets a note change on a full night but checks extra nights", async () => {
    db.booking.findMany.mockResolvedValue([{ id: 1, propertyId: 9, status: "CONFIRMED", checkIn: dayDate(at(2)), checkOut: dayDate(at(4)), roomCode: "Single 1 King", roomsQty: 2 }]);
    const put = (endDate: string) => request(app).put("/a/blocks/3").send({ startDate: at(0), endDate, source: "AIRBNB", notes: "Late" });
    expect((await put(at(2))).status).toBe(200);
    expect((await put(at(3))).body.error).toBe("ROOMS_AT_CAPACITY");
  });
  it("never opens a paid group's rooms by hand", async () => {
    db.propertyAvailabilityBlock.findFirst.mockResolvedValue(block({ source: "GROUP_STAY" }));
    expect((await request(app).delete("/a/blocks/3")).status).toBe(409);
    expect(db.propertyAvailabilityBlock.delete).not.toHaveBeenCalled();
  });
});
