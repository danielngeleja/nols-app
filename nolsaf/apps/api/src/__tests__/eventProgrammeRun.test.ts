import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: {} as any, t: {} as Record<string, any[]>, grant: true, free: 6, notifyOwner: vi.fn(async () => undefined), notifyAdmins: vi.fn(async () => undefined) }));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../lib/notifications.js", () => ({ notifyOwner: h.notifyOwner, notifyAdmins: h.notifyAdmins, notifyUser: vi.fn() }));
vi.mock("../middleware/auth.js", () => { const pass = (req: any, _res: any, next: any) => { req.user ??= { id: 1, role: "ADMIN" }; next(); }; return { requireAuth: pass, maybeAuth: pass, blockImpersonated: pass, requireRole: () => pass }; });
vi.mock("../middleware/financeGrant.js", () => ({ requireAdminFinanceGrant: (_req: any, res: any, next: any) => (h.grant ? next() : res.status(403).json({ require2fa: true })) }));
vi.mock("../lib/audit.js", () => ({ audit: vi.fn(), auditOrThrow: vi.fn() }));
vi.mock("../lib/salesEventNeeds.js", async (original) => ({ ...(await original<any>()), roomsLeft: async (homes: any[]) => new Map(homes.map((p) => [p.id, { free: h.free, all: 6 }])) }));

import { ticketCode } from "../lib/eventGates.js";
import { STARTING_SETTINGS } from "../lib/eventProgramme.js";
import { watchProgrammes } from "../lib/eventProgrammeWatch.js";
import { addDays, todayEat } from "../lib/salesEvents.js";
import { adminProgrammeRunRouter, publicEventDeskRouter } from "../routes/eventProgrammeRun.js";
import { routesOf } from "../services/payouts/route.js";

const app = express();
app.use(express.json()); app.use("/api/admin/sales", adminProgrammeRunRouter); app.use("/api/public/event-desk", publicEventDeskRouter);
const KEY = "d".repeat(20), BASE = `/api/admin/sales/programmes/${KEY}`, HOUR = 3_600_000, NOW = new Date();
const day = (n: number) => new Date(`${addDays(todayEat(), n)}T00:00:00Z`), ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR), later = (hours: number) => new Date(NOW.getTime() + hours * HOUR);

const value = (v: any) => (v instanceof Date ? v.getTime() : v);
const fits = (row: any, where: any = {}): boolean => Object.entries(where).every(([key, want]: [string, any]) => {
  if (key === "OR") return want.some((w: any) => fits(row, w));
  if (want && typeof want === "object" && !(want instanceof Date)) {
    if (key === "booking") return fits(row.booking, want);
    const has = value(row[key]);
    return Object.entries(want).every(([op, x]: [string, any]) => op === "in" ? x.includes(row[key]) : op === "not" ? (has ?? null) !== value(x) : op === "startsWith" ? String(has).startsWith(x) : has == null ? false : op === "gte" ? has >= value(x) : op === "gt" ? has > value(x) : op === "lt" ? has < value(x) : op === "lte" ? has <= value(x) : true);
  }
  return want === undefined || (value(row[key]) ?? null) === value(want);
});
const put = (row: any, data: any) => { for (const [k, v] of Object.entries<any>(data)) if (v !== undefined) row[k] = v && typeof v === "object" && "increment" in v ? (row[k] ?? 0) + v.increment : v; return row; };
const START: Record<string, any> = { eventProgrammeWatch: { failingSince: null, outages: 0, retryAt: null, told: null, routeEndedAt: null, routeEndReason: null, roomsShort: 0, roomsShortAt: null }, eventGate: { closedAt: null, lastSeenAt: null, clashes: 0 } };
const table = (name: string) => ({
  findMany: async (q: any = {}) => h.t[name].filter((r) => fits(r, q.where)).map((r) => ({ ...r })), findFirst: async (q: any = {}) => h.t[name].find((r) => fits(r, q.where)) ?? null, findUnique: async (q: any) => { const r = h.t[name].find((x) => fits(x, q.where)); return r ? { ...r } : null; },
  count: async (q: any = {}) => h.t[name].filter((r) => fits(r, q.where)).length, groupBy: async () => [...new Set(h.t[name].map((r) => r.gateId))].map((gateId) => ({ gateId, _count: { _all: h.t[name].filter((r) => r.gateId === gateId).length } })),
  create: async ({ data }: any) => {
    if (name === "eventEntryScan" && h.t[name].some((r) => r.entryId === data.entryId)) throw Object.assign(new Error("dup"), { code: "P2002" });
    const row = { id: h.t[name].length + 1, createdAt: new Date(0), ...START[name], ...data }; h.t[name].push(row); return row;
  },
  update: async ({ where, data }: any) => put(h.t[name].find((r) => fits(r, where)), data), updateMany: async ({ where, data }: any) => { const hit = h.t[name].filter((r) => fits(r, where)); hit.forEach((r) => put(r, data)); return { count: hit.length }; },
});

