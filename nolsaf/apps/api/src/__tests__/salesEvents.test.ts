import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: null as any, partner: null as any, lines: ["STAYS"] as string[], event: null as any, places: [] as any[], near: [] as any[], choices: [] as any[], blocked: [] as number[],
  visit: null as any, opens: [] as any[], db: {} as any, notifyUser: vi.fn(async () => undefined), notifyAdmins: vi.fn(async () => undefined),
  dropped: vi.fn(async () => undefined), application: null as any,
  freeStays: vi.fn(async (rows: any[]) => new Map(rows.map((r) => [r.id, { byRoomType: {} }]))),
}));

vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../middleware/auth.js", () => ({
  maybeAuth: (req: any, _res: any, next: any) => { if (h.user) req.user = h.user; next(); },
  requireAuth: (req: any, res: any, next: any) => { if (!h.user) return res.sendStatus(401); req.user = h.user; next(); },
  requireRole: (role: string) => (req: any, res: any, next: any) => (req.user?.role === role ? next() : res.sendStatus(403)),
  blockImpersonated: (req: any, res: any, next: any) => (req.user?.imp ? res.sendStatus(403) : next()),
}));
vi.mock("../middleware/salesWorkspace.js", () => ({
  requireWorkspaceAccess: () => (_q: any, _s: any, n: any) => n(), requireActivePartnerContract: (_q: any, _s: any, n: any) => n(), partnerIdFor: () => 3,
}));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_q: any, _s: any, n: any) => n() }));
vi.mock("../middleware/rateLimit.js", () => ({ limitSalesAdminRead: (_q: any, _s: any, n: any) => n(), limitSalesAdminWrite: (_q: any, _s: any, n: any) => n() }));
vi.mock("../lib/mapbox.js", () => ({ getRouteWithTraffic: (request: any) => drives(request) }));
vi.mock("../lib/audit.js", () => ({ audit: vi.fn() }));
vi.mock("../lib/notifications.js", () => ({ notifyUser: h.notifyUser, notifyAdmins: h.notifyAdmins }));
vi.mock("../lib/salesLines.js", async (original) => ({ ...(await original<any>()), partnerLines: async () => h.lines }));
vi.mock("../lib/stayAvailability.js", async (original) => ({ ...(await original<any>()), freeStays: h.freeStays }));

vi.mock("cloudinary", () => ({ v2: {
  config: vi.fn(), utils: { private_download_url: (id: string) => `https://files.test/${id}` },
  uploader: { upload_stream: (_options: any, done: any) => ({ end: () => done(null, { public_id: "sales-event-proofs/3/poster" }) }), destroy: h.dropped },
} }));

import { adminSalesEventsRouter, publicSalesEventsRouter, salesEventsRouter } from "../routes/sales.events.js";
import { publicSalesDistributionRouter } from "../routes/sales.distribution.js";
import { recordPortfolioBooking } from "../lib/salesDistribution.js";
import { eventSharerRate, recordOwnEventBooking } from "../lib/salesEventCredit.js";
import { addDays, defaultStayDates, eventFigures, eventStayDates, kmBetween, roomsOpenOn, staysNearPlace, todayEat } from "../lib/salesEvents.js";
import { STARTING_SETTINGS } from "../lib/eventProgramme.js";
import { countryNameOf, placeSlug, pointInCountry } from "../lib/salesEventPlaces.js";
import { readReportSealTicket } from "../lib/reportSealTicket.js";
import { approximateCoordinates } from "../lib/propertyLocationPrivacy.js";

const app = express();
app.use(express.json());
app.use("/api/public/event-stays", publicSalesEventsRouter);
app.use("/api/public/sales-portfolios", publicSalesDistributionRouter);
app.use("/api/sales", salesEventsRouter);
app.use("/api/admin/sales", adminSalesEventsRouter);

const BROWSER = "Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36";
const CODE = "a".repeat(20), TOKEN = "b".repeat(32), KEY = "c".repeat(20);
const START = { latitude: -3.3349, longitude: 37.3404 };
const raceDay = addDays(todayEat(), 60);
const stay = (id: number, type: string, north: number, extra = {}) => ({
  id, type, title: `Stay ${id}`, nrmsBookingKey: "k".repeat(23) + id, latitude: START.latitude + north, longitude: START.longitude, basePrice: 100_000, currency: "TZS",
  services: {}, roomsSpec: [], photos: [], images: [], district: "Moshi", regionName: "Kilimanjaro", ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(h, { user: null, lines: ["STAYS"], choices: [], blocked: [], visit: null, opens: [], application: null });
  h.partner = { id: 3, distributionNameStyle: "FIRST", user: { id: 50, fullName: "Asha Mollel" } };
  h.event = {
    id: 7, publicKey: KEY, slug: "kili-run-2027", status: "LIVE", name: "Kili run", expected: null, story: "A run around the mountain town.",
    startsOn: new Date(`${raceDay}T00:00:00Z`), endsOn: new Date(`${raceDay}T00:00:00Z`), officialUrl: null, sharerRatePercent: null, proposedByPartnerId: 3, liveAt: null,
  };
  h.places = [{ id: 70, eventId: 7, slug: "kilimanjaro", country: "TZ", region: "Kilimanjaro", venue: "Stadium", ...START, radiusKm: 15, days: null, sortOrder: 0 }];
  h.near = [stay(1, "HOTEL", 0.02), stay(2, "HOUSE", 0.01), stay(3, "HOTEL", 0.3)];
  for (const key of Object.keys(h.db)) delete h.db[key];
  Object.assign(h.db, {
    salesEvent: {
      findFirst: vi.fn(async ({ where }: any) => (h.event?.slug === where.slug && h.event.status === "LIVE" ? h.event : null)),
      findUnique: vi.fn(async ({ where }: any) => (where.publicKey === KEY || where.id === 7 ? h.event : null)),
      findMany: vi.fn(async () => [h.event]), count: vi.fn(async () => 0),
      create: vi.fn(async ({ data }: any) => ({ id: 8, ...data })), update: vi.fn(async ({ data }: any) => ({ ...h.event, ...data })), updateMany: vi.fn(async () => ({ count: 1 })),
    },
    $transaction: vi.fn(async (work: any) => work(h.db)),
    salesEventPlace: {
      findMany: vi.fn(async ({ where }: any) => h.places.filter((p) => where.eventId.in.includes(p.eventId))),
      create: vi.fn(async ({ data }: any) => data), update: vi.fn(async ({ data }: any) => data), deleteMany: vi.fn(async () => ({})),
    },
    salesEventApplication: { count: vi.fn(async () => 0), create: vi.fn(async ({ data }: any) => data), findUnique: vi.fn(async () => h.application), findMany: vi.fn(async () => (h.application ? [h.application] : [])) },
    salesEventStay: { findMany: vi.fn(async () => h.choices), upsert: vi.fn(async () => ({})), deleteMany: vi.fn(async () => ({})) },
    salesEventOpen: {
      findMany: vi.fn(async () => h.opens.filter((o) => o.propertyId === null)),
      findFirst: vi.fn(async ({ where }: any) => h.opens.find((o) => o.propertyId === where.propertyId && o.visitId === where.visitId) ?? null),
      create: vi.fn(async ({ data }: any) => { h.opens.push({ propertyId: null, ...data }); return data; }), groupBy: vi.fn(async () => []),
    },
    salesEventBooking: { create: vi.fn(async () => ({})), findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null) },
    property: {
      findMany: vi.fn(async ({ where }: any) => h.near.filter((p) => !where.id || p.id === where.id || Boolean(where.id.in?.includes(p.id)))),
      findFirst: vi.fn(async ({ where }: any) => (where.OR || where.salesAttributions ? null : { id: 1 })),
    },
    propertyReview: { groupBy: vi.fn(async () => []) },
    salesPickBlock: { findMany: vi.fn(async () => h.blocked.map((propertyId) => ({ propertyId }))) },
    propertySalesAttribution: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
    salesPortfolioItem: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
    salesPortfolioVisit: { findUnique: vi.fn(async () => h.visit), create: vi.fn(async ({ data }: any) => ({ id: 9, ...data })) },
    salesPortfolioPropertyOpen: { findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})) },
    salesPortfolioBooking: { create: vi.fn(async () => ({})) },
    salesPartnerProfile: { count: vi.fn(async () => 4), findFirst: vi.fn(async ({ where }: any) => (where.distributionCode === CODE ? h.partner : null)), findUnique: vi.fn(async () => ({ id: 3, userId: 50, distributionCode: CODE, distributionEnabled: true, user: {} })), findMany: vi.fn(async () => []) },
    booking: { findUnique: vi.fn(async () => ({ propertyId: 1, userId: 99 })), findMany: vi.fn(async () => []) },
    salesCommission: { findMany: vi.fn(async () => []) },
    systemSetting: { findUnique: vi.fn(async () => ({ commissionPercent: 10 })) },
    agent: { findMany: vi.fn(async () => []) },
  });
});

