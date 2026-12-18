/**
 * Goals and Route, phase 2 (docs/GOALS_AND_ROUTE.md sections 7 and 8):
 * forecasts with a range, route status per goal, and the risk signal rules.
 *
 * Everything here is pure: it reads figures that were already computed (sealed
 * months, plus the month being looked at) and returns what follows from them.
 * No forecast is made from fewer than 4 sealed months, and no signal is raised
 * without the figures that raised it.
 */
import type { MetricValue, MonthFigures } from "./companyMetrics.js";
import { eatDayOfMonth, eatMonthOf, monthsBetween, shiftMonth } from "./companyMetrics.js";

// ── Forecast ─────────────────────────────────────────────────────────────────

export const MIN_FORECAST_MONTHS = 4;
const FIT_WINDOW = 12;
const SEASONAL_FROM = 12;

export type ForecastPoint = { month: string; low: number; likely: number; high: number };
export type Forecast =
  | { ok: false; reason: string; months: number }
  | {
      ok: true;
      /** LOG: constant monthly growth on positive values. LINEAR: a straight line, for figures that go below zero. */
      method: "LOG" | "LINEAR";
      months: number;
      fromMonth: string;
      toMonth: string;
      seasonal: boolean;
      /** The monthly change the trend shows: a percent for LOG, an amount per month for LINEAR. */
      trendGrowth: number;
      points: ForecastPoint[];
    };

const r2 = (x: number) => Math.round(x * 100) / 100;
const r1 = (x: number) => Math.round(x * 10) / 10;

/** Percentile with linear interpolation, p in 0..1. */
export function percentile(values: number[], p: number) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

/** Ordinary least squares on (x, y). */
export function fitLine(xs: number[], ys: number[]) {
  const nPts = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / nPts;
  const my = ys.reduce((a, b) => a + b, 0) / nPts;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < nPts; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  return { slope, intercept: my - slope * mx };
}

/**
 * Forecast a metric from its sealed monthly values (oldest first, consecutive
 * months) up to `toMonth`.
 *
 * - Fewer than 4 sealed values: no forecast.
 * - Fit on the last up to 12 values: a straight line on the logarithm when
 *   every value is above zero (constant monthly growth), otherwise a straight
 *   line on the values themselves.
 * - From 12 sealed values, each calendar month gets a seasonal factor: the
 *   average of how far the fit missed in that calendar month.
 * - Range: the 10th and 90th percentile of past misses, widening with the
 *   square root of the distance ahead.
 */
export function forecastSeries(series: Array<{ month: string; value: number | null }>, toMonth: string): Forecast {
  const usable = series.filter((p): p is { month: string; value: number } => typeof p.value === "number" && Number.isFinite(p.value));
  if (usable.length < MIN_FORECAST_MONTHS) return { ok: false, reason: `Not enough history: ${usable.length} of ${MIN_FORECAST_MONTHS} sealed months`, months: usable.length };
  const last = usable[usable.length - 1];
  if (toMonth <= last.month) return { ok: false, reason: "The month asked for is already sealed", months: usable.length };

  const all = usable;
  const window = all.slice(-FIT_WINDOW);
  const useLog = window.every((p) => p.value > 0);
  const tf = (v: number) => (useLog ? Math.log(v) : v);
  const untf = (v: number) => (useLog ? Math.exp(v) : v);
  const x0 = window[0].month;
  const xs = window.map((p) => monthsBetween(x0, p.month));
  const ys = window.map((p) => tf(p.value));
  const { slope, intercept } = fitLine(xs, ys);
  const resid = window.map((_, i) => ys[i] - (intercept + slope * xs[i]));

  // Seasonal factor per calendar month, from 12 sealed values.
  const seasonal = all.length >= SEASONAL_FROM && useLog;
  const season = new Map<string, number>();
  if (seasonal) {
    const byCal = new Map<string, number[]>();
    window.forEach((p, i) => {
      const cal = p.month.slice(5);
      byCal.set(cal, [...(byCal.get(cal) ?? []), resid[i]]);
    });
    for (const [cal, list] of byCal) season.set(cal, list.reduce((a, b) => a + b, 0) / list.length);
  }
  const deseasoned = window.map((p, i) => resid[i] - (season.get(p.month.slice(5)) ?? 0));
  const errLow = percentile(deseasoned, 0.1);
  const errHigh = percentile(deseasoned, 0.9);

  const points: ForecastPoint[] = [];
  const steps = monthsBetween(last.month, toMonth);
  for (let h = 1; h <= steps; h++) {
    const month = shiftMonth(last.month, h);
    const x = monthsBetween(x0, month);
    const centre = intercept + slope * x + (season.get(month.slice(5)) ?? 0);
    const widen = Math.sqrt(h);
    points.push({ month, likely: r2(untf(centre)), low: r2(untf(centre + errLow * widen)), high: r2(untf(centre + errHigh * widen)) });
  }
  return {
    ok: true,
    method: useLog ? "LOG" : "LINEAR",
    months: usable.length,
    fromMonth: window[0].month,
    toMonth,
    seasonal,
    trendGrowth: useLog ? r1((Math.exp(slope) - 1) * 100) : r2(slope),
    points,
  };
}

