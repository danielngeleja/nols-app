import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  pass: (_q: any, _s: any, n: any) => n(), db: {} as any, t: {} as Record<string, any[]>, user: null as any, impersonating: false, grant: true, weak: false, passkey: false, contact: {} as any, checked: null as any, code: "", rooms: 6,
  notifyUser: vi.fn(async (..._a: any[]) => undefined), notifyOwner: vi.fn(async (..._a: any[]) => undefined), notifyAdmins: vi.fn(async (..._a: any[]) => undefined), sendSms: vi.fn(async (_to: string, text: string, _o?: any) => { h.code = /code (\d{6})/.exec(text)?.[1] ?? h.code; return { success: true, provider: "beem" }; }), sendMail: vi.fn(async (..._a: any[]) => ({ success: true, provider: "ses" })),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../middleware/auth.js", () => {
  const signedIn = (req: any, res: any, next: any) => { if (!h.user) return res.sendStatus(401); req.user = h.user; next(); };
  return { maybeAuth: signedIn, requireAuth: signedIn, blockImpersonated: (_q: any, res: any, next: any) => (h.impersonating ? res.sendStatus(403) : next()), requireRole: (role: string) => (req: any, res: any, next: any) => (req.user?.role === role ? next() : res.sendStatus(403)) };
});
vi.mock("../middleware/salesWorkspace.js", () => ({ partnerIdFor: () => 3, requireActivePartnerContract: h.pass, requireWorkspaceAccess: () => h.pass }));
vi.mock("../middleware/financeGrant.js", () => ({ requireAdminFinanceGrant: (_q: any, res: any, n: any) => (h.grant ? n() : res.status(403).json({ require2fa: true })) }));
vi.mock("../lib/financeGrantStore.js", () => ({ hasFinanceGrant: async () => h.grant }));
vi.mock("../lib/ownerMfaPolicy.js", () => ({ requireOwnerStrongSession: (_q: any, res: any, n: any) => (h.weak ? res.status(403).json({ code: "OWNER_MFA_SIGNIN_REQUIRED" }) : n()) }));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => h.pass }));
vi.mock("../middleware/rateLimit.js", () => ({ limitSalesAdminRead: h.pass, limitSalesAdminWrite: h.pass }));
vi.mock("../lib/notifications.js", () => ({ notifyOwner: h.notifyOwner, notifyUser: h.notifyUser, notifyAdmins: h.notifyAdmins }));
vi.mock("../lib/sms.js", () => ({ sendSms: h.sendSms }));
vi.mock("../lib/mailer.js", () => ({ sendMail: h.sendMail, SECURITY_EMAIL_FROM: "x" }));
vi.mock("../lib/salesContractStorage.js", () => ({ hasSalesContractObjectStorage: () => true, storeProgrammeContract: async () => "s3://b/private/programme-contracts/k/f.pdf", programmeContractUrl: async () => "https://signed" }));
vi.mock("../lib/passkeyAssertion.js", () => ({ passkeyConfirmOptions: async () => (h.passkey ? { publicKey: { challenge: "c" }, challengeHash: "ph" } : null), verifyPasskeyConfirmation: async (_u: number, hash: string, r: any) => hash === "ph" && r.id === "good" }));
vi.mock("../lib/payoutVerification.js", () => ({ consumePayoutVerificationChallenge: async (_t: string, id: number) => { const c = h.checked; h.checked = null; return c?.userId === id ? c : null; }, contactSecurityVersion: () => "v1", recentContactChange: () => null }));
vi.mock("../services/payouts/riskScoring.js", () => ({ loadPayoutSafeguards: async () => ({ recentChangeHours: 72 }) }));
vi.mock("../services/payouts/withdrawal.js", () => ({ loadOwnerContact: async () => h.contact, maskDestination: (p: string, n: string) => `${p} ***${n.slice(-3)}` }));
vi.mock("../lib/stayAvailability.js", async (original) => ({ ...(await original<any>()), stayAnswers: async (stays: any[]) => new Map(stays.map((s) => [s.id, { available: true, summary: { totalAvailableRooms: h.rooms }, byRoomType: { Room: { totalRooms: h.rooms } } }])) }));