const drives = vi.fn(async (_request: any): Promise<any> => null);
const open = (body: any, agent = BROWSER) => request(app).post("/api/public/event-stays/kili-run-2027/open").set("User-Agent", agent).send(body);

describe("the page for owners", () => {
  const look = (body: any, agent = BROWSER) => request(app).post("/api/public/event-stays/kili-run-2027/owner-open").set("User-Agent", agent).send(body);
  it("counts an owner once and apart from guests", async () => {
    const first = await look({});
    expect(first.status).toBe(201); expect(h.opens).toEqual([{ propertyId: null, eventId: 7, visitId: 9, partnerId: -1 }]);
    h.visit = { id: 9, partnerId: -1, firstOpenedAt: new Date() };
    expect((await look({ owner: TOKEN })).status).toBe(200); expect(h.opens).toHaveLength(1);
  });
  it("remembers the partner whose link the owner opened, also when they come back without it", async () => {
    await look({ code: CODE });
    expect(h.opens[0]).toMatchObject({ partnerId: -4 });
    h.visit = { id: 9, partnerId: -4, firstOpenedAt: new Date() };
    expect((await look({ owner: TOKEN })).status).toBe(200); expect(h.opens).toHaveLength(1);
    h.user = { id: 50 }; await look({ code: CODE }); expect(h.opens).toHaveLength(1);
  });
  it("counts no crawler and none of our own people", async () => {
    await look({}, "Googlebot/2.1"); h.user = { id: 1, role: "ADMIN" }; await look({});
    expect(h.opens).toHaveLength(0);
  });
  it("gives the graphs to staff, for the periods offered only", async () => {
    h.user = { id: 1, role: "ADMIN" }; h.db.auditLog = { findMany: vi.fn(async () => []) };
    expect((await request(app).get("/api/admin/sales/events/insights?days=30")).body.steps).toMatchObject({ visited: 0 });
    expect((await request(app).get("/api/admin/sales/events/insights?days=12")).status).toBe(400);
  });
});

describe("the result of a finished event", () => {
  const read = () => request(app).get(`/api/admin/sales/events/${KEY}/report`);
  beforeEach(() => { h.user = { id: 1, role: "ADMIN" }; h.db.auditLog = { findMany: vi.fn(async () => []) }; process.env.JWT_SECRET ||= "test-secret-for-report-tickets-only"; });
  it("is there only when the event is over, and only for staff", async () => {
    expect((await read()).status).toBe(409);
    h.event.startsOn = h.event.endsOn = new Date(`${addDays(todayEat(), -2)}T00:00:00Z`);
    h.db.salesEvent.findMany.mockResolvedValue([]);
    const { body, status } = await read();
    expect(status).toBe(200);
    expect(body).toMatchObject({ settled: false, settlesOn: addDays(todayEat(), 5), before: null, commission: 0 });
    expect(body.cities).toEqual([expect.objectContaining({ region: "Kilimanjaro", ready: 2, wanted: 20, hosted: 0 })]);
    expect(readReportSealTicket(body.sealTicket, 1)).toMatchObject({ kind: "EVENT_RESULT", title: "Kili run: event result" });
    expect(readReportSealTicket(body.sealTicket, 2)).toBeNull();
    expect(JSON.stringify(body)).not.toMatch(/"id"|propertyId|ownerId/);
    h.user = { id: 2, role: "OWNER" }; expect((await read()).status).toBe(403);
  });
});

describe("NoLSAF's own list of coming events", () => {
  const URL = "/api/admin/sales/events", cup = { name: "City cup", startsOn: raceDay, officialUrl: "https://example.org", note: "Ask the league", places: [{ country: "tz", region: "Arusha", venue: "Main stadium" }, { country: "KE", region: "Nairobi" }] };
  const page = { name: "City cup", startsOn: raceDay, places: [{ country: "TZ", region: "Arusha" }] };
  beforeEach(() => { h.user = { id: 1, role: "ADMIN" }; });
  it("keeps an event with its cities, and only for staff", async () => {
    expect((await request(app).post(`${URL}/coming`).send(cup)).status).toBe(201);
    expect(h.db.salesEvent.create.mock.calls[0][0].data).toMatchObject({ status: "COMING", name: "City cup", proposalNote: "Ask the league", updatedById: 1 });
    expect(h.db.salesEventPlace.create.mock.calls.map(([c]: any) => [c.data.country, c.data.region, c.data.latitude])).toEqual([["TZ", "Arusha", null], ["KE", "Nairobi", null]]);
    h.user = { id: 2, role: "OWNER" }; expect((await request(app).post(`${URL}/coming`).send(cup)).status).toBe(403);
  });
  it("refuses days that are over, no city, and an address that is not a safe website", async () => {
    for (const bad of [{ ...cup, startsOn: addDays(todayEat(), -3) }, { ...cup, places: [] }, { ...cup, officialUrl: "http://example.org" }, { ...cup, startsOn: "" }, { ...cup, status: "LIVE" }]) {
      expect((await request(app).post(`${URL}/coming`).send(bad)).status).toBe(400);
    }
    expect(h.db.salesEvent.create).not.toHaveBeenCalled();
  });
  it("remembers the first name of an event NoLSAF knew, so it is not offered again", async () => {
    await request(app).post(`${URL}/coming`).send({ ...cup, name: "Another name", was: "City cup" });
    await request(app).post(`${URL}/coming`).send({ ...cup, was: "City cup", drop: true });
    const made = h.db.salesEvent.create.mock.calls.map(([c]: any) => c.data);
    expect(made.map((m: any) => m.status)).toEqual(["COMING", "DROPPED"]);
    for (const m of made) expect(m.slug).toMatch(/^city-cup/);
  });
  it("edits, removes and puts back, but never touches an event that already has a page", async () => {
    expect((await request(app).put(`${URL}/coming/${KEY}`).send(cup)).status).toBe(200);
    expect((await request(app).post(`${URL}/coming/${KEY}/list`).send({ listed: false })).status).toBe(200);
    expect(h.db.salesEvent.updateMany.mock.calls.map(([c]: any) => [c.where.status, c.data.status])).toEqual([["COMING", undefined], ["COMING", "DROPPED"]]);
    h.db.salesEvent.updateMany.mockResolvedValue({ count: 0 }); h.db.salesEventPlace.update.mockClear(); h.db.salesEventPlace.create.mockClear(); h.db.salesEventPlace.deleteMany.mockClear();
    expect((await request(app).put(`${URL}/coming/${KEY}`).send(cup)).status).toBe(409);
    expect((await request(app).post(`${URL}/coming/${KEY}/list`).send({ listed: true })).status).toBe(409);
    expect(h.db.salesEventPlace.create).not.toHaveBeenCalled(); expect(h.db.salesEventPlace.deleteMany).not.toHaveBeenCalled();
  });
  it("starts the page from the same record, once", async () => {
    h.event.status = "COMING";
    const { status, body } = await request(app).post(URL).send({ ...page, coming: KEY });
    expect([status, body]).toEqual([201, { event: { key: KEY } }]);
    expect(h.db.salesEvent.create).not.toHaveBeenCalled(); expect(h.db.salesEvent.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 7, status: "COMING" }, data: { status: "DRAFT" } });
    h.event.status = "DRAFT"; expect((await request(app).post(URL).send({ ...page, coming: KEY })).status).toBe(409);
  });
  it("lists them apart from the pages", async () => {
    h.db.salesEvent.findMany.mockResolvedValue([h.event, { ...h.event, id: 8, publicKey: "d".repeat(20), status: "COMING", name: "City cup" }, { ...h.event, id: 9, publicKey: "e".repeat(20), status: "DROPPED" }]);
    h.places.push({ ...h.places[0], id: 80, eventId: 8 });
    const { body } = await request(app).get(URL);
    expect([body.events.length, body.dropped.length]).toEqual([1, 1]);
    expect(body.coming).toEqual([expect.objectContaining({ name: "City cup", startsOn: raceDay, places: [{ country: "TZ", region: "Kilimanjaro", venue: "Stadium" }] })]);
    expect(JSON.stringify([body.coming, body.dropped])).not.toMatch(/"id"/);
  });
});

