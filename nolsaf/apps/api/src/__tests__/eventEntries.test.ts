import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  pass: (_q: any, _s: any, n: any) => n(), db: {} as any, t: {} as Record<string, any[]>, user: null as any, grant: true, reversed: [] as any[], restated: [] as any[], used: false,
  notifyUser: vi.fn(async (..._a: any[]) => undefined), notifyOwner: vi.fn(async (..._a: any[]) => undefined), notifyAdmins: vi.fn(async (..._a: any[]) => undefined), sendSms: vi.fn(async (..._a: any[]) => ({ success: true })), sendMail: vi.fn(async (..._a: any[]) => ({ success: true })),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../middleware/auth.js", () => {
  const signedIn = (req: any, res: any, next: any) => { if (!h.user) return res.sendStatus(401); req.user = h.user; next(); };
  return { maybeAuth: (req: any, _s: any, next: any) => { req.user = h.user; next(); }, requireAuth: signedIn, blockImpersonated: h.pass, requireRole: (role: string) => (req: any, res: any, next: any) => (req.user?.role === role ? next() : res.sendStatus(403)) };
});
vi.mock("../middleware/salesWorkspace.js", () => ({ partnerIdFor: () => 3, requireActivePartnerContract: h.pass, requireWorkspaceAccess: () => h.pass }));
vi.mock("../middleware/financeGrant.js", () => ({ requireAdminFinanceGrant: (_q: any, res: any, n: any) => (h.grant ? n() : res.status(403).json({ require2fa: true })) }));
vi.mock("../lib/financeGrantStore.js", () => ({ hasFinanceGrant: async () => h.grant }));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => h.pass }));
vi.mock("../middleware/rateLimit.js", () => ({ limitSalesAdminRead: h.pass, limitSalesAdminWrite: h.pass }));
vi.mock("../lib/notifications.js", () => ({ notifyOwner: h.notifyOwner, notifyUser: h.notifyUser, notifyAdmins: h.notifyAdmins }));
vi.mock("../lib/sms.js", () => ({ sendSms: h.sendSms }));
vi.mock("../lib/mailer.js", () => ({ sendMail: h.sendMail, SECURITY_EMAIL_FROM: "x" }));
vi.mock("../lib/revenueLedger.js", async (original) => ({ ...(await original<any>()), reverseRevenue: async (_db: any, what: any) => { h.reversed.push(what); }, restateRevenue: async (_db: any, what: any) => { h.restated.push(what); } }));
vi.mock("../lib/salesContractStorage.js", () => ({ hasSalesContractObjectStorage: () => true, storeProgrammeContract: async () => "s3://b/private/programme-contracts/k/f.pdf", programmeContractUrl: async () => "https://signed" }));
vi.mock("../lib/moveGuards.js", async (original) => ({ ...(await original<any>()), referenceUsed: async () => h.used }));

import express from "express";
import request from "supertest";
import { STARTING_SETTINGS } from "../lib/eventProgramme.js";
import { type EventStay, askedDay, entriesToCharge, entryMoney, eventStayFor, placeOrder, returnEntriesWithStay, runnerSchema, settleOrder, tellGuest, tidyEntries } from "../lib/eventEntries.js";
import { addDays, todayEat } from "../lib/salesEvents.js";
import { adminEventProgrammesRouter } from "../routes/eventProgrammes.js";
import { adminProgrammeSellRouter, publicEventEntriesRouter } from "../routes/eventProgrammeSell.js";

const app = express();
app.use(express.json());
app.use("/api/admin/sales", adminEventProgrammesRouter, adminProgrammeSellRouter);
app.use("/api/public/event-entries", publicEventEntriesRouter);

const KEY = "d".repeat(20), BASE = `/api/admin/sales/programmes/${KEY}`, day = (n: number) => new Date(`${addDays(todayEat(), n)}T00:00:00Z`), on = (n: number) => addDays(todayEat(), n);
const ADMIN = { id: 1, role: "ADMIN" }, GUEST = { id: 21, role: "CUSTOMER" };
const runner = (n = 1) => ({ name: `Runner ${"ABCDEFGHIJ"[n % 10]}sha`, phone: `+2557000000${String(n).padStart(2, "0")}`, emergencyPhone: "+255711111111", shirt: "M" as const });