import express from "express";
import request from "supertest";
import { STARTING_SETTINGS } from "../lib/eventProgramme.js";
import { addDays, todayEat } from "../lib/salesEvents.js";
import { payoutAccountRef, propertyRef } from "../lib/salesReference.js";
import { adminEventProgrammesRouter, ownerEventProgrammesRouter } from "../routes/eventProgrammes.js";
import { adminProgrammeJoinRouter, ownerProgrammeJoinRouter } from "../routes/eventProgrammeJoin.js";

const app = express();
app.use(express.json());
app.use("/api/admin/sales", adminEventProgrammesRouter, adminProgrammeJoinRouter);
app.use("/api/owner/programmes", ownerEventProgrammesRouter, ownerProgrammeJoinRouter);

const KEY = "d".repeat(20), AT = { latitude: -6.17, longitude: 35.74 }, day = (n: number) => new Date(`${addDays(todayEat(), n)}T00:00:00Z`);
const ADMIN = { id: 1, role: "ADMIN" }, OWNER = { id: 11, role: "OWNER" };
const BASE = `/api/admin/sales/programmes/${KEY}`, at = (id = 1) => `/api/owner/programmes/${KEY}/places/${propertyRef(id)}`;
const CHOICE = { rooms: 2, percent: 5, account: payoutAccountRef(200) };

/** A tiny table: enough of Prisma's filters for these routes. */
const value = (v: any) => (v instanceof Date ? v.getTime() : v);
const fits = (row: any, where: any = {}): boolean => Object.entries(where).every(([key, want]: [string, any]) => {
  if (want && typeof want === "object" && !(want instanceof Date)) {
    if (key.includes("_")) return fits(row, want);
    const has = value(row[key]);
    return Object.entries(want).every(([op, x]: [string, any]) => op === "in" ? x.includes(row[key]) : op === "not" ? has !== value(x) && !(x === null && has === undefined) : has == null ? false : op === "gte" ? has >= value(x) : op === "gt" ? has > value(x) : op === "lt" ? has < value(x) : op === "lte" ? has <= value(x) : true);
  }
  return want === undefined || (value(row[key]) ?? null) === value(want);
});
const put = (row: any, data: any) => { for (const [k, v] of Object.entries<any>(data)) row[k] = v && typeof v === "object" && "increment" in v ? row[k] + v.increment : v; return row; };
const table = (name: string) => ({
  findMany: async (q: any = {}) => h.t[name].filter((r) => fits(r, q.where)).map((r) => ({ ...r })), findFirst: async (q: any = {}) => h.t[name].find((r) => fits(r, q.where)) ?? null, findUnique: async (q: any) => { const r = h.t[name].find((x) => fits(x, q.where)); return r ? { ...r } : null; },
  count: async (q: any = {}) => h.t[name].filter((r) => fits(r, q.where)).length, groupBy: async () => [],
  create: async ({ data }: any) => { const row = { id: h.t[name].length + 1000, attempts: 0, usedAt: null, createdAt: new Date(), ...data }; h.t[name].push(row); return row; },
  createMany: async ({ data }: any) => { h.t[name].push(...data); return { count: data.length }; }, deleteMany: async (q: any) => { h.t[name] = h.t[name].filter((r) => !fits(r, q.where)); },
  update: async ({ where, data }: any) => put(h.t[name].find((r) => fits(r, where)), data), updateMany: async ({ where, data }: any) => { const hit = h.t[name].filter((r) => fits(r, where)); hit.forEach((r) => put(r, data)); return { count: hit.length }; },
  upsert: async ({ where, create, update }: any) => { const r = h.t[name].find((x) => fits(x, where)); if (r) put(r, update); else h.t[name].push(create); },
});