describe("the partner's workspace for one event", () => {
  const read = (path = "") => request(app).get(`/api/sales/events/kili-run-2027${path}`);
  beforeEach(() => { h.user = { id: 50 }; h.db.auditLog = { findMany: vi.fn(async () => []) }; });
  it("gives both links, what each city needs and the partner's own places", async () => {
    h.db.propertySalesAttribution.findMany.mockResolvedValue([{ propertyId: 1 }]);
    const { body, status } = await read();
    expect(status).toBe(200);
    expect(body.url).toContain(`?by=${CODE}`); expect(body.ownersUrl).toContain(`/owners?by=${CODE}`);
    expect(body.cities).toEqual([expect.objectContaining({ slug: "kilimanjaro", ready: 2, wanted: 20 })]);
    expect(body.mine.map((p: any) => p.title)).toEqual(["Stay 1"]);
    expect(h.db.propertySalesAttribution.findMany.mock.calls[0][0].where.salesPartnerId).toBe(3);
    expect(JSON.stringify(body)).not.toMatch(/"id"|propertyId|ownerId/);
  });
  it("counts only this partner's guests and owners", async () => {
    expect((await read("/insights?days=90")).status).toBe(200);
    expect(h.db.salesEventOpen.findMany.mock.calls[0][0].where.partnerId).toEqual({ in: [3, -4] });
    expect(h.db.salesEventBooking.findMany.mock.calls[0][0].where.partnerId).toBe(3);
  });
  it("shows no event that is not open, and nothing to a stranger", async () => {
    h.event.status = "DRAFT"; expect((await read()).status).toBe(404); expect((await read("/insights")).status).toBe(404);
    h.user = null; expect((await read()).status).toBe(401);
  });
});

