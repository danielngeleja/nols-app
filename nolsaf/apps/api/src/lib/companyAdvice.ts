/**
 * Goals and Route, phase 3 (docs/GOALS_AND_ROUTE.md sections 7 and 9):
 * rule-based recommendations and forecast accuracy.
 *
 * A recommendation is attached to a signal and names the rule that produced
 * it and the figures it rests on. It is never free text from a model: when no
 * rule fires, there is no recommendation. Pure functions only.
 */
import type { MetricValue } from "./companyMetrics.js";
import { STREAMS, metricDef } from "./companyMetrics.js";
import type { ForecastPoint, Signal, SignalFigure } from "./companyRoute.js";

export type Recommendation = {
  /** The signal it answers. */
  signalKey: string;
  /** The written rule that produced it. */
  rule: string;
  text: string;
  figures: SignalFigure[];
  href: string;
};

type History = Array<{ month: string; values: Record<string, MetricValue> }>;

/**
 * The driver tree (section 5): the metrics that make up each metric, down to
 * things a team can act on.
 */
export const DRIVERS: Record<string, string[]> = {
  revenue: ["bookings", "avgValue", "takeRate"],
  revenueRunRate: ["bookings", "avgValue", "takeRate"],
  gmv: ["bookings", "avgValue"],
  bookings: STREAMS.map((s) => `bookings.${s.key}`),
  "bookings.accommodation": ["liveSupply", "repeatGuestRate"],
  liveSupply: ["partnerOnboarded"],
  net: ["revenue", "totalCosts"],
  netMargin: ["revenue", "totalCosts"],
  coverage: ["revenue", "totalCosts"],
  contribution: ["revenue", "commissionShare"],
  contributionMargin: ["revenue", "commissionShare"],
  totalCosts: ["payrollCost"],
  ...Object.fromEntries(STREAMS.map((s) => [`revenue.${s.key}`, [`bookings.${s.key}`, `avgValue.${s.key}`]])),
};

/** Where the work on each driver happens. */
const ACT_ON: Array<[RegExp, string]> = [
  [/^(bookings|liveSupply|partnerOnboarded|repeatGuestRate)/, "/admin/sales"],
  [/^commissionShare$/, "/admin/sales/finance"],
  [/^(totalCosts|payrollCost)$/, "/admin/expenses"],
];
const hrefFor = (key: string) => ACT_ON.find(([re]) => re.test(key))?.[1] ?? "/admin/finance";

