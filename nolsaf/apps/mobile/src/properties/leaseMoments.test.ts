import { describe, expect, it } from "vitest";

import { leaseMoments, leaseMoney, monthCost } from "./leaseMoments";

const terms = {
  monthlyRent: 1_000_000, currency: "TZS", minTermMonths: 6, upfrontMonths: 6, depositAmount: 0, discounts: null,
  minimumLeasePrice: { monthlyRent: 1_000_000, upfrontMonths: 6, tenantFee: 52_800, bookingAmount: 1_052_800, balanceDue: 5_000_000 }
};

describe("lease moments", () => {
  it("splits the total between booking and the keys", () => {
    const [sign, keys, live] = leaseMoments(terms);
    expect([sign.amount, keys.amount, live.amount]).toEqual([1_052_800, 5_000_000, null]);
    expect([sign.covered, keys.covered, live.covered]).toEqual([1, 6, 6]);
    expect((sign.amount ?? 0) + (keys.amount ?? 0)).toBe(leaseMoney(terms).total);
    expect(live.words).toBe("Your 6 months are covered.");
  });
  it("names the deposit apart from the rent, and the months still to pay", () => {
    const [, keys, live] = leaseMoments({ ...terms, upfrontMonths: 3, depositAmount: 500_000, minimumLeasePrice: null });
    expect(keys.amount).toBe(2_500_000);
    expect(keys.words).toContain("2 more months of rent and a deposit of 500,000 TZS");
    expect([live.amount, live.each, live.covered]).toEqual([1_000_000, true, 3]);
    expect(live.words).toContain("other 3 months");
  });
  it("does not hide a deposit nobody told us about", () => {
    const open = { ...terms, upfrontMonths: 1, depositAmount: null, minimumLeasePrice: null };
    expect(leaseMoney(open).total).toBeNull();
    expect(leaseMoments(open)[1]).toMatchObject({ amount: null, words: "You walk through the home first. Ask about a deposit." });
  });
  it("uses the long lease discount", () => {
    expect(leaseMoney({ ...terms, minimumLeasePrice: null, discounts: { m6: 10 } })).toMatchObject({ monthlyRent: 900_000, balance: 4_500_000 });
  });
});

describe("month cost", () => {
  it("adds the bills paid apart", () => {
    const cost = monthCost({ ...terms, utilities: { water: "INCLUDED", electricity: "TENANT", security: "TENANT" }, billEstimates: { electricity: 500_000, security: 300_000 } });
    expect(cost).toMatchObject({ inside: ["Water"], total: 1_800_000, complete: true });
  });
  it("says when a bill has no estimate", () => {
    expect(monthCost({ ...terms, utilities: { water: "TENANT", electricity: "TENANT" }, billEstimates: { water: 20_000 } })).toMatchObject({ total: 1_020_000, complete: false });
    expect(monthCost({ ...terms, utilities: { water: "TENANT" } })).toMatchObject({ total: null, complete: false });
  });
});