describe("the guest page", () => {
  it("arrives the day before and leaves the day after, never in the past", () => {
    expect(defaultStayDates(h.event)).toEqual({ checkIn: addDays(raceDay, -1), checkOut: addDays(raceDay, 1) });
    const today = new Date(`${todayEat()}T00:00:00Z`);
    expect(defaultStayDates({ startsOn: today, endsOn: today })?.checkIn).toBe(todayEat());
  });

  it("gives the site header the next few events in short", async () => {
    h.db.salesEvent.findMany.mockResolvedValueOnce([{ ...h.event, id: 9, slug: "no-date", startsOn: null, endsOn: null }, ...Array.from({ length: 6 }, (_, n) => ({ ...h.event, slug: `run-${n}` }))]);
    const { body, headers } = await request(app).get("/api/public/event-stays?menu=1");
    expect(body.total).toBe(7);
    expect(body.items.map((e: any) => e.slug)).toEqual(["run-0", "run-1", "run-2", "run-3", "run-4"]);
    expect(body.items[0]).toEqual({ slug: "run-0", name: "Kili run", startsOn: raceDay, endsOn: raceDay, expected: null, programme: false, places: [{ region: "Kilimanjaro", countryName: "Tanzania" }] });
    expect(headers["cache-control"]).toMatch(/max-age=300/);
  });

  it("lists the events at once and says how many stays are near when it knows", async () => {
    h.places[0].id = 7001;
    const list = async () => (await request(app).get("/api/public/event-stays")).body.items[0].stays;
    expect(await list()).toBeNull();
    await vi.waitFor(async () => expect(await list()).toBe(2));
    const reads = h.db.property.findMany.mock.calls.length;
    await list();
    expect(h.db.property.findMany.mock.calls).toHaveLength(reads);
    // A pin that moves is counted again.
    h.places[0].radiusKm = 1;
    expect(await list()).toBeNull();
  });

  it("points a finished event to its next year, and keeps it for the sitemap", async () => {
    const page = async () => (await request(app).get("/api/public/event-stays/kili-run-2027")).body;
    expect(await page()).toMatchObject({ next: null });
    const past = new Date(`${addDays(todayEat(), -10)}T00:00:00Z`);
    Object.assign(h.event, { name: "Kili run 2027", startsOn: past, endsOn: past });
    h.db.salesEvent.findMany.mockResolvedValue([h.event, { id: 9, slug: "city-cup", name: "City cup" }, { id: 8, slug: "kili-run-2028", name: "Kili Run 2028", startsOn: new Date(`${raceDay}T00:00:00Z`), endsOn: new Date(`${raceDay}T00:00:00Z`), expected: null }]);
    expect(await page()).toMatchObject({ event: { ended: true }, staysNear: null, next: { slug: "kili-run-2028", startsOn: raceDay } });
    h.db.salesEvent.findMany.mockClear();
    expect((await request(app).get("/api/public/event-stays?past=1")).status).toBe(200);
    expect(h.db.salesEvent.findMany.mock.calls[0][0].where).toMatchObject({ status: "LIVE", endsOn: { lt: new Date(`${todayEat()}T00:00:00Z`) } });
  });
  it("refuses nights far from the event, backwards or not real", () => {
    expect(eventStayDates(h.event, h.places[0], addDays(raceDay, -1), addDays(raceDay, 1))?.nights).toBe(2);
    expect(eventStayDates(h.event, h.places[0], addDays(raceDay, -9), raceDay)).toBeNull();
    expect(eventStayDates(h.event, h.places[0], raceDay, raceDay)).toBeNull();
    expect(eventStayDates(h.event, h.places[0], "2027-02-30", "2027-03-02")).toBeNull();
  });

  it("lists stays in range, nearest first, with what the guest pays for all nights", async () => {
    const res = await request(app).get("/api/public/event-stays/kili-run-2027/stays");
    expect(res.status).toBe(200);
    expect(res.body.stays.map((s: any) => s.title)).toEqual(["Stay 2", "Stay 1"]);
    expect(res.body.stays[1]).toMatchObject({ total: 220_000, currency: "TZS", km: 2.2, approximate: false });
    expect(JSON.stringify(res.body)).not.toMatch(/"id"|propertyId|latitude/);
  });

  it("measures a private home from its shifted point, never the true one", async () => {
    const [home] = (await staysNearPlace(h.db, h.places[0])).filter((r) => r.property.id === 2);
    const shifted = approximateCoordinates(2, h.near[1].latitude, h.near[1].longitude);
    expect(home.approximate).toBe(true);
    expect(home.km).toBe(Math.round(kmBetween(START, shifted) * 10) / 10);
  });

  it("works out the drive to the venue between our own two points, a home from its shifted one", async () => {
    h.db.property.findFirst = vi.fn(async ({ where }: any) => h.near.find((p) => p.nrmsBookingKey === where.nrmsBookingKey) ?? null);
    const drive = (n: number, extra = "") => request(app).get(`/api/public/event-stays/kili-run-2027/stays/stay-${h.near[n].nrmsBookingKey}/drive${extra}`);
    expect((await drive(0)).status).toBe(503);
    drives.mockResolvedValue({ routes: [{ distance: 3140, duration: 415, geometry: { coordinates: [[37.3404, -3.3149], [37.34, -3.3249001], [37.3404, -3.3349]] } }] });
    expect((await drive(0, "?from=1,1&to=2,2")).body).toEqual({ km: 3.1, minutes: 7, line: [[37.3404, -3.3149], [37.34, -3.3249], [37.3404, -3.3349]] });
    expect(drives.mock.lastCall![0]).toMatchObject({ from: { lng: h.near[0].longitude, lat: h.near[0].latitude }, to: { lng: START.longitude, lat: START.latitude } });
    const asked = drives.mock.calls.length;
    await drive(0);
    expect(drives.mock.calls).toHaveLength(asked);
    await drive(1);
    const shifted = approximateCoordinates(2, h.near[1].latitude, h.near[1].longitude);
    expect(drives.mock.lastCall![0].from).toEqual({ lng: shifted.longitude, lat: shifted.latitude });
    expect((await request(app).get("/api/public/event-stays/kili-run-2027/stays")).body.stays[0].at).toEqual([shifted.longitude, shifted.latitude]);
    // Too far to be on the page.
    expect((await drive(2)).status).toBe(404);
  });

  it("puts NoLSAF's first choice on top and leaves hidden and blocked stays out", async () => {
    h.choices = [{ propertyId: 1, choice: "FEATURED" }];
    expect((await staysNearPlace(h.db, h.places[0])).map((r) => r.property.id)).toEqual([1, 2]);
    h.choices = [{ propertyId: 1, choice: "HIDDEN" }];
    expect((await staysNearPlace(h.db, h.places[0])).map((r) => r.property.id)).toEqual([2]);
    h.choices = []; h.blocked = [2];
    expect((await staysNearPlace(h.db, h.places[0])).map((r) => r.property.id)).toEqual([1]);
  });

  it("shows one stay in short: each free room with its own price, never the owner's side", async () => {
    const rooms = [
      { code: "Suite 1 King", roomType: "Suite", beds: { king: 1 }, pricePerNight: 200_000, maxGuestsPerUnit: 3, includedGuests: 2, extraGuestFee: 10_000, bathPrivate: "yes", amenities: ["TV"], bathItems: ["Shower", 4], roomImages: ["blob:x", "https://img.example/suite.jpg"] },
      { code: "Single 1 Twin", roomType: "Single", beds: { twin: 1 }, pricePerNight: 80_000 },
      { code: "Full 1 Queen", roomType: "Full", beds: { queen: 1 }, pricePerNight: 50_000 },
    ];
    h.near[0] = stay(1, "HOTEL", 0.02, { roomsSpec: rooms, services: { wifi: true, commissionPercent: 20, discountRules: [1] }, photos: ["https://img.example/a.jpg"], photoAreas: { "https://img.example/a.jpg": "OUTSIDE" } });
    h.db.property.findFirst = vi.fn(async ({ where }: any) => h.near.find((p) => p.nrmsBookingKey === where.nrmsBookingKey) ?? null);
    h.db.propertyReview.aggregate = vi.fn(async () => ({ _avg: { rating: 4.56 }, _count: { _all: 12 } }));
    h.db.propertyReview.findFirst = vi.fn(async () => ({ rating: 5, comment: " Clean and close. " }));
    const byRoomType = { "Suite 1 King": { availableRooms: 2 }, "Single 1 Twin": { availableRooms: 5 }, "Full 1 Queen": { availableRooms: 0 } };
    h.freeStays.mockResolvedValue(new Map([[1, { byRoomType }]]) as any);
    const res = await request(app).get(`/api/public/event-stays/kili-run-2027/stays/stay-1-${h.near[0].nrmsBookingKey}`);
    expect(res.status).toBe(200);
    expect(res.body.rooms.map((r: any) => [r.code, r.total, r.left])).toEqual([["Single 1 Twin", 192_000, 5], ["Suite 1 King", 480_000, 2]]);
    expect(res.body.rooms[1]).toMatchObject({ index: 0, guests: 3, priceFor: 2, extraGuest: 12_000, bath: true, has: ["TV", "Shower"], beds: [{ kind: "king", count: 1 }], photos: ["https://img.example/suite.jpg"] });
    expect(res.body).toMatchObject({ photos: [{ url: "https://img.example/a.jpg", area: "OUTSIDE" }], services: { wifi: true }, rating: { average: 4.6, count: 12 }, said: { rating: 5, comment: "Clean and close." } });
    expect(JSON.stringify(res.body)).not.toMatch(/commission|discountRules|"id"|latitude/);
    // A private home never names the places around it: together they would give its address away.
    const nearbyFacilities = [{ name: "Market", distanceKm: 0.2 }];
    h.near[0].services.nearbyFacilities = nearbyFacilities;
    Object.assign(h.near[1], { services: { nearbyFacilities, pool: true }, roomsSpec: [] });
    const shortOf = (n: number) => request(app).get(`/api/public/event-stays/kili-run-2027/stays/stay-${h.near[n].nrmsBookingKey}`);
    expect((await shortOf(0)).body.services.nearbyFacilities).toHaveLength(1);
    expect((await shortOf(1)).body.services).toEqual({ pool: true });
    // The list and the short view never disagree on the lowest price.
    expect((await request(app).get("/api/public/event-stays/kili-run-2027/stays")).body.stays.find((s: any) => s.title === "Stay 1").total).toBe(192_000);
    // A stay outside the event's circle is not served through its page.
    expect((await request(app).get(`/api/public/event-stays/kili-run-2027/stays/stay-3-${h.near[2].nrmsBookingKey}`)).status).toBe(404);
  });

  it("names the partner who shared it, and works without one", async () => {
    const shared = await request(app).get(`/api/public/event-stays/kili-run-2027?by=${CODE}`);
    expect(shared.body.partner).toEqual({ name: "Asha" });
    expect((await request(app).get("/api/public/event-stays/kili-run-2027?by=nobody")).body.partner).toBeNull();
  });

  it("stays private until it is live", async () => {
    h.event.status = "PROPOSED";
    expect((await request(app).get("/api/public/event-stays/kili-run-2027")).status).toBe(404);
  });
});

