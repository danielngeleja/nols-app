import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: {} as any, user: { id: 1, role: "ADMIN" } as any, event: null as any, places: [] as any[], near: [] as any[], audits: [] as any[], left: {} as Record<number, number>,
  notifyOwner: vi.fn(async (..._a: any[]) => undefined), notifyUser: vi.fn(async (..._a: any[]) => undefined), notifyAdmins: vi.fn(async (..._a: any[]) => undefined),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../middleware/auth.js", () => {
  const pass = (req: any, _s: any, n: any) => { req.user = h.user; n(); };
  return { maybeAuth: pass, requireAuth: pass, blockImpersonated: pass, requireRole: (role: string) => (req: any, res: any, next: any) => (req.user?.role === role ? next() : res.sendStatus(403)) };
});
vi.mock("../middleware/salesWorkspace.js", () => ({ partnerIdFor: () => 3, requireActivePartnerContract: (_q: any, _s: any, n: any) => n(), requireWorkspaceAccess: () => (_q: any, _s: any, n: any) => n() }));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_q: any, _s: any, n: any) => n() }));
vi.mock("../middleware/rateLimit.js", () => ({ limitSalesAdminRead: (_q: any, _s: any, n: any) => n(), limitSalesAdminWrite: (_q: any, _s: any, n: any) => n() }));
vi.mock("../lib/notifications.js", () => ({ notifyOwner: h.notifyOwner, notifyUser: h.notifyUser, notifyAdmins: h.notifyAdmins }));
vi.mock("../lib/stayAvailability.js", async (original) => ({
  ...(await original<any>()),
  stayAnswers: async (stays: any[]) => new Map(stays.map((s) => [s.id, { available: (h.left[s.id] ?? 0) > 0, summary: { totalAvailableRooms: h.left[s.id] ?? 0 }, byRoomType: { Room: { totalRooms: 10 } } }])),
}));

import express from "express";
import request from "supertest";
import { adminSalesEventsRouter, publicSalesEventsRouter } from "../routes/sales.events.js";
import { eventNeeds, needInWords } from "../lib/salesEventNeeds.js";
import { addDays, todayEat } from "../lib/salesEvents.js";
import { runSalesEventNeeds, runSalesEventResults } from "../workers/salesEventNeeds.js";

const app = express();
app.use(express.json());
app.use("/api/admin/sales", adminSalesEventsRouter);
app.use("/api/public/event-stays", publicSalesEventsRouter);
const KEY = "c".repeat(20), URL = `/api/admin/sales/events/${KEY}/places/arusha`;
const AT = { latitude: -3.37, longitude: 36.68 }, soon = addDays(todayEat(), 60);
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const stay = (id: number, ownerId: number, km: number) => ({ id, ownerId, title: `Stay ${id}`, type: "HOTEL", latitude: AT.latitude + km / 111.2, longitude: AT.longitude, district: "Arusha", regionName: "Arusha" });
// Nine in the morning in Tanzania.
const morning = () => new Date(`${todayEat()}T06:00:00Z`);
let radius = 6;

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { id: 1, role: "ADMIN" };
  h.event = { id: 7, publicKey: KEY, slug: "cup", status: "LIVE", name: "The cup", expected: null, startsOn: day(soon), endsOn: day(soon), createdAt: new Date(), updatedAt: new Date() };
  // Another distance each time, so what one test read is not kept for the next.
  h.places = [{ id: 70, eventId: 7, slug: "arusha", country: "TZ", region: "Arusha", venue: "Stadium", ...AT, radiusKm: (radius += 1), days: null, sortOrder: 0 }];
  h.near = [stay(1, 11, 22), stay(2, 11, 25), stay(3, 12, 30)];
  h.left = { 1: 4, 2: 0, 3: 6 };
  h.audits = [];
  Object.assign(h.db, {
    salesEvent: { findMany: vi.fn(async () => [h.event]), findUnique: vi.fn(async () => h.event) },
    salesEventPlace: { findMany: vi.fn(async () => h.places) }, salesEventStay: { findMany: vi.fn(async () => []) },
    property: { findMany: vi.fn(async ({ where }: any) => (where.id ? h.near : h.near.filter((p) => p.latitude <= where.latitude.lte && p.latitude >= where.latitude.gte))) },
    propertyReview: { groupBy: vi.fn(async () => []) }, salesPickBlock: { findMany: vi.fn(async () => []) },
    auditLog: { findMany: vi.fn(async () => h.audits), create: vi.fn(async ({ data }: any) => { h.audits.push(data); return data; }) },
    salesRegion: { findMany: vi.fn(async () => [{ id: 1, name: "Northern", areas: ["arusha", "kilimanjaro"], leadPartnerId: 5 }]) },
    salesPartnerProfile: { findFirst: vi.fn(async () => ({ userId: 90 })), findUnique: vi.fn(async () => ({ userId: 50 })), findMany: vi.fn(async () => [{ id: 5, userId: 50 }, { id: 6, userId: 60 }]), count: vi.fn(async () => 2) },
    $transaction: vi.fn(async (work: any) => work(h.db)), $queryRaw: vi.fn(async () => []),
    notification: { findMany: vi.fn(async () => []) },
  });
});

