import { describe, expect, it } from "vitest";
import { daysAhead, fareMultiplier, inForce, monthInRange, seasonRule, tripRules } from "./nolscopeRules.js";

const rules = [
  { ruleName: "safari-peak", seasonName: "peak", startMonth: 6, endMonth: 10, priceMultiplier: 1.25, priority: 200 },
  { ruleName: "zanzibar-peak", destination: "Zanzibar", seasonName: "peak", startMonth: 12, endMonth: 2, priceMultiplier: 1.3, priority: 200 },
  { ruleName: "rains", seasonName: "off-peak", startMonth: 4, endMonth: 5, priceMultiplier: 0.75, priority: 150 },
  { ruleName: "group", minTravelers: 6, priceMultiplier: 0.9, priority: 120 },
  { ruleName: "late", daysInAdvance: 7, priceMultiplier: 1.15, priority: 130 },
];
const island = { destinationCode: "ZANZIBAR", destinationName: "Zanzibar", region: "Zanzibar" }, park = { destinationCode: "SERENGETI", destinationName: "Serengeti", region: "Northern Circuit" };

describe("NoLScope price rules", () => {
  it("runs a season over the new year", () => {
    expect([12, 1, 2].every((month) => monthInRange(month, 12, 2))).toBe(true);
    expect(monthInRange(3, 12, 2)).toBe(false);
    expect(monthInRange(3, null, 2)).toBe(false);
  });
  it("keeps a place's own season in that place", () => {
    expect(seasonRule(rules, 1, island)?.ruleName).toBe("zanzibar-peak");
    expect(seasonRule(rules, 1, park)).toBeNull();
    expect(seasonRule(rules, 1)).toBeNull();
    expect(seasonRule(rules, 8, island)?.ruleName).toBe("safari-peak");
  });
  it("applies the group and late rules only when they are met", () => {
    expect(tripRules(rules, 2, 30)).toEqual([]);
    expect(tripRules(rules, 6, 3).map((rule) => rule.ruleName)).toEqual(["group", "late"]);
    expect(tripRules(rules, 2, 7)).toEqual([]);
  });
  it("prices the rains as quiet months, not as the peak", () => {
    expect(fareMultiplier(seasonRule(rules, 4), 1.4, 0.8)).toBe(0.8);
    expect(fareMultiplier(seasonRule(rules, 8), 1.4, 0.8)).toBe(1.4);
    expect(fareMultiplier(null, 1.4, 0.8)).toBe(1);
  });
  it("leaves out a rule that has ended, and counts whole days", () => {
    const now = new Date("2026-12-24T09:00:00Z");
    expect(inForce({ ...rules[0], validUntil: "2026-12-01" }, now)).toBe(false);
    expect(inForce(rules[0], now)).toBe(true);
    expect(daysAhead(new Date("2026-12-31"), now)).toBe(7);
    expect(daysAhead(new Date("2026-12-20"), now)).toBe(0);
  });
});
