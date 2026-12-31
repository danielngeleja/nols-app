import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: {} as any, user: null as any, programme: null as any, event: null as any, sponsors: [] as any[], rows: [] as any[], near: [] as any[], signed: [] as any[], impersonating: false,
  notifyOwner: vi.fn(async (..._a: any[]) => undefined), notifyUser: vi.fn(async (..._a: any[]) => undefined), notifyAdmins: vi.fn(async (..._a: any[]) => undefined),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../middleware/auth.js", () => {
  const signedIn = (req: any, res: any, next: any) => { if (!h.user) return res.sendStatus(401); req.user = h.user; next(); };
  return {
    maybeAuth: signedIn, requireAuth: signedIn, blockImpersonated: (_q: any, res: any, next: any) => (h.impersonating ? res.sendStatus(403) : next()),
    requireRole: (role: string) => (req: any, res: any, next: any) => (req.user?.role === role ? next() : res.sendStatus(403)),
  };
});
vi.mock("../middleware/salesWorkspace.js", () => ({ partnerIdFor: () => 3, requireActivePartnerContract: (_q: any, _s: any, n: any) => n(), requireWorkspaceAccess: () => (req: any, res: any, n: any) => (req.user?.sales ? n() : res.sendStatus(403)) }));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_q: any, _s: any, n: any) => n() }));
vi.mock("../middleware/rateLimit.js", () => ({ limitSalesAdminRead: (_q: any, _s: any, n: any) => n(), limitSalesAdminWrite: (_q: any, _s: any, n: any) => n() }));
vi.mock("../lib/notifications.js", () => ({ notifyOwner: h.notifyOwner, notifyUser: h.notifyUser, notifyAdmins: h.notifyAdmins }));
vi.mock("../lib/stayAvailability.js", async (original) => ({
  ...(await original<any>()),
  stayAnswers: async (stays: any[]) => new Map(stays.map((s) => [s.id, { available: true, summary: { totalAvailableRooms: 6 }, byRoomType: { Room: { totalRooms: 6 } } }])),
}));

import express from "express";
import request from "supertest";
import { STARTING_SETTINGS } from "../lib/eventProgramme.js";
import { propertyRef } from "../lib/salesReference.js";
import { adminEventProgrammesRouter, ownerEventProgrammesRouter, salesEventProgrammesRouter } from "../routes/eventProgrammes.js";

const app = express();
app.use(express.json());
app.use("/api/admin/sales", adminEventProgrammesRouter);
app.use("/api/owner/programmes", ownerEventProgrammesRouter);
app.use("/api/sales", salesEventProgrammesRouter);

const KEY = "d".repeat(20), AT = { latitude: -6.17, longitude: 35.74 };
const ADMIN = { id: 1, role: "ADMIN" }, OWNER = { id: 11, role: "OWNER" }, PARTNER = { id: 50, role: "CUSTOMER", sales: true };
const BASE = `/api/admin/sales/programmes/${KEY}`, answer = (id: number, body: any) => request(app).put(`/api/owner/programmes/${KEY}/places/${propertyRef(id)}`).send(body);
const place = (id: number, ownerId: number, km: number) => ({ id, ownerId, title: `Stay ${id}`, type: "HOTEL", status: "APPROVED", latitude: AT.latitude + km / 111.2, longitude: AT.longitude, ward: "Makole", regionName: "Dodoma", basePrice: 80000, currency: "TZS", owner: { name: "Asha" } });
const fits = (p: any, w: any = {}) => (!w.id || (typeof w.id === "number" ? w.id === p.id : w.id.in.includes(p.id))) && (!w.ownerId || w.ownerId === p.ownerId) && (!w.latitude?.gte || (p.latitude >= w.latitude.gte && p.latitude <= w.latitude.lte));

