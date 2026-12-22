import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ stays: [] as any[], bookings: [] as any[], list: vi.fn(), broken: new Set<number>() }));
vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    property: {
      findUnique: vi.fn(async ({ where }: any) => ({ ...h.stays.find((s) => s.id === where.id), status: "APPROVED" })),
      findMany: vi.fn(async (args: any) => {
        if (args.select?.maxGuests && args.select?.roomsSpec && !args.select.title) return h.stays;
        h.list(args.where);
        return [];
      }),
      count: vi.fn(async ({ where }: any) => where.id?.in?.length ?? 99),
    },
    booking: { findMany: vi.fn(async ({ where }: any) => {
      if (h.broken.has(where.propertyId)) throw new Error("cannot read");
      return h.bookings.filter((b) => b.propertyId === where.propertyId);
    }) },
    propertyAvailabilityBlock: { findMany: vi.fn(async () => []) },
    nrmsRateRestriction: { findMany: vi.fn(async () => []) },
    longStayListing: { findMany: vi.fn(async () => []) },
    longStayInspection: { findMany: vi.fn(async () => []) },
    $queryRaw: vi.fn(async () => { throw new Error("a dated search must not use the plain list"); }),
  },
}));
vi.mock("../lib/nrmsAvailability.js", () => ({ getNrmsMarketplaceHolds: vi.fn(async () => []) }));
vi.mock("../lib/groupStayAvailabilityBlocks.js", () => ({ filterPayableAvailabilityBlocks: vi.fn(async (rows: any[]) => rows) }));
vi.mock("../lib/performance.js", async (original) => ({ ...(await original() as object), withCache: (_key: unknown, load: () => unknown) => load() }));
import router from "./public.properties.js";
import checker from "./public.availability.js";
import { parseStayDates } from "../lib/stayAvailability.js";

const app = express().use(express.json()).use("/list", router).use("/availability", checker);
let year = 2090;
const room = (code: string, roomsCount: number, maxGuestsPerUnit?: number) => ({ code, roomType: code, roomsCount, beds: { queen: 1 }, maxGuestsPerUnit });
const stay = (id: number, rooms: any[], more = {}) => ({ id, roomsSpec: rooms, rentalMode: "NIGHTLY", longStayListing: null, totalBedrooms: 2, maxGuests: 20, ...more });
const taken = (propertyId: number, roomCode: string, roomsQty = 1) => ({
  id: propertyId, propertyId, roomCode, roomsQty, status: "CONFIRMED", checkIn: new Date(year, 0, 10), checkOut: new Date(year, 0, 15),
});
const dates = () => `checkIn=${year}-01-11&checkOut=${year}-01-13`;
async function shown(query: string) {
  h.list.mockClear();
  const res = await request(app).get(`/list?rental=all&${query}`).expect(200);
  return h.list.mock.calls.length ? [...h.list.mock.calls[0][0].id.in].sort() : res.body.items;
}

describe("searching stays by dates and guests", () => {
  // A new year each time, so no answer remembered from another test is reused.
  beforeEach(() => { year++; h.bookings = []; h.broken.clear(); h.stays = [stay(1, [room("Suite", 1, 2)]), stay(2, [room("Suite", 3, 2)])]; });

  it("leaves out a stay with no room for the dates, and agrees with the stay page", async () => {
    h.bookings = [taken(1, "Suite")];
    expect(await shown(dates())).toEqual([2]);
    for (const [propertyId, available] of [[1, false], [2, true]] as const) {
      const page = await request(app).post("/availability/check").send({ propertyId, checkIn: `${year}-01-11`, checkOut: `${year}-01-13` }).expect(200);
      expect(page.body.available).toBe(available);
    }
  });
  it("lists the stay again when the guest arrives the day the room is left", async () => {
    h.bookings = [taken(1, "Suite")];
    expect(await shown(`checkIn=${year}-01-15&checkOut=${year}-01-16`)).toEqual([1, 2]);
  });
  it("counts only the rooms still free when it asks how many people fit", async () => {
    h.bookings = [taken(2, "Suite", 2)];
    expect(await shown(`${dates()}&guests=2`)).toEqual([1, 2]);
    expect(await shown(`${dates()}&guests=3`)).toEqual([]);
  });
  it("uses the limit of the whole stay when rooms do not say how many they sleep", async () => {
    h.stays = [stay(1, [room("Suite", 2)], { maxGuests: 4 }), stay(2, [room("Suite", 2)], { maxGuests: null })];
    expect(await shown(`${dates()}&guests=4`)).toEqual([1, 2]);
    expect(await shown(`${dates()}&guests=5`)).toEqual([2]);
  });
  it("leaves out homes offered only by the month", async () => {
    h.stays.push(stay(3, [room("Suite", 1)], { rentalMode: "LONG_STAY" }));
    expect(await shown(dates())).toEqual([1, 2]);
  });
  it("keeps the other stays when one cannot be read, and never says all are full when none can", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.broken.add(1);
    expect(await shown(dates())).toEqual([2]);
    h.broken.add(2); year++;
    await request(app).get(`/list?${dates()}`).expect(500);
  });
  it("refuses dates that cannot be a stay", async () => {
    for (const bad of ["checkIn=2020-01-01&checkOut=2020-01-02", `checkIn=${year}-02-30&checkOut=${year}-03-04`, `checkIn=${year}-01-05&checkOut=${year}-01-05`, `checkIn=${year}-01-05`])
      await request(app).get(`/list?${bad}`).expect(400);
    expect(parseStayDates(undefined, undefined)).toBeNull();
  });
});
