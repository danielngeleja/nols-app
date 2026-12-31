import { beforeEach, describe, expect, it } from "vitest";
import { accrueEventHostBonus, eventBonusKey, progressOf, runEventHostBonuses } from "../lib/eventPartnerBonus.js";
import { STARTING_SETTINGS } from "../lib/eventProgramme.js";

const NOW = new Date("2027-04-20T09:00:00Z"), ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
let t: Record<string, any[]>;

/** The filters these queries use, over plain rows. */
const value = (v: any) => (v instanceof Date ? v.getTime() : v);
const fits = (row: any, where: any = {}): boolean => Object.entries(where).every(([key, want]: [string, any]) => {
  if (key.includes("_")) return fits(row, want);
  if (want && typeof want === "object" && !(want instanceof Date)) return Object.entries(want).every(([op, x]: [string, any]) => op === "in" ? x.includes(row[key]) : op === "notIn" ? !x.includes(row[key]) : op === "gte" ? value(row[key]) >= value(x) : value(row[key]) <= value(x));
  return want === undefined || value(row[key] ?? null) === value(want);
});
const table = (name: string) => ({
  findMany: async (q: any = {}) => t[name].filter((r) => fits(r, q.where)).sort((a, b) => (q.orderBy?.[0]?.checkOut ? value(a.checkOut) - value(b.checkOut) : 0)), findUnique: async (q: any) => t[name].find((r) => fits(r, q.where)) ?? null,
  create: async ({ data }: any) => { if (data.sourceKey && t[name].some((r) => r.sourceKey === data.sourceKey)) throw Object.assign(new Error("dup"), { code: "P2002" }); const row = { id: t[name].length + 1, ...data }; t[name].push(row); return row; },
});
const db: any = { $transaction: async (work: any) => work(db) };
const stay = (id: number, more: any = {}) => ({ id, propertyId: 1, status: "CHECKED_OUT", checkOut: ago(5), userId: 900 + id, guestPhone: `07550000${id}`, user: { email: `guest${id}@x.co`, phone: null }, cancellationRequests: [], ...more });
const order = (bookingId: number, more: any = {}) => ({ programmeId: 9, propertyId: 1, bookingId, state: "PAID", ...more });

beforeEach(() => {
  const contract = { id: 40, salesPartnerId: 3, status: "ACTIVE", startsAt: ago(300), expiresAt: ago(-300) };
  t = {
    eventProgramme: [{ id: 9, eventId: 7, title: "TEMBEA USHINDE", settings: { ...STARTING_SETTINGS, partnerBonus: 20_000 }, sellingAt: ago(60), calledOffAt: null }], salesEvent: [{ id: 7, status: "LIVE" }],
    eventProgrammeProperty: [{ id: 1, programmeId: 9, propertyId: 1, ownerId: 11, state: "JOINED", joinedAt: ago(80), payoutAccountId: 200 }],
    propertySalesAttribution: [{ id: 30, propertyId: 1, productType: "MARKETPLACE", salesPartnerId: 3, contractId: 40, status: "ACTIVE", attributedAt: ago(100), reassignedAt: null, commissionStartsAt: ago(90), commissionEndsAt: null, contract, salesPartner: { userId: 50 } }],
    salesPartnerProfile: [{ id: 3, userId: 50, phone: "0755111222", payoutAccount: "0755111222", user: { email: "partner@x.co", phone: "0755111222" } }],
    user: [{ id: 11, email: "owner@x.co", phone: "0755333444" }], property: [{ id: 1, owner: { id: 11, email: "owner@x.co", phone: "0755333444" } }],
    payoutAccount: [{ id: 200, userId: 11, isActive: false, accountNumber: "0150999888777" }],
    eventOrder: [order(1)], booking: [stay(1)], salesCommission: [], auditLog: [],
  };
  for (const name of Object.keys(t)) db[name] = table(name);
});
const run = () => runEventHostBonuses(db, {}, NOW), why = async () => (await accrueEventHostBonus(db, 1, NOW)).skippedReason;