beforeEach(() => {
  vi.clearAllMocks();
  process.env.PROGRAMMES_OPEN = "1";
  h.user = ADMIN; h.impersonating = false;
  h.programme = { id: 9, publicKey: KEY, eventId: 7, title: "TEMBEA USHINDE", status: "INVITING", settings: STARTING_SETTINGS, invitedAt: new Date() };
  h.event = { id: 7, publicKey: "e".repeat(20), slug: "tembea", status: "DRAFT", name: "Dodoma run", startsOn: null, endsOn: null, expected: "July 2027" };
  h.sponsors = [{ name: "CRDB Bank", role: "BANK", provider: "CRDB", signedOn: null }];
  h.rows = []; h.signed = [{ propertyId: 1, salesPartnerId: 3 }];
  h.near = [place(1, 11, 2), place(2, 11, 40), place(3, 12, 4)];
  const row = (k: any) => h.rows.find((r) => r.programmeId === k.programmeId && r.propertyId === k.propertyId);
  Object.assign(h.db, {
    eventProgramme: {
      findUnique: vi.fn(async ({ where }: any) => (where.publicKey === KEY ? h.programme : null)), findMany: vi.fn(async ({ where }: any = {}) => (!where?.status || where.status.in.includes(h.programme.status) ? [h.programme] : [])),
      update: vi.fn(async ({ data }: any) => Object.assign(h.programme, data)), create: vi.fn(async ({ data }: any) => ({ id: 10, ...data })),
      updateMany: vi.fn(async ({ where, data }: any) => { if (h.programme.status !== where.status) return { count: 0 }; Object.assign(h.programme, data); return { count: 1 }; }),
    },
    eventProgrammeSponsor: { findMany: vi.fn(async ({ where }: any) => h.sponsors.filter((s) => !where.signedOn || s.signedOn)), deleteMany: vi.fn(async () => ({})), createMany: vi.fn(async ({ data }: any) => { h.sponsors = data; }) },
    eventProgrammeInterest: {
      findMany: vi.fn(async ({ where }: any) => h.rows.filter((r) => (!where.ownerId || r.ownerId === where.ownerId) && (!where.propertyId || where.propertyId.in.includes(r.propertyId)))),
      findUnique: vi.fn(async ({ where }: any) => row(where.programmeId_propertyId) ?? null), groupBy: vi.fn(async () => []),
      createMany: vi.fn(async ({ data: [one] }: any) => { if (row(one)) return { count: 0 }; h.rows.push(one); return { count: 1 }; }),
      upsert: vi.fn(async ({ where, create, update }: any) => { const now = row(where.programmeId_propertyId); if (now) Object.assign(now, update); else h.rows.push(create); }),
    },
    eventProgrammeProperty: { findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), count: vi.fn(async () => 0) },
    salesEvent: { findMany: vi.fn(async () => [h.event]), findUnique: vi.fn(async () => h.event), findFirst: vi.fn(async () => h.event) },
    salesEventPlace: { findMany: vi.fn(async () => [{ id: 70, eventId: 7, slug: "dodoma", country: "TZ", region: "Dodoma", venue: "Jamhuri", ...AT, radiusKm: 15, sortOrder: 0 }]) }, salesEventStay: { findMany: vi.fn(async () => []) },
    property: { findMany: vi.fn(async ({ where }: any) => h.near.filter((p) => fits(p, where))) }, propertyReview: { groupBy: vi.fn(async () => []) }, salesPickBlock: { findMany: vi.fn(async () => []) },
    propertySalesAttribution: { findMany: vi.fn(async () => h.signed) }, salesPartnerProfile: { findMany: vi.fn(async () => [{ id: 3, userId: 50, user: { name: "Juma" } }]), findUnique: vi.fn(async () => ({ distributionCode: "juma" })) },
    auditLog: { create: vi.fn(async () => ({})) }, $transaction: vi.fn(async (work: any) => work(h.db)),
  });
});

