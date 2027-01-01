import { describe, expect, it } from "vitest";

import { activityPrice, costRows, dayRanges, NATIONALITIES, todayIso, tripDate } from "./trip";

describe("trip calculator", () => {
  it("counts the days through the trip", () => expect(dayRanges([{ code: "A", days: 1 }, { code: "B", days: 3 }])).toEqual(["Day 1", "Day 2 to 4"]));
  it("prices an activity for each adult, but a vehicle once", () => {
    expect(activityPrice({ basePrice: 50, priceUnit: null }, 3)).toBe(150);
    expect(activityPrice({ basePrice: 200, priceUnit: "per-vehicle" }, 3)).toBe(200);
  });
  it("puts the largest cost first and keeps the small ones together", () => {
    const { rows, small } = costRows({ breakdown: { visa: { total: 100 }, parkFees: { total: 300 }, transport: { total: 0 }, activities: { total: 200 }, accommodation: { total: 400 }, tips: { total: 0 }, travelInsurance: { total: 0 }, serviceCharge: { total: 0 } } });
    expect(rows.map(({ key, share }) => [key, share])).toEqual([["accommodation", 40], ["parks", 30], ["activities", 20], ["other", 10]]);
    expect(small).toEqual([{ name: "Visa", amount: 100 }]);
  });
  it("starts today in East Africa", () => { expect(todayIso(Date.parse("2026-12-31T22:00:00Z"))).toBe("2027-01-01"); expect(tripDate("2027-01-01")).toMatch(/^Fri,? 1 Jan$/); });
  it("keeps every passport once, Tanzania first", () => { expect(NATIONALITIES[0].code).toBe("TZ"); expect(new Set(NATIONALITIES.map(({ code }) => code)).size).toBe(36); });
});