describe("before the database update", () => {
  it("answers calmly everywhere", async () => {
    delete h.db.salesEvent; delete h.db.salesEventOpen; delete h.db.salesEventBooking;
    h.user = { id: 1, role: "ADMIN" };
    expect((await request(app).get("/api/public/event-stays/kili-run-2027")).status).toBe(404);
    expect((await request(app).get("/api/admin/sales/events")).body.migrationNeeded).toBe(true);
    expect(await eventSharerRate(h.db, 1, 3)).toBe(0);
    h.db.salesEventBooking = { findUnique: vi.fn(async () => { throw Object.assign(new Error("no table"), { code: "P2021" }); }) };
    expect(await eventSharerRate(h.db, 1, 3)).toBe(0);
  });

  it("does not turn a passing database fault into a refusal", async () => {
    h.db.salesEventBooking.findUnique = vi.fn(async () => { throw new Error("lost connection"); });
    await expect(eventSharerRate(h.db, 1, 3)).rejects.toThrow("lost connection");
  });
});

describe("credit for the sharing partner", () => {
  it("counts an open once, never a bot or the partner", async () => {
    const res = await open({ code: CODE, source: "whatsapp" });
    expect(res.status).toBe(201);
    expect(h.db.salesPortfolioVisit.create.mock.calls[0][0].data.openCount).toBe(0);
    expect(h.db.salesEventOpen.create).toHaveBeenCalledTimes(1);
    h.visit = { id: 9, token: TOKEN, partnerId: 3, firstOpenedAt: new Date() };
    expect((await open({ code: CODE, token: TOKEN })).body).toEqual({ token: TOKEN, counted: false });
    expect((await open({ code: CODE }, "WhatsApp/2.0")).body.token).toBeNull();
    h.user = { id: 50 };
    expect((await open({ code: CODE })).body).toEqual({ token: null, self: true });
    expect(h.db.salesEventOpen.create).toHaveBeenCalledTimes(1);
  });

  it("counts a guest nobody sent for NoLSAF itself, from the page to the booking", async () => {
    const first = await open({ source: "search" });
    expect(first.status).toBe(201);
    expect(first.body.token).toBeUndefined();
    expect(first.body.own).toMatch(/^[a-f0-9]{32}$/);
    expect(h.opens.at(-1)).toMatchObject({ eventId: 7, partnerId: 0 });
    h.visit = { id: 9, token: TOKEN, partnerId: 0, firstOpenedAt: new Date() };
    h.opens = [{ eventId: 7, visitId: 9, partnerId: 0, propertyId: null }];
    expect((await open({ own: TOKEN })).body).toEqual({ own: TOKEN, counted: false });
    const seen = await request(app).post("/api/public/event-stays/stay-open").set("User-Agent", BROWSER).send({ own: TOKEN, stay: `stay-1-${"k".repeat(24)}` });
    expect(seen.body.counted).toBe(true);
    expect(h.opens.at(-1)).toMatchObject({ eventId: 7, placeId: 70, partnerId: 0, propertyId: 1 });
    // Its token is worth nothing as a partner's.
    h.db.salesPortfolioPropertyOpen.findFirst.mockResolvedValue({ id: 1 });
    expect(await recordPortfolioBooking(h.db, TOKEN, 500)).toBe(false);
    expect(h.db.salesEventBooking.create).not.toHaveBeenCalled();
    expect(await recordOwnEventBooking(h.db, TOKEN, 500)).toBe(true);
    expect(h.db.salesEventBooking.create.mock.calls[0][0].data).toMatchObject({ bookingId: 500, eventId: 7, placeId: 70, partnerId: 0 });
    // Neither NoLSAF nor any partner earns from it.
    h.db.salesEventBooking.findUnique.mockResolvedValue({ partnerId: 0, sharerRatePercent: 4 });
    expect(await eventSharerRate(h.db, 500, 3)).toBe(0);
  });

  it("keeps NoLSAF's own guests out of the partners' figures and list", async () => {
    h.user = { id: 1, role: "ADMIN" };
    h.db.salesEvent.findMany.mockResolvedValue([{ ...h.event }]);
    h.db.salesEventOpen.groupBy.mockImplementation(async ({ where, by }: any) => (where.propertyId === null && by.includes("partnerId") ? [{ eventId: 7, partnerId: 0, _count: { id: 40 } }, { eventId: 7, partnerId: 3, _count: { id: 24 } }] : []));
    const { body } = await request(app).get("/api/admin/sales/events");
    expect(body.events[0]).toMatchObject({ figures: { opened: 24 }, own: { opened: 40 }, partners: 1 });
  });

  it("never takes a guest or a booking away from a partner", async () => {
    h.visit = { id: 9, token: TOKEN, partnerId: 3, firstOpenedAt: new Date() };
    h.opens = [{ eventId: 7, visitId: 9, partnerId: 3, propertyId: null }];
    h.db.salesEventOpen.findFirst.mockResolvedValue({ id: 1 });
    expect((await open({ token: TOKEN })).body).toEqual({ token: null });
    expect(h.db.salesEventOpen.create).not.toHaveBeenCalled();
    expect(await recordOwnEventBooking(h.db, TOKEN, 500)).toBe(false);
    h.visit.partnerId = 0;
    h.db.salesEventBooking.findUnique.mockResolvedValue({ partnerId: 3 });
    expect(await recordOwnEventBooking(h.db, TOKEN, 500)).toBe(false);
  });

  it("does not count NoLSAF's own people or crawlers as guests", async () => {
    expect((await open({}, "WhatsApp/2.0")).body).toEqual({ token: null });
    h.user = { id: 1, role: "ADMIN" };
    expect((await open({})).body).toEqual({ token: null, self: true });
    expect(h.db.salesEventOpen.create).not.toHaveBeenCalled();
  });

  it("gives no credit to a partner who does not sell stays", async () => {
    h.lines = ["TOURS"];
    expect((await open({ code: CODE })).body.token).toBeUndefined();
    expect(h.opens.at(-1)).toMatchObject({ partnerId: 0 });
  });

  it("follows a stay from the page to the booking, with the share fixed at that moment", async () => {
    h.visit = { id: 9, token: TOKEN, partnerId: 3, firstOpenedAt: new Date(), lastOpenedAt: new Date() };
    h.event.sharerRatePercent = 4;
    h.opens = [{ eventId: 7, visitId: 9, partnerId: 3, propertyId: null }];
    const seen = await request(app).post("/api/public/sales-portfolios/property-open").set("User-Agent", BROWSER).send({ token: TOKEN, slug: `stay-1-${"k".repeat(24)}` });
    expect(seen.body.counted).toBe(true);
    expect(h.opens.at(-1)).toMatchObject({ eventId: 7, placeId: 70, propertyId: 1 });
    h.db.salesPortfolioPropertyOpen.findFirst.mockResolvedValue({ id: 1 });
    expect(await recordPortfolioBooking(h.db, TOKEN, 500)).toBe(true);
    expect(h.db.salesPortfolioBooking.create).toHaveBeenCalledTimes(1);
    expect(h.db.salesEventBooking.create).toHaveBeenCalledWith({ data: { bookingId: 500, eventId: 7, placeId: 70, visitId: 9, partnerId: 3, propertyId: 1, sharerRatePercent: 4 } });
  });

  it("ignores a stay that is not on the page", async () => {
    h.visit = { id: 9, token: TOKEN, partnerId: 3, firstOpenedAt: new Date(), lastOpenedAt: new Date() };
    h.opens = [{ eventId: 7, visitId: 9, partnerId: 3, propertyId: null }];
    h.db.property.findFirst.mockImplementation(async ({ where }: any) => (where.OR || where.salesAttributions ? null : { id: 3 }));
    const seen = await request(app).post("/api/public/sales-portfolios/property-open").set("User-Agent", BROWSER).send({ token: TOKEN, slug: `stay-3-${"k".repeat(24)}` });
    expect(seen.body.counted).toBe(false);
    expect(await recordPortfolioBooking(h.db, TOKEN, 501)).toBe(false);
  });

  it("caps the share and gives it only to the partner who shared", async () => {
    h.db.salesEventBooking.findUnique.mockResolvedValue({ partnerId: 3, sharerRatePercent: 80 });
    expect(await eventSharerRate(h.db, 1, 3)).toBe(15);
    expect(await eventSharerRate(h.db, 1, 4)).toBe(0);
  });

  it("does not show a signing partner's commission as the sharer's money", async () => {
    h.db.salesEventBooking.findMany.mockResolvedValue([{ bookingId: 500, eventId: 7, partnerId: 3 }]);
    h.db.booking.findMany.mockResolvedValue([{ id: 500, status: "CONFIRMED" }]);
    h.db.salesCommission.findMany.mockResolvedValue([
      { sourceBookingId: 500, salesPartnerId: 3, currency: "TZS", commissionAmount: 900 }, { sourceBookingId: 500, salesPartnerId: 44, currency: "TZS", commissionAmount: 9_000 },
    ]);
    expect((await eventFigures(h.db, [7])).get("7:3")).toMatchObject({ booked: 1, earned: [{ currency: "TZS", amount: 900 }] });
  });
});

