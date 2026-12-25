import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const table = () => ({ findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(async (_q?: any): Promise<any[]> => []), count: vi.fn(async () => 1), create: vi.fn(async ({ data }: any) => ({ id: 91, ...data })), createMany: vi.fn(), updateMany: vi.fn() });
  const all: any = Object.fromEntries(["groupBooking", "groupBookingEvent", "groupBookingMessage", "groupBookingPassenger", "groupBookingClaim", "salesEvent", "salesEventPlace", "property"].map((name) => [name, table()]));
  all.$transaction = vi.fn((run: any) => run(all));
  return all;
});
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../middleware/auth.js", async (load) => ({ ...(await load<object>()), requireAuth: (req: any, _s: unknown, next: () => void) => { req.user = { id: 5, role: "OWNER" }; next(); }, requireRole: () => (_q: unknown, _s: unknown, next: () => void) => next() }));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: vi.fn(async () => undefined), notifyUser: vi.fn(async () => undefined) }));
vi.mock("../lib/salesAgencyGroups.js", () => ({ notifyAgencyPartnerAboutGroup: vi.fn() }));

import groupBookings from "../routes/groupBookings.js";
import claims from "../routes/owner.groupStays.claims.js";
import { notifyAdmins } from "../lib/notifications.js";

const app = express().use(express.json()).use("/g", groupBookings).use("/c", claims);
const soon = (days: number) => new Date(Math.floor(Date.now() / 86_400_000 + days) * 86_400_000);
const place = { id: 3, eventId: 2, slug: "moshi", country: "TZ", region: "Moshi", venue: "Stadium", latitude: -3.35, longitude: 37.34, radiusKm: 15, days: null, sortOrder: 0 };
const event = { id: 2, slug: "run", name: "Sample Run", status: "LIVE", startsOn: soon(40), endsOn: soon(40) };
// 0.09 degrees of latitude is 10 km.
const home = (id: number, km: number) => ({ id, ownerId: 5, status: "APPROVED", title: "Hotel", type: "Hotel", regionName: "Arusha", district: "Meru", hotelStar: null, services: ["Group stay"], latitude: -3.35 + km * 0.009, longitude: 37.34 });
const open = (id: number, more = {}) => ({ id, accommodationType: "hotel", headcount: 8, roomsNeeded: 4, toRegion: "kilimanjaro", toDistrict: "MOSHI", status: "PENDING", isOpenForClaims: true, openedForClaimsAt: new Date(), claims: [], auditLogs: [], currency: "TZS", ...more });
const ask = (more = {}) => request(app).post("/g").send({ groupType: "event", toRegion: "kilimanjaro", toDistrict: "MOSHI", accommodationType: "lodge", headcount: 8, roomSize: 2, roomsNeeded: 4, arrangements: {}, event: { slug: "run", city: "moshi" }, ...more });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  db.salesEvent.findFirst.mockResolvedValue(event);
  db.salesEvent.findMany.mockResolvedValue([event]);
  db.salesEventPlace.findMany.mockResolvedValue([place]);
  db.groupBookingEvent.create.mockResolvedValue({});
  db.groupBookingEvent.findMany.mockResolvedValue([{ groupBookingId: 91, eventId: 2, placeId: 3 }]);
});

describe("asking for an event", () => {
  it("saves the request with its event and names the event as the destination", async () => {
    expect((await ask({ toLocation: "Somewhere else" })).status).toBe(201);
    expect(db.groupBooking.create.mock.calls[0][0].data.toLocation).toBe("Sample Run, Stadium");
    expect(db.groupBookingEvent.create).toHaveBeenCalledWith({ data: { groupBookingId: 91, eventId: 2, placeId: 3 } });
    expect(notifyAdmins).toHaveBeenCalledWith("group_stay_request_created", expect.objectContaining({ destination: "Sample Run, Stadium, Moshi" }));
  });
  it("refuses an event that is over, not live, too far ahead, or in a city it does not have", async () => {
    for (const found of [null, { ...event, startsOn: soon(-3), endsOn: soon(-3) }, { ...event, startsOn: soon(500), endsOn: soon(500) }]) {
      db.salesEvent.findFirst.mockResolvedValue(found);
      expect((await ask()).status).toBe(409);
    }
    db.salesEvent.findFirst.mockResolvedValue(event);
    expect((await ask({ event: { slug: "run", city: "nairobi" } })).status).toBe(409);
    expect(db.groupBooking.create).not.toHaveBeenCalled();
  });
  it("says so when the database is not updated, and never needs it for a region", async () => {
    db.groupBookingEvent.create.mockRejectedValue({ code: "P2021" });
    expect((await ask()).status).toBe(503);
    const plain = await ask({ event: undefined, toLocation: "Forodhani" });
    expect(plain.status).toBe(201);
    expect(db.groupBooking.create.mock.calls.at(-1)[0].data.toLocation).toBe("Forodhani");
  });
});

