import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: {} as any, t: {} as Record<string, any[]>, grant: true, recognize: vi.fn(async () => ({})), reverse: vi.fn(async () => ({})) }));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../lib/notifications.js", () => ({ notifyOwner: vi.fn(), notifyAdmins: vi.fn(), notifyUser: vi.fn() }));
vi.mock("../middleware/auth.js", () => { const pass = (req: any, _res: any, next: any) => { req.user ??= { id: 1, role: "ADMIN" }; next(); }; return { requireAuth: pass, maybeAuth: pass, blockImpersonated: pass, requireRole: () => pass }; });
vi.mock("../middleware/financeGrant.js", () => ({ requireAdminFinanceGrant: (_req: any, res: any, next: any) => (h.grant ? next() : res.status(403).json({ require2fa: true })) }));
vi.mock("../lib/audit.js", () => ({ audit: vi.fn(), auditOrThrow: vi.fn() }));
vi.mock("../lib/salesContractStorage.js", () => ({ hasSalesContractObjectStorage: () => true, storeProgrammeContract: async () => "s3://b/private/programme-contracts/x.pdf", programmeContractUrl: async () => "https://files/x" }));
vi.mock("../lib/revenueLedger.js", async (original) => ({ ...(await original<any>()), recognizeRevenue: h.recognize, reverseRevenue: h.reverse }));

import { backersOf, givingFor, rankOf, sponsorReceipts } from "../lib/eventDeals.js";
import { STARTING_SETTINGS, rivalOf, settingsSchema } from "../lib/eventProgramme.js";
import { addDays, todayEat } from "../lib/salesEvents.js";
import { adminProgrammeDealsRouter } from "../routes/eventProgrammeDeals.js";

const app = express();
app.use(express.json()); app.use("/api/admin/sales", adminProgrammeDealsRouter);
const KEY = "d".repeat(20), ROOT = "/api/admin/sales", BASE = `${ROOT}/programmes/${KEY}`, today = todayEat(), on = (n: number) => addDays(today, n), day = (n: number) => new Date(`${on(n)}T00:00:00Z`);

const value = (v: any) => (v instanceof Date ? v.getTime() : v);
const fits = (row: any, where: any = {}): boolean => Object.entries(where).every(([key, want]: [string, any]) => want && typeof want === "object" && !(want instanceof Date)
  ? Object.entries(want).every(([op, x]: [string, any]) => x === undefined || (op === "in" ? x.includes(row[key]) : op === "not" ? (row[key] ?? null) !== value(x) : row[key] == null ? false : op === "gte" ? value(row[key]) >= value(x) : value(row[key]) <= value(x)))
  : want === undefined || (value(row[key]) ?? null) === value(want));