describe("what events need", () => {
  it("says a live city has no stays, and leaves far, finished and healthy ones alone", async () => {
    const { body } = await request(app).get("/api/admin/sales/events/coverage");
    expect(body.needs).toEqual([expect.objectContaining({ kind: "NO_STAYS", event: KEY, place: "arusha", region: "Arusha", days: 60 })]);
    h.event.startsOn = h.event.endsOn = day(addDays(todayEat(), 700));
    expect((await request(app).get("/api/admin/sales/events/coverage")).body.needs).toEqual([]);
  });

  it("counts free rooms, full stays too, and warns only when few are left", async () => {
    h.near = [stay(1, 11, 2), stay(2, 11, 3)];
    h.left = { 1: 3, 2: 0 };
    const { body } = await request(app).get("/api/admin/sales/events/coverage");
    expect(body.rooms[KEY].arusha).toMatchObject({ stays: 2, free: 3, rooms: 20, more: false });
    expect(body.needs[0]).toMatchObject({ kind: "FILLING", free: 3, rooms: 20 });
  });

  it("orders by urgency and speaks plainly", () => {
    const now = new Date(), old = new Date(now.getTime() - 40 * 86_400_000), place = h.places[0];
    const events = [
      { id: 1, publicKey: "date", name: "Run", status: "LIVE", startsOn: null, endsOn: null, expected: "Late July 2027", updatedAt: old },
      { id: 2, publicKey: "far", name: "Prix", status: "LIVE", startsOn: null, endsOn: null, expected: "Early 2030s", updatedAt: old },
      { id: 3, publicKey: "sent", name: "Fair", status: "PROPOSED", startsOn: null, endsOn: null, createdAt: new Date(now.getTime() - 3 * 86_400_000) },
      { id: 4, publicKey: "cup", name: "Cup", status: "LIVE", startsOn: day(addDays(todayEat(), 20)), endsOn: day(addDays(todayEat(), 22)) },
      { id: 5, publicKey: "draft", name: "Show", status: "DRAFT", startsOn: day(addDays(todayEat(), 50)), endsOn: day(addDays(todayEat(), 50)) },
    ];
    const full = { stays: 2, free: 0, rooms: 12, checkIn: "", checkOut: "", more: false };
    const needs = eventNeeds(events, new Map([[4, [place]]]), { cup: { arusha: 2 } }, { cup: { arusha: full } }, new Map(), now);
    expect(needs.map((n) => `${n.kind}:${n.event}`)).toEqual(["FULL:cup", "SUGGESTED:sent", "DRAFT:draft", "NO_DATE:date"]);
    expect(needs.map(needInWords)).toEqual(["Arusha has no rooms left for Cup, 20 days away.", "A partner suggested Fair 3 days ago.", "Show is still a draft, 50 days away.", "Run has no date yet."]);
    // With more stays than were read, a low count proves nothing.
    expect(eventNeeds([events[3]], new Map([[4, [place]]]), { cup: { arusha: 60 } }, { cup: { arusha: { ...full, more: true } } }, new Map(), now)).toEqual([]);
  });
});

