import { describe, expect, it, vi } from "vitest";
process.env.JWT_SECRET ||= "test-secret-for-cancellation-desk-0123456789";
import { cancelStep, cancellationDesk, guestPayment, refundCharges, refundFor } from "./cancellationDesk.js";
import { tourCaseView } from "./tourCaseView.js";
import { HEALTH_NAMES } from "../lib/adminActionCenter.js";
import { readFileSync } from "node:fs";

const at = (day: number) => new Date(Date.UTC(2026, 11, day));
const stay = (id: number, status: string, over: any = {}) => ({ id, status, bookingCode: `CODE${id}`, policyRefundPercent: 100, refundAmount: null, createdAt: at(id), updatedAt: at(id), user: { name: `Guest ${id}`, email: `g${id}@example.test` }, booking: { guestName: null, property: { title: "Hotel" } }, ...over });
const tour = (id: number, status: string) => ({ id, status, resolutionAmount: 90, createdAt: at(id), updatedAt: at(id), booking: { bookingCode: `T${id}`, title: "Safari", guestName: "Tourist", guestEmail: null, currency: "USD", customer: null }, events: [{ data: { refundPercent: 50 } }] });
const desk = (ask: any = {}) => cancellationDesk({ cancellationRequest: { findMany: async () => [stay(1, "REFUND_PENDING", { refundAmount: 813_234 }), stay(2, "SUBMITTED"), stay(3, "REFUNDED"), stay(4, "NEED_INFO")] }, tourCase: { findMany: async () => [tour(5, "APPROVED"), tour(6, "WITHDRAWN")] } }, { size: 10, ...ask });

describe("the guest's payment behind a refund", () => {
  const db = (bills: any[], event: any = null, moves: any[] = []) => ({ bookingRelocation: { findMany: vi.fn(async () => moves) }, invoice: { findMany: vi.fn(async () => bills) }, paymentEvent: { findFirst: vi.fn(async () => event) } });
  it("never reads the owner's payout claim", async () => {
    const fake = db([{ total: 100, status: "PAID", paymentRef: "ref", paymentMethod: "BANK", receiptNumber: null, paidAt: null }]);
    expect(await guestPayment(fake, 1)).toMatchObject({ paid: 100, proved: true, reference: "ref", method: "BANK" });
    expect(JSON.stringify((fake.invoice.findMany.mock.calls as any)[0][0].where)).toContain('"startsWith":"OINV-"');
  });
  it("uses the paid bill, not a newer unpaid attempt, and needs proof", async () => {
    const bills = [{ total: 5, status: "CANCELED", paymentRef: null }, { total: 100, status: "CUSTOMER_PAID", paymentRef: null }];
    expect(await guestPayment(db(bills), 1)).toMatchObject({ paid: 100, proved: false });
    expect(await guestPayment(db(bills, { eventId: "ev", provider: "AZAMPAY", createdAt: at(1) }), 1)).toMatchObject({ paid: 100, proved: true, reference: "ev", method: "AZAMPAY" });
  });
  it("does not refund twice what a moved guest already gets back", async () => {
    const moves = [{ bookingId: 1, settlement: { paid: 100, agreedTotal: 80, estimatedOwnerNet: 72, reconciledAt: null } }];
    expect(await guestPayment(db([{ total: 100, status: "PAID", paymentRef: "ref" }], null, moves), 1)).toMatchObject({ paid: 80 });
  });
  it("works out the refund and leaves old and free cancellations without charges", () => {
    expect([refundFor(813_234, 100), refundFor(99.99, 50), refundFor(100, null)]).toEqual([813_234, 50, 0]);
    expect(refundCharges({ refund: 100_000, provider: "BANK", rule: "PARTIAL_50_96H", bookedAt: at(1) }).netRefundAmount).toBe(75_000);
    expect(refundCharges({ refund: 100_000, provider: "BANK", rule: "FREE_24H_72H", bookedAt: at(1) }).netRefundAmount).toBe(100_000);
    expect(refundCharges({ refund: 100_000, provider: "BANK", rule: "PARTIAL_50_96H", bookedAt: new Date("2026-02-01") }).netRefundAmount).toBe(100_000);
  });
});