const table = (name: string) => ({
  findMany: async (q: any = {}) => { const by = [q.orderBy ?? []].flat()[0], [k, dir] = by ? Object.entries<any>(by)[0] : ["id", "asc"]; return h.t[name].filter((r) => fits(r, q.where)).map((r) => ({ ...r })).sort((a, b) => (value(a[k]) - value(b[k])) * (dir === "desc" ? -1 : 1)); },
  findFirst: async (q: any = {}) => h.t[name].find((r) => fits(r, q.where)) ?? null, findUnique: async (q: any) => h.t[name].find((r) => fits(r, q.where)) ?? null, count: async (q: any = {}) => h.t[name].filter((r) => fits(r, q.where)).length,
  create: async ({ data }: any) => { if (data.referenceKey && h.t[name].some((r) => r.referenceKey === data.referenceKey)) throw Object.assign(new Error("dup"), { code: "P2002", meta: { target: "referenceKey" } }); const row = { id: Math.max(0, ...h.t[name].map((r) => r.id)) + 1, voidedAt: null, receivedOn: null, signedOn: null, endedAt: null, reversedAt: null, ...data }; h.t[name].push(row); return row; },
  createMany: async ({ data }: any) => { for (const d of data) await h.db[name].create({ data: d }); },
  update: async ({ where, data }: any) => { if (data.referenceKey && h.t[name].some((r) => r.referenceKey === data.referenceKey)) throw Object.assign(new Error("dup"), { code: "P2002", meta: { target: "referenceKey" } }); return Object.assign(h.t[name].find((r) => fits(r, where))!, data); },
  updateMany: async ({ where, data }: any) => { const hit = h.t[name].filter((r) => fits(r, where)); hit.forEach((r) => Object.assign(r, data)); return { count: hit.length }; }, deleteMany: async ({ where }: any) => { h.t[name] = h.t[name].filter((r) => !fits(r, where)); },
});
const settings = (more = {}) => ({ ...STARTING_SETTINGS, organiser: { kind: "PARTNER", name: "Runners", contact: null }, entryFee: 30_000, entries: 500, ...more });
beforeEach(() => {
  vi.clearAllMocks(); h.grant = true;
  h.t = {
    eventProgramme: [{ id: 9, publicKey: KEY, eventId: 7, title: "TEMBEA USHINDE", status: "SELLING", sellingAt: day(-3), createdAt: day(-9), calledOffAt: null, settings: settings() }], salesEvent: [{ id: 7, publicKey: "e".repeat(20), name: "Dodoma run", status: "LIVE", startsOn: day(30), endsOn: day(31) }],
    eventProgrammeSponsor: [{ id: 5, programmeId: 9, name: "CRDB Bank", role: "BANK", provider: "CRDB", signedOn: day(-20), contractFile: "s3://x" }], eventProgrammeDeal: [], eventDealStep: [], eventCommunityGift: [], platformExpense: [],
    // One stay: the guest paid 220,000, the owner's own price is 200,000 and 10,000 of it is given.
    eventOrder: [{ id: 1, programmeId: 9, propertyId: 1, bookingId: 1, state: "PAID", entries: 1, eventNights: 2, contribution: 10_000, ownerNet: 190_000, stayNet: 200_000 }], booking: [{ id: 1, status: "CONFIRMED", totalAmount: 220_000, transportFare: 0, userId: 3, guestPhone: null, property: { owner: { id: 11, phone: null } } }],
    eventEntry: [{ id: 1, programmeId: 9, orderId: 1, state: "VALID", fee: 30_000 }], eventProgrammeProperty: [], eventEntryScan: [], salesEventOpen: [{ id: 1, eventId: 7, visitId: 1, partnerId: 0, propertyId: null }, { id: 2, eventId: 7, visitId: 1, partnerId: 4, propertyId: null }, { id: 3, eventId: 7, visitId: 2, partnerId: 0, propertyId: null }],
  };
  for (const name of Object.keys(h.t)) h.db[name] = table(name);
  // A refused change leaves nothing behind, as in the real database.
  h.db.$transaction = async (work: any) => { const before = Object.fromEntries(Object.entries(h.t).map(([k, rows]) => [k, rows.map((r) => ({ ...r }))])); try { return await work(h.db); } catch (error) { h.t = before; throw error; } }; h.db.$queryRaw = async () => [];
});
const step = (amount: number, due = 5, label = "At signing") => ({ label, amount, dueOn: on(due) });
const deal = (more = {}) => ({ name: "Azania Water", cash: 20_000_000, goods: 0, steps: [step(10_000_000), step(10_000_000, -2, "Tickets open")], ...more });
const add = (more = {}) => request(app).post(`${BASE}/deals`).send(deal(more));
const list = async () => (await request(app).get(`${BASE}/deals`)).body;
const file = (r: any) => r.attach("file", Buffer.from("%PDF-1.7 x"), { filename: "a.pdf", contentType: "application/pdf" });
const sign = (ref: string) => request(app).post(`${BASE}/deals/${ref}/contract`).send({ number: "AZ-14", signedOn: today });
const paid = (ref: string, reference = "CRDB 7781") => request(app).post(`${BASE}/steps/${ref}/received`).send({ receivedOn: today, reference });
const give = (more = {}) => { const r = request(app).post(`${BASE}/community/gifts`); for (const [k, v] of Object.entries({ source: "SHARE", organisation: "Dodoma Hospital", purpose: "Wheelchairs", amount: 500_000, givenOn: today, reference: "GV-1001", ...more })) r.field(k, v as any); return file(r); };