describe("asking owners", () => {
  it("lists owners past the event's distance without giving away who they are", async () => {
    const { body } = await request(app).get(`${URL}/owners`);
    expect(body.owners.map((o: any) => [o.title, o.inside, o.free, o.asked])).toEqual([["Stay 1", false, 4, false], ["Stay 2", false, 0, false], ["Stay 3", false, 6, false]]);
    expect(body.lead).toEqual({ region: "Northern", asked: false });
    expect(JSON.stringify(body)).not.toMatch(/ownerId|propertyId|userId/);
  });

  it("tells an owner once for all their stays, never twice for the event, and quiets the city", async () => {
    const { body } = await request(app).get(`${URL}/owners`);
    const refs = body.owners.map((o: any) => o.ref);
    const first = await request(app).post(`${URL}/ask`).send({ stays: refs.slice(0, 2), lead: true });
    expect(first.body).toEqual({ owners: 1, lead: true });
    expect(h.notifyOwner).toHaveBeenCalledWith(11, "event_guests_coming", expect.objectContaining({ eventName: "The cup", stays: "Stay 1 and Stay 2" }));
    expect(h.notifyUser).toHaveBeenCalledWith(90, "sales_event_region_need", expect.objectContaining({ region: "Arusha" }));
    expect((await request(app).post(`${URL}/ask`).send({ stays: refs.slice(0, 2), lead: true })).status).toBe(409);
    expect((await request(app).post(`${URL}/ask`).send({ stays: refs, lead: false })).body).toEqual({ owners: 1, lead: false });
    expect(h.notifyOwner.mock.calls.map(([id]) => id)).toEqual([11, 12]);
    const after = (await request(app).get("/api/admin/sales/events/coverage")).body;
    expect(after.needs).toEqual([]);
    expect(after.asked[KEY].arusha).toMatchObject({ owners: 2, lead: true });
  });

  it("tells nobody when the record cannot be written, the event is not live, or the stay is not near", async () => {
    const { body } = await request(app).get(`${URL}/owners`);
    h.db.auditLog.create.mockRejectedValueOnce(new Error("no database"));
    expect((await request(app).post(`${URL}/ask`).send({ stays: [body.owners[0].ref], lead: false })).status).toBe(500);
    expect((await request(app).post(`${URL}/ask`).send({ stays: ["someone-else"], lead: false })).status).toBe(409);
    h.event.status = "DRAFT";
    expect((await request(app).post(`${URL}/ask`).send({ stays: [body.owners[0].ref], lead: true })).status).toBe(409);
    h.user = { id: 5, role: "CUSTOMER" };
    expect((await request(app).post(`${URL}/ask`).send({ stays: [], lead: true })).status).toBe(403);
    expect(h.notifyOwner).not.toHaveBeenCalled();
    expect(h.notifyUser).not.toHaveBeenCalled();
  });
});

