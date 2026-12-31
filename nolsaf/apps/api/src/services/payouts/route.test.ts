import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: {} as any, t: {} as Record<string, any[]>, waits: new Map<number, Date>(), challenges: [] as any[], paidTo: [] as number[] }));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("./recovery.js", () => ({ openRecoveryTotal: async () => h.t.debt?.[0]?.amount ?? 0, recoveredFromClaim: async () => 0, ensureRecoveryDeduction: vi.fn() }));
vi.mock("./senderSwitch.js", () => ({ disbursementSendingEnabled: () => true }));
vi.mock("./ownerPayoutControl.js", () => ({ HOLD_OWNER_MESSAGE: "paused", loadOwnerPayoutControl: async () => ({ hold: null }) }));
vi.mock("./ownerWithdrawalLimit.js", () => ({ assertOwnerWithdrawalAmount: () => undefined, lockOwnerWithdrawalDay: async () => undefined, ownerWithdrawalAllowance: async () => ({ limit: 9e9, used: 0, remaining: 9e9, end: null }) }));
vi.mock("./ledger.js", () => ({ requestDisbursement: vi.fn(), approveDisbursementAutomatically: vi.fn() }));
vi.mock("../../lib/passkeyAssertion.js", () => ({ passkeyConfirmOptions: async () => ({ publicKey: {}, challengeHash: "ph" }), verifyPasskeyConfirmation: async () => true }));
vi.mock("../../lib/notifications.js", () => ({ notifyAdmins: vi.fn(), notifyOwner: vi.fn() }));
vi.mock("./withdrawal.js", () => ({
  assertWithdrawalOtpUnlocked: async () => undefined, codeMatches: () => true, deliverCode: vi.fn(), recordWrongWithdrawalCode: vi.fn(),
  loadOwnerContact: async () => ({ phone: "255700000111", phoneVerifiedAt: new Date(0) }), maskDestination: (p: string, n: string) => `${p} ***${n.slice(-3)}`, withdrawalAccountFingerprint: (a: any) => `${a.id}|${a.provider}|${a.accountNumber}`,
  WithdrawalError: class extends Error { constructor(readonly code: string, message: string) { super(message); } },
}));
vi.mock("./release.js", async (original) => ({ ...(await original<any>()), payoutReleaseEnabled: () => true, loadReleaseContext: async (r: any) => r, decideRelease: () => ({ next: "AVAILABLE", reason: null }) }));

import { confirmAmountWithdrawal, startAmountWithdrawal } from "./partialWithdrawal.js";
import { assessDisbursementRisk, isAutoLaneRisk, scoreLevel } from "./riskScoring.js";
import { MAX_OUTAGES, agreedAccount, onFallback, payoutTargets, routeOfSource, routeOver, routesOf } from "./route.js";
import { payoutAccountRef } from "../../lib/salesReference.js";

const value = (v: any) => (v instanceof Date ? v.getTime() : v);
const fits = (row: any, where: any = {}): boolean => Object.entries(where).every(([key, want]: [string, any]) => {
  if (key === "OR" || key === "type") return true;
  if (want && typeof want === "object" && !(want instanceof Date)) {
    if ("is" in want) return key === "payoutAccount" ? fits(h.t.payoutAccount.find((a) => a.id === row.payoutAccountId) ?? {}, want.is) : true;
    return Object.entries(want).every(([op, x]: [string, any]) => op === "in" ? x.includes(row[key]) : op === "not" ? value(row[key]) !== value(x) : op === "gte" ? value(row[key]) >= value(x) : op === "lte" ? value(row[key]) <= value(x) : op === "gt" ? value(row[key]) > value(x) : op === "lt" ? value(row[key]) < value(x) : true);
  }
  return want === undefined || (value(row[key]) ?? null) === value(want);
});
const table = (name: string) => ({
  findMany: async (q: any = {}) => h.t[name].filter((r) => fits(r, q.where)).sort((a, b) => (name === "eventProgrammeProperty" ? value(b.joinedAt) - value(a.joinedAt) : 0)), findFirst: async (q: any) => h.t[name].find((r) => fits(r, q.where)) ?? null, findUnique: async (q: any) => h.t[name].find((r) => fits(r, q.where)) ?? null,
  count: async (q: any = {}) => h.t[name].filter((r) => fits(r, q.where)).length, groupBy: async () => [], aggregate: async () => ({ _sum: { grossAmount: null }, _avg: { amount: null }, _count: 0 }),
  create: async ({ data }: any) => { const row = { id: h.t[name].length + 900, attempts: 0, usedAt: null, createdAt: new Date(), ...data }; h.t[name].push(row); return row; }, createMany: async ({ data }: any) => { h.t[name].push(...data); return { count: data.length }; },
  updateMany: async ({ where, data }: any) => { const hit = h.t[name].filter((r) => fits(r, where)); hit.forEach((r) => Object.assign(r, data)); return { count: hit.length }; },
});