const account = (id: number, type: string, provider: string, more = {}) => ({ id, userId: 11, type, provider, accountNumber: `0100${id}456`, accountName: "ASHA MRISHO", currency: "TZS", isVerified: true, isActive: false, isDefault: false, destinationChangedAt: new Date(0), ...more });
beforeEach(() => {
  vi.clearAllMocks();
  process.env.PROGRAMMES_OPEN = "1"; process.env.PROGRAMMES_JOIN_FROM = addDays(todayEat(), -1);
  Object.assign(h, { user: OWNER, impersonating: false, grant: true, weak: false, passkey: false, code: "", rooms: 6, checked: null, contact: { phone: "255700000111", phoneVerifiedAt: new Date(0), email: "a@b.co", emailVerifiedAt: new Date(0) } });
  const property = (id: number, ownerId: number) => ({ id, ownerId, title: `Stay ${id}`, type: "HOTEL", status: "APPROVED", rentalMode: "NIGHTLY", ...AT, basePrice: 80000, currency: "TZS", roomsSpec: null, regionName: "Dodoma" });
  h.t = {
    eventProgramme: [{ id: 9, publicKey: KEY, eventId: 7, title: "TEMBEA USHINDE na CRDB", status: "JOINING", joinBy: day(40), joiningAt: new Date(), settings: { ...STARTING_SETTINGS, organiser: { kind: "PARTNER", name: "Runners", contact: null } }, invitedAt: new Date() }],
    eventProgrammeSponsor: [{ id: 5, programmeId: 9, name: "CRDB Bank", role: "BANK", provider: "CRDB", signedOn: day(-3), contractEndsOn: day(600), contractFile: "s3://b/x" }],
    eventProgrammeInterest: [], eventProgrammeProperty: [], eventProgrammeAgreement: [], eventProgrammeChallenge: [],
    salesEvent: [{ id: 7, publicKey: "e".repeat(20), slug: "tembea", status: "LIVE", name: "Dodoma run", startsOn: day(60), endsOn: day(61) }],
    salesEventPlace: [{ id: 70, eventId: 7, slug: "dodoma", country: "TZ", region: "Dodoma", venue: "Jamhuri", ...AT, radiusKm: 15, sortOrder: 0 }], salesEventStay: [],
    property: [property(1, 11), property(2, 12)], propertyReview: [], salesPickBlock: [], propertySalesAttribution: [], salesPartnerProfile: [], auditLog: [],
    payoutAccount: [account(200, "BANK", "CRDB Bank"), account(201, "MOBILE_MONEY", "vodacom", { isDefault: true, isActive: true }), account(202, "BANK", "CRDB Bank", { userId: 12 })],
  };
  for (const name of Object.keys(h.t)) h.db[name] = table(name);
  h.db.$queryRaw = async () => [];
  h.db.$transaction = async (work: any) => { const keep = structuredClone(h.t); try { return await work(h.db); } catch (error) { h.t = keep; throw error; } };
});

const terms = async (choice: any = CHOICE, id = 1) => (await request(app).post(`${at(id)}/terms`).send(choice)).body;
const agree = async (choice: any = CHOICE) => request(app).post(`${at()}/agree`).send({ ...choice, hash: (await terms(choice)).hash });
const join = async (choice: any = CHOICE) => { const asked = await agree(choice); return request(app).post(`${at()}/confirm`).send({ reference: asked.body.reference, code: h.code }); };