/** Enough of Prisma for this file, with one transaction at a time: what the lock on the programme row gives. */
const value = (v: any) => (v instanceof Date ? v.getTime() : v);
const fits = (row: any, where: any = {}): boolean => Object.entries(where).every(([key, want]: [string, any]) => {
  if (key === "OR") return want.some((w: any) => fits(row, w));
  if (want && typeof want === "object" && !(want instanceof Date)) {
    const has = value(row[key]);
    return Object.entries(want).every(([op, x]: [string, any]) => op === "in" ? x.includes(row[key]) : op === "not" ? has !== value(x) : op === "startsWith" ? String(row[key] ?? "").startsWith(x) : op === "contains" ? String(row[key]).includes(x) : has == null ? false : op === "gte" ? has >= value(x) : op === "gt" ? has > value(x) : op === "lt" ? has < value(x) : has <= value(x));
  }
  return want === undefined || (value(row[key]) ?? null) === value(want);
});
const put = (row: any, data: any) => { for (const [k, v] of Object.entries<any>(data)) row[k] = v && typeof v === "object" && "increment" in v ? row[k] + v.increment : v; return row; };
const table = (name: string) => ({
  findMany: async (q: any = {}) => h.t[name].filter((r) => fits(r, q.where)).slice(q.skip ?? 0, (q.skip ?? 0) + (q.take ?? 1e9)).map((r) => ({ ...r })), findFirst: async (q: any = {}) => h.t[name].find((r) => fits(r, q.where)) ?? null, findUnique: async (q: any) => { const r = h.t[name].find((x) => fits(x, q.where)); return r ? { ...r } : null; },
  count: async (q: any = {}) => h.t[name].filter((r) => fits(r, q.where)).length,
  create: async ({ data }: any) => { const row = { id: h.t[name].length + 1000, createdAt: new Date(), ...data }; h.t[name].push(row); return row; },
  createMany: async ({ data }: any) => { for (const d of data) h.t[name].push({ id: h.t[name].length + 1000, ...d }); return { count: data.length }; }, deleteMany: async (q: any) => { h.t[name] = h.t[name].filter((r) => !fits(r, q.where)); },
  update: async ({ where, data }: any) => put(h.t[name].find((r) => fits(r, where)), data), updateMany: async ({ where, data }: any) => { const hit = h.t[name].filter((r) => fits(r, where)); hit.forEach((r) => put(r, data)); return { count: hit.length }; },
});
const settings = (more = {}) => ({ ...STARTING_SETTINGS, entryFee: 35_000, entries: 50, ownersToOpen: 1, organiser: { kind: "PARTNER", name: "Runners", contact: null }, ...more });
const programme = () => h.t.eventProgramme[0], order = (bookingId = 100) => h.t.eventOrder.find((o) => o.bookingId === bookingId), entries = (state: string) => h.t.eventEntry.filter((e) => e.state === state);