describe("who may use programmes", () => {
  it("refuses everyone but an admin, also during a support session", async () => {
    for (const user of [null, OWNER, PARTNER]) { h.user = user; expect([401, 403]).toContain((await request(app).get(BASE)).status); expect([401, 403]).toContain((await request(app).post(`${BASE}/status`).send({ to: "CLOSED", reason: "testing" })).status); }
    h.user = ADMIN; h.impersonating = true;
    expect((await request(app).get(BASE)).status).toBe(403);
    expect(h.programme.status).toBe("INVITING");
  });

  it("lets support look at an owner's page but never answer for them", async () => {
    h.user = OWNER; h.impersonating = true;
    expect((await request(app).get("/api/owner/programmes")).status).toBe(200);
    expect((await answer(1, { answer: "INTERESTED", rooms: 2, percent: 5 })).status).toBe(403);
    expect(h.rows).toEqual([]);
  });

  it("shows owners and partners nothing while programmes are switched off", async () => {
    process.env.PROGRAMMES_OPEN = "";
    h.user = OWNER; expect((await request(app).get("/api/owner/programmes")).body).toEqual({ programmes: [] });
    expect((await answer(1, { answer: "DECLINED" })).status).toBe(404);
    h.user = PARTNER; expect((await request(app).get("/api/sales/programmes")).body).toEqual({ programmes: [] });
  });

  it("says in the list how far each programme is and what it waits for", async () => {
    const one = async () => (await request(app).get("/api/admin/sales/programmes")).body.programmes[0];
    const waits = (p: any) => p.todo.map((t: any) => t.key);
    const early = await one();
    expect(early).toMatchObject({ key: KEY, event: "e".repeat(20), firstDay: null, partners: [], money: null, entries: { sold: 0 }, over: false });
    expect(waits(early)).toEqual(expect.arrayContaining(["dates", "contract", "joinBy"]));
    // The bank is only being talked to, so nothing here may name it.
    expect(JSON.stringify(early)).not.toContain("CRDB");

    h.programme.status = "JOINING"; Object.assign(h.sponsors[0], { programmeId: 9, signedOn: new Date("2026-12-01") });
    // The same company, signed as main sponsor too, is still one name.
    h.sponsors.unshift({ programmeId: 9, name: "CRDB BANK", role: "TITLE", provider: null, signedOn: new Date("2026-12-01") });
    h.db.eventEntry = { groupBy: vi.fn(async () => [{ programmeId: 9, state: "VALID", _count: { _all: 4 } }, { programmeId: 9, state: "OWED", _count: { _all: 1 } }]) };
    const joining = await one();
    expect(joining.partners).toEqual([{ name: "CRDB BANK", provider: "CRDB", logo: null }]);
    expect(joining.entries.sold).toBe(4);
    expect(waits(joining)).toEqual(expect.arrayContaining(["owed", "price", "permits", "owners", "value"]));
    expect(waits(joining)).not.toContain("signed");
    delete h.db.eventEntry;
  });

  it("answers quietly before the tables exist", async () => {
    h.db.eventProgramme = undefined;
    expect((await request(app).get("/api/admin/sales/programmes")).status).toBe(503);
    h.user = OWNER; expect((await request(app).get("/api/owner/programmes/count")).body).toEqual({ waiting: 0, any: false });
  });
});

describe("owner", () => {
  beforeEach(() => { h.user = OWNER; });

  it("sees only their own places in range, and no unsigned sponsor", async () => {
    const { body } = await request(app).get("/api/owner/programmes");
    expect(body.programmes[0].places.map((p: any) => p.title)).toEqual(["Stay 1"]);
    expect(body.programmes[0].places[0]).toMatchObject({ price: 80000, rooms: 6, asked: 2, answer: null });
    expect(JSON.stringify(body)).not.toMatch(/crdb/i);
    expect((await request(app).get("/api/owner/programmes/count")).body).toEqual({ waiting: 1, any: true });
  });

  it("says yes, changes their mind, and admins hear the first yes only", async () => {
    expect((await answer(1, { answer: "INTERESTED", rooms: 4, percent: 7 })).status).toBe(200);
    expect((await answer(1, { answer: "INTERESTED", rooms: 5, percent: null })).status).toBe(200);
    expect(h.notifyAdmins).toHaveBeenCalledTimes(1);
    expect(h.rows).toEqual([expect.objectContaining({ propertyId: 1, state: "INTERESTED", rooms: 5, percent: null })]);
    await answer(1, { answer: "DECLINED" });
    expect(h.rows[0]).toMatchObject({ state: "DECLINED", rooms: null });
  });

  it("cannot answer for someone else's place, one too far, too few or too many rooms, or an unknown percent", async () => {
    expect((await answer(3, { answer: "DECLINED" })).status).toBe(404);
    expect((await answer(2, { answer: "DECLINED" })).status).toBe(404);
    expect((await answer(1, { answer: "INTERESTED", rooms: 1, percent: 5 })).status).toBe(400);
    expect((await answer(1, { answer: "INTERESTED", rooms: 7, percent: 5 })).status).toBe(400);
    expect((await answer(1, { answer: "INTERESTED", rooms: 2, percent: 6 })).status).toBe(400);
    expect(h.rows).toEqual([]);
  });
});