const NOW = new Date("2027-03-01T09:00:00Z"), OLD = new Date("2026-01-01T00:00:00Z"), d = (day: string) => new Date(`${day}T00:00:00Z`);
const USUAL = 201, CRDB = 200, HOTEL = 1, LODGE = 2;
const account = (id: number, provider: string, more = {}) => ({ id, userId: 11, type: "BANK", provider, accountNumber: `0150${id}456`, accountName: "ASHA MRISHO", isVerified: true, isActive: false, isDefault: false, destinationChangedAt: OLD, createdAt: OLD, ...more });
const joined = (more = {}) => ({ id: 50, programmeId: 9, propertyId: HOTEL, ownerId: 11, state: "JOINED", provider: "CRDB", payoutAccountId: CRDB, routeStartsOn: d("2026-12-20"), routeEndsOn: d("2027-11-07"), joinedAt: d("2026-12-20"), ...more });

beforeEach(() => {
  h.t = {
    payoutAccount: [account(CRDB, "CRDB"), account(USUAL, "vodacom", { isActive: true, isDefault: true, type: "MOBILE_MONEY" })],
    eventProgramme: [{ id: 9, title: "TEMBEA USHINDE", calledOffAt: null }], eventProgrammeSponsor: [{ programmeId: 9, name: "CRDB Bank", role: "BANK", provider: "CRDB", signedOn: d("2026-12-01"), contractEndsOn: d("2027-12-31") }],
    eventProgrammeProperty: [joined()], eventProgrammeWatch: [],
    property: [{ id: HOTEL, ownerId: 11, status: "APPROVED", title: "Karume" }, { id: LODGE, ownerId: 11, status: "APPROVED", title: "Lodge" }],
    booking: [{ id: 71, propertyId: HOTEL }, { id: 72, propertyId: LODGE }],
    payoutRelease: [{ id: 81, status: "AVAILABLE", ownerId: 11, sourceId: 91, bookingId: 71, releaseAt: OLD }, { id: 82, status: "AVAILABLE", ownerId: 11, sourceId: 92, bookingId: 72, releaseAt: OLD }],
    invoice: [{ id: 91, ownerId: 11, netPayable: 100_000, status: "DRAFT", booking: { propertyId: HOTEL } }, { id: 92, ownerId: 11, netPayable: 60_000, status: "DRAFT", booking: { propertyId: LODGE } }],
    payoutWithdrawalAllocation: [], payoutWithdrawalChallenge: [], disbursement: [], ownerPayoutRecovery: [], auditLog: [], systemSetting: [], adminAudit: [], debt: [],
  };
  for (const name of Object.keys(h.t)) h.db[name] = table(name);
  h.db.$transaction = async (work: any) => work(h.db);
});

const withdraw = async (amount: number, balance?: number, now = NOW) => {
  const asked = await startAmountWithdrawal(11, amount, now, balance ? payoutAccountRef(balance) : undefined);
  await confirmAmountWithdrawal(11, asked.challengeRef, { passkey: {} }, now);
  const row = h.t.payoutWithdrawalChallenge.find((c) => c.reference === asked.challengeRef);
  return { to: row.payoutAccountId, stays: row.releaseIds, shown: asked.destination };
};