/** The monthly growth (percent) needed to go from `from` to `target` in `months`. Null when it cannot be said. */
export function neededGrowth(from: number | null, target: number, months: number) {
  if (from == null || months <= 0 || from <= 0 || target <= 0) return null;
  return r1((Math.pow(target / from, 1 / months) - 1) * 100);
}

export type RouteStatus = "ON_ROUTE" | "AT_RISK" | "OFF_ROUTE" | "NO_FORECAST" | "MET" | "MISSED" | "RETIRED";

/** Where a goal stands at its deadline, from the forecast range there. */
export function routeStatus(direction: string, target: number, at: ForecastPoint | null): RouteStatus {
  if (!at) return "NO_FORECAST";
  if (direction === "AT_MOST") {
    if (at.likely <= target) return "ON_ROUTE";
    if (at.low <= target) return "AT_RISK";
    return "OFF_ROUTE";
  }
  if (at.likely >= target) return "ON_ROUTE";
  if (at.high >= target) return "AT_RISK";
  return "OFF_ROUTE";
}

export type GoalRoute = {
  ref: string;
  status: RouteStatus;
  deadlineMonth: string;
  target: number;
  atDeadline: ForecastPoint | null;
  neededGrowth: number | null;
  trendGrowth: number | null;
  method: "LOG" | "LINEAR" | null;
  reason: string | null;
};

export type GoalForRoute = { ref: string; metricKey: string; direction: string; target: number; deadlineMonth: string; status: string; actual: number | null; parentRef: string | null };

/**
 * Route status for each goal. `history` is the sealed figures (oldest first)
 * the forecast may use; `asOf` is the latest month in it.
 */
export function goalRoutes(goals: GoalForRoute[], history: Array<{ month: string; values: Record<string, MetricValue> }>): GoalRoute[] {
  const asOf = history[history.length - 1]?.month ?? null;
  return goals.map((g) => {
    const base = { ref: g.ref, deadlineMonth: g.deadlineMonth, target: g.target };
    if (g.status === "MET" || g.status === "MISSED" || g.status === "RETIRED") {
      return { ...base, status: g.status as RouteStatus, atDeadline: null, neededGrowth: null, trendGrowth: null, method: null, reason: null };
    }
    if (!asOf) return { ...base, status: "NO_FORECAST", atDeadline: null, neededGrowth: null, trendGrowth: null, method: null, reason: "No sealed months yet" };
    const series = history.map((h) => ({ month: h.month, value: h.values[g.metricKey]?.value ?? null }));
    if (g.deadlineMonth <= asOf) {
      return { ...base, status: "NO_FORECAST", atDeadline: null, neededGrowth: null, trendGrowth: null, method: null, reason: "The deadline month is sealed; the seal settles it" };
    }
    const f = forecastSeries(series, g.deadlineMonth);
    const latest = series[series.length - 1]?.value ?? null;
    const needed = neededGrowth(latest, g.target, monthsBetween(asOf, g.deadlineMonth));
    if (!f.ok) return { ...base, status: "NO_FORECAST", atDeadline: null, neededGrowth: needed, trendGrowth: null, method: null, reason: f.reason };
    const at = f.points.find((p) => p.month === g.deadlineMonth) ?? null;
    return { ...base, status: routeStatus(g.direction, g.target, at), atDeadline: at, neededGrowth: needed, trendGrowth: f.trendGrowth, method: f.method, reason: null };
  });
}