const CODES = ["ABCDEFGHJKMN", "BBCDEFGHJKMN", "CBCDEFGHJKMN"];
const join = (id: number, ownerId: number, more = {}) => ({ id, programmeId: 9, propertyId: id, ownerId, state: "JOINED", percent: 5, rooms: 4, provider: "CRDB", payoutAccountId: 200 + id, firstNight: day(1), lastNight: day(3), routeStartsOn: day(-60), routeEndsOn: day(270), joinedAt: ago(1440), ...more });
beforeEach(() => {
  vi.clearAllMocks(); h.grant = true; h.free = 6;
  h.t = {
    eventProgramme: [{ id: 9, publicKey: KEY, eventId: 7, title: "TEMBEA USHINDE", status: "SELLING", calledOffAt: null, settings: { ...STARTING_SETTINGS, entryFee: 30_000, entries: 500, refundDays: 14, nameDays: 5, organiser: { kind: "PARTNER", name: "Runners", contact: null } } }],
    eventProgrammeSponsor: [{ id: 5, programmeId: 9, name: "CRDB Bank", role: "BANK", provider: "CRDB", signedOn: day(-90), contractEndsOn: day(600) }],
    eventProgrammeProperty: [join(1, 11)], eventProgrammeWatch: [], eventGate: [], eventEntryScan: [], eventOrder: [],
    eventEntry: CODES.map((code, i) => ({ id: i + 1, code, programmeId: 9, orderId: 1, state: i === 2 ? "OWED" : "VALID", name: ["Asha Mrisho", "Juma Said", "Neema John"][i], phone: "255711222333", shirt: "M", fee: 30_000 })),
    salesEvent: [{ id: 7, publicKey: "e".repeat(20), name: "Dodoma run", status: "LIVE", startsOn: day(2), endsOn: day(3) }],
    property: [1, 2, 3, 4].map((id) => ({ id, ownerId: 10 + id, status: "APPROVED", title: `Stay ${id}` })), user: [11, 12, 13].map((id) => ({ id, fullName: `Owner ${id}`, phone: `25570000${id}00` })),
    payoutAccount: [1, 2, 3].flatMap((id) => [{ id: 200 + id, userId: 10 + id, provider: "CRDB Bank", accountNumber: `0100${id}456`, isVerified: true, isActive: false, destinationChangedAt: ago(1440), createdAt: ago(1440) }, { id: 300 + id, userId: 10 + id, provider: "vodacom", accountNumber: `0754${id}777`, isVerified: true, isActive: true, destinationChangedAt: ago(9_000), createdAt: ago(9_000) }]),
    disbursement: [], booking: [], invoice: [], payoutWithdrawalAllocation: [], systemSetting: [], adminAudit: [],
  };
  for (const name of Object.keys(h.t)) h.db[name] = table(name);
  h.db.$transaction = async (work: any) => work(h.db);
});
const told = (fn: any) => fn.mock.calls.map((c: any[]) => (typeof c[0] === "string" ? c[0] : c[1]));
const desk = async (name = "Main tent") => (await request(app).post(`${BASE}/desks`).send({ name })).body.link.split("#")[1] as string;
const scan = async (key: string, code: string) => (await request(app).post("/api/public/event-desk/scan").set("X-Desk-Key", key).send({ code })).body;