describe("owners near the event", () => {
  const list = (own: unknown[]) => { db.property.findMany.mockResolvedValue(own); db.groupBooking.findMany.mockResolvedValue([open(91), open(92)]); return request(app).get("/c/available"); };
  it("shows the request to an owner in range, with the distance of each property", async () => {
    const res = await list([home(1, 10), home(2, 30), { ...home(3, 1), latitude: null }]);
    expect(db.groupBooking.findMany.mock.calls[1][0].where.id).toBeUndefined();
    expect(res.body.items[0].event).toEqual({ name: "Sample Run", region: "Moshi", venue: "Stadium", radiusKm: 15, distances: [{ propertyId: 1, km: 10, inRange: true }, { propertyId: 2, km: 30, inRange: false }] });
    expect(res.body.items[1].event).toBeNull();
  });
  it("keeps it from an owner whose properties are all too far, in the list and the count", async () => {
    await list([home(2, 16)]);
    expect(db.groupBooking.findMany.mock.calls[1][0].where.id).toEqual({ notIn: [91] });
    expect(db.groupBooking.count.mock.calls[0][0].where.id).toEqual({ notIn: [91] });
  });
  it("never tells an owner who the guest is before they are chosen", async () => {
    const guest = { id: 8, name: "Guest Name", email: "guest@example.test", phone: "0700000000" };
    db.property.findMany.mockResolvedValue([home(1, 10)]);
    db.groupBooking.findMany.mockResolvedValue([open(91, { userId: 8, user: guest })]);
    db.groupBookingClaim.findMany.mockResolvedValue([]);
    const res = await request(app).get("/c/available");
    expect(res.body.items).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toMatch(/Guest Name|guest@|0700000000/);
    await request(app).get("/c/my-claims");
    for (const query of [db.groupBooking.findMany.mock.calls[1][0], db.groupBookingClaim.findMany.mock.calls[0][0]]) expect(JSON.stringify(query)).not.toMatch(/"user"|email|phone|roster|passengers/);
  });
  it("works as before while the table does not exist", async () => {
    db.groupBookingEvent.findMany.mockRejectedValue({ code: "P2021" });
    const res = await list([home(2, 16)]);
    expect(res.body.items).toHaveLength(2);
  });
  const offer = (property: any, id = 91) => {
    db.groupBooking.findUnique.mockResolvedValue(open(id)); db.groupBookingClaim.findUnique.mockResolvedValue(null); db.property.findFirst.mockResolvedValue(property);
    db.groupBookingEvent.findMany.mockResolvedValue(id === 91 ? [{ groupBookingId: 91, eventId: 2, placeId: 3 }] : []);
    return request(app).post("/c").send({ groupBookingId: id, propertyId: property.id, offeredPricePerNight: 50000 });
  };
  it("takes an offer by distance, even from the next region, and refuses one too far", async () => {
    expect((await offer(home(1, 10))).status).toBe(200);
    const far = await offer(home(2, 16));
    expect(far.status).toBe(400);
    expect(far.body.error).toContain("within 15 km");
    expect((await offer({ ...home(3, 1), latitude: null })).body.error).toContain("no point on the map");
  });
  it("keeps the region rule for every other request", async () => {
    expect((await offer(home(1, 1), 92)).body.error).toContain("not in the requested destination region");
  });
});