// ── Signals ──────────────────────────────────────────────────────────────────

export type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type SignalFigure = { label: string; value: number | string | null; unit?: "TZS" | "PERCENT" | "COUNT" | "MONTHS" | "DAYS" };
export type Signal = {
  /** Stable key, used to acknowledge it. Goal signals carry the goal ref. */
  key: string;
  rule: string;
  title: string;
  severity: Severity;
  detail: string;
  figures: SignalFigure[];
  /** The admin page that acts on it. */
  href: string;
};

export type SignalThresholds = {
  runwayHighMonths: number;
  runwayCriticalMonths: number;
  cashStaleDays: number;
  costsOutrunMonths: number;
  revenueFallingMonths: number;
  streamConcentrationPercent: number;
  partnerConcentrationPercent: number;
  commissionShareCeilingPercent: number;
  moneyAtRiskTzs: number;
  refundsRiseFactor: number;
  sealByDay: number;
};

export const DEFAULT_THRESHOLDS: SignalThresholds = {
  runwayHighMonths: 6,
  runwayCriticalMonths: 3,
  cashStaleDays: 45,
  costsOutrunMonths: 3,
  revenueFallingMonths: 2,
  streamConcentrationPercent: 60,
  partnerConcentrationPercent: 20,
  commissionShareCeilingPercent: 15,
  moneyAtRiskTzs: 1_000_000,
  refundsRiseFactor: 1.5,
  sealByDay: 10,
};

/** What each threshold means and its allowed range, for the settings screen and validation. */
export const THRESHOLD_META: Record<keyof SignalThresholds, { label: string; unit: "MONTHS" | "DAYS" | "PERCENT" | "TZS" | "COUNT" | "FACTOR" | "DAY"; min: number; max: number }> = {
  runwayHighMonths: { label: "Short runway below", unit: "MONTHS", min: 1, max: 36 },
  runwayCriticalMonths: { label: "Critical runway below", unit: "MONTHS", min: 0.5, max: 24 },
  cashStaleDays: { label: "Cash declaration older than", unit: "DAYS", min: 7, max: 180 },
  costsOutrunMonths: { label: "Costs outgrow revenue for", unit: "MONTHS", min: 2, max: 12 },
  revenueFallingMonths: { label: "Revenue falls for", unit: "MONTHS", min: 1, max: 12 },
  streamConcentrationPercent: { label: "One stream above", unit: "PERCENT", min: 20, max: 100 },
  partnerConcentrationPercent: { label: "One partner above", unit: "PERCENT", min: 5, max: 100 },
  commissionShareCeilingPercent: { label: "Sales cost above", unit: "PERCENT", min: 1, max: 100 },
  moneyAtRiskTzs: { label: "Unrecovered tour payouts above", unit: "TZS", min: 0, max: 10_000_000_000 },
  refundsRiseFactor: { label: "Refund rate above its 6-month average by", unit: "FACTOR", min: 1.05, max: 10 },
  sealByDay: { label: "Seal the last month by day", unit: "DAY", min: 3, max: 28 },
};

/** Stored thresholds over the defaults; anything missing or out of range falls back. */
export function resolveThresholds(stored: unknown): SignalThresholds {
  const out = { ...DEFAULT_THRESHOLDS };
  if (!stored || typeof stored !== "object") return out;
  for (const k of Object.keys(DEFAULT_THRESHOLDS) as Array<keyof SignalThresholds>) {
    const v = Number((stored as any)[k]);
    const meta = THRESHOLD_META[k];
    if (Number.isFinite(v) && v >= meta.min && v <= meta.max) out[k] = v;
  }
  if (out.runwayCriticalMonths >= out.runwayHighMonths) out.runwayCriticalMonths = Math.min(DEFAULT_THRESHOLDS.runwayCriticalMonths, out.runwayHighMonths / 2);
  return out;
}

