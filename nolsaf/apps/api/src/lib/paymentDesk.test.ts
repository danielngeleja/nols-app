import { describe, expect, it, vi } from "vitest";
vi.mock("./customerBookingReference.js", () => ({ customerBookingReference: (id: number) => `bk_${id}` }));
import { claimsToSend, claimsWithTransfer, countLost, kindOfLoose, lostOf, periodStart, readDesk, type Loose } from "./paymentDesk.js";

const loose = (over: Partial<Loose>): Loose => ({ id: 1, provider: "AZAMPAY", tenancy: null, event: null, plan: null, dealt: null, ...over });
describe("money with no owner", () => {
  it("counts a payment whose names were all saved as empty", () => {
    // How MySQL and MariaDB return a field stored as JSON null. The old rule missed exactly these.
    expect(kindOfLoose(loose({ plan: "null" }))).toBe("UNKNOWN");
    expect(lostOf([loose({ id: 4, plan: "null" }), loose({ id: 5, plan: "null", dealt: "2026-12-25T00:00:00Z" })])).toEqual([4]);
  });
  it("does not count long stays, venues, rides or plans", () => {
    expect([loose({ tenancy: "ls_1" }), loose({ event: "eh_1" }), loose({ ride: "7" }), loose({ plan: "NRMS-1" }), loose({ provider: "CORALCOMMERCE" })].map(kindOfLoose)).toEqual(["LONG_STAY", "EVENT", "RIDE", "PLAN", "PLAN"]);
  });
});
it("starts a period at midnight in Tanzania", () => {
  const now = Date.parse("2026-12-24T22:30:00Z"); // 01:30 on the 25th
  expect(periodStart("today", now)?.toISOString()).toBe("2026-12-24T21:00:00.000Z");
  expect(periodStart("7", now)?.toISOString()).toBe("2026-12-18T21:00:00.000Z");
  expect(periodStart("all", now)).toBeNull();
});

const at = (day: number) => new Date(Date.UTC(2026, 11, day));
function fake() {
  const none = { findMany: vi.fn(async () => []), count: vi.fn(async () => 0), groupBy: vi.fn(async () => []) };
  const invoice = (id: number, over = {}) => ({ id, invoiceNumber: `OINV-${id}`, status: "APPROVED", total: "200", netPayable: "180", approvedAt: at(id), updatedAt: at(id), bookingId: id, owner: { name: "Juma" }, booking: { guestName: "Asha", property: { title: "Bahari" } }, ...over });
  const claims = [invoice(1), invoice(2), invoice(3)], payout = { id: 9, sourceType: "DRIVER_TRIP", externalReferenceId: "D9", amount: "50", currency: "TZS", status: "REQUESTED", createdAt: at(2), updatedAt: at(2), payoutAccount: { accountName: "Driver", accountNumber: "255712345678" } };
  const pick = (rows: any[], where: any) => { const ids = where?.id?.in ?? where?.AND?.[0]?.id?.in; return ids ? rows.filter((r) => ids.includes(r.id)) : rows; };
  return {
    $queryRaw: vi.fn(async () => []), paymentEvent: none, nrmsBillingStatement: { aggregate: vi.fn(async () => ({ _count: { _all: 1 }, _sum: { amount: "700" } })) },
    invoice: { findMany: vi.fn(async ({ where }: any) => pick(claims, where)), count: vi.fn(async ({ where }: any) => pick(claims, where).length), aggregate: vi.fn(async ({ where }: any) => ({ _count: { _all: pick(claims, where).length }, _sum: { netPayable: 180 * pick(claims, where).length } })) },
    disbursement: { findMany: vi.fn(async ({ where }: any) => (where.sourceType === "OWNER_INVOICE" ? [{ sourceId: 2 }] : where.sourceType === "OWNER_WITHDRAWAL" ? [{ sourceId: 70 }] : [payout])), count: vi.fn(async () => 1), groupBy: vi.fn(async () => [{ currency: "TZS", _count: { _all: 1 }, _sum: { amount: "50" } }]) },
    payoutWithdrawalAllocation: { findMany: vi.fn(async () => [{ invoiceId: 3, challengeId: 70 }]) },
  };
}
describe("money to send", () => {
  it("never offers a claim whose money is already on its way", async () => {
    expect(await claimsToSend(fake())).toEqual([1]);
    expect([...await claimsWithTransfer(fake(), [1, 2, 3])]).toEqual([2, 3]);
  });
  it("lists claims and payouts together, longest wait first, with hidden accounts", async () => {
    const desk = await readDesk(fake(), { view: "SEND", period: "all", q: "", page: 1, size: 15 });
    expect(desk.items.map((row) => row.key)).toEqual(["I1", "P9"]);
    expect(desk).toMatchObject({ total: 2, failed: 1, owed: { count: 1, amount: 700 }, line: { SEND: { count: 2, money: { TZS: 230 } } } });
    expect(desk.items[0]).toMatchObject({ who: "Juma", what: "Bahari", state: "TO_SEND", amount: 180 });
    expect(JSON.stringify(desk)).not.toContain("712345678");
  });
});
it("asks for a person when the guest paid and the booking stayed unpaid, until someone settles it", async () => {
  const db = fake(), findMany = vi.fn(async (_ask: any): Promise<any[]> => [{ id: 21, payload: null }, { id: 22, payload: { dealt: { at: "2026-12-25T00:00:00Z" } } }]);
  const lost = await countLost({ ...db, paymentEvent: { ...db.paymentEvent, findMany } }, Date.parse("2026-12-25T10:00:00Z"));
  expect(lost.ids).toEqual([21]);
  expect(findMany.mock.calls[0][0].where.createdAt.lt.toISOString()).toBe("2026-12-25T09:30:00.000Z");
});