describe("looking after payout routes", () => {
  it("reminds 30 and 7 days before, once each, then ends the route on its day", async () => {
    h.t.eventProgrammeProperty[0].routeEndsOn = day(20); await watchProgrammes(NOW); await watchProgrammes(NOW);
    expect(told(h.notifyOwner)).toEqual(["event_route_ending"]);
    h.t.eventProgrammeProperty[0].routeEndsOn = day(6); await watchProgrammes(NOW); await watchProgrammes(NOW);
    expect(told(h.notifyOwner)).toEqual(["event_route_ending", "event_route_ending"]);
    Object.assign(h.t.eventProgrammeProperty[0], { routeEndsOn: day(-1), lastNight: day(-280) }); await watchProgrammes(NOW); await watchProgrammes(NOW);
    expect(told(h.notifyOwner).at(-1)).toBe("event_route_ended"); expect(h.notifyOwner).toHaveBeenCalledTimes(3);
    expect(h.t.eventProgrammeProperty[0].state).toBe("ENDED"); expect(h.t.eventProgrammeWatch[0]).toMatchObject({ routeEndReason: "OVER" });
  });

  it("keeps the place in the event when only the sponsor's contract ends, and takes a sold one out", async () => {
    h.t.eventProgrammeSponsor[0].contractEndsOn = day(-1); await watchProgrammes(NOW);
    expect(h.t.eventProgrammeProperty[0].state).toBe("JOINED"); expect((await routesOf({ ownerId: 11 }, NOW)).size).toBe(0); expect(told(h.notifyAdmins)).toEqual(["event_route_ended"]);
    // A contract written longer later does not bring a finished route back by itself.
    h.t.eventProgrammeSponsor[0].contractEndsOn = day(600); expect((await routesOf({ ownerId: 11 }, NOW)).size).toBe(0);
    h.t.eventProgrammeWatch = []; h.t.property[0].ownerId = 99; await watchProgrammes(NOW); expect(h.t.eventProgrammeProperty[0].state).toBe("ENDED");
  });

  const failed = (account: number, hours: number) => ({ payoutAccountId: account, status: "FAILED", paidAt: null, failedAt: ago(hours), pgReferenceId: `f${account}${hours}` });
  it("moves to the owner's own account after 24 hours of failures, tries again after a week, and gives up the third time", async () => {
    h.t.disbursement = [failed(201, 20)]; await watchProgrammes(NOW);
    expect((await routesOf({ ownerId: 11 }, NOW)).get(1)!.fallback).toBe(false); expect(h.notifyOwner).not.toHaveBeenCalled();
    await watchProgrammes(later(5)); await watchProgrammes(later(6));
    expect((await routesOf({ ownerId: 11 }, later(5))).get(1)!.fallback).toBe(true); expect([told(h.notifyOwner), told(h.notifyAdmins)]).toEqual([["event_route_fallback"], ["event_route_down"]]);
    await watchProgrammes(later(24 * 8)); expect((await routesOf({ ownerId: 11 }, later(24 * 8))).get(1)!.fallback).toBe(false);
    for (const week of [9, 18]) { h.t.disbursement.push({ ...failed(201, 0), failedAt: later(24 * week) }); await watchProgrammes(later(24 * (week + 1.5))); if (week === 9) await watchProgrammes(later(24 * 17)); }
    expect(h.t.eventProgrammeWatch[0]).toMatchObject({ outages: 3, routeEndReason: "FAILING" }); expect((await routesOf({ ownerId: 11 }, later(24 * 20))).size).toBe(0);
  });

  it("goes back to the sponsor's account as soon as a payout arrives, and ignores failures on our own side", async () => {
    h.t.disbursement = [failed(201, 30)]; await watchProgrammes(NOW); expect((await routesOf({ ownerId: 11 }, NOW)).get(1)!.fallback).toBe(true);
    h.t.disbursement.push({ payoutAccountId: 201, status: "PAID", paidAt: ago(1), failedAt: null, pgReferenceId: "p" }); await watchProgrammes(NOW);
    expect((await routesOf({ ownerId: 11 }, NOW)).get(1)!.fallback).toBe(false); expect(h.t.eventProgrammeWatch[0]).toMatchObject({ failingSince: null, outages: 0, told: null });
    h.t.disbursement = [{ ...failed(201, 30), pgReferenceId: null }]; await watchProgrammes(NOW); expect(h.t.eventProgrammeWatch[0].failingSince).toBeNull();
  });

  it("treats three owners failing at once as the bank itself, for every place it pays", async () => {
    h.t.property.push({ id: 5, ownerId: 15, status: "APPROVED", title: "Stay 5" }); h.t.payoutAccount.push({ ...h.t.payoutAccount[0], id: 205, userId: 15 });
    h.t.eventProgrammeProperty.push(join(2, 12), join(3, 13), join(5, 15)); h.t.disbursement = [failed(201, 30), failed(202, 28)]; await watchProgrammes(NOW);
    expect((await routesOf({ ownerId: 15 }, NOW)).get(5)!.fallback).toBe(false);
    h.t.disbursement.push(failed(203, 26)); await watchProgrammes(NOW); expect((await routesOf({ ownerId: 15 }, NOW)).get(5)!.fallback).toBe(true);
  });

  it("notices rooms that are no longer kept, tells both sides once, and forgets it when they open again", async () => {
    h.free = 1; h.t.eventOrder = [{ programmeId: 9, bookingId: 1, propertyId: 1, state: "PAID" }]; h.t.booking = [{ id: 1, propertyId: 1, status: "CONFIRMED", roomsQty: 1 }];
    await watchProgrammes(NOW); await watchProgrammes(NOW);
    expect(h.t.eventProgrammeWatch[0].roomsShort).toBe(2); expect([told(h.notifyOwner), told(h.notifyAdmins)]).toEqual([["event_rooms_short"], ["event_rooms_short"]]);
    h.free = 3; await watchProgrammes(NOW); expect(h.t.eventProgrammeWatch[0].roomsShort).toBe(0);
  });
});

