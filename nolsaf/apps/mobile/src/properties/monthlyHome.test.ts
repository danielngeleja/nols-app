import { describe, expect, it } from "vitest";

import { cardRent, isMonthlyCard, leaseOf } from "./monthlyHome";

const rent = { monthlyRent: 700000, currency: "TZS", inspected: false };
const room = (code: string) => ({ code, label: code, total: 4, monthly: 1 });
const offer = {
  monthlyRent: 1000000, currency: "TZS", minTermMonths: 6, open: true, availableFrom: "2026-12-28", room: room("3BR"),
  options: [
    { room: room("3BR"), monthlyRent: 1000000, availableFrom: "2026-12-28", open: true },
    { room: room("2BR"), monthlyRent: 800000, availableFrom: "2027-02-01", open: false }
  ]
} as never;

describe("homes let by the month", () => {
  it("takes a nightly home that is also let by the month", () => {
    const dual = { rentalMode: "NIGHTLY" as const, longStay: null, monthly: rent, stayView: "month" as const };
    expect(isMonthlyCard(dual)).toBe(true);
    expect(cardRent(dual)?.monthlyRent).toBe(700000);
    expect(isMonthlyCard({ ...dual, stayView: "night" })).toBe(false);
    expect(isMonthlyCard({ rentalMode: "NIGHTLY", longStay: null })).toBe(false);
    expect(isMonthlyCard({ rentalMode: "LONG_STAY", longStay: rent })).toBe(true);
  });
  it("opens a nightly home on its lease only when asked", () => {
    const detail = { rentalMode: "NIGHTLY" as const, longStay: null, monthly: offer };
    expect(leaseOf(detail, false, null)).toBeNull();
    expect(leaseOf(detail, true, null)?.roomCode).toBe("3BR");
  });
  it("uses the chosen unit's own rent, dates and code", () => {
    const lease = leaseOf({ rentalMode: "NIGHTLY", longStay: null, monthly: offer }, true, "2BR");
    expect(lease).toMatchObject({ roomCode: "2BR", terms: { monthlyRent: 800000, availableFrom: "2027-02-01", open: false, minTermMonths: 6 } });
    expect(lease?.options).toHaveLength(2);
  });
  it("keeps a whole home without a room code", () => {
    expect(leaseOf({ rentalMode: "LONG_STAY", longStay: { monthlyRent: 1, currency: "TZS" } as never, monthly: null }, false, null)).toMatchObject({ roomCode: null, options: [] });
  });
});