describe("groups, partners and the next edition", () => {
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000 - 60_000);
  const group = (id: number, headcount: number, claims: number, days: number) => ({ id, groupType: "team", headcount, roomsNeeded: headcount / 2, toRegion: "Arusha", checkIn: day(soon), checkOut: day(addDays(soon, 2)), status: "PENDING", createdAt: ago(days), _count: { claims } });

  it("shows the groups of an event, and asks for help when nobody offered in two days", async () => {
    h.near = [stay(1, 11, 2)]; h.left = { 1: 9 };
    h.db.groupBookingEvent = { findMany: vi.fn(async () => [1, 2, 3].map((id) => ({ groupBookingId: id, eventId: 7 }))) };
    h.db.groupBooking = { findMany: vi.fn(async () => [group(1, 40, 2, 9), group(2, 120, 0, 3), group(3, 10, 0, 0)]) };
    const { body } = await request(app).get("/api/admin/sales/events/coverage");
    expect(body.groups[KEY].map((g: any) => [g.people, g.offers, g.waited])).toEqual([[120, 0, 3], [10, 0, 0], [40, 2, 9]]);
    expect(body.needs).toEqual([expect.objectContaining({ kind: "GROUPS", groups: 1, people: 120 })]);
    expect(needInWords(body.needs[0])).toBe("A group for The cup, 120 people, has no offer yet.");
    expect(h.db.groupBooking.findMany.mock.calls[0][0].select).not.toHaveProperty("userId");
    // The table arrives with its own release; without it the page still works.
    h.db.groupBookingEvent.findMany.mockRejectedValue(Object.assign(new Error("missing"), { code: "P2021" }));
    expect((await request(app).get("/api/admin/sales/events/coverage")).body.groups).toEqual({});
    delete h.db.groupBookingEvent; delete h.db.groupBooking;
  });

  it("tells partners once, when a page first goes live, and never twice to who suggested it", async () => {
    Object.assign(h.event, { status: "DRAFT", story: "A story long enough.", liveAt: null, proposedByPartnerId: 5 });
    h.db.salesEvent.updateMany = vi.fn(async () => ({ count: 1 }));
    const live = (body: any) => request(app).post(`/api/admin/sales/events/${KEY}/status`).send({ to: "LIVE", ...body });
    expect((await live({ tellPartners: true })).body).toEqual({ ok: true });
    await vi.waitFor(() => expect(h.notifyUser).toHaveBeenCalledWith(60, "sales_event_open", expect.objectContaining({ eventName: "The cup", cities: "Arusha", actionPath: "/sales/events" })));
    expect(h.notifyUser.mock.calls.map(([id, kind]) => `${id}:${kind}`)).toEqual(["50:sales_event_live", "60:sales_event_open"]);
    h.notifyUser.mockClear();
    h.event.liveAt = new Date();
    await live({ tellPartners: true });
    h.event.liveAt = null; h.event.proposedByPartnerId = null;
    await live({ tellPartners: false });
    await new Promise((done) => setTimeout(done, 20));
    expect(h.notifyUser).not.toHaveBeenCalled();
  });

  it("uses the dates already on the list of coming events", async () => {
    const year = Number(todayEat().slice(0, 4)), next = day(`${year + 1}-03-07`);
    Object.assign(h.event, { name: `Cup ${year - 1}`, startsOn: day(`${year - 1}-03-01`), endsOn: day(`${year - 1}-03-02`) });
    h.db.salesEvent.findMany.mockResolvedValue([{ id: 9, name: `Cup ${year + 1}`, publicKey: "d".repeat(20), status: "COMING", startsOn: next, endsOn: next, expected: null }]);
    h.db.salesEvent.findUnique.mockImplementation(async ({ where }: any) => (where.publicKey ? h.event : null));
    h.db.salesEvent.create = vi.fn(async ({ data }: any) => ({ id: 8, ...data })); h.db.salesEvent.update = vi.fn(async () => ({}));
    h.db.salesEventPlace.create = vi.fn(async ({ data }: any) => ({ id: 80, ...data }));
    expect((await request(app).post(`/api/admin/sales/events/${KEY}/repeat`)).status).toBe(201);
    expect(h.db.salesEvent.create.mock.calls[0][0].data).toMatchObject({ name: `Cup ${year + 1}`, startsOn: next, expected: null, status: "DRAFT" });
    expect(h.db.salesEvent.update.mock.calls[0][0]).toMatchObject({ where: { id: 9 }, data: { status: "DROPPED" } });
  });

  it("says when a coming event needs its page, but not when it has one or no stays are sold there", () => {
    const at = (id: number, days: number, extra = {}) => ({ id, publicKey: `k${id}`, name: `Race ${id === 1 ? "one" : id === 2 ? "two" : "three"}`, status: "COMING", startsOn: day(addDays(todayEat(), days)), endsOn: day(addDays(todayEat(), days)), createdAt: new Date(), updatedAt: new Date(), ...extra });
    const places = new Map<number, any>([[1, [{ country: "TZ" }]], [2, [{ country: "KE" }]], [3, [{ country: "TZ" }]]]);
    const read = (events: any[]) => eventNeeds(events, places, {}, {}, new Map()).map((n) => `${n.kind}:${n.event}`);
    expect(read([at(1, 100), at(2, 100), at(3, 400)])).toEqual(["NO_PAGE:k1"]);
    expect(read([at(1, 100), at(4, 150, { name: "Race one 2030", status: "DRAFT" })])).toEqual([]);
    expect(read([at(1, -5)])).toEqual([]);
  });

  it("plans the next edition once, without dates or percent", async () => {
    const again = () => request(app).post(`/api/admin/sales/events/${KEY}/repeat`);
    expect((await again()).status).toBe(409);
    const year = Number(todayEat().slice(0, 4)) - 1;
    Object.assign(h.event, { name: `Cup ${year}`, startsOn: day(`${year}-03-01`), endsOn: day(`${year}-03-02`), story: "A story", sharerRatePercent: 5 });
    h.db.salesEvent.findMany.mockResolvedValue([]);
    h.db.salesEvent.findUnique.mockImplementation(async ({ where }: any) => (where.publicKey ? h.event : null));
    h.db.salesEvent.create = vi.fn(async ({ data }: any) => ({ id: 8, ...data }));
    h.db.salesEventPlace.create = vi.fn(async ({ data }: any) => ({ id: 80, ...data }));
    h.db.salesEventStay.findMany.mockResolvedValue([{ propertyId: 1, choice: "HIDDEN" }]);
    h.db.salesEventStay.createMany = vi.fn(async () => ({}));
    expect((await again()).status).toBe(201);
    const made = h.db.salesEvent.create.mock.calls[0][0].data;
    expect(made).toMatchObject({ name: `Cup ${year + 1}`, expected: String(year + 1), startsOn: null, endsOn: null, status: "DRAFT" });
    expect(made).not.toHaveProperty("sharerRatePercent");
    expect(h.db.salesEventStay.createMany).toHaveBeenCalledWith({ data: [{ placeId: 80, propertyId: 1, choice: "HIDDEN" }] });
    h.db.salesEvent.findMany.mockResolvedValue([{ name: `Cup ${year + 1}`, publicKey: "d".repeat(20) }]);
    expect((await again()).body).toEqual({ event: { key: "d".repeat(20) } });
    expect(h.db.salesEvent.create).toHaveBeenCalledTimes(1);
  });
});