describe("which account a place is paid into", () => {
  it("pays the joined place to the sponsor's account and the other as before, before, during and after the route", async () => {
    expect(await withdraw(60_000)).toEqual({ to: USUAL, stays: [82], shown: "vodacom ***456" });
    h.t.payoutWithdrawalChallenge = [];
    expect(await withdraw(100_000, CRDB)).toEqual({ to: CRDB, stays: [81], shown: "CRDB ***456" });
    const at = async (when: string) => (await payoutTargets(11, account(USUAL, "vodacom") as any, new Date(when))).of(HOTEL)?.id;
    expect(await at("2026-12-19T20:59:00Z")).toBe(USUAL);
    expect(await at("2026-12-19T21:01:00Z")).toBe(CRDB);
    // The last day counts whole, in Dar es Salaam: midnight there is 21:00 the evening before in London.
    expect(await at("2027-11-07T20:59:00Z")).toBe(CRDB);
    expect(await at("2027-11-07T21:01:00Z")).toBe(USUAL);
  });

  it("never lets one balance be taken into the other account", async () => {
    await expect(startAmountWithdrawal(11, 100_000, NOW, payoutAccountRef(USUAL))).rejects.toThrow(/TZS 60,000 is ready for vodacom/);
    await expect(startAmountWithdrawal(11, 50_000, NOW, payoutAccountRef(999))).rejects.toMatchObject({ code: "CHANGED" });
  });

  it("refuses a confirmed amount when the account stopped being the destination before the code came", async () => {
    const asked = await startAmountWithdrawal(11, 100_000, NOW, payoutAccountRef(CRDB));
    h.t.eventProgramme[0].calledOffAt = NOW;
    await expect(confirmAmountWithdrawal(11, asked.challengeRef, { passkey: {} }, NOW)).rejects.toMatchObject({ code: "CHANGED" });
  });

  it("keeps back a debt once, from the balance chosen first and then from the other", async () => {
    h.t.debt = [{ amount: 30_000 }]; h.t.ownerPayoutRecovery = [{ ownerId: 11, status: "OPEN", amount: 30_000, recoveredAmount: 0 }];
    const asked = await startAmountWithdrawal(11, 90_000, NOW, payoutAccountRef(CRDB)), plan = h.t.payoutWithdrawalChallenge[0].allocationPlan;
    expect(plan.map((p: any) => [p.releaseId, p.grossAmount, p.recoveryDeduction])).toEqual([[81, 100_000, 10_000], [82, 20_000, 20_000]]);
    expect(asked).toMatchObject({ total: 90_000, recoveryDeduction: 30_000 });
    await expect(startAmountWithdrawal(11, 100_000, NOW, payoutAccountRef(CRDB))).resolves.toBeTruthy();
    h.t.debt = [{ amount: 70_000 }];
    await expect(startAmountWithdrawal(11, 100_000, NOW, payoutAccountRef(CRDB))).rejects.toThrow(/after an earlier refund/);
  });

  it("ends when the event is called off, the place is sold, or the sponsor's contract ends, and rests after a day of failures", async () => {
    const facts = () => ({ row: h.t.eventProgrammeProperty[0], programme: h.t.eventProgramme[0], property: h.t.property[0], sponsor: h.t.eventProgrammeSponsor[0], watch: null }), today = "2027-03-01";
    expect(routeOver(facts(), today)).toBeNull();
    h.t.property[0].ownerId = 12; expect(routeOver(facts(), today)).toBe("SOLD"); expect((await routesOf({ ownerId: 11 }, NOW)).size).toBe(0); h.t.property[0].ownerId = 11;
    h.t.eventProgrammeSponsor[0].contractEndsOn = d("2027-02-28"); expect(routeOver(facts(), today)).toBe("CONTRACT"); h.t.eventProgrammeSponsor[0].contractEndsOn = d("2027-12-31");
    h.t.eventProgramme[0].calledOffAt = NOW; expect(routeOver(facts(), today)).toBe("OFF"); h.t.eventProgramme[0].calledOffAt = null;
    expect(onFallback(new Date(NOW.getTime() - 23 * 3_600_000), NOW)).toBe(false);
    h.t.eventProgrammeWatch = [{ joinId: 50, failingSince: new Date(NOW.getTime() - 25 * 3_600_000), routeEndedAt: null }];
    expect(await withdraw(160_000)).toMatchObject({ to: USUAL, stays: [81, 82] });
    // With no other account of their own, the money waits for the sponsor's rather than having nowhere to go.
    expect((await payoutTargets(11, null, NOW)).of(HOTEL)?.id).toBe(CRDB);
    expect(MAX_OUTAGES).toBe(3);
  });

  it("follows the first sponsor while a second event only hosts, and the newest agreement with the same one", async () => {
    h.t.eventProgramme.push({ id: 10, title: "Second run", calledOffAt: null }); h.t.eventProgrammeSponsor.push({ programmeId: 10, name: "NMB Bank", role: "BANK", provider: "NMB", signedOn: d("2027-01-01"), contractEndsOn: d("2028-12-31") });
    h.t.eventProgrammeProperty.push(joined({ id: 51, programmeId: 10, joinedAt: d("2027-02-01") }));
    expect((await routesOf({ ownerId: 11 }, NOW)).get(HOTEL)).toMatchObject({ joinId: 50, event: "TEMBEA USHINDE", until: "2027-11-07" });
    h.t.eventProgrammeSponsor[1].provider = "CRDB"; h.t.eventProgrammeProperty[1].routeEndsOn = d("2028-02-01");
    expect((await routesOf({ ownerId: 11 }, NOW)).get(HOTEL)).toMatchObject({ joinId: 51, until: "2028-02-01" });
  });

  it("holds staff to the same account, and lets a confirmed withdrawal finish on it", async () => {
    expect((await routeOfSource("OWNER_INVOICE", 91, NOW))?.account.id).toBe(CRDB);
    expect(await routeOfSource("OWNER_INVOICE", 92, NOW)).toBeNull();
    expect((await agreedAccount(11, CRDB))?.id).toBe(CRDB);
    expect(await agreedAccount(12, CRDB)).toBeNull(); expect(await agreedAccount(11, USUAL)).toBeNull();
  });

  it("works as before while the event tables are not there", async () => {
    delete h.db.eventProgrammeProperty;
    expect(await withdraw(160_000)).toMatchObject({ to: USUAL, stays: [81, 82] });
    h.db.eventProgrammeProperty = { findMany: async () => { throw Object.assign(new Error("no table"), { code: "P2021" }); } };
    expect((await routesOf({ ownerId: 11 }, NOW)).size).toBe(0);
  });
});