let line: Promise<unknown> = Promise.resolve();
beforeEach(() => {
  vi.clearAllMocks();
  process.env.PROGRAMMES_OPEN = "1";
  Object.assign(h, { user: ADMIN, grant: true, reversed: [], restated: [], used: false });
  const host = (propertyId: number, percent = 5) => ({ id: propertyId, programmeId: 9, propertyId, ownerId: 11, state: "JOINED", percent, firstNight: day(59), lastNight: day(61), prices: [{ room: "Every room", price: 80_000 }], provider: "CRDB" });
  h.t = {
    eventProgramme: [{ id: 9, publicKey: KEY, eventId: 7, title: "TEMBEA USHINDE na CRDB", status: "SELLING", sellingAt: new Date(), entriesTaken: 0, settings: settings(), calledOffAt: null, permitsAt: new Date(), updatedAt: new Date(5) }],
    eventProgrammeSponsor: [{ id: 5, programmeId: 9, name: "CRDB Bank", role: "BANK", provider: "CRDB", signedOn: day(-3), contractEndsOn: day(600), contractFile: "x" }],
    eventProgrammeProperty: [host(1)], eventOrder: [], eventEntry: [], salesEvent: [{ id: 7, publicKey: "e".repeat(20), slug: "tembea", status: "LIVE", name: "Dodoma run", startsOn: day(60), endsOn: day(61) }],
    property: [{ id: 1, title: "Stay 1", status: "APPROVED", currency: "TZS", basePrice: 80_000, roomsSpec: null, services: { commissionPercent: 10 } }],
    booking: [], invoice: [], auditLog: [], systemSetting: [{ id: 1, commissionPercent: 10 }],
  };
  for (const name of Object.keys(h.t)) h.db[name] = table(name);
  h.db.$queryRaw = async (words: TemplateStringsArray, id: number) => (words[0].includes("event_programme") ? h.t.eventProgramme.filter((p) => p.id === id).map((p) => ({ ...p, settings: JSON.stringify(p.settings) })) : []);
  h.db.$transaction = (work: any) => {
    const run = line.then(async () => { if (Array.isArray(work)) return Promise.all(work); const keep = structuredClone(h.t); try { return await work(h.db); } catch (error) { h.t = keep; throw error; } });
    line = run.catch(() => undefined);
    return run;
  };
});

const ask = (runners = 1, more: any = {}): Promise<EventStay> => eventStayFor(h.db, { ask: { programme: KEY, runners: Array.from({ length: runners }, (_, n) => runner(n)) }, propertyId: 1, currency: "TZS", stay: { checkIn: on(59), checkOut: on(61) }, nights: 2, price: 80_000, room: null, roomIndex: -1, roomsQty: 1, guestCount: Math.max(1, runners), commissionPercent: 10, ...more });
/** A stay booked with entries, its bill waiting. */
async function buy(bookingId = 100, runners = 1) {
  const stay = await ask(runners);
  await h.db.$transaction((tx: any) => placeOrder(tx, stay, bookingId));
  h.t.booking.push({ id: bookingId, userId: 21, propertyId: 1, status: "NEW", guestName: "Asha", guestPhone: "+255700000001", totalAmount: stay.money.accommodation, transportFare: 0, checkIn: day(59), checkOut: day(61), user: { email: "a@b.co" }, property: { title: "Stay 1", regionName: "Dodoma", district: "Dodoma" }, invoices: [] });
  h.t.invoice.push({ id: bookingId + 1000, bookingId, invoiceNumber: `INV-${bookingId}`, status: "REQUESTED", total: stay.money.accommodation, netPayable: stay.money.ownerNet, commissionAmount: stay.money.commission });
  return stay;
}
const pay = async (bookingId = 100, now = new Date()) => { await h.db.$transaction((tx: any) => settleOrder(tx, bookingId + 1000, now)); put(h.t.invoice.find((i) => i.bookingId === bookingId), { status: "PAID" }); };
const late = (minutes: number) => new Date(Date.now() + minutes * 60_000);