describe("ranks and rivals", () => {
  it("ranks by the money, and asks each rank for less than the one above", () => {
    const { ranks } = STARTING_SETTINGS;
    expect([50_000_000, 49_999_999, 10_000_000, 5_000_000, 0].map((cash) => rankOf(cash, ranks))).toEqual(["PLATINUM", "GOLD", "SILVER", "BRONZE", "SUPPORTER"]);
    expect(settingsSchema.safeParse(settings({ ranks: { ...ranks, GOLD: 60_000_000 } })).success).toBe(false);
  });
  it("sees who stands against the bank or the wallet, but not the partner's own sister", () => {
    const partners = [{ name: "CRDB Bank", role: "BANK", provider: "CRDB" }];
    expect([rivalOf("NMB Bank Plc", partners), rivalOf("Benki ya Posta", partners), rivalOf("CRDB Insurance", partners), rivalOf("Airtel Money", partners), rivalOf("Azania Water", partners)]).toEqual(["CRDB Bank", "CRDB Bank", null, null, null]);
  });
});

describe("what a sponsor pays", () => {
  it("needs the finance code, payments that add up, and a yes for a rival", async () => {
    h.grant = false; expect((await add()).status).toBe(403); h.grant = true;
    expect((await add({ steps: [step(5_000_000)] })).body.error).toMatch(/add up/); expect((await add({ goods: 100 })).status).toBe(400); expect((await add({ logo: "https://evil.example/x.png" })).status).toBe(400);
    expect((await add({ name: "NMB Bank" })).body.code).toBe("RIVAL"); expect((await add({ name: "NMB Bank", anyway: true })).status).toBe(201);
    expect((await list()).deals[0].rival).toBe("CRDB Bank"); expect((await add({ name: "nmb bank", anyway: true })).status).toBe(409);
    expect((await add({ name: "CRDB Bank" })).body.error).toMatch(/partner/);
  });
  it("counts money only when it arrived, once for each bank reference", async () => {
    const { ref } = (await add()).body; let page = await list();
    expect(page.money).toMatchObject({ promised: 0, talking: 20_000_000, received: 0, late: 0 });
    expect((await paid(page.deals[0].steps[0].ref)).body.error).toMatch(/contract/);
    expect((await request(app).post(`${BASE}/deals/${ref}/contract`).send({ signedOn: today })).body.error).toMatch(/contract number/);
    expect((await sign(ref)).status).toBe(200); page = await list(); expect(page.deals[0]).toMatchObject({ contract: "AZ-14", hasFile: false });
    // The step that was due two days ago is late now that it is signed.
    expect(page.money).toMatchObject({ promised: 20_000_000, talking: 0, late: 10_000_000 }); expect(page.deals[0].rank).toBe("GOLD");
    const [late, next] = page.deals[0].steps;
    expect((await paid(late.ref)).status).toBe(200); expect((await paid(late.ref)).status).toBe(409); expect((await paid(next.ref, "crdb-7781")).body.error).toMatch(/reference/);
    expect(h.recognize).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ stream: "EVENT_SPONSOR", gross: 10_000_000, commission: 10_000_000, partnerNet: 0 }));
    expect((await list()).money).toMatchObject({ received: 10_000_000, late: 0 }); expect((await sponsorReceipts(h.db)).map((r) => r.amount)).toEqual([10_000_000]);
    // A night-time instant in UTC is already the next day in Tanzania.
    expect(await sponsorReceipts(h.db, { gte: new Date(`${on(0)}T21:00:00Z`) })).toEqual([]);
  });
  it("keeps a wrong record voided, with an open copy in its place", async () => {
    const { ref } = (await add()).body; await sign(ref); const first = (await list()).deals[0].steps[0].ref; await paid(first);
    expect((await request(app).delete(`${BASE}/deals/${ref}/contract`)).status).toBe(409); expect((await request(app).post(`${BASE}/steps/${first}/undo`).send({ reason: "no" })).status).toBe(400);
    expect((await request(app).post(`${BASE}/steps/${first}/undo`).send({ reason: "Wrong sponsor" })).status).toBe(200);
    const page = await list(); expect(page.money.received).toBe(0); expect(page.deals[0].steps).toHaveLength(2); expect(page.deals[0].steps.map((s: any) => s.ref)).not.toContain(first);
    expect(h.reverse).toHaveBeenCalledOnce(); expect((await paid(page.deals[0].steps[0].ref)).status).toBe(200);
    expect((await request(app).delete(`${BASE}/deals/${ref}`)).status).toBe(409);
  });
  it("changes a signed value only with a reason, never under what was paid", async () => {
    const { ref } = (await add()).body; await sign(ref); await paid((await list()).deals[0].steps[0].ref);
    const put = (more: any) => request(app).put(`${BASE}/deals/${ref}`).send(deal(more));
    expect((await put({ cash: 15_000_000, steps: [step(5_000_000)] })).status).toBe(400); expect((await put({ cash: 5_000_000, steps: [], reason: "Smaller now" })).status).toBe(409);
    expect((await put({ cash: 15_000_000, steps: [step(5_000_000)], reason: "Contract changed", name: "Other name" })).status).toBe(200);
    expect((await list()).deals[0]).toMatchObject({ name: "Azania Water", rank: "SILVER", received: 10_000_000, cash: 15_000_000 });
  });
  it("keeps what a sponsor that left has paid, and expects no more", async () => {
    const { ref } = (await add({ goods: 3_000_000, goodsWhat: "Water" })).body; await sign(ref); await paid((await list()).deals[0].steps[0].ref);
    await request(app).post(`${BASE}/deals/${ref}/end`).send({ reason: "Company closed" });
    expect((await list()).money).toMatchObject({ promised: 10_000_000, received: 10_000_000, late: 0, goods: 0 });
  });
  it("puts a partner's value on the partner, and drops one kept for a company that never signed", async () => {
    expect((await add({ role: "WALLET", name: undefined })).status).toBe(409); expect((await add({ role: "BANK", name: undefined })).status).toBe(201);
    expect((await list()).deals[0]).toMatchObject({ name: "CRDB Bank", role: "BANK", rank: "GOLD", signedOn: on(-20) });
    Object.assign(h.t.eventProgrammeSponsor[0], { name: "NBC Bank", provider: "NBC", signedOn: null }); expect((await list()).deals).toEqual([]);
    expect((await add({ role: "BANK", cash: 5_000_000, steps: [step(5_000_000)] })).status).toBe(201); expect(h.t.eventProgrammeDeal).toHaveLength(1);
  });
});