const r1 = (x: number) => Math.round(x * 10) / 10;
const val = (h: History[number] | undefined, key: string) => {
  const v = h?.values[key]?.value;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const avg = (xs: Array<number | null>) => {
  const ok = xs.filter((x): x is number => x != null);
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
};

/**
 * How a metric moved, in percent: the average of the last 3 months against
 * the 3 before (from 6 months of history), otherwise the latest month against
 * the one before.
 */
export function movement(history: History, key: string): { change: number; window: "QUARTER" | "MONTH"; from: number; to: number } | null {
  if (history.length >= 6) {
    const to = avg(history.slice(-3).map((h) => val(h, key)));
    const from = avg(history.slice(-6, -3).map((h) => val(h, key)));
    if (to != null && from != null && from !== 0) return { change: r1(((to - from) / Math.abs(from)) * 100), window: "QUARTER", from, to };
  }
  if (history.length >= 2) {
    const to = val(history[history.length - 1], key);
    const from = val(history[history.length - 2], key);
    if (to != null && from != null && from !== 0) return { change: r1(((to - from) / Math.abs(from)) * 100), window: "MONTH", from, to };
  }
  return null;
}

/** Movement scored so that bad is negative, whatever the metric's good direction. */
const goodness = (key: string, change: number) => (metricDef(key)?.better === "LOWER" ? -change : change);
const label = (key: string) => metricDef(key)?.label ?? key;

/**
 * The driver that moved the most in the bad direction, with the others for
 * context. Null when the metric has no drivers or there is not enough history.
 */
export function worstDriver(history: History, metricKey: string) {
  const drivers = DRIVERS[metricKey] ?? [];
  const moves = drivers
    .map((key) => ({ key, move: movement(history, key) }))
    .filter((d): d is { key: string; move: NonNullable<ReturnType<typeof movement>> } => d.move != null);
  if (!moves.length) return null;
  const sorted = [...moves].sort((a, b) => goodness(a.key, a.move.change) - goodness(b.key, b.move.change));
  return { worst: sorted[0], others: sorted.slice(1), fell: goodness(sorted[0].key, sorted[0].move.change) < 0 };
}

function driverAdvice(signalKey: string, subject: string, metricKey: string, history: History): Recommendation | null {
  const d = worstDriver(history, metricKey);
  if (!d) return null;
  const period = d.worst.move.window === "QUARTER" ? "over the last 3 sealed months against the 3 before" : "in the latest month";
  const said = (o: { key: string; move: { change: number } }) => `${label(o.key).toLowerCase()} ${o.move.change >= 0 ? "+" : ""}${o.move.change}%`;
  const others = d.others.map(said).join(", ");
  const text = d.fell
    ? `${subject}. ${label(d.worst.key)} moved ${d.worst.move.change >= 0 ? "+" : ""}${d.worst.move.change}% ${period}${others ? `, while ${others}` : ""}. The gap is in ${label(d.worst.key).toLowerCase()}.`
    : `${subject}. No driver moved the wrong way ${period} (${[d.worst, ...d.others].map(said).join(", ")}). The target needs faster growth than the drivers show.`;
  return {
    signalKey,
    rule: "Driver that moved most",
    text,
    figures: [d.worst, ...d.others].map((o) => ({ label: `${label(o.key)} change`, value: o.move.change, unit: "PERCENT" as const })),
    href: d.fell ? hrefFor(d.worst.key) : "/admin/goals/goals",
  };
}

/**
 * Recommendations for the signals raised. `history` is the sealed figures plus
 * the month the signals were judged on, oldest first.
 */
export function recommend(input: { signals: Signal[]; goals: Array<{ ref: string; title: string; metricKey: string }>; history: History }): Recommendation[] {
  const { signals, goals, history } = input;
  const now = history[history.length - 1];
  const out: Recommendation[] = [];
  for (const s of signals) {
    if (s.key.startsWith("goalOffRoute:")) {
      const goal = goals.find((g) => g.ref === s.key.slice("goalOffRoute:".length));
      const rec = goal ? driverAdvice(s.key, `${goal.title} is off route`, goal.metricKey, history) : null;
      if (rec) out.push(rec);
      continue;
    }
    if (s.key === "revenueFalling") {
      const rec = driverAdvice(s.key, "Revenue is falling", "revenue", history);
      if (rec) out.push(rec);
      const streams = STREAMS.map((st) => ({ key: `revenue.${st.key}`, move: movement(history, `revenue.${st.key}`) })).filter((x) => x.move && x.move.from > 0);
      const worst = streams.sort((a, b) => a.move!.change - b.move!.change)[0];
      if (worst && worst.move!.change < 0) {
        out.push({ signalKey: s.key, rule: "Stream that fell most", text: `${label(worst.key)} fell the most: ${worst.move!.change}%.`, figures: [{ label: label(worst.key), value: worst.move!.to, unit: "TZS" }, { label: "Change", value: worst.move!.change, unit: "PERCENT" }], href: "/admin/finance" });
      }
      continue;
    }
    if (s.key === "costsOutrunning") {
      const payroll = movement(history, "payrollCost");
      const other = movementOf(history, (h) => {
        const t = val(h, "totalCosts");
        const p = val(h, "payrollCost");
        return t == null || p == null ? null : t - p;
      });
      if (payroll && other) {
        const lead = payroll.change >= other.change ? "Payroll" : "Costs other than payroll";
        out.push({ signalKey: s.key, rule: "Cost that grew most", text: `${lead} grew faster: payroll ${payroll.change >= 0 ? "+" : ""}${payroll.change}%, other costs ${other.change >= 0 ? "+" : ""}${other.change}%.`, figures: [{ label: "Payroll change", value: payroll.change, unit: "PERCENT" }, { label: "Other costs change", value: other.change, unit: "PERCENT" }], href: "/admin/expenses" });
      }
      continue;
    }
    if (s.key === "shortRunway") {
      const cash = val(now, "cash");
      const runway = val(now, "runwayMonths");
      const line = s.figures.find((f) => f.label === "Runway");
      if (cash != null && runway != null && runway > 0) {
        const loss = cash / runway;
        const target = typeof line?.value === "number" ? Math.max(6, Math.ceil(line.value) + 1) : 6;
        const allowed = cash / target;
        out.push({ signalKey: s.key, rule: "Loss that gives the runway", text: `At today's cash, ${target} months of runway needs the monthly loss at or below ${Math.round(allowed).toLocaleString("en-US")} TZS, from about ${Math.round(loss).toLocaleString("en-US")} TZS now.`, figures: [{ label: "Monthly loss now", value: Math.round(loss), unit: "TZS" }, { label: `Loss for ${target} months`, value: Math.round(allowed), unit: "TZS" }], href: "/admin/expenses" });
      }
      continue;
    }
    if (s.key === "streamConcentration") {
      const rev = val(now, "revenue");
      const ranked = STREAMS.map((st) => ({ key: `revenue.${st.key}`, value: val(now, `revenue.${st.key}`) ?? 0 })).sort((a, b) => b.value - a.value);
      if (rev && ranked[1] && ranked[1].value > 0) {
        out.push({ signalKey: s.key, rule: "Next stream to grow", text: `${label(ranked[1].key)} is the next largest stream at ${r1((ranked[1].value / rev) * 100)}% of revenue. Growing it is the shortest way to spread the risk.`, figures: [{ label: label(ranked[1].key), value: ranked[1].value, unit: "TZS" }], href: "/admin/finance" });
      }
      continue;
    }
    if (s.key === "salesCostCreep") {
      const rev = val(now, "revenue");
      const share = val(now, "commissionShare");
      const ceiling = s.figures.find((f) => f.label === "Ceiling")?.value;
      if (rev && share != null && typeof ceiling === "number") {
        const over = ((share - ceiling) / 100) * rev;
        out.push({ signalKey: s.key, rule: "Sales cost over the ceiling", text: `Sales cost is about ${Math.round(over).toLocaleString("en-US")} TZS over the ceiling this month. Check which partners' commissions grew against the revenue they brought.`, figures: [{ label: "Over the ceiling", value: Math.round(over), unit: "TZS" }], href: "/admin/sales/finance" });
      }
    }
  }
  return out;
}

function movementOf(history: History, read: (h: History[number]) => number | null) {
  const series = history.map((h) => ({ month: h.month, values: { x: { value: read(h), basis: "RECORDED" as const } } }));
  return movement(series, "x");
}

// ── Forecast accuracy ───────────────────────────────────────────────────────

/** Metrics every seal forecasts a few months ahead, so accuracy can be measured. */
export const TRACKED_FORECASTS = ["revenue", "net", "totalCosts", "bookings", "gmv"];
export const FORECAST_HORIZON = 3;

export type AccuracyLine = { madeAt: string; month: string; low: number; likely: number; high: number; actual: number; inRange: boolean; errorPercent: number | null };
export type MetricAccuracy = { metricKey: string; label: string; checked: number; inRange: number; inRangePercent: number | null; meanAbsErrorPercent: number | null; lines: AccuracyLine[] };

/**
 * What each seal forecast against what later seals recorded. `seals` oldest
 * first, each with its figures and the forecasts it stored.
 */
export function forecastAccuracy(seals: Array<{ month: string; values: Record<string, MetricValue>; forecasts?: Record<string, ForecastPoint[]> }>): MetricAccuracy[] {
  const actualAt = new Map(seals.map((s) => [s.month, s.values]));
  const byMetric = new Map<string, AccuracyLine[]>();
  for (const s of seals) {
    for (const [key, points] of Object.entries(s.forecasts ?? {})) {
      for (const p of points) {
        const actual = actualAt.get(p.month)?.[key]?.value;
        if (typeof actual !== "number" || !Number.isFinite(actual)) continue;
        const line: AccuracyLine = {
          madeAt: s.month,
          month: p.month,
          low: p.low,
          likely: p.likely,
          high: p.high,
          actual,
          inRange: actual >= Math.min(p.low, p.high) && actual <= Math.max(p.low, p.high),
          errorPercent: actual !== 0 ? r1((Math.abs(actual - p.likely) / Math.abs(actual)) * 100) : null,
        };
        byMetric.set(key, [...(byMetric.get(key) ?? []), line]);
      }
    }
  }
  return [...byMetric.entries()].map(([metricKey, lines]) => {
    const inRange = lines.filter((l) => l.inRange).length;
    const errs = lines.map((l) => l.errorPercent).filter((x): x is number => x != null);
    return {
      metricKey,
      label: label(metricKey),
      checked: lines.length,
      inRange,
      inRangePercent: lines.length ? r1((inRange / lines.length) * 100) : null,
      meanAbsErrorPercent: errs.length ? r1(errs.reduce((a, b) => a + b, 0) / errs.length) : null,
      lines: lines.sort((a, b) => (a.month === b.month ? a.madeAt.localeCompare(b.madeAt) : a.month.localeCompare(b.month))),
    };
  });
}