describe("holding and paying for entries", () => {
  it("sells exactly the last 50 entries to 200 people at once", async () => {
    const stay = await ask(1);
    const all = await Promise.allSettled(Array.from({ length: 200 }, (_, n) => h.db.$transaction((tx: any) => placeOrder(tx, stay, n + 1))));
    expect(all.filter((r) => r.status === "fulfilled")).toHaveLength(50);
    expect(programme().entriesTaken).toBe(50);
    expect(h.t.eventEntry).toHaveLength(50);
    expect((all.find((r) => r.status === "rejected") as any).reason.code).toBe("ENTRIES_GONE");
  });

  it("keeps the entry money out of the booking and the bill, and charges it with them", async () => {
    await buy(100, 2);
    expect(h.t.booking[0].totalAmount).toBe(176_000);
    expect(h.t.invoice[0]).toMatchObject({ total: 176_000, netPayable: 152_000 });
    expect(await entriesToCharge(100)).toEqual({ amount: 70_000 });
    expect(await entryMoney(555)).toBe(0);
  });

  it("puts an unpaid entry back on sale after 30 minutes though its bill is still open", async () => {
    await buy(100, 2);
    await tidyEntries(h.db, late(29));
    expect(programme().entriesTaken).toBe(2);
    await tidyEntries(h.db, late(31));
    expect(programme().entriesTaken).toBe(0);
    expect(order().state).toBe("LAPSED");
  });

  it("honours a late payment while entries are left", async () => {
    await buy(100, 2);
    await tidyEntries(h.db, late(31));
    await pay();
    expect(order().state).toBe("PAID");
    expect(programme().entriesTaken).toBe(2);
    expect(entries("VALID")).toHaveLength(2);
  });

  it("keeps the stay and owes the entry money when a late payment finds none left, and the owner gives nothing", async () => {
    await buy(100, 2);
    await tidyEntries(h.db, late(31));
    programme().entriesTaken = 50;
    await pay();
    expect(order()).toMatchObject({ state: "FULL", contribution: 0, ownerNet: 160_000 });
    expect(h.t.invoice[0].netPayable).toBe(160_000);
    expect(entries("OWED").map((e) => e.refundReason)).toEqual(["FULL", "FULL"]);
    await tellGuest(100, h.db);
    expect(h.notifyUser).toHaveBeenCalledWith(21, "event_entries_full", expect.anything());
    expect(h.notifyAdmins).toHaveBeenCalledWith("event_entry_refund", expect.anything());
  });

  it("pressing pay after the hold ran out takes the entries again, or refuses when they are gone", async () => {
    await buy();
    await tidyEntries(h.db, late(31));
    expect((await entriesToCharge(100)).refused).toBeUndefined();
    expect(order().state).toBe("HELD");
    await tidyEntries(h.db, late(60));
    programme().entriesTaken = 50;
    expect((await entriesToCharge(100)).refused?.error).toBe("ENTRIES_GONE");
  });

  it("settles once however often the provider calls, and sends the tickets once", async () => {
    await buy();
    await pay(); await pay();
    expect(programme().entriesTaken).toBe(1);
    await tellGuest(100, h.db); await tellGuest(100, h.db);
    expect(h.sendSms).toHaveBeenCalledTimes(1);
    expect(h.sendSms.mock.calls[0][1]).toContain(`/public/entries/${order().publicKey}`);
  });

  it("refuses more runners than guests, nights outside the event, a place that left, and a changed fee", async () => {
    await expect(ask(2, { guestCount: 1 })).rejects.toMatchObject({ code: "TOO_MANY_RUNNERS" });
    await expect(ask(1, { stay: { checkIn: on(70), checkOut: on(72) } })).rejects.toMatchObject({ code: "EVENT_CLOSED" });
    const stay = await ask();
    h.t.eventProgrammeProperty[0].state = "LEFT";
    await expect(h.db.$transaction((tx: any) => placeOrder(tx, stay, 1))).rejects.toMatchObject({ code: "EVENT_CHANGED" });
    h.t.eventProgrammeProperty[0].state = "JOINED"; programme().settings = settings({ entryFee: 40_000 });
    await expect(h.db.$transaction((tx: any) => placeOrder(tx, stay, 1))).rejects.toMatchObject({ code: "EVENT_CHANGED" });
    expect(programme().entriesTaken).toBe(0);
  });
});