describe("the circle for new owners", () => {
  const circle = () => request(app).get("/api/public/event-stays/cup/owners?city=arusha");
  const listing = { latitude: AT.latitude + 0.02, longitude: AT.longitude };
  beforeEach(() => {
    h.near = [{ ...stay(1, 11, 2), type: "PRIVATE_HOUSE" }];
    h.db.salesEvent.findFirst = vi.fn(async () => (h.event.status === "LIVE" ? h.event : null));
    // One on its way beside the venue, one in the corner of the square, outside the circle.
    h.db.property.findMany = vi.fn(async ({ where }: any) => (where.OR ? [listing, { latitude: where.latitude.gte, longitude: where.longitude.gte }] : h.near));
  });

  it("gives the numbers and shifted points, and nothing that names a property or an owner", async () => {
    const { body, status } = await circle();
    expect(status).toBe(200);
    expect(body).toMatchObject({ city: "arusha", wanted: 20, ready: 1, coming: 1, venue: [AT.longitude, AT.latitude] });
    expect(body.at).toHaveLength(1);
    // A private home never shows where it really is.
    expect(body.at[0]).not.toEqual([h.near[0].longitude, h.near[0].latitude]);
    expect(JSON.stringify(body)).not.toMatch(/Stay 1|ownerId|propertyId/);
  });

  it("follows the goal an admin sets, and records it", async () => {
    const aim = (wanted: unknown) => request(app).put(`${URL}/wanted`).send({ wanted });
    expect((await aim(0)).status).toBe(400);
    expect((await aim(40)).body).toEqual({ wanted: 40 });
    expect(h.audits[0]).toMatchObject({ action: "SALES_EVENT_TARGET", afterJson: { placeId: 70, wanted: 40 } });
    expect((await circle()).body.wanted).toBe(40);
    expect((await request(app).get("/api/admin/sales/events/coverage")).body.wanted[KEY].arusha).toEqual({ wanted: 40, ready: 1, coming: 1 });
    h.user = { id: 5, role: "CUSTOMER" };
    expect((await aim(10)).status).toBe(403);
  });

  it("is closed for an event that is over, taken off, or without a venue", async () => {
    h.places[0].latitude = h.places[0].longitude = null;
    expect((await circle()).status).toBe(404);
    Object.assign(h.places[0], AT);
    h.event.status = "OFF";
    expect((await circle()).status).toBe(404);
    h.event.status = "LIVE"; h.event.startsOn = h.event.endsOn = day(addDays(todayEat(), -3));
    expect((await circle()).status).toBe(404);
  });
});

