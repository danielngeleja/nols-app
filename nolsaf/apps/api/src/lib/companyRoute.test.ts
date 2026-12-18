import { describe, expect, it, vi } from "vitest";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));

import type { MonthFigures } from "./companyMetrics.js";
import {
  DEFAULT_THRESHOLDS, ackHolds, evaluateSignals, forecastSeries, goalRoutes, neededGrowth, percentile, resolveThresholds, routeStatus,
  type SignalInput,
} from "./companyRoute.js";

const months = (from: string, count: number) => {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  for (let i = 0; i < count; i++) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
};

describe("forecast", () => {
  it("refuses with fewer than 4 sealed months", () => {
    const f = forecastSeries([{ month: "2026-08", value: 100 }, { month: "2026-09", value: 110 }, { month: "2026-10", value: 121 }], "2027-06");
    expect(f.ok).toBe(false);
    if (!f.ok) expect(f.reason).toMatch(/Not enough history: 3 of 4/);
  });

  it("follows constant growth and gives a range around it", () => {
    const series = months("2026-01", 8).map((month, i) => ({ month, value: 1000 * Math.pow(1.1, i) * (i % 2 ? 1.02 : 0.98) }));
    const f = forecastSeries(series, "2026-12");
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    expect(f.method).toBe("LOG");
    expect(f.trendGrowth).toBeGreaterThan(8);
    expect(f.trendGrowth).toBeLessThan(12);
    const last = f.points[f.points.length - 1];
    expect(last.month).toBe("2026-12");
    expect(last.low).toBeLessThan(last.likely);
    expect(last.high).toBeGreaterThan(last.likely);
    // The range widens with distance.
    expect(last.high - last.low).toBeGreaterThan(f.points[0].high - f.points[0].low);
  });

  it("uses a straight line when a value is at or below zero", () => {
    const series = months("2026-01", 5).map((month, i) => ({ month, value: -500 + i * 100 }));
    const f = forecastSeries(series, "2026-07");
    expect(f.ok && f.method).toBe("LINEAR");
    if (f.ok) expect(f.points[1].likely).toBeCloseTo(100, 0);
  });

  it("applies a seasonal factor from 12 sealed months", () => {
    const series = months("2026-01", 12).map((month, i) => ({ month, value: 1000 + i * 10 + (month.endsWith("-12") ? 400 : 0) }));
    const f = forecastSeries(series, "2027-12");
    expect(f.ok && f.seasonal).toBe(true);
    if (!f.ok) return;
    const dec = f.points.find((p) => p.month === "2027-12")!;
    const nov = f.points.find((p) => p.month === "2027-11")!;
    expect(dec.likely).toBeGreaterThan(nov.likely);
  });

  it("states the growth a target needs", () => {
    expect(neededGrowth(100, 121, 2)).toBe(10);
    expect(neededGrowth(0, 100, 3)).toBeNull();
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
  });
});

describe("route status", () => {
  const at = { month: "2027-06", low: 80, likely: 100, high: 120 };
  it("reads the range for at least and at most goals", () => {
    expect(routeStatus("AT_LEAST", 100, at)).toBe("ON_ROUTE");
    expect(routeStatus("AT_LEAST", 110, at)).toBe("AT_RISK");
    expect(routeStatus("AT_LEAST", 130, at)).toBe("OFF_ROUTE");
    expect(routeStatus("AT_MOST", 100, at)).toBe("ON_ROUTE");
    expect(routeStatus("AT_MOST", 90, at)).toBe("AT_RISK");
    expect(routeStatus("AT_MOST", 70, at)).toBe("OFF_ROUTE");
    expect(routeStatus("AT_LEAST", 100, null)).toBe("NO_FORECAST");
  });

  it("forecasts goals from sealed history only", () => {
    const history = months("2026-05", 6).map((month, i) => ({ month, values: { revenue: { value: 1000 * Math.pow(1.05, i), basis: "RECORDED" as const } } }));
    const goal = { ref: "gl_a", metricKey: "revenue", direction: "AT_LEAST", target: 1_000_000, deadlineMonth: "2027-06", status: "ACTIVE", actual: 1276, parentRef: null };
    const [r] = goalRoutes([goal], history);
    expect(r.status).toBe("OFF_ROUTE");
    expect(r.neededGrowth).toBeGreaterThan(r.trendGrowth!);
    expect(goalRoutes([goal], history.slice(0, 3))[0].status).toBe("NO_FORECAST");
    expect(goalRoutes([{ ...goal, status: "MET" }], history)[0].status).toBe("MET");
  });
});