describe("giving back", () => {
  it("returns entries with a cancelled stay only when asked before the last day", async () => {
    await buy(100, 2); await pay();
    expect(await h.db.$transaction((tx: any) => returnEntriesWithStay(tx, 100, day(47)))).toBe(0);
    expect(await h.db.$transaction((tx: any) => returnEntriesWithStay(tx, 100, day(46)))).toBe(2);
    expect(programme().entriesTaken).toBe(0);
  });

  it("records a refund once, takes it out of the books entry by entry, and needs the finance code and a new reference", async () => {
    await buy(100, 2); await pay();
    await h.db.$transaction((tx: any) => returnEntriesWithStay(tx, 100, new Date()));
    const list = (await request(app).get(`${BASE}/refunds`)).body.items;
    expect(list).toMatchObject([{ guest: "Asha", count: 2, amount: 70_000, why: ["STAY"] }]);
    const send = () => request(app).post(`${BASE}/refunds/${list[0].ref}`).send({ reference: "AZM-778899" });
    h.grant = false; expect((await send()).body.require2fa).toBe(true); h.grant = true;
    h.used = true; expect((await send()).status).toBe(409); h.used = false;
    expect((await send()).body).toMatchObject({ ok: true, count: 2, amount: 70_000 });
    expect(h.reversed.map((r) => [r.original.stream, r.gross])).toEqual([["EVENT_ENTRY", 35_000], ["EVENT_ENTRY", 35_000]]);
    expect((await send()).status).toBe(404);
  });

  it("lets only the person who booked change or return a ticket; the link alone shows it without phones", async () => {
    await buy(); await pay();
    const link = `/api/public/event-entries/${order().publicKey}`, code = h.t.eventEntry[0].code;
    h.user = null;
    const seen = await request(app).get(link);
    expect(seen.body).toMatchObject({ mine: false, tickets: [{ code, state: "VALID" }] });
    expect(seen.body.event).toMatchObject({ startsOn: new Date(h.t.salesEvent[0].startsOn).toISOString().slice(0, 10), endsOn: new Date(h.t.salesEvent[0].endsOn).toISOString().slice(0, 10) });
    expect(seen.body.tickets[0].qr).toMatch(/^data:image\/png/);
    expect(JSON.stringify(seen.body)).not.toContain("2557");
    h.user = { id: 99, role: "CUSTOMER" };
    expect((await request(app).post(`${link}/entries/${code}/return`)).status).toBe(404);
    h.user = GUEST;
    expect((await request(app).put(`${link}/entries/${code}`).send({ ...runner(2), name: "Juma Friend" })).body).toEqual({ ok: true });
    const next = h.t.eventEntry[0].code;
    expect(next).not.toBe(code);
    expect((await request(app).post(`${link}/entries/${next}/return`)).body).toEqual({ ok: true });
    expect(entries("OWED")).toHaveLength(1);
    h.t.salesEvent[0].startsOn = day(2);
    entries("OWED")[0].state = "VALID";
    expect((await request(app).post(`${link}/entries/${next}/return`)).status).toBe(409);
    expect((await request(app).put(`${link}/entries/${next}`).send(runner(3))).status).toBe(409);
  });

  it("hides tickets that are not paid", async () => {
    await buy();
    expect((await request(app).get(`/api/public/event-entries/${order().publicKey}`)).status).toBe(404);
  });
});