describe("scanning tickets", () => {
  it("reads a QR or a typed code, and nothing else", () => {
    expect(ticketCode(`NOLSAF-ENTRY:${CODES[0]}`)).toBe(CODES[0]); expect(ticketCode("abcd efgh-jkmn")).toBe(CODES[0]);
    for (const bad of ["", null, "ABC", "https://x.y/z", "0BCDEFGHJKMN"]) expect(ticketCode(bad)).toBeNull();
  });

  it("lets a ticket in once, on any desk, and says where it was used", async () => {
    const one = await desk(), two = await desk("Gate B");
    expect(await scan(one, `NOLSAF-ENTRY:${CODES[0]}`)).toEqual({ result: "IN", name: "Asha", shirt: "M" });
    expect(await scan(two, CODES[0])).toMatchObject({ result: "USED", name: "Asha", desk: "Main tent" }); expect(await scan(one, CODES[0])).toMatchObject({ result: "USED" });
    expect(await scan(one, CODES[2])).toEqual({ result: "OFF" }); expect(await scan(one, "ZZZZZZZZZZZZ")).toEqual({ result: "UNKNOWN" });
    const { body } = await request(app).get(`${BASE}/day`);
    expect(body).toMatchObject({ sold: 2, used: 1, usedToday: 1, toCome: 1, collecting: true }); expect(body.desks.map((d: any) => [d.name, d.used, d.open])).toEqual([["Main tent", 1, true], ["Gate B", 0, true]]);
    expect(JSON.stringify(body)).not.toMatch(/keyHash|"id"/);
  });

  it("two desks at the same second: only one wins", async () => {
    const [one, two] = [await desk(), await desk("Gate B")], both = await Promise.all([scan(one, CODES[0]), scan(two, CODES[0])]);
    expect(both.map((r) => r.result).sort()).toEqual(["IN", "USED"]); expect(h.t.eventEntryScan).toHaveLength(1);
  });

  it("only looks before number collection starts", async () => {
    h.t.salesEvent[0].startsOn = day(30); h.t.salesEvent[0].endsOn = day(31); const key = await desk();
    expect(await scan(key, CODES[0])).toMatchObject({ result: "GOOD" }); expect(h.t.eventEntryScan).toEqual([]);
  });

  it("gives a phone marks and never names, codes or phones, and takes late scans once", async () => {
    const one = await desk(), two = await desk("Gate B"), list = await request(app).get("/api/public/event-desk").set("X-Desk-Key", one);
    expect([list.body.open.length, list.body.done.length]).toEqual([2, 0]); expect(list.text).not.toMatch(/Asha|2557|ABCDEFGHJKMN/);
    const at = Date.now() - 60_000, sync = (key: string) => request(app).post("/api/public/event-desk/sync").set("X-Desk-Key", key).send({ scans: [{ code: CODES[0], at }] });
    // Sent twice because the first answer was lost: still the same single scan.
    expect([(await sync(one)).body.results[0].result, (await sync(one)).body.results[0].result]).toEqual(["IN", "IN"]);
    expect((await sync(two)).body.results[0].result).toBe("USED"); expect(h.t.eventGate.map((g) => g.clashes)).toEqual([0, 1]);
  });

  it("opens only with a live key, and closes at once", async () => {
    const key = await desk(), look = (k: string) => request(app).get("/api/public/event-desk").set("X-Desk-Key", k);
    expect((await look("x".repeat(43))).status).toBe(404); expect((await look(key)).status).toBe(200); expect(JSON.stringify(h.t.eventGate)).not.toContain(key);
    const ref = (await request(app).get(`${BASE}/day`)).body.desks[0].ref; expect((await request(app).post(`${BASE}/desks/${ref}/close`)).status).toBe(200); expect((await look(key)).status).toBe(404);
    const next = await desk(); h.t.eventProgramme[0].calledOffAt = NOW; expect((await look(next)).status).toBe(404);
    h.grant = false; expect((await request(app).post(`${BASE}/desks`).send({ name: "Another" })).status).toBe(403);
  });
});