export type SignalInput = {
  /** The month being judged: a seal being made, or the live month (provisional). */
  month: string;
  figures: MonthFigures;
  /** Sealed months before `month`, oldest first. */
  prior: MonthFigures[];
  /** As-of date of the newest cash declaration, ISO, or null. */
  cashDeclaredAt: string | null;
  goals: Array<{ ref: string; title: string; parentRef: string | null; unit?: string }>;
  routes: GoalRoute[];
  /** Months sealed so far, to judge the sealing deadline. */
  sealedMonths: string[];
  thresholds: SignalThresholds;
  now: Date;
};

const v = (f: MonthFigures | undefined, key: string) => {
  const x = f?.values[key]?.value;
  return typeof x === "number" && Number.isFinite(x) ? x : null;
};
const unitOf = (u?: string): SignalFigure["unit"] => (u === "TZS" || u === "PERCENT" || u === "COUNT" || u === "MONTHS" ? u : undefined);
const daysBetween =(a: Date, b: Date) => Math.floor((b.getTime() - a.getTime()) / 86_400_000);
const growth = (prev: number | null, cur: number | null) => (prev == null || cur == null || prev <= 0 ? null : (cur - prev) / prev);

/** Every rule in section 8 of the spec. Returns only the signals whose condition is true. */
export function evaluateSignals(input: SignalInput): Signal[] {
  const { figures, prior, thresholds: t, month, now } = input;
  const series = [...prior, figures];
  const out: Signal[] = [];

  // Short runway
  const runway = v(figures, "runwayMonths");
  if (runway != null && runway < t.runwayHighMonths) {
    const critical = runway < t.runwayCriticalMonths;
    out.push({
      key: "shortRunway",
      rule: "Short runway",
      title: `${r1(runway)} months of runway left`,
      severity: critical ? "CRITICAL" : "HIGH",
      detail: `Declared cash covers ${r1(runway)} months at the average monthly loss. The line is ${critical ? t.runwayCriticalMonths : t.runwayHighMonths} months.`,
      figures: [
        { label: "Runway", value: r1(runway), unit: "MONTHS" },
        { label: "Cash declared", value: v(figures, "cash"), unit: "TZS" },
        { label: "Net result this month", value: v(figures, "net"), unit: "TZS" },
      ],
      href: "/admin/goals/facts",
    });
  }

  // Cash not declared recently
  const cashAge = input.cashDeclaredAt ? daysBetween(new Date(input.cashDeclaredAt), now) : null;
  if (cashAge == null || cashAge > t.cashStaleDays) {
    out.push({
      key: "cashNotDeclared",
      rule: "Cash not declared",
      title: cashAge == null ? "No cash position has been declared" : `Cash was last declared ${cashAge} days ago`,
      severity: "MEDIUM",
      detail: `Runway needs a cash position no older than ${t.cashStaleDays} days, with its bank statement as evidence.`,
      figures: [{ label: "Days since the last declaration", value: cashAge, unit: "DAYS" }],
      href: "/admin/goals/facts",
    });
  }

  // Costs outrunning revenue: total costs grew faster than revenue N months running.
  const runs = t.costsOutrunMonths;
  if (series.length >= runs + 1) {
    const tail = series.slice(-(runs + 1));
    let outrun = true;
    const rows: SignalFigure[] = [];
    for (let i = 1; i < tail.length; i++) {
      const gc = growth(v(tail[i - 1], "totalCosts"), v(tail[i], "totalCosts"));
      const gr = growth(v(tail[i - 1], "revenue"), v(tail[i], "revenue"));
      if (gc == null || gr == null || !(gc > gr)) outrun = false;
      rows.push({ label: `${tail[i].month} costs vs revenue growth`, value: gc == null || gr == null ? null : `${r1(gc * 100)}% vs ${r1(gr * 100)}%` });
    }
    if (outrun) out.push({ key: "costsOutrunning", rule: "Costs outrunning revenue", title: `Costs grew faster than revenue ${runs} months running`, severity: "HIGH", detail: "Total costs including payroll are growing faster than NoLSAF revenue.", figures: rows, href: "/admin/expenses" });
  }

  // Revenue falling N months running.
  const fall = t.revenueFallingMonths;
  if (series.length >= fall + 1) {
    const tail = series.slice(-(fall + 1));
    const revs = tail.map((f) => v(f, "revenue"));
    const falling = revs.every((x) => x != null) && revs.slice(1).every((x, i) => (x as number) < (revs[i] as number));
    if (falling) out.push({ key: "revenueFalling", rule: "Revenue falling", title: `Revenue fell ${fall} months running`, severity: "HIGH", detail: "NoLSAF revenue went down month on month.", figures: tail.map((f) => ({ label: f.month, value: v(f, "revenue"), unit: "TZS" as const })), href: "/admin/finance" });
  }

  // Stream concentration
  const revenue = v(figures, "revenue");
  if (revenue != null && revenue > 0) {
    let top: { key: string; value: number } | null = null;
    for (const [key, mv] of Object.entries(figures.values)) {
      if (!key.startsWith("revenue.") || typeof mv.value !== "number") continue;
      if (!top || mv.value > top.value) top = { key: key.slice(8), value: mv.value };
    }
    const share = top ? (top.value / revenue) * 100 : 0;
    if (top && share > t.streamConcentrationPercent) {
      out.push({ key: "streamConcentration", rule: "Stream concentration", title: `${streamLabel(top.key)} is ${r1(share)}% of revenue`, severity: "MEDIUM", detail: `One stream above ${t.streamConcentrationPercent}% of revenue leaves NoLSAF exposed to that market.`, figures: [{ label: `${streamLabel(top.key)} revenue`, value: r2(top.value), unit: "TZS" }, { label: "Share", value: r1(share), unit: "PERCENT" }], href: "/admin/finance" });
    }
  }

  // Partner concentration
  const tp = figures.inputs?.topPartner;
  if (tp && revenue != null && revenue > 0) {
    const share = (tp.revenue / revenue) * 100;
    if (share > t.partnerConcentrationPercent) {
      out.push({ key: "partnerConcentration", rule: "Partner concentration", title: `One ${tp.kind === "OPERATOR" ? "tour operator" : "owner"} brings ${r1(share)}% of revenue`, severity: "MEDIUM", detail: `A single partner above ${t.partnerConcentrationPercent}% of revenue is a dependency.`, figures: [{ label: "Their revenue to NoLSAF", value: r2(tp.revenue), unit: "TZS" }, { label: "Share", value: r1(share), unit: "PERCENT" }], href: "/admin/finance" });
    }
  }

  // Sales cost creep
  const cs = v(figures, "commissionShare");
  if (cs != null && cs > t.commissionShareCeilingPercent) {
    out.push({ key: "salesCostCreep", rule: "Sales cost creep", title: `Sales cost is ${r1(cs)}% of revenue`, severity: "MEDIUM", detail: `Sales commissions and referral earnings are above the ${t.commissionShareCeilingPercent}% ceiling.`, figures: [{ label: "Sales cost per revenue", value: r1(cs), unit: "PERCENT" }, { label: "Ceiling", value: t.commissionShareCeilingPercent, unit: "PERCENT" }], href: "/admin/sales/finance" });
  }

  // Estimated figures
  const estimated = figures.quality.filter((q) => q.key !== "cash" && q.key !== "unlockedFx");
  if (estimated.length) {
    out.push({ key: "estimatedFigures", rule: "Estimated figures", title: `${estimated.length} figure${estimated.length === 1 ? " is" : "s are"} estimated or not recorded`, severity: "LOW", detail: estimated.map((q) => q.detail).join(" "), figures: [{ label: "Items", value: estimated.length, unit: "COUNT" }], href: "/admin/expenses" });
  }

  // Unlocked FX
  const unlocked = figures.inputs?.unlockedFxExpenses ?? 0;
  if (unlocked > 0) {
    out.push({ key: "unlockedFx", rule: "Unlocked FX", title: `${unlocked} expense${unlocked === 1 ? "" : "s"} without a locked rate`, severity: "LOW", detail: "These expenses use today's rate, so the month's costs can still move.", figures: [{ label: "Expenses", value: unlocked, unit: "COUNT" }], href: "/admin/expenses/ledger" });
  }

  // Money at risk
  const atRisk = figures.inputs?.payoutRecoveryAtRisk ?? 0;
  if (atRisk > t.moneyAtRiskTzs) {
    out.push({ key: "moneyAtRisk", rule: "Money at risk", title: "Unrecovered tour payouts are above the limit", severity: "MEDIUM", detail: "Tour operators owe this back after refunds; until it is recovered it is a loss.", figures: [{ label: "Unrecovered", value: r2(atRisk), unit: "TZS" }, { label: "Limit", value: t.moneyAtRiskTzs, unit: "TZS" }], href: "/admin/finance" });
  }

  // Goal off route
  const goalByRef = new Map(input.goals.map((g) => [g.ref, g]));
  for (const r of input.routes) {
    if (r.status !== "OFF_ROUTE") continue;
    const g = goalByRef.get(r.ref);
    if (!g) continue;
    out.push({
      key: `goalOffRoute:${r.ref}`,
      rule: "Goal off route",
      title: `${g.title} is off route`,
      severity: g.parentRef ? "MEDIUM" : "HIGH",
      detail: `The target is outside the forecast range at ${r.deadlineMonth}.`,
      figures: [
        { label: "Target", value: r.target, unit: unitOf(g.unit) },
        { label: "Likely at deadline", value: r.atDeadline?.likely ?? null, unit: unitOf(g.unit) },
        // The edge of the range nearest the target: still short of it.
        { label: r.target > (r.atDeadline?.likely ?? 0) ? "Best case at deadline" : "Lowest case at deadline", value: r.atDeadline ? (r.target > r.atDeadline.likely ? r.atDeadline.high : r.atDeadline.low) : null, unit: unitOf(g.unit) },
        { label: "Monthly growth needed", value: r.neededGrowth, unit: "PERCENT" },
        { label: "Monthly growth the trend shows", value: r.trendGrowth, unit: r.method === "LOG" ? "PERCENT" : undefined },
      ],
      href: "/admin/goals/goals",
    });
  }

  // Refunds rising: refund rate above its 6-month average by the factor.
  const rate = (f: MonthFigures) => {
    const refunds = f.inputs?.refunds;
    const gmv = v(f, "gmv");
    return refunds == null || gmv == null || gmv <= 0 ? null : refunds / gmv;
  };
  const nowRate = rate(figures);
  const past = prior.slice(-6).map(rate).filter((x): x is number => x != null);
  if (nowRate != null && past.length >= 3) {
    const avg = past.reduce((a, b) => a + b, 0) / past.length;
    if (avg > 0 && nowRate > avg * t.refundsRiseFactor) {
      out.push({ key: "refundsRising", rule: "Refunds rising", title: `Refunds are ${r1(nowRate * 100)}% of guest money`, severity: "MEDIUM", detail: `Above the ${past.length}-month average of ${r1(avg * 100)}% by more than ${t.refundsRiseFactor} times.`, figures: [{ label: "Refund rate", value: r1(nowRate * 100), unit: "PERCENT" }, { label: "Average before", value: r1(avg * 100), unit: "PERCENT" }], href: "/admin/finance" });
    }
  }

  // Month not sealed by the set day.
  const current = eatMonthOf(now);
  const due = shiftMonth(current, -1);
  if (month === current && eatDayOfMonth(now) >= t.sealByDay && !input.sealedMonths.includes(due)) {
    out.push({ key: "monthNotSealed", rule: "Month not sealed", title: `${due} is not sealed yet`, severity: "MEDIUM", detail: `Last month should be sealed by day ${t.sealByDay}, so the pack and the forecasts are current.`, figures: [{ label: "Day of the month", value: eatDayOfMonth(now), unit: "DAYS" }], href: "/admin/goals/months" });
  }

  const order: Record<Severity, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}

const STREAM_LABELS: Record<string, string> = { accommodation: "Accommodation", tours: "Tours", transport: "Transport", groupStay: "Group stay", subscriptions: "Subscriptions", longStay: "Long stay", eventHire: "Event hire" };
const streamLabel = (key: string) => STREAM_LABELS[key] ?? key;

/**
 * An acknowledgement holds while the signal stays raised without a break from
 * the month it was made in. `raised` is the months the signal was raised in,
 * sealed and live, ascending; `upTo` the month being shown.
 */
export function ackHolds(ackMonth: string, raised: string[], upTo: string) {
  if (ackMonth > upTo) return false;
  const set = new Set(raised);
  for (let m = ackMonth; m <= upTo; m = shiftMonth(m, 1)) if (!set.has(m)) return false;
  return true;
}