describe("a second account and the takeover rule", () => {
  const score = (accountId: number, changed = OLD) => assessDisbursementRisk({ id: 0, sourceType: "OWNER_WITHDRAWAL", sourceId: 1, amount: 50_000 as any, currency: "TZS", payoutAccountId: accountId, approvedAt: NOW, createdAt: NOW }, { ...account(accountId, "x"), destinationChangedAt: changed } as any, { reviewThresholdTzs: null, dailyCapPerPayeeTzs: null, recentChangeHours: 72 });
  it("sends a second payout to an agreed account through the automatic lane, both ways", async () => {
    h.t.disbursement = [{ id: 1, status: "PAID", payoutAccountId: USUAL }];
    const there = await score(CRDB); expect(there.flags).toContain("AGREED_EVENT_ACCOUNT"); expect(isAutoLaneRisk(there)).toBe(true);
    h.t.disbursement = [{ id: 1, status: "PAID", payoutAccountId: CRDB }];
    const back = await score(USUAL); expect(back.flags).toContain("AGREED_EVENT_ACCOUNT"); expect(isAutoLaneRisk(back)).toBe(true);
  });
  it("still stops the same move without an agreement, or to an account changed within 72 hours", async () => {
    h.t.disbursement = [{ id: 1, status: "PAID", payoutAccountId: USUAL }];
    const fresh = await score(CRDB, new Date(NOW.getTime() - 3_600_000)); h.t.payoutAccount[1].createdAt = OLD;
    expect(fresh.flags).not.toContain("AGREED_EVENT_ACCOUNT"); expect(isAutoLaneRisk(fresh)).toBe(false);
    h.t.eventProgrammeProperty = [];
    const plain = await score(CRDB); expect(plain.flags).toContain("PAYEE_HAS_PRIOR_PAYOUT_ELSEWHERE"); expect(isAutoLaneRisk(plain)).toBe(false);
    expect(scoreLevel(["RECENT_ACCOUNT_CHANGE", "PAYEE_HAS_PRIOR_PAYOUT_ELSEWHERE"])).toBe("CRITICAL");
  });
});