describe("what staff and sponsors read", () => {
  const paid = () => {
    h.t.eventProgrammeProperty.push(join(2, 12), join(3, 13));
    h.t.invoice = [1, 2, 3].map((id) => ({ id: 90 + id, ownerId: 10 + id, invoiceNumber: `OINV-${id}`, booking: { propertyId: id } }));
    h.t.payoutWithdrawalAllocation = [1, 2, 3].map((id) => ({ challengeId: 60 + id, invoiceId: 90 + id, grossAmount: 100_000, recoveryDeduction: id === 3 ? 20_000 : 0, cancelledAt: null }));
    h.t.disbursement = [1, 2, 3].map((id) => ({ sourceType: "OWNER_WITHDRAWAL", sourceId: 60 + id, payoutAccountId: 200 + id, amount: 100_000, status: "PAID", paidAt: ago(10), pgReferenceId: `x${id}` }));
  };
  it("lists each place with its account, what it was paid there and what went elsewhere", async () => {
    paid(); h.t.disbursement[1].payoutAccountId = 302; h.t.payoutAccount.find((a) => a.id === 203)!.isVerified = false;
    const { body } = await request(app).get(`${BASE}/route`);
    expect(body.places.map((p: any) => [p.title, p.state, p.paid, p.elsewhere])).toEqual([["Stay 1", "READY", 100_000, 0], ["Stay 2", "READY", 0, 100_000], ["Stay 3", "MISSING", 80_000, 0]]);
    expect(JSON.stringify(body)).not.toMatch(/01001456|"propertyId"|"ownerId"/);
  });

  it("gives the sponsor totals only, without owners' own stays, and hides a total that is one owner's money", async () => {
    paid(); h.t.eventOrder = [1, 2, 3, 4, 5].map((id) => ({ programmeId: 9, bookingId: id, propertyId: Math.min(id, 3), state: "PAID", eventNights: 2, contribution: 8_000 }));
    h.t.booking = [1, 2, 3, 4, 5].map((id) => ({ id, status: id === 5 ? "CANCELED" : "CONFIRMED", userId: id === 4 ? 13 : 70 + id, guestPhone: "255711000999", property: { owner: { id: 10 + Math.min(id, 3), phone: `25570000${10 + Math.min(id, 3)}00` } } }));
    const { body } = await request(app).get(`${BASE}/result`);
    expect(body).toMatchObject({ entries: 2, stays: 3, nights: 6, places: 3, owners: 3, contribution: 24_000, over: false, sealTicket: null }); expect(body.paidThrough).toEqual([{ sponsor: "CRDB Bank", provider: "CRDB", owners: 3, amount: 280_000 }]);
    expect(JSON.stringify(body)).not.toMatch(/Owner 1|Stay \d|2557|Asha|0100/);
    h.t.disbursement.pop(); h.t.eventOrder.length = 2; const few = (await request(app).get(`${BASE}/result`)).body; expect([few.paidThrough[0].amount, few.contribution]).toEqual([null, null]);
  });

  it("seals the result only once the event is over", async () => {
    process.env.JWT_SECRET ||= "test-secret-for-report-tickets-only-000"; h.t.salesEvent[0].startsOn = day(-3); h.t.salesEvent[0].endsOn = day(-2);
    expect((await request(app).get(`${BASE}/result`)).body.sealTicket).toMatch(/^ey/);
  });
});