describe("what guests see", () => {
  it("shows signed sponsors only, highest first, and never an amount", async () => {
    const { ref } = (await add({ cash: 60_000_000, steps: [step(60_000_000)] })).body; await add({ name: "Quiet Foods" });
    expect((await backersOf(h.db, h.t.eventProgramme[0])).map((b) => b.name)).toEqual(["CRDB Bank"]);
    await sign(ref); const seen = await backersOf(h.db, h.t.eventProgramme[0]);
    expect(seen.map((b) => [b.name, b.rank])).toEqual([["Azania Water", "PLATINUM"], ["CRDB Bank", null]]); expect(JSON.stringify(seen)).not.toMatch(/60000000|cash/);
  });
  it("tells the percent only once tickets are open", async () => {
    expect(await givingFor(h.db, 7)).toEqual({ percent: 10, given: [] }); h.t.eventProgramme[0].sellingAt = null; expect(await givingFor(h.db, 7)).toBeNull();
  });
});

describe("the community's share", () => {
  const community = async () => (await request(app).get(`${BASE}/community`)).body;
  it("is a part of NoLSAF's own income, and of nothing else", async () => {
    // Commission 20,000 only: the entry money and the contribution belong to the partner and the event.
    expect(await community()).toMatchObject({ income: { sponsors: 0, commission: 20_000, owners: 0, entries: 0, total: 20_000 }, share: { due: 2_000 }, cause: null });
    h.t.eventProgramme[0].settings = settings({ organiser: { kind: "NOLSAF", name: null, contact: null }, contributionTo: "NOLSAF" });
    expect((await community()).income).toMatchObject({ owners: 10_000, entries: 30_000, total: 60_000 });
    h.t.eventProgramme[0].settings = settings({ contributionTo: "CAUSE" }); expect(await community()).toMatchObject({ income: { total: 20_000 }, cause: { due: 10_000, left: 10_000 } });
  });
  it("gives no more than is due, as a cost of NoLSAF, and takes a mistake back whole", async () => {
    const { ref } = (await add()).body; await sign(ref); await paid((await list()).deals[0].steps[0].ref);
    expect((await community()).share.due).toBe(1_002_000); expect((await give({ amount: 2_000_000 })).body.error).toMatch(/1,002,000/);
    expect((await give()).status).toBe(201); expect((await give({ reference: "gv 1001" })).status).toBe(409);
    expect(h.t.platformExpense[0]).toMatchObject({ category: "COMMUNITY", amount: 500_000, vendor: "Dodoma Hospital" }); expect((await givingFor(h.db, 7))!.given[0]).toEqual({ organisation: "Dodoma Hospital", purpose: "Wheelchairs", amount: 500_000, givenOn: today });
    const [gift] = (await community()).gifts; expect((await request(app).post(`${BASE}/community/gifts/${gift.ref}/undo`).send({ reason: "Sent back" })).status).toBe(200);
    expect(await community()).toMatchObject({ share: { given: 0 }, gifts: [] }); expect(h.t.platformExpense.reduce((all, e) => all + e.amount, 0)).toBe(0);
  });
  it("does not write what owners gave to a cause as NoLSAF's cost", async () => {
    h.t.eventProgramme[0].settings = settings({ contributionTo: "CAUSE" }); expect((await give({ source: "CAUSE", amount: 10_000 })).status).toBe(201); expect(h.t.platformExpense).toEqual([]);
  });
});