describe("the partner's bonus", () => {
  it("is recorded once for the first stay that is over, and waits for an admin like any earning", async () => {
    t.eventOrder.push(order(2)); t.booking.push(stay(2, { checkOut: ago(9) }));
    expect([await run(), await run()]).toEqual([1, 0]);
    expect(t.salesCommission).toEqual([expect.objectContaining({ salesPartnerId: 3, type: "EVENT_HOST_BONUS", status: "VALIDATING", commissionAmount: 20_000, sourceBookingId: 2, sourceKey: eventBonusKey(9, 1), contractId: 40 })]);
    expect((await accrueEventHostBonus(db, 1, NOW)).created).toBe(false); expect(t.salesCommission).toHaveLength(1);
  });

  it("waits until the guest came, left, and the complaint days are over", async () => {
    for (const more of [{ checkOut: ago(1) }, { status: "CONFIRMED" }, { status: "CANCELED" }, { cancellationRequests: [{ status: "SUBMITTED" }] }, { cancellationRequests: [{ status: "REFUNDED" }] }]) { t.booking = [stay(1, more)]; expect(await why()).toBe("NO_STAY_YET"); }
    t.booking = [stay(1)]; t.eventOrder = [order(1, { state: "HELD" })]; expect(await why()).toBe("NO_STAY_YET");
  });

  it("does not count a stay booked by the owner or the partner, but counts the next guest's", async () => {
    t.booking = [stay(1, { userId: 11 })]; expect(await why()).toBe("NO_STAY_YET");
    t.booking = [stay(1, { guestPhone: "+255755333444" })]; expect(await why()).toBe("NO_STAY_YET");
    t.booking = [stay(1, { guestPhone: "255755111222" })]; expect(await why()).toBe("NO_STAY_YET");
    t.eventOrder.push(order(2)); t.booking.push(stay(2)); expect(await run()).toBe(1); expect(t.salesCommission[0].sourceBookingId).toBe(2);
  });

  it("pays nobody who signed or took over the place after it joined, or whose claim is not active", async () => {
    const claim = t.propertySalesAttribution[0];
    for (const change of [{ attributedAt: ago(10) }, { reassignedAt: ago(10) }, { status: "REVOKED" }, { commissionEndsAt: ago(1) }]) { const was = { ...claim }; Object.assign(claim, change); expect(await why()).toBe("NO_ACTIVE_ATTRIBUTION"); Object.assign(claim, was); }
  });

  it("pays nothing without a bonus, for a removed place, or when the event was called off", async () => {
    t.eventProgrammeProperty[0].state = "REMOVED"; expect(await why()).toBe("NOT_JOINED"); t.eventProgrammeProperty[0].state = "ENDED";
    t.eventProgramme[0].calledOffAt = ago(2); expect(await why()).toBe("EVENT_OFF"); expect(await run()).toBe(0); t.eventProgramme[0].calledOffAt = null;
    t.eventProgramme[0].settings = STARTING_SETTINGS; expect(await why()).toBe("NO_BONUS"); expect(await run()).toBe(0);
  });

  it("refuses a partner who is the owner, or shares the event's account", async () => {
    t.salesPartnerProfile[0].payoutAccount = "0150999888777"; await run();
    expect(t.salesCommission[0]).toMatchObject({ status: "REVERSED", reversalReason: expect.stringMatching(/same account/) });
    t.salesCommission = []; t.property[0].owner.phone = "0755111222"; await run(); expect(t.salesCommission[0].status).toBe("REVERSED");
  });

  it("shows the partner how far the place got, and only their own bonus", async () => {
    const look = async (partnerId = 3) => (await progressOf(db, partnerId, t.eventProgrammeProperty, t.propertySalesAttribution, NOW)).get(eventBonusKey(9, 1));
    t.booking = [stay(1, { status: "CONFIRMED", checkOut: ago(-3) })]; expect(await look()).toEqual({ stay: "BOOKED", bonus: null, earns: true });
    t.booking = [stay(1)]; await run(); expect(await look()).toEqual({ stay: "DONE", bonus: "CHECKING", earns: true });
    t.salesCommission[0].status = "PAID"; expect((await look())!.bonus).toBe("PAID"); expect((await look(4))!.bonus).toBeNull();
    t.booking = [stay(1, { status: "CANCELED" })]; expect((await look())!.stay).toBeNull();
  });
});