describe("an owner joins", () => {
  it("reads the real terms, enters the code, and is recorded once with the exact text", async () => {
    const shown = await terms();
    expect(shown.lines.join(" ")).toMatch(/I receive TSh 76,000/); expect(shown.lines.join(" ")).toMatch(/CRDB Bank \*\*\*456/);
    expect((await join()).status).toBe(200);
    expect(h.t.eventProgrammeProperty).toEqual([expect.objectContaining({ propertyId: 1, state: "JOINED", rooms: 2, percent: 5, provider: "CRDB", payoutAccountId: 200 })]);
    expect(h.t.eventProgrammeAgreement[0]).toMatchObject({ bodySha256: shown.hash, confirmedBy: "SMS", ownerId: 11 });
    expect(h.t.payoutAccount.find((a) => a.id === 201)).toMatchObject({ isDefault: true, isActive: true });
    expect((await request(app).get("/api/owner/programmes")).body.programmes[0].nights).toBe(3);
    expect((await request(app).get("/api/owner/programmes")).body.programmes[0].places[0]).toMatchObject({ stage: "JOINED", joined: { percent: 5, rooms: 2, sponsor: "CRDB Bank", oldDates: false } });
    expect((await request(app).get(`${at()}/agreement`)).body.lines).toEqual(shown.lines);
    expect((await request(app).get("/api/owner/programmes/joined")).body.joined).toEqual([{ propertyId: 1, title: "TEMBEA USHINDE na CRDB", percent: 5 }]);
  });

  it("makes an old account wait again, but not one that already receives this owner's money", async () => {
    const old = h.t.payoutAccount.find((a) => a.id === 200), before = old.destinationChangedAt, changed = () => h.t.payoutAccount.find((a) => a.id === 200).destinationChangedAt;
    expect((await join()).status).toBe(200);
    expect(changed().getTime()).toBeGreaterThan(Date.now() - 60_000); expect(changed()).not.toEqual(before);
    // The same place accepts again with another percent: its account is in use, so nothing starts over.
    const first = changed(); await new Promise((done) => setTimeout(done, 5));
    expect((await join({ ...CHOICE, percent: 7 })).status).toBe(200); expect(changed()).toEqual(first);
  });
  it("does not make the owner's usual account wait", async () => {
    Object.assign(h.t.payoutAccount.find((a) => a.id === 200), { isActive: true }); const before = h.t.payoutAccount.find((a) => a.id === 200).destinationChangedAt;
    expect((await join()).status).toBe(200); expect(h.t.payoutAccount.find((a) => a.id === 200).destinationChangedAt).toEqual(before);
  });

  it("uses the passkey when there is one, and never a code then", async () => {
    h.passkey = true;
    const { body } = await agree(); expect(body.method).toBe("PASSKEY"); expect(h.sendSms).not.toHaveBeenCalled();
    const proof = (id: string) => ({ reference: body.reference, passkey: { id, rawId: id, type: "public-key", response: { authenticatorData: "a", clientDataJSON: "b", signature: "c" } } });
    expect((await request(app).post(`${at()}/confirm`).send({ reference: body.reference, code: "123456" })).status).toBe(400);
    expect((await request(app).post(`${at()}/confirm`).send(proof("bad"))).status).toBe(400);
    expect((await request(app).post(`${at()}/confirm`).send(proof("good"))).status).toBe(200);
  });

  it("stops after three wrong codes, and a code works once", async () => {
    const { body } = await agree(), wrong = h.code === "111111" ? "222222" : "111111", send = (code: string) => request(app).post(`${at()}/confirm`).send({ reference: body.reference, code });
    expect([(await send(wrong)).status, (await send(wrong)).status, (await send(wrong)).status, (await send(h.code)).status]).toEqual([400, 400, 409, 409]);
    expect(h.t.eventProgrammeProperty).toEqual([]);
    const again = await agree(), confirm = () => request(app).post(`${at()}/confirm`).send({ reference: again.body.reference, code: h.code });
    expect([(await confirm()).status, (await confirm()).status]).toEqual([200, 409]);
  });

  it("refuses when a price, the account or the event changed after the terms were shown", async () => {
    for (const change of [() => { h.t.property[0].basePrice = 95000; }, () => { h.t.payoutAccount[0].accountNumber = "0999999456"; }, () => { h.t.salesEvent[0].startsOn = day(59); }]) {
      const { body } = await agree(); change();
      expect((await request(app).post(`${at()}/confirm`).send({ reference: body.reference, code: h.code })).body.code).toBe("CHANGED");
    }
    expect(h.t.eventProgrammeProperty).toEqual([]);
  });

  it("accepts only the owner's own place and own account with a signed sponsor, a listed percent and enough rooms", async () => {
    expect((await request(app).post(`${at(2)}/terms`).send(CHOICE)).status).toBe(404);
    for (const bad of [{ account: payoutAccountRef(201) }, { account: payoutAccountRef(202) }, { percent: 6 }, { rooms: 1 }, { rooms: 7 }]) expect((await request(app).post(`${at()}/terms`).send({ ...CHOICE, ...bad })).status).toBe(400);
    expect((await request(app).get(`${at()}/join`)).body.accounts).toEqual([{ ref: CHOICE.account, sponsor: "CRDB Bank", label: "CRDB Bank ***456", holder: "ASHA MRISHO" }]);
  });

  it("is closed to support sessions, weak sign-ins, fresh contact changes, and after the last day", async () => {
    h.impersonating = true; expect((await request(app).post(`${at()}/agree`).send({})).status).toBe(403); h.impersonating = false;
    h.weak = true; expect((await agree()).status).toBe(403); expect((await request(app).post(`${at()}/leave`)).status).toBe(403); h.weak = false;
    h.contact.phoneChangedAt = new Date(); expect((await agree()).body.code).toBe("CONTACT_RECENTLY_CHANGED"); h.contact.phoneChangedAt = null;
    h.t.eventProgramme[0].joinBy = day(-1); expect((await request(app).get(`${at()}/join`)).status).toBe(409);
    h.t.eventProgramme[0].joinBy = day(40); delete process.env.PROGRAMMES_JOIN_FROM; expect((await request(app).get(`${at()}/join`)).status).toBe(409);
    expect((await request(app).get("/api/owner/programmes")).body.programmes).toEqual([]);
  });

  it("stays on another sponsor's route until that one ends", async () => {
    h.t.payoutAccount.push(account(203, "BANK", "NMB Bank"));
    h.t.eventProgramme.push({ id: 8, title: "First run", status: "CLOSED", calledOffAt: null }); h.t.eventProgrammeSponsor.push({ id: 6, programmeId: 8, name: "NMB Bank", role: "BANK", provider: "NMB", signedOn: day(-90), contractEndsOn: day(400) });
    h.t.eventProgrammeProperty.push({ id: 1, programmeId: 8, propertyId: 1, ownerId: 11, state: "JOINED", provider: "NMB", payoutAccountId: 203, routeStartsOn: day(-60), routeEndsOn: day(90), joinedAt: day(-60) });
    const { body } = await request(app).get(`${at()}/join`), mine = { ...CHOICE, account: payoutAccountRef(203) };
    // It may host, but the money does not move to the new sponsor.
    expect([body.accounts.map((a: any) => a.ref), body.sponsors, body.follows]).toEqual([[mine.account], [], { sponsor: "NMB Bank", event: "First run", until: addDays(todayEat(), 90) }]);
    expect((await request(app).post(`${at()}/terms`).send(CHOICE)).status).toBe(400);
    expect((await terms(mine)).lines[3]).toMatch(/stay on my account NMB Bank \*\*\*456 with NMB Bank until .* as I agreed for an earlier event/);
    expect((await join(mine)).status).toBe(200);
    expect(h.t.eventProgrammeProperty.at(-1)).toMatchObject({ programmeId: 9, state: "JOINED", provider: "NMB", payoutAccountId: 203, routeEndsOn: day(90) });
  });

  it("cannot leave once the event is over: the payout part runs to its last day", async () => {
    await join(); h.t.salesEvent[0].startsOn = day(-3); h.t.salesEvent[0].endsOn = day(-2);
    const left = await request(app).post(`${at()}/leave`);
    expect([left.status, left.body.code]).toEqual([409, "EVENT_OVER"]); expect(h.t.eventProgrammeProperty[0].state).toBe("JOINED");
  });

  it("leaves, and may come back", async () => {
    await join();
    expect((await request(app).post(`${at()}/leave`)).status).toBe(200);
    expect(h.t.eventProgrammeProperty[0].state).toBe("LEFT"); expect(h.t.eventProgrammeInterest[0].state).toBe("DECLINED");
    expect((await request(app).post(`${at()}/leave`)).status).toBe(409);
    expect((await join({ ...CHOICE, percent: 7 })).status).toBe(200);
    expect(h.t.eventProgrammeProperty).toHaveLength(1); expect(h.t.eventProgrammeAgreement).toHaveLength(2);
  });
});