for (const name of ["CLOUD_NAME", "API_KEY", "API_SECRET"]) process.env[`CLOUDINARY_${name}`] ??= "test";
const suggestion = {
  name: "NBC run", kind: "RACE", region: "Dodoma", venue: "Jamhuri Stadium", latitude: -6.17, longitude: 35.74, startsOn: raceDay, officialUrl: "https://example.org", organiser: "Run Dodoma", organiserContact: "0712 345 678",
  proofKind: "NEWS", proofUrl: "https://news.example.org/run", tie: "ANNOUNCED", crowd: "TO_2000", guestsFrom: "REGIONS", nights: 2, ownStays: "BRING", sharePlan: "Running clubs", declared: true,
};
const suggest = (body: any = {}) => request(app).post("/api/sales/events/suggest").field("application", JSON.stringify({ ...suggestion, ...body }));

describe("suggesting and approving", () => {

  it("keeps a partner's suggestion off the site until NoLSAF decides", async () => {
    h.user = { id: 50, role: "CUSTOMER" };
    expect((await suggest()).status).toBe(201);
    expect(h.db.salesEvent.create.mock.calls[0][0].data).toMatchObject({ status: "PROPOSED", proposedByPartnerId: 3 });
    expect(h.notifyAdmins).toHaveBeenCalledWith("sales_event_suggested", expect.objectContaining({ eventName: "NBC run", eventId: 8, href: expect.stringMatching(/^\/admin\/sales\/events\/pages\?event=\w+$/) }));
    expect(h.notifyUser).toHaveBeenCalledWith(50, "sales_event_received", expect.objectContaining({ actionPath: "/sales/events" }));
  });

  it("refuses past events, unsafe websites and a fourth waiting suggestion", async () => {
    h.user = { id: 50, role: "CUSTOMER" };
    const send = suggest;
    expect((await send({ startsOn: addDays(todayEat(), -3) })).status).toBe(400);
    expect((await send({ officialUrl: "javascript:alert(1)" })).status).toBe(400);
    h.db.salesEvent.count.mockResolvedValue(3);
    expect((await send({})).status).toBe(409);
  });

  it("keeps the organiser, the pin and the proof, and shows them to an admin only", async () => {
    h.user = { id: 50, role: "CUSTOMER" };
    const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(40)]);
    expect((await suggest({ proofKind: "POSTER", proofUrl: "" }).attach("proof", photo, "poster.jpg")).status).toBe(201);
    expect(h.db.salesEventPlace.create.mock.calls[0][0].data).toMatchObject({ venue: "Jamhuri Stadium", latitude: -6.17 });
    const kept = h.db.salesEventApplication.create.mock.calls[0][0].data;
    expect(kept).toMatchObject({ eventId: 8, organiser: "Run Dodoma", proofFileId: "sales-event-proofs/3/poster", proofUrl: null });
    expect(JSON.stringify((await request(app).get("/api/sales/events")).body)).not.toContain("0712");
    h.user = { id: 1, role: "ADMIN" }; h.application = { ...kept, guestsFrom: "SAME_CITY" };
    const { body } = await request(app).get(`/api/admin/sales/events/${KEY}`);
    expect(body.application).toMatchObject({ organiserContact: "0712 345 678", hasPhoto: true, doubts: [expect.stringContaining("same city")] });
    expect(body.application).not.toHaveProperty("proofFileId");
    expect((await request(app).get(`/api/admin/sales/events/${KEY}/proof`)).headers.location).toBe("https://files.test/sales-event-proofs/3/poster");
  });

  it("asks again when an answer is missing, copied from the partner, or looks like a hotel's", async () => {
    h.user = { id: 50, role: "CUSTOMER" };
    const why = async (body: any) => (await suggest(body)).body.error;
    expect(await why({ organiser: "" })).toBe("Name the organiser.");
    expect(await why({ latitude: null })).toContain("on the map");
    expect(await why({ latitude: 51 })).toContain("not in Tanzania");
    expect(await why({ declared: false })).toContain("true");
    expect(await why({ proofKind: "LETTER" })).toContain("photo");
    expect(await why({ venue: "Makamo Hotel" })).toContain("Explain");
    expect((await suggest({ venue: "Makamo Hotel", note: "The race starts at its gate" })).status).toBe(201);
    expect((await suggest({ proofKind: "LETTER" }).attach("proof", Buffer.from("%PDF-1.7 not a photo at all"), "letter.jpg")).body.error).toContain("JPG");
    h.db.salesPartnerProfile.findUnique.mockResolvedValue({ user: { phone: "+255712345678" } });
    expect(await why({})).toContain("not yours");
  });

  it("gives a partner their own answers to correct, without the contact, and drops a declined event sent again", async () => {
    h.user = { id: 50, role: "CUSTOMER" };
    h.application = { eventId: 7, kind: "RACE", organiser: "Run Dodoma", organiserContact: "0712 345 678", proofKind: "POSTER", proofFileId: "sales-event-proofs/3/x", nights: 2 };
    h.event.status = "DECLINED"; h.event.decisionReason = "The date is wrong";
    const [row] = (await request(app).get("/api/sales/events")).body.suggested;
    expect(row).toMatchObject({ status: "DECLINED", reason: "The date is wrong", answers: { organiser: "Run Dodoma", venue: "Stadium", latitude: START.latitude } });
    expect(JSON.stringify(row)).not.toMatch(/0712|proofs/);
    h.db.salesEvent.findMany.mockImplementation(async () => [{ ...h.event, status: "PROPOSED" }, h.event]);
    expect((await request(app).get("/api/sales/events")).body.suggested.map((one: any) => one.status)).toEqual(["WAITING"]);
  });

  it("removes the photo when the application cannot be saved", async () => {
    h.user = { id: 50, role: "CUSTOMER" };
    h.db.salesEventApplication.create.mockRejectedValue(Object.assign(new Error("no table"), { code: "P2021" }));
    expect((await suggest({ proofKind: "POSTER" }).attach("proof", Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(40)]), "a.jpg")).status).toBe(503);
    expect(h.dropped).toHaveBeenCalled();
  });

  it("goes live only when complete, and tells the partner", async () => {
    h.user = { id: 1, role: "ADMIN" };
    h.event.status = "PROPOSED"; h.event.story = null;
    const live = () => request(app).post(`/api/admin/sales/events/${KEY}/status`).send({ to: "LIVE" });
    expect((await live()).body.error).toContain("story");
    h.event.story = "A run around the mountain town.";
    expect((await live()).status).toBe(200);
    expect(h.notifyUser).toHaveBeenCalledWith(50, "sales_event_live", expect.anything());
  });

  it("needs a reason to take a page off, and an admin to do any of it", async () => {
    h.user = { id: 1, role: "ADMIN" };
    expect((await request(app).post(`/api/admin/sales/events/${KEY}/status`).send({ to: "OFF" })).status).toBe(400);
    expect((await request(app).put(`/api/admin/sales/events/${KEY}/share`).send({ percent: 40, reason: "Too much" })).status).toBe(400);
    h.user = { id: 50, role: "CUSTOMER" };
    expect((await request(app).get("/api/admin/sales/events")).status).toBe(403);
  });

  const page = (extra: any = {}) => ({ name: "Kili run renamed", startsOn: raceDay, endsOn: raceDay, story: h.event.story, places: [{ slug: "kilimanjaro", country: "TZ", region: "Moshi", venue: "Stadium", ...START }], ...extra });
  const save = (body: any) => request(app).put(`/api/admin/sales/events/${KEY}`).send(body);

  it("keeps the address of a page, and of its cities, once shared", async () => {
    h.user = { id: 1, role: "ADMIN" };
    h.event.liveAt = new Date();
    expect((await save(page())).status).toBe(200);
    expect(h.db.salesEvent.update.mock.calls[0][0].data.slug).toBe("kili-run-2027");
    expect(h.db.salesEventPlace.update.mock.calls[0][0]).toMatchObject({ where: { id: 70 }, data: { region: "Moshi" } });
    expect(h.db.salesEventPlace.create).not.toHaveBeenCalled();
  });

  it("removes a city with its choices when it is left out", async () => {
    h.user = { id: 1, role: "ADMIN" };
    h.event.status = "DRAFT";
    expect((await save(page({ places: [{ country: "TZ", region: "Arusha" }] }))).status).toBe(200);
    expect(h.db.salesEventStay.deleteMany).toHaveBeenCalledWith({ where: { placeId: { in: [70] } } });
    expect(h.db.salesEventPlace.create.mock.calls[0][0].data).toMatchObject({ slug: "arusha", eventId: 7 });
  });

  it("catches a point in the wrong country and a key day outside the event", async () => {
    h.user = { id: 1, role: "ADMIN" };
    expect((await save(page({ places: [{ country: "TZ", region: "Moshi", latitude: 37.3404, longitude: -3.3349 }] }))).body.error).toContain("not in Tanzania");
    expect((await save(page({ places: [{ country: "TZ", region: "Moshi", days: [{ on: addDays(raceDay, 4), label: "Final" }] }] }))).body.error).toContain("outside the event dates");
  });
});

