import { describe, expect, it, vi } from "vitest";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));

import { METRICS, METRIC_KEYS, canonicalJson, eatMonthOf, goalProgress, monthsBetween, sealBlocker, sealHash, shiftMonth } from "./companyMetrics.js";

describe("company metrics: months", () => {
  it("uses EAT months", () => {
    // 31 Dec 22:00 UTC is already 1 Jan in Dar es Salaam.
    expect(eatMonthOf(new Date("2026-12-31T22:00:00Z"))).toBe("2027-01");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(monthsBetween("2026-11", "2027-02")).toBe(3);
  });
});

describe("company metrics: sealing rules", () => {
  const now = new Date("2026-12-18T09:00:00Z");
  it("seals only ended months, after the 3rd, in order", () => {
    expect(sealBlocker("2026-12", now, [])).toMatch(/after it has ended/);
    expect(sealBlocker("2026-11", now, [])).toBeNull();
    expect(sealBlocker("2026-11", new Date("2026-12-02T09:00:00Z"), [])).toMatch(/3rd/);
    expect(sealBlocker("2026-11", now, ["2026-11"])).toMatch(/already sealed/);
    expect(sealBlocker("2026-10", now, ["2026-09"])).toBeNull();
    expect(sealBlocker("2026-11", now, ["2026-09"])).toMatch(/Seal 2026-10 first/);
    expect(sealBlocker("2026-08", now, ["2026-09"])).toMatch(/later month/);
  });
});

describe("company metrics: seal hash", () => {
  it("is the same whatever the key order, and changes with any value", () => {
    const a = { month: "2026-11", figures: { values: { revenue: { value: 10, basis: "RECORDED" } } } };
    const b = { figures: { values: { revenue: { basis: "RECORDED", value: 10 } } }, month: "2026-11" };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(sealHash(a)).toBe(sealHash(b));
    expect(sealHash({ ...a, month: "2026-10" })).not.toBe(sealHash(a));
    expect(sealHash(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("company metrics: goal progress", () => {
  it("measures from the baseline to the target", () => {
    expect(goalProgress("AT_LEAST", 100, 200, 150)).toEqual({ progress: 0.5, reached: false });
    expect(goalProgress("AT_LEAST", 100, 200, 250)).toEqual({ progress: 1.5, reached: true });
    expect(goalProgress("AT_LEAST", 100, 200, 50)).toEqual({ progress: 0, reached: false });
    expect(goalProgress("AT_MOST", 30, 20, 25)).toEqual({ progress: 0.5, reached: false });
    expect(goalProgress("AT_MOST", 30, 20, 18).reached).toBe(true);
    expect(goalProgress("AT_LEAST", null, 200, 50)).toEqual({ progress: 0.25, reached: false });
    expect(goalProgress("AT_LEAST", 100, 200, null)).toEqual({ progress: null, reached: false });
  });
});

describe("company metrics: catalogue", () => {
  it("has unique keys and a formula for every metric", () => {
    expect(METRIC_KEYS.size).toBe(METRICS.length);
    for (const m of METRICS) expect(m.formula.length).toBeGreaterThan(5);
    for (const k of ["revenue", "net", "coverage", "cash", "runwayMonths", "valuation", "revenue.accommodation"]) expect(METRIC_KEYS.has(k)).toBe(true);
  });
});