describe("a new account for the event", () => {
  const send = () => request(app).post(`${at()}/account`).send({ challengeToken: "t".repeat(40) });
  const crdb = { userId: 11, contactSecurityVersion: "v1", accountName: "ASHA MRISHO", destination: { payoutPreferred: "BANK", bankName: "CRDB Bank", bankAccountNumber: "0155555777", bankBranch: "" } };
  it("is kept beside the usual account, and the owner is told", async () => {
    h.checked = crdb;
    expect((await send()).body).toMatchObject({ sponsor: "CRDB Bank", label: "CRDB Bank ***777" });
    expect(h.t.payoutAccount.at(-1)).toMatchObject({ isActive: false, isDefault: false, isVerified: true }); expect(h.t.payoutAccount[1]).toMatchObject({ isActive: true, isDefault: true });
    expect(h.sendMail).toHaveBeenCalledTimes(1); expect(h.sendSms).toHaveBeenCalledTimes(1);
    expect((await send()).status).toBe(410);
  });
  it("must be with the sponsor", async () => {
    h.checked = { ...crdb, destination: { payoutPreferred: "MOBILE_MONEY", mobileMoneyProvider: "vodacom", mobileMoneyNumber: "255754000111" } };
    expect((await send()).status).toBe(409); expect(h.t.payoutAccount).toHaveLength(3);
  });
});