describe("events across the region", () => {
  const nairobi = { id: 71, eventId: 7, slug: "nairobi", country: "KE", region: "Nairobi", venue: "Kasarani", latitude: -1.2288, longitude: 36.8925, radiusKm: 15, days: null, sortOrder: 0 };
  const asDay = (day: string) => new Date(`${day}T00:00:00Z`);

  it("opens on a city NoLSAF books in, and sells nothing in the others", async () => {
    h.places = [nairobi, ...h.places];
    const res = await request(app).get("/api/public/event-stays/kili-run-2027?city=nairobi");
    expect(res.body.city).toBe("kilimanjaro");
    expect(res.body.event.places.map((p: any) => [p.countryName, p.open])).toEqual([["Kenya", false], ["Tanzania", true]]);
    expect(await staysNearPlace(h.db, nairobi)).toEqual([]);
  });

  it("starts selling in a country the day NoLSAF opens it", async () => {
    process.env.NOLSAF_STAY_COUNTRIES = "TZ, ke";
    try {
      h.near = [stay(5, "HOTEL", 0, { latitude: -1.23, longitude: 36.89 })];
      expect((await staysNearPlace(h.db, nairobi)).map((r) => r.property.id)).toEqual([5]);
    } finally { delete process.env.NOLSAF_STAY_COUNTRIES; }
  });

  it("does not publish an event with nowhere to book", async () => {
    h.user = { id: 1, role: "ADMIN" };
    h.event.status = "DRAFT"; h.places = [nairobi];
    const res = await request(app).post(`/api/admin/sales/events/${KEY}/status`).send({ to: "LIVE" });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("Tanzania");
  });

  it("books a month-long tournament around the next match in the city, not the whole month", () => {
    const month = { startsOn: asDay(raceDay), endsOn: asDay(addDays(raceDay, 28)) };
    const match = addDays(raceDay, 9);
    expect(defaultStayDates(month, { days: [{ on: match, label: "Group match" }] })).toEqual({ checkIn: addDays(match, -1), checkOut: addDays(match, 1) });
    expect(defaultStayDates(month)).toEqual({ checkIn: addDays(raceDay, -1), checkOut: addDays(raceDay, 1) });
  });

  it("opens rooms a year before, and offers no nights until then or without dates", async () => {
    const far = { startsOn: asDay(addDays(todayEat(), 900)), endsOn: asDay(addDays(todayEat(), 908)) };
    expect(roomsOpenOn(far)).toBe(addDays(todayEat(), 535));
    expect(eventStayDates(far, null, null, null)).toBeNull();
    Object.assign(h.event, { startsOn: null, endsOn: null, expected: "Early 2030s" });
    const res = await request(app).get("/api/public/event-stays/kili-run-2027");
    expect(res.body).toMatchObject({ dates: null, event: { startsOn: null, expected: "Early 2030s", ended: false } });
    expect((await request(app).get("/api/public/event-stays/kili-run-2027/stays")).status).toBe(400);
  });

  it("takes a suggestion from any country, dated or only expected, never from an unknown one", async () => {
    h.user = { id: 50, role: "CUSTOMER" };
    const send = (body: any) => suggest({ name: "African Grand Prix", region: "Bugesera", country: "RW", startsOn: "", venue: "", latitude: null, longitude: null, ...body });
    expect((await send({ expected: "Early 2030s" })).status).toBe(201);
    expect(h.db.salesEvent.create.mock.calls[0][0].data).toMatchObject({ slug: "african-grand-prix", startsOn: null, expected: "Early 2030s" });
    expect((await send({})).status).toBe(400);
    expect((await send({ expected: "2030", country: "ZZ" })).status).toBe(400);
  });

  it("shows an admin the stays around a pin before anything is saved, homes at their shifted point", async () => {
    h.user = { id: 1, role: "ADMIN" };
    const near = (query: any) => request(app).get("/api/admin/sales/events/near").query({ country: "TZ", lat: START.latitude, lng: START.longitude, km: 15, ...query });
    const { body } = await near({});
    expect(body.stays.map((s: any) => s.title)).toEqual(["Stay 2", "Stay 1"]);
    expect(body.stays[0].at).toEqual(approximateCoordinates(2, h.near[1].latitude, h.near[1].longitude));
    expect(h.db.salesEventStay.findMany).not.toHaveBeenCalled();
    expect((await near({ lat: 51, lng: 0 })).status).toBe(400);
    h.user = { id: 50, role: "CUSTOMER" };
    expect((await near({})).status).toBe(403);
  });

  it("lets an event go live only when a car can come within 100 metres of its point", async () => {
    h.user = { id: 1, role: "ADMIN" };
    Object.assign(h.event, { status: "DRAFT" });
    const endsAt = (north: number) => drives.mockResolvedValue({ routes: [{ distance: 900, duration: 90, geometry: { coordinates: [[37.34, -3.32], [START.longitude, START.latitude + north]] } }] });
    const live = () => request(app).post(`/api/admin/sales/events/${KEY}/status`).send({ to: "LIVE" });
    const road = () => request(app).get("/api/admin/sales/events/road").query({ country: "TZ", lat: START.latitude, lng: START.longitude });
    endsAt(0.003);
    expect((await road()).body).toMatchObject({ road: { metres: 334, at: [START.longitude, -3.3319] }, within: 100 });
    const refused = await live();
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatch(/334 m from the nearest road/);
    endsAt(0.0005);
    expect((await live()).status).toBe(200);
    // A road service that is down never stops the work.
    drives.mockResolvedValue(null);
    expect((await road()).body.road).toBeNull();
    expect((await live()).status).toBe(200);
    // A page already live keeps its point within the same rule, but only a moved pin is checked again.
    h.event.status = "LIVE";
    endsAt(0.003);
    const edit = (latitude: number) => request(app).put(`/api/admin/sales/events/${KEY}`).send({ name: "Kili run", startsOn: raceDay, endsOn: raceDay, story: "A run around the mountain town.", places: [{ slug: "kilimanjaro", country: "TZ", region: "Kilimanjaro", venue: "Stadium", latitude, longitude: START.longitude, radiusKm: 15, days: [] }] });
    expect((await edit(START.latitude)).status).toBe(200);
    expect((await edit(START.latitude - 0.001)).status).toBe(409);
    h.user = { id: 50, role: "CUSTOMER" };
    expect((await road()).status).toBe(403);
    drives.mockResolvedValue(null);
  });

  it("counts stays per city, and leaves out countries NoLSAF is not open in", async () => {
    h.user = { id: 1, role: "ADMIN" };
    h.places = [nairobi, ...h.places];
    h.db.auditLog = { findMany: vi.fn(async () => []) };
    expect((await request(app).get("/api/admin/sales/events/coverage")).body.coverage).toEqual({ [KEY]: { kilimanjaro: 2 } });
  });

  it("names places and countries safely", () => {
    expect(placeSlug("Nairobi", "Kasarani", new Set(["nairobi"]))).toBe("nairobi-kasarani");
    expect(countryNameOf("RW")).toBe("Rwanda");
    expect(pointInCountry("KE", -1.2288, 36.8925)).toBe(true);
    expect(pointInCountry("KE", 36.8925, -1.2288)).toBe(false);
  });
});