describe("the admin", () => {
  it("opens tickets only when every check is done, with the finance code", async () => {
    Object.assign(programme(), { status: "JOINING", sellingAt: null, permitsAt: null });
    const open = () => request(app).post(`${BASE}/open-tickets`);
    h.grant = false; expect((await open()).status).toBe(403); h.grant = true;
    expect((await open()).body.error).toContain("permits");
    expect((await request(app).post(`${BASE}/permits`).attach("file", Buffer.from("not a pdf"), "a.pdf")).status).toBe(400);
    expect((await request(app).post(`${BASE}/permits`).attach("file", Buffer.from("%PDF-1.7"), "a.pdf")).body).toEqual({ ok: true });
    h.t.eventProgrammeProperty[0].state = "LEFT";
    expect((await open()).body.error).toContain("joined");
    h.t.eventProgrammeProperty[0].state = "JOINED";
    expect((await open()).body).toEqual({ ok: true });
    expect(programme().status).toBe("SELLING");
    expect((await request(app).post(`${BASE}/status`).send({ to: "CLOSED", reason: "just because" })).status).toBe(409);
  });

  it("locks the fee once tickets are open; more entries may be added, never fewer than sold", async () => {
    await buy(100, 3);
    const save = (more: any) => request(app).put(BASE).send({ title: programme().title, settings: settings(more), joinBy: on(20) });
    expect((await save({ entryFee: 40_000 })).status).toBe(409);
    expect((await save({ refundDays: 20 })).status).toBe(409);
    expect((await save({ entries: 2 })).status).toBe(409);
    expect((await save({ entries: 3 })).status).toBe(200);
    expect((await save({ entries: 900 })).status).toBe(200);
  });

  it("shows each kind of money on its own line", async () => {
    await buy(100, 2); await pay(); await buy(101, 1);
    const seen = (await request(app).get(`${BASE}/sales`)).body;
    expect(seen.entries).toMatchObject({ all: 50, sold: 2, waiting: 1, left: 47 });
    expect(seen.money).toEqual({ entries: 70_000, owed: 0, refunded: 0, contribution: 8_000, owners: 152_000, commission: 16_000, transport: 0 });
    expect(seen.goesTo.entries).toBe("Runners");
  });

  it("calls the event off: every entry is owed, owners are free and get their full price", async () => {
    await buy(100, 2); await pay();
    expect((await request(app).post(`${BASE}/call-off`).send({ reason: "Heavy floods in the city" })).body).toEqual({ ok: true, entries: 2 });
    expect(programme()).toMatchObject({ status: "CLOSED", entriesTaken: 0 });
    expect(entries("OWED")).toHaveLength(2);
    expect(h.t.eventProgrammeProperty[0].state).toBe("ENDED");
    await vi.waitFor(() => expect(h.notifyOwner).toHaveBeenCalledWith(11, "event_programme_ended", expect.anything()));
    await tidyEntries(h.db);
    expect(h.t.invoice[0].netPayable).toBe(160_000);
    expect(order().contribution).toBe(0);
    expect(h.restated[0].now).toMatchObject({ gross: 176_000, partnerNet: 160_000 });
    await tidyEntries(h.db);
    expect(h.restated).toHaveLength(1);
  });

  it("a payment that arrives after the event is off keeps the stay and owes the entries", async () => {
    await buy(100, 2);
    await request(app).post(`${BASE}/call-off`).send({ reason: "Heavy floods in the city" });
    await pay();
    expect(order().state).toBe("FULL");
    expect(entries("OWED").every((e) => e.refundReason === "CALLED_OFF")).toBe(true);
  });
});

describe("the checkout asks what it can offer", () => {
  it("reads the guest's day the same on any computer", () => {
    expect(askedDay("2027-05-01")).toBe("2027-05-01");
    expect(askedDay("2027-05-01T00:00:00.000Z")).toBe("2027-05-01");
    expect(askedDay("2027-04-30T21:00:00.000Z")).toBe("2027-05-01");
  });

  it("answers with the fee and the stay's price, and nothing for an ordinary stay", async () => {
    h.user = null;
    const offer = (q: string) => request(app).get(`/api/public/event-entries/offer?${q}`);
    const seen = (await offer(`property=1&checkIn=${on(59)}&checkOut=${on(61)}&guests=2`)).body.event;
    expect(seen).toMatchObject({ key: KEY, fee: 35_000, left: 50, stay: 176_000, eventNights: 2, organiser: "Runners", sponsors: ["CRDB Bank"] });
    expect(JSON.stringify(seen)).not.toContain("percent");
    expect((await offer(`property=1&checkIn=${on(5)}&checkOut=${on(7)}`)).body).toEqual({ event: null });
    expect((await offer("property=x")).body).toEqual({ event: null });
  });
});

describe("a runner's phones", () => {
  it("are whole numbers with nothing else in them", () => {
    const takes = (emergencyPhone: string) => runnerSchema.safeParse({ ...runner(), emergencyPhone }).success;
    for (const phone of ["0765012370", "+255 765 012 370", "+254712345678"]) expect(takes(phone)).toBe(true);
    for (const phone of ["0765012370jjj", "07650123", "076501237012", "25571234567"]) expect(takes(phone)).toBe(false);
  });
});