describe("admin", () => {
  beforeEach(() => { h.user = ADMIN; });
  const contract = (fields: any = {}) => request(app).post(`${BASE}/sponsors/BANK/contract`).send({ number: " crdb/2027/014 ", signedOn: addDays(todayEat(), -2), endsOn: addDays(todayEat(), 600), ...fields });

  it("records a contract only with the finance code, its number and sensible days", async () => {
    Object.assign(h.t.eventProgrammeSponsor[0], { signedOn: null, contractEndsOn: null }); h.t.eventProgramme[0].status = "INVITING";
    h.grant = false; expect((await contract()).status).toBe(403); h.grant = true;
    expect((await contract({ number: "" })).body.error).toMatch(/contract number/); expect((await contract({ number: "s3://b/x" })).status).toBe(400);
    expect((await contract({ signedOn: addDays(todayEat(), 1) })).status).toBe(400);
    expect((await contract()).status).toBe(200); expect(h.t.eventProgrammeSponsor[0].contractFile).toBe("no:CRDB/2027/014");
    // A number is not a file: there is nothing to open.
    expect((await request(app).get(`${BASE}/sponsors/BANK/contract`)).status).toBe(404);
    expect((await contract()).status).toBe(409);
    h.user = OWNER; expect((await contract()).status).toBe(403);
  });

  it("tells the partner who signed the place that it can join, and that it joined, never the percent", async () => {
    Object.assign(h.t.eventProgramme[0], { status: "INVITING", joiningAt: null, settings: { ...h.t.eventProgramme[0].settings, partnerBonus: 20_000 } });
    h.t.propertySalesAttribution.push({ propertyId: 1, salesPartnerId: 3, productType: "MARKETPLACE", status: "ACTIVE", attributedAt: day(-9), reassignedAt: null }); h.t.salesPartnerProfile.push({ id: 3, userId: 50, status: "ACTIVE" });
    h.t.eventProgrammeInterest.push({ programmeId: 9, propertyId: 1, ownerId: 11, state: "INTERESTED" });
    h.user = ADMIN; expect((await request(app).post(`${BASE}/status`).send({ to: "JOINING" })).status).toBe(200);
    await vi.waitFor(() => expect(h.notifyUser.mock.calls).toEqual([[50, "sales_programme_terms", expect.objectContaining({ count: 1 })]]));
    h.user = OWNER; expect((await join()).status).toBe(200);
    await vi.waitFor(() => expect(h.notifyUser.mock.calls[1]).toEqual([50, "sales_programme_joined", expect.objectContaining({ propertyTitle: "Stay 1", bonus: "TSh 20,000" })]));
    expect(JSON.stringify(h.notifyUser.mock.calls[1])).not.toMatch(/percent|\*\*\*|CRDB Bank/);
  });

  it("opens joining only when nothing is missing, and tells the owners who said yes", async () => {
    Object.assign(h.t.eventProgramme[0], { status: "INVITING", joiningAt: null, joinBy: day(50) });
    h.t.eventProgrammeInterest.push({ programmeId: 9, propertyId: 1, ownerId: 11, state: "INTERESTED" }, { programmeId: 9, propertyId: 2, ownerId: 12, state: "DECLINED" });
    const open = () => request(app).post(`${BASE}/status`).send({ to: "JOINING" });
    expect((await open()).body.error).toMatch(/14 days/);
    h.t.eventProgramme[0].joinBy = day(40); h.grant = false; expect((await open()).body.require2fa).toBe(true); h.grant = true;
    // The same event may not already stand as an ordinary page on these days.
    h.t.salesEvent.push({ ...h.t.salesEvent[0], id: 8, publicKey: "f".repeat(20), slug: "tembea-2" }); expect((await open()).body.error).toMatch(/normal event page/); h.t.salesEvent.pop();
    expect(h.t.salesEvent[0].kind).not.toBe("PROGRAMME");
    expect((await open()).status).toBe(200);
    // From now on the event says so itself.
    expect(h.t.salesEvent[0].kind).toBe("PROGRAMME");
    await vi.waitFor(() => expect(h.notifyOwner.mock.calls.map((c) => [c[0], c[1]])).toEqual([[11, "event_programme_terms"]]));
  });

  it("holds the terms still while owners join, but may move the last day", async () => {
    const { settings } = h.t.eventProgramme[0], save = (body: any) => request(app).put(BASE).send({ title: "TEMBEA USHINDE na CRDB", settings, ...body });
    expect((await save({ settings: { ...settings, routeMonths: 12 } })).status).toBe(409); expect((await save({ title: "Another run" })).status).toBe(409);
    expect((await save({ joinBy: addDays(todayEat(), 55) })).status).toBe(409);
    expect((await save({ joinBy: addDays(todayEat(), 45), settings: { ...settings, entryFee: 35000 } })).status).toBe(200);
    expect((await request(app).put(`${BASE}/sponsors`).send({ sponsors: [] })).status).toBe(409);
    expect((await request(app).put(`${BASE}/sponsors`).send({ sponsors: [{ name: "CRDB Bank", role: "BANK", provider: "CRDB" }, { name: "Yas", role: "WALLET", provider: "yas" }] })).status).toBe(200);
    expect(h.t.eventProgrammeSponsor.find((s) => s.role === "BANK").signedOn).toBeTruthy();
    expect((await request(app).delete(`${BASE}/sponsors/BANK/contract`)).status).toBe(409);
  });

  it("removes a place with a reason, and closing ends every place", async () => {
    h.user = OWNER; await join(); h.user = ADMIN;
    expect((await request(app).get(BASE)).body.owners[0]).toMatchObject({ state: "JOINED", percent: 5, paidTo: "CRDB Bank" });
    expect((await request(app).post(`${BASE}/status`).send({ to: "INVITING", reason: "not ready yet" })).status).toBe(409);
    expect((await request(app).post(`${BASE}/owners/${propertyRef(1)}/remove`).send({ reason: "Rooms were closed" })).status).toBe(200);
    expect(h.t.eventProgrammeProperty[0].state).toBe("REMOVED");
    h.user = OWNER; expect((await request(app).get(`${at()}/join`)).body.code).toBe("REMOVED");
    h.t.eventProgrammeProperty = []; await join(); h.user = ADMIN; h.notifyOwner.mockClear();
    expect((await request(app).post(`${BASE}/status`).send({ to: "CLOSED", reason: "Event cancelled" })).status).toBe(200);
    expect(h.t.eventProgrammeProperty[0].state).toBe("ENDED"); expect(h.notifyOwner).toHaveBeenCalledWith(11, "event_programme_ended", expect.anything());
  });
});

describe("an owner with guests coming", () => {
  it("cannot leave until they have been", async () => {
    await join();
    h.t.eventOrder = [{ id: 1, programmeId: 9, propertyId: 1, bookingId: 5, state: "PAID" }]; h.t.booking = [{ id: 5, propertyId: 1, status: "CONFIRMED", checkOut: day(62) }];
    h.db.eventOrder = { ...table("eventOrder"), findMany: async () => h.t.eventOrder }; h.db.booking = table("booking");
    expect((await request(app).post(`${at()}/leave`)).body.code).toBe("GUESTS_COMING");
    h.t.booking[0].status = "CANCELED";
    expect((await request(app).post(`${at()}/leave`)).status).toBe(200);
    delete h.db.eventOrder; delete h.db.booking;
  });
});