describe("the daily alert", () => {
  it("speaks once a day, in the morning, and only about something new", async () => {
    expect(await runSalesEventNeeds(new Date(`${todayEat()}T01:00:00Z`), h.db)).toBe(0);
    expect(await runSalesEventNeeds(morning(), h.db)).toBe(1);
    const said = h.notifyAdmins.mock.calls[0][1];
    expect(said).toMatchObject({ count: 1, href: "/admin/sales/events", needKeys: [`NO_STAYS:${KEY}:arusha`] });
    h.db.notification.findMany.mockResolvedValue([{ createdAt: new Date(morning().getTime() - 3_600_000), meta: { needKeys: [] } }]);
    expect(await runSalesEventNeeds(morning(), h.db)).toBe(0);
    h.db.notification.findMany.mockResolvedValue([{ createdAt: new Date(morning().getTime() - 86_400_000), meta: said }]);
    expect(await runSalesEventNeeds(morning(), h.db)).toBe(0);
    expect(h.notifyAdmins).toHaveBeenCalledTimes(1);
  });
});

describe("a finished event", () => {
  it("tells the admins and the partners who shared it, once", async () => {
    h.db.salesEventOpen = { groupBy: vi.fn(async () => [{ partnerId: 5 }]) };
    h.db.salesPartnerProfile.findMany.mockResolvedValue([{ userId: 50 }]);
    expect(await runSalesEventResults(new Date(`${todayEat()}T01:00:00Z`), h.db)).toBe(0);
    expect(await runSalesEventResults(morning(), h.db)).toBe(1);
    const days = h.db.salesEvent.findMany.mock.calls[0][0].where.endsOn;
    expect([days.gte, days.lte].map((d: Date) => d.toISOString().slice(0, 10))).toEqual([addDays(todayEat(), -9), addDays(todayEat(), -3)]);
    expect(h.notifyAdmins).toHaveBeenCalledWith("sales_event_result", expect.objectContaining({ eventKey: KEY, href: `/admin/sales/events/results/${KEY}` }));
    expect(h.notifyUser).toHaveBeenCalledWith(50, "sales_event_result", { eventName: "The cup", actionPath: "/sales/events/cup" });
    h.db.notification.findMany.mockResolvedValue([{ meta: { eventKey: KEY } }]);
    expect(await runSalesEventResults(morning(), h.db)).toBe(0);
  });
});