// ── Signals: each rule raises and clears ────────────────────────────────────

const fig = (month: string, values: Record<string, number | null>, extra: Partial<MonthFigures> = {}): MonthFigures => ({
  month,
  live: false,
  values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v, basis: "RECORDED" as const }])),
  quality: [],
  ...extra,
});
const NOW = new Date("2026-12-05T09:00:00Z");
const base = (over: Partial<SignalInput>): SignalInput => ({
  month: "2026-11",
  figures: fig("2026-11", { revenue: 1000 }),
  prior: [],
  cashDeclaredAt: "2026-11-30T20:59:59.999Z",
  goals: [],
  routes: [],
  sealedMonths: [],
  thresholds: DEFAULT_THRESHOLDS,
  now: NOW,
  ...over,
});
const keys = (input: SignalInput) => evaluateSignals(input).map((s) => s.key);

describe("signals", () => {
  it("short runway: high below 6, critical below 3, clear at 6", () => {
    const at = (r: number) => evaluateSignals(base({ figures: fig("2026-11", { revenue: 1000, runwayMonths: r }) })).find((s) => s.key === "shortRunway");
    expect(at(5)?.severity).toBe("HIGH");
    expect(at(2)?.severity).toBe("CRITICAL");
    expect(at(6)).toBeUndefined();
  });

  it("cash not declared: none, or older than 45 days", () => {
    expect(keys(base({ cashDeclaredAt: null }))).toContain("cashNotDeclared");
    expect(keys(base({ cashDeclaredAt: "2026-10-01T00:00:00Z" }))).toContain("cashNotDeclared");
    expect(keys(base({}))).not.toContain("cashNotDeclared");
  });

  it("costs outrunning revenue 3 months running", () => {
    const prior = [fig("2026-08", { revenue: 100, totalCosts: 100 }), fig("2026-09", { revenue: 105, totalCosts: 120 }), fig("2026-10", { revenue: 110, totalCosts: 140 })];
    expect(keys(base({ prior, figures: fig("2026-11", { revenue: 115, totalCosts: 160 }) }))).toContain("costsOutrunning");
    expect(keys(base({ prior, figures: fig("2026-11", { revenue: 150, totalCosts: 141 }) }))).not.toContain("costsOutrunning");
  });

  it("revenue falling 2 months running", () => {
    const prior = [fig("2026-09", { revenue: 300 }), fig("2026-10", { revenue: 200 })];
    expect(keys(base({ prior, figures: fig("2026-11", { revenue: 100 }) }))).toContain("revenueFalling");
    expect(keys(base({ prior, figures: fig("2026-11", { revenue: 250 }) }))).not.toContain("revenueFalling");
  });

  it("stream concentration above 60%", () => {
    expect(keys(base({ figures: fig("2026-11", { revenue: 1000, "revenue.accommodation": 700, "revenue.tours": 300 }) }))).toContain("streamConcentration");
    expect(keys(base({ figures: fig("2026-11", { revenue: 1000, "revenue.accommodation": 550, "revenue.tours": 450 }) }))).not.toContain("streamConcentration");
  });

  it("partner concentration above 20%", () => {
    const inputs = (rev: number) => ({ refunds: 0, unlockedFxExpenses: 0, payoutRecoveryAtRisk: 0, topPartner: { kind: "OWNER" as const, revenue: rev } });
    expect(keys(base({ figures: fig("2026-11", { revenue: 1000 }, { inputs: inputs(250) }) }))).toContain("partnerConcentration");
    expect(keys(base({ figures: fig("2026-11", { revenue: 1000 }, { inputs: inputs(150) }) }))).not.toContain("partnerConcentration");
  });

  it("sales cost above the ceiling", () => {
    expect(keys(base({ figures: fig("2026-11", { revenue: 1000, commissionShare: 18 }) }))).toContain("salesCostCreep");
    expect(keys(base({ figures: fig("2026-11", { revenue: 1000, commissionShare: 12 }) }))).not.toContain("salesCostCreep");
  });

  it("estimated figures and unlocked FX", () => {
    const quality = [{ key: "gatewayFees", detail: "Estimated." }];
    expect(keys(base({ figures: fig("2026-11", { revenue: 1000 }, { quality }) }))).toContain("estimatedFigures");
    expect(keys(base({ figures: fig("2026-11", { revenue: 1000 }, { quality: [{ key: "cash", detail: "x" }] }) }))).not.toContain("estimatedFigures");
    const inputs = (n: number) => ({ refunds: 0, unlockedFxExpenses: n, payoutRecoveryAtRisk: 0, topPartner: null });
    expect(keys(base({ figures: fig("2026-11", { revenue: 1000 }, { inputs: inputs(2) }) }))).toContain("unlockedFx");
    expect(keys(base({ figures: fig("2026-11", { revenue: 1000 }, { inputs: inputs(0) }) }))).not.toContain("unlockedFx");
  });

  it("money at risk above the limit", () => {
    const inputs = (n: number) => ({ refunds: 0, unlockedFxExpenses: 0, payoutRecoveryAtRisk: n, topPartner: null });
    expect(keys(base({ figures: fig("2026-11", { revenue: 1000 }, { inputs: inputs(1_500_000) }) }))).toContain("moneyAtRisk");
    expect(keys(base({ figures: fig("2026-11", { revenue: 1000 }, { inputs: inputs(500_000) }) }))).not.toContain("moneyAtRisk");
  });

  it("goal off route: high for a top-level goal, medium for a driver", () => {
    const route = (ref: string, status: "OFF_ROUTE" | "ON_ROUTE") => ({ ref, status, deadlineMonth: "2027-06", target: 10, atDeadline: { month: "2027-06", low: 1, likely: 2, high: 3 }, neededGrowth: 30, trendGrowth: 5, method: "LOG" as const, reason: null });
    const goals = [{ ref: "gl_top", title: "Top", parentRef: null }, { ref: "gl_kid", title: "Kid", parentRef: "gl_top" }];
    const out = evaluateSignals(base({ goals, routes: [route("gl_top", "OFF_ROUTE"), route("gl_kid", "OFF_ROUTE")] }));
    expect(out.find((s) => s.key === "goalOffRoute:gl_top")?.severity).toBe("HIGH");
    expect(out.find((s) => s.key === "goalOffRoute:gl_kid")?.severity).toBe("MEDIUM");
    expect(keys(base({ goals, routes: [route("gl_top", "ON_ROUTE")] }))).not.toContain("goalOffRoute:gl_top");
  });

  it("refunds rising above the 6-month average by half", () => {
    const withRefunds = (month: string, refunds: number) => fig(month, { revenue: 100, gmv: 1000 }, { inputs: { refunds, unlockedFxExpenses: 0, payoutRecoveryAtRisk: 0, topPartner: null } });
    const prior = [withRefunds("2026-08", 10), withRefunds("2026-09", 10), withRefunds("2026-10", 10)];
    expect(keys(base({ prior, figures: withRefunds("2026-11", 20) }))).toContain("refundsRising");
    expect(keys(base({ prior, figures: withRefunds("2026-11", 14) }))).not.toContain("refundsRising");
    expect(keys(base({ prior: prior.slice(1), figures: withRefunds("2026-11", 40) }))).not.toContain("refundsRising");
  });

  it("last month not sealed by the 10th, on the live month only", () => {
    const live = (day: string, sealed: string[]) => keys(base({ month: "2026-12", now: new Date(`2026-12-${day}T09:00:00Z`), sealedMonths: sealed }));
    expect(live("11", [])).toContain("monthNotSealed");
    expect(live("11", ["2026-11"])).not.toContain("monthNotSealed");
    expect(live("05", [])).not.toContain("monthNotSealed");
  });

  it("puts the worst first and has a page for each", () => {
    const out = evaluateSignals(base({ cashDeclaredAt: null, figures: fig("2026-11", { revenue: 1000, runwayMonths: 1 }) }));
    expect(out[0].severity).toBe("CRITICAL");
    for (const s of out) expect(s.href).toMatch(/^\/admin\//);
  });
});

describe("thresholds and acknowledgements", () => {
  it("falls back to defaults for missing or out-of-range values", () => {
    expect(resolveThresholds(null)).toEqual(DEFAULT_THRESHOLDS);
    const t = resolveThresholds({ runwayHighMonths: 9, streamConcentrationPercent: 500, cashStaleDays: "x" });
    expect(t.runwayHighMonths).toBe(9);
    expect(t.streamConcentrationPercent).toBe(60);
    expect(t.cashStaleDays).toBe(45);
    expect(resolveThresholds({ runwayHighMonths: 2, runwayCriticalMonths: 3 }).runwayCriticalMonths).toBeLessThan(2);
  });

  it("an acknowledgement holds only while the signal stays raised", () => {
    expect(ackHolds("2026-10", ["2026-10", "2026-11", "2026-12"], "2026-12")).toBe(true);
    expect(ackHolds("2026-10", ["2026-10", "2026-12"], "2026-12")).toBe(false);
    expect(ackHolds("2026-12", ["2026-12"], "2026-11")).toBe(false);
  });
});