describe("an event whose programme has not opened its tickets", () => {
  const db = (name: string, rows: any[], more = {}) => { h.db[name] = { findMany: vi.fn(async () => rows), findFirst: vi.fn(async () => rows[0] ?? null), findUnique: vi.fn(async () => rows[0] ?? null), ...more }; };
  const programme = (status: string) => {
    process.env.PROGRAMMES_OPEN = "1"; h.event.kind = "PROGRAMME";
    db("eventProgramme", [{ id: 9, publicKey: KEY, eventId: 7, title: "TEMBEA", status, sellingAt: null, calledOffAt: null, entriesTaken: 0, settings: { ...STARTING_SETTINGS, entryFee: 35_000, entries: 50, organiser: { kind: "PARTNER", name: "Sample Runners", contact: null } } }]);
    db("eventProgrammeSponsor", [{ id: 1, programmeId: 9, name: "Sample Bank", role: "BANK", provider: "CRDB", signedOn: new Date() }]);
    // The farther of the two stays has joined.
    db("eventProgrammeProperty", [{ id: 3, programmeId: 9, propertyId: 1, percent: 5, rooms: 6 }]);
    db("eventOrder", [{ bookingId: 70 }]); db("booking", [{ propertyId: 1, roomsQty: 2 }]);
    h.freeStays.mockImplementation(async (rows: any[]) => new Map(rows.map((r) => [r.id, { byRoomType: {}, summary: { totalAvailableRooms: 9 } }])));
  };
  const get = async (path = "") => (await request(app).get(`/api/public/event-stays${path}`)).body;
  it("says so on its page, and in the list, and lists only the places that joined", async () => {
    programme("JOINING");
    expect((await get("/kili-run-2027")).programme).toMatchObject({ stage: "COMING", fee: 0, places: 1, organiser: "Sample Runners", sponsors: ["Sample Bank"] });
    expect((await get()).items[0].programme).toEqual({ key: KEY, stage: "COMING", fee: null, organiser: "Sample Runners", sponsors: ["Sample Bank"], places: 1, backers: [{ name: "Sample Bank", provider: "CRDB" }] });
    const { stays } = await get("/kili-run-2027/stays");
    expect(stays.map((s: any) => [s.title, s.joined])).toEqual([["Stay 1", true]]);
    // Six kept, two sold. The percent and the free count stay with us.
    expect(stays[0]).toMatchObject({ rank: "HOST", rooms: { left: 4, of: 6 } }); expect(stays[0]).not.toHaveProperty("free"); expect(JSON.stringify(stays)).not.toContain("percent");
    expect((await get("/kili-run-2027")).staysNear).toBeNull(); expect((await get()).items[0].stays).toBeNull();
    // The hotel that did not join cannot be opened from this page either.
    h.db.property.findFirst = vi.fn(async ({ where }: any) => h.near.find((p) => p.nrmsBookingKey === where.nrmsBookingKey) ?? null);
    const open = (n: number) => request(app).get(`/api/public/event-stays/kili-run-2027/stays/stay-${h.near[n].nrmsBookingKey}/drive`);
    drives.mockClear(); expect((await open(1)).status).toBe(404); expect(drives).not.toHaveBeenCalled(); expect((await open(0)).status).not.toBe(404);
    // Full or none joined yet: nobody else fills the page.
    db("eventProgrammeProperty", []); expect((await get("/kili-run-2027/stays")).stays).toEqual([]);
  });
  it("stays an ordinary event while sponsors are only being talked to", async () => {
    programme("INVITING"); h.event.kind = "ORDINARY";
    expect((await get("/kili-run-2027")).programme).toBeNull();
    expect((await get("/kili-run-2027/stays")).stays.every((s: any) => !("joined" in s) && !("free" in s))).toBe(true);
  });
  it("stays a programme once it was one: called off, it leaves the list and shows no place at all", async () => {
    programme("CLOSED"); h.db.eventProgramme.findUnique.mockResolvedValue({ ...(await h.db.eventProgramme.findFirst()), calledOffAt: new Date() });
    h.db.eventProgramme.findMany.mockResolvedValue([await h.db.eventProgramme.findUnique()]); db("eventProgrammeProperty", []);
    const page = await get("/kili-run-2027");
    expect(page.programme).toMatchObject({ stage: "OFF", calledOff: true, sponsors: [] }); expect(page.dates).toBeNull(); expect(page.staysNear).toBeNull();
    expect((await get()).items).toEqual([]);
  });
  it("cannot be a second page of an event that is a programme already", async () => {
    h.event = { ...h.event, status: "DRAFT", story: "A run with a story long enough." }; const twin = { ...h.event, id: 8, status: "LIVE", kind: "PROGRAMME" };
    h.db.salesEvent.findMany.mockResolvedValueOnce([twin]);
    h.user = { id: 1, role: "ADMIN" };
    const put = () => request(app).post(`/api/admin/sales/events/${KEY}/status`).send({ to: "LIVE" });
    const answer = await put(); expect(answer.status).toBe(409); expect(answer.body.error).toMatch(/already a programme/);
  });
});
