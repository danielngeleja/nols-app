import { describe, expect, it, vi } from "vitest";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));

import { describeRule, evaluateMilestone, parseRule, periodMonths, type MilestoneRule } from "./companyMilestones.js";

const h = (pairs: Array<[string, number | null]>, key = "coverage") =>
  pairs.map(([month, value]) => ({ month, values: { [key]: { value, basis: "RECORDED" as const } } }));

describe("milestone rules: only the fixed shapes", () => {
  it("accepts the three shapes and refuses the rest", () => {
    expect(parseRule({ shape: "AT_SEAL", metric: "liveSupply", op: "GTE", value: 1000 }).ok).toBe(true);
    expect(parseRule({ shape: "CONSECUTIVE", metric: "coverage", op: "GTE", value: 100, months: 3 }).ok).toBe(true);
    expect(parseRule({ shape: "PERIOD_SUM", metric: "net", op: "GTE", value: 0, period: "QUARTER" }).ok).toBe(true);
    expect(parseRule({ shape: "TICKED", metric: "net", op: "GTE", value: 0 }).ok).toBe(false);
    expect(parseRule({ shape: "AT_SEAL", metric: "madeUp", op: "GTE", value: 1 }).ok).toBe(false);
    expect(parseRule({ shape: "AT_SEAL", metric: "valuation", op: "GTE", value: 1 }).ok).toBe(false);
    expect(parseRule({ shape: "CONSECUTIVE", metric: "coverage", op: "GTE", value: 100, months: 1 }).ok).toBe(false);
    // Percentages and the run rate cannot be added up over months.
    expect(parseRule({ shape: "PERIOD_SUM", metric: "coverage", op: "GTE", value: 100, period: "YEAR" }).ok).toBe(false);
    expect(parseRule({ shape: "PERIOD_SUM", metric: "revenueRunRate", op: "GTE", value: 1, period: "YEAR" }).ok).toBe(false);
    expect(parseRule({ shape: "AT_SEAL", metric: "liveSupply", op: "GTE", value: -1 }).ok).toBe(false);
  });

  it("says the rule in words", () => {
    expect(describeRule({ shape: "CONSECUTIVE", metric: "coverage", op: "GTE", value: 100, months: 3 })).toMatch(/Revenue covers costs at least 100 for 3 sealed months in a row/);
  });
});

describe("milestones are met only by sealed evidence", () => {
  it("threshold at a seal", () => {
    const rule: MilestoneRule = { shape: "AT_SEAL", metric: "liveSupply", op: "GTE", value: 1000 };
    expect(evaluateMilestone(rule, h([["2026-10", 900], ["2026-11", 1001]], "liveSupply")).met).toBe(true);
    expect(evaluateMilestone(rule, h([["2026-10", 1100], ["2026-11", 999]], "liveSupply")).met).toBe(false);
  });

  it("covers its costs: 3 consecutive sealed months", () => {
    const rule: MilestoneRule = { shape: "CONSECUTIVE", metric: "coverage", op: "GTE", value: 100, months: 3 };
    const met = evaluateMilestone(rule, h([["2026-08", 80], ["2026-09", 101], ["2026-10", 110], ["2026-11", 105]]));
    expect(met.met).toBe(true);
    expect(met.evidence.map((e) => e.month)).toEqual(["2026-09", "2026-10", "2026-11"]);
    const broken = evaluateMilestone(rule, h([["2026-09", 101], ["2026-10", 90], ["2026-11", 105]]));
    expect(broken.met).toBe(false);
    expect(broken.progress).toBe("1 of 3 months in a row");
    // A gap in the seals breaks the run.
    expect(evaluateMilestone(rule, h([["2026-07", 120], ["2026-08", 120], ["2026-11", 120]])).met).toBe(false);
  });

  it("first profitable quarter: sum over a complete calendar quarter", () => {
    const rule: MilestoneRule = { shape: "PERIOD_SUM", metric: "net", op: "GTE", value: 1, period: "QUARTER" };
    const q4 = h([["2026-10", -100], ["2026-11", 50], ["2026-12", 200]], "net");
    expect(evaluateMilestone(rule, q4).met).toBe(true);
    // Not judged before the quarter's last month is sealed.
    const partial = evaluateMilestone(rule, q4.slice(0, 2));
    expect(partial.met).toBe(false);
    expect(partial.progress).toMatch(/1 month of the quarter left/);
    expect(evaluateMilestone(rule, h([["2026-10", -300], ["2026-11", 50], ["2026-12", 200]], "net")).met).toBe(false);
    expect(periodMonths("2026-11", "QUARTER")).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(periodMonths("2026-02", "YEAR")).toHaveLength(12);
  });
});