describe("admin", () => {
  it("invites each place once and tells its owner once", async () => {
    const send = () => request(app).post(`${BASE}/places/dodoma/invite`).send({ stays: [propertyRef(1), propertyRef(2), propertyRef(3)] });
    expect((await send()).body).toEqual({ owners: 2 });
    expect((await send()).status).toBe(409);
    expect(h.notifyOwner).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(h.notifyOwner.mock.calls)).not.toMatch(/crdb/i);
  });

  it("does not open to owners while the title names an unsigned sponsor", async () => {
    Object.assign(h.programme, { status: "PREPARING", invitedAt: null, title: "TEMBEA USHINDE na CRDB" });
    const { status, body } = await request(app).post(`${BASE}/status`).send({ to: "INVITING" });
    expect(status).toBe(409); expect(body.error).toMatch(/CRDB/);
    h.programme.title = "TEMBEA USHINDE";
    expect((await request(app).post(`${BASE}/status`).send({ to: "INVITING", tellPartners: true })).status).toBe(200);
    await vi.waitFor(() => expect(h.notifyUser).toHaveBeenCalledWith(50, "sales_programme_open", expect.objectContaining({ eventName: "TEMBEA USHINDE" })));
  });

  it("refuses a title or sponsor that would show the name to owners now", async () => {
    expect((await request(app).put(BASE).send({ title: "CRDB run", settings: STARTING_SETTINGS })).status).toBe(409);
    expect((await request(app).put(`${BASE}/sponsors`).send({ sponsors: [{ name: "Tembea Ltd", role: "TITLE", provider: null }] })).status).toBe(409);
    expect((await request(app).put(`${BASE}/sponsors`).send({ sponsors: [{ name: "Yas", role: "WALLET", provider: "yas" }] })).status).toBe(200);
  });

  it("lists who answered, with their partner and no row ids", async () => {
    h.rows = [{ programmeId: 9, propertyId: 1, placeId: 70, ownerId: 11, state: "INTERESTED", rooms: 4, percent: 7, answeredAt: new Date() }];
    const { body } = await request(app).get(BASE);
    expect(body.owners).toEqual([expect.objectContaining({ title: "Stay 1", rooms: 4, percent: 7, price: 80000, partner: expect.any(String), state: "INTERESTED" })]);
    expect(body.owners[0]).not.toHaveProperty("propertyId");
  });
});

describe("partner", () => {
  it("is shown a bonus that can go up but never down once owners were asked", async () => {
    const save = (partnerBonus: number | null) => request(app).put(BASE).send({ title: "TEMBEA USHINDE", settings: { ...STARTING_SETTINGS, partnerBonus } });
    expect((await save(20_000)).status).toBe(200); h.programme.settings = { ...STARTING_SETTINGS, partnerBonus: 20_000 };
    expect((await save(10_000)).status).toBe(409); expect((await save(null)).status).toBe(409); expect((await save(30_000)).status).toBe(200);
    h.user = OWNER; expect(JSON.stringify((await request(app).get("/api/owner/programmes")).body)).not.toMatch(/bonus/i);
  });

  it("sees the pitch and what their own places said, never a percent", async () => {
    h.user = PARTNER;
    h.rows = [{ programmeId: 9, propertyId: 1, placeId: 70, ownerId: 11, state: "INTERESTED", rooms: 4, percent: 7 }];
    const { body } = await request(app).get("/api/sales/programmes");
    expect(body.programmes[0].places).toEqual([{ title: "Stay 1", region: "Dodoma", km: 2, state: "INTERESTED", stay: null, bonus: null, earns: false }]);
    expect(body.programmes[0]).toMatchObject({ bonus: null, joining: "NOT_YET", over: false });
    expect(body.programmes[0].link).toMatch(/request-a-visit$/);
    expect(JSON.stringify(body)).not.toMatch(/crdb/i);
    h.user = OWNER; expect((await request(app).get("/api/sales/programmes")).status).toBe(403);
  });
});
