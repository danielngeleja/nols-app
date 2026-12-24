import { describe, expect, it } from "vitest";
import { eventHealth, groupHealth, stayHealth, tenancyHealth, tourHealth, tripHealth, type EventFacts, type GroupFacts, type Health, type StayFacts, type TenancyFacts, type TourFacts, type TripFacts } from "./bookingHealth.js";

const now = new Date("2026-12-24T12:00:00Z"), day = (n: number) => new Date(now.getTime() + n * 86_400_000);
const codes = (health: Health) => health.problems.map((problem) => problem.code);
const bill = (status: string, more = {}) => ({ status, receiptNumber: null, paidAt: status === "PAID" ? day(-3) : null, updatedAt: day(-3), ...more });
const stay = (more: Partial<StayFacts>) => stayHealth({ status: "CONFIRMED", checkIn: day(2), checkOut: day(4), updatedAt: day(-1), invoice: bill("PAID"), codeStatus: "ACTIVE", caseStatus: null, claimStatus: null, releaseStatus: null, releaseLane: null, ...more }, now);
const group = (more: Partial<GroupFacts>) => groupHealth({ status: "CONFIRMED", mode: "DEPOSIT", deposit: 100, paid: true, paidAt: day(-1), dueAt: null, hasProperty: true, checkOut: day(4), arrivedAt: null, refundStatus: "NONE", refundDecided: false, payoutStatus: "NONE", updatedAt: day(-1), ...more }, now);
const tour = (more: Partial<TourFacts>) => tourHealth({ status: "CONFIRMED", payment: "PAID", paidAt: day(-2), endDate: day(9), payoutStatus: "NOT_READY", caseStatus: null, updatedAt: day(-1), ...more }, now);
const trip = (more: Partial<TripFacts>) => tripHealth({ status: "CONFIRMED", payment: "PAID", stayPaid: false, hasDriver: true, at: day(3), payoutStatus: null, updatedAt: day(-1), ...more }, now);
const home = (more: Partial<TenancyFacts>) => tenancyHealth({ status: "RESERVED", paidAt: day(-2), moveIn: day(5), movedInAt: null, mismatch: false, payoutStatus: "HELD", cancelledAt: null, refundSplit: false, disputedAt: null, updatedAt: day(-1), ...more }, now);
const event = (more: Partial<EventFacts>) => eventHealth({ status: "CONFIRMED", paidAt: day(-2), endsAt: day(5), payoutStatus: "HELD", depositStatus: "HELD", settledAt: null, updatedAt: day(-1), ...more }, now);

describe("booking health", () => {
  it("lets a healthy booking of every kind through", () => {
    for (const health of [stay({}), group({}), tour({}), trip({}), home({}), event({})]) expect(codes(health)).toEqual([]);
    expect(stay({ status: "NEW", invoice: bill("PENDING"), codeStatus: null }).next).toBe("Guest has to pay");
    expect(codes(stay({ status: "CHECKED_OUT", checkOut: day(-9), claimStatus: "PAID", codeStatus: "USED" }))).toEqual([]);
  });

  it("does not call ordinary cancellations and early steps a problem", () => {
    expect(codes(group({ status: "CANCELED", paid: false, paidAt: null }))).toEqual([]);
    expect(codes(stay({ status: "CANCELED", invoice: bill("PENDING"), codeStatus: "VOID" }))).toEqual([]);
    const looking = group({ status: "PROCESSING", paid: false, paidAt: null, hasProperty: false });
    expect(looking.problems).toEqual([]);
    expect(looking.steps.served.state).toBe("next");
    expect(codes(stay({ status: "CANCELED", caseStatus: "REFUNDED", codeStatus: "VOID" }))).toEqual([]);
  });

  it("finds records that cannot both be true", () => {
    expect(codes(stay({ invoice: bill("PENDING") }))).toEqual(["GOING_WITHOUT_PAYMENT"]);
    expect(codes(stay({ status: "NEW" }))).toEqual(["PAID_NOT_CONFIRMED"]);
    expect(codes(stay({ status: "CANCELED" }))).toEqual(["CODE_STILL_OPEN", "PAID_CANCELLED_NO_CASE"]);
    expect(codes(stay({ claimStatus: "PAID" }))).toEqual(["PAID_OUT_BEFORE_ARRIVAL"]);
    expect(codes(group({ paid: false, paidAt: null }))).toEqual(["GOING_WITHOUT_PAYMENT"]);
    expect(codes(tour({ payment: "PENDING" }))).toEqual(["PAID_DATE_NO_PAYMENT"]);
    expect(codes(trip({ status: "PAYMENT_PENDING", payment: "PENDING", stayPaid: true, hasDriver: false }))).toEqual(["STAY_PAID_TRIP_NOT"]);
    expect(codes(trip({ status: "COMPLETED", at: day(-3) }))).toEqual(["DRIVER_NOT_OWED"]);
    expect(codes(home({ status: "ACTIVE", movedInAt: day(-1), mismatch: true }))).toEqual(["RENT_AMOUNTS_DIFFER"]);
    expect(codes(event({ payoutStatus: "SETTLED" }))).toEqual(["PAID_OUT_BEFORE_ARRIVAL"]);
  });

  it("finds steps whose day has passed", () => {
    expect(codes(stay({ checkOut: day(-2) }))).toEqual(["STAY_OVER_NO_ARRIVAL"]);
    expect(codes(stay({ status: "NEW", codeStatus: null, invoice: bill("PROCESSING") }))).toEqual(["PAYMENT_NEVER_ANSWERED"]);
    expect(codes(trip({ status: "PENDING_ASSIGNMENT", hasDriver: false, at: day(0.5) }))).toEqual(["NO_DRIVER_YET"]);
    expect(codes(tour({ endDate: day(-3) }))).toEqual(["TRIP_OVER_NOT_FINISHED"]);
    expect(codes(home({ moveIn: day(-4) }))).toEqual(["MOVE_IN_OVERDUE"]);
    expect(codes(event({ endsAt: day(-3) }))).toEqual(["EVENT_OVER_NOT_FINISHED"]);
  });
});