describe("the cancellation list", () => {
  it("counts everything while the list is narrowed, open work first", async () => {
    const all = await desk();
    expect(all).toMatchObject({ services: { stays: 4, tours: 2 }, steps: { asked: 1, guest: 1, refund: 2, refunded: 1, closed: 1 }, owed: { TZS: 813_234, USD: 90 }, found: 6 });
    expect(all.items.map((row) => row.code)).toEqual(["CODE1", "CODE2", "CODE4", "T5", "T6", "CODE3"]);
    const narrowed = await desk({ step: "refund", q: "guest 1" });
    expect(narrowed.steps).toEqual(all.steps);
    expect(narrowed.items.map((row) => row.code)).toEqual(["CODE1"]);
    expect(await desk({ service: "tours" })).toMatchObject({ found: 2, owed: { USD: 90 } });
  });
  it("sends no record number and no email", async () => {
    const text = JSON.stringify(await desk());
    expect(text).not.toContain('"id"');
    expect(text).not.toContain("example.test");
  });
  it("knows every status", () => {
    expect(["ELIGIBLE", "ESCALATED", "NEED_INFO", "RESOLVED", "REJECTED", "CLOSED"].map(cancelStep)).toEqual(["asked", "review", "guest", "refunded", "refused", "closed"]);
  });
});

it("has a name for every booking problem the check can raise", () => {
  const source = readFileSync("src/lib/bookingHealth.ts", "utf8");
  const codes = [...source.matchAll(/(?:wrong|late)\("([A-Z_]+)"/g)].map((match) => match[1]);
  expect(codes.length).toBeGreaterThan(20);
  expect(codes.filter((code) => !HEALTH_NAMES[code])).toEqual([]);
});

describe("one tour cancellation", () => {
  const base = { id: 1, status: "UNDER_REVIEW", description: "Sick", resolution: null, resolutionAmount: null, createdAt: at(1), updatedAt: at(1), booking: { grossAmount: 1_000, currency: "TZS", paymentStatus: "PAID", payoutStatus: "ADVANCE_PAID", paymentProvider: "CORALCOMMERCE", metadata: { tourCancellationPolicy: { version: "2026-07-12" } }, financialTransactions: [] as any[] }, events: [{ type: "ELIGIBILITY_CALCULATED", createdAt: at(1), data: { refundPercent: 50, eligibilityCode: "PARTIAL_50", operatorResponseDueAt: at(5).toISOString() } }, { type: "OPERATOR_NOTIFIED", createdAt: at(2) }] as any[] };
  it("previews the refund and says who is still to answer", () => {
    expect(tourCaseView(base, at(3))).toMatchObject({ step: "review", refund: 500, payment: { paid: 1_000, proved: true }, operator: { waiting: true, paidOut: true, answeredAt: null } });
    expect(tourCaseView({ ...base, events: [...base.events, { type: "OPERATOR_RECEIVED", createdAt: at(3) }] }, at(3)).operator.waiting).toBe(false);
    expect(tourCaseView(base, at(6)).operator.waiting).toBe(false);
  });
  it("counts only what an operator still owes after offsets", () => {
    const debt = { kind: "PAYOUT_RECOVERY", status: "PENDING", amount: 300, metadata: { offsetApplied: 120 } };
    expect(tourCaseView({ ...base, booking: { ...base.booking, financialTransactions: [debt] } }).recovery).toMatchObject({ amount: 300, left: 180, open: true });
  });
  it("is finished when nothing goes back", () => {
    expect(tourCaseView({ ...base, status: "APPROVED", resolutionAmount: 0 }).step).toBe("closed");
    expect(tourCaseView({ ...base, status: "APPROVED", resolutionAmount: 10 }).step).toBe("refund");
  });
});