describe("reports", () => {
  it("gives each rank the report it was promised", async () => {
    const { ref } = (await add()).body; await sign(ref); const report = async (r: string) => (await request(app).get(`${BASE}/deals/${r}/report`)).body;
    // The same person through two links is one visit.
    expect(await report(ref)).toMatchObject({ level: "FULL", visits: 2, entries: 1, stays: 1, entryMoney: 30_000, sealTicket: null, through: null });
    const small = (await add({ name: "Small Shop", cash: 0, steps: [] })).body.ref; expect(await report(small)).toMatchObject({ level: "NONE", rank: "SUPPORTER", entryMoney: null });
    const bank = (await add({ role: "BANK", cash: 1_000_000, steps: [step(1_000_000)] })).body.ref; expect(await report(bank)).toMatchObject({ level: "SHORT", through: { sponsor: "CRDB Bank", owners: 0 } });
  });
  it("adds all programmes, with late payments by name", async () => {
    const { ref } = (await add()).body; await sign(ref); const all = (await request(app).get(`${ROOT}/programme-reports`)).body;
    expect(all).toMatchObject({ money: { promised: 20_000_000, received: 0, late: 10_000_000 }, late: [{ sponsor: "Azania Water", amount: 10_000_000 }], programmes: [{ title: "TEMBEA USHINDE", sponsors: 1 }] });
    expect(all.ranks.find((r: any) => r.rank === "GOLD")).toMatchObject({ sponsors: 1, promised: 20_000_000 });
  });
  it("stays quiet where the tables are not there yet", async () => {
    h.db.eventProgrammeDeal.findMany = async () => { throw Object.assign(new Error("x"), { code: "P2021" }); };
    expect((await backersOf(h.db, h.t.eventProgramme[0])).map((b) => b.name)).toEqual(["CRDB Bank"]);
  });
});
