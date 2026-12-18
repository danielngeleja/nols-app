"use client";

import type { ReactNode } from "react";
import Link from "next/link";

/**
 * Shared bits for the Goals workspace (docs/GOALS_AND_ROUTE.md). Fetching,
 * the finance lock, dates and form classes come from the Expenses workspace
 * (../expenses/_shared), so both behave the same.
 */

export type Basis = "RECORDED" | "ESTIMATED" | "DECLARED" | "MISSING";
export type Unit = "TZS" | "PERCENT" | "COUNT" | "MONTHS";
export type MetricValue = { value: number | null; basis: Basis; low?: number | null; high?: number | null; note?: string };
export type MonthFigures = { month: string; live: boolean; values: Record<string, MetricValue>; quality: Array<{ key: string; detail: string }> };
export type MetricDef = { key: string; label: string; unit: Unit; group: string; better: "HIGHER" | "LOWER"; formula: string };
export type GoalLine = {
  ref: string;
  title: string;
  metricKey: string;
  metricLabel: string;
  unit: Unit;
  direction: "AT_LEAST" | "AT_MOST";
  target: number;
  deadlineMonth: string;
  baseline: number | null;
  baselineMonth: string | null;
  actual: number | null;
  actualBasis: Basis;
  progress: number | null;
  reached: boolean;
  monthsLeft: number;
  parentRef: string | null;
  status: string;
};
export type Snapshot = {
  month: string;
  figures: MonthFigures;
  goals: GoalLine[];
  facts: Array<{ kind: string; value: number | null; low: number | null; high: number | null; asOf: string; evidence: string }>;
  restatements: Array<{ month: string; key: string; label: string; sealed: number | null; now: number | null; difference: number }>;
  routes?: GoalRoute[];
  signals?: Signal[];
  recommendations?: Recommendation[];
  milestones?: SealedMilestone[];
  /** Reconstructed months this seal's forecasts and trends leaned on. */
  reconstructedMonths?: string[];
  generatedAt: string;
};

export type RouteStatus = "ON_ROUTE" | "AT_RISK" | "OFF_ROUTE" | "NO_FORECAST" | "MET" | "MISSED" | "RETIRED";
export type ForecastPoint = { month: string; low: number; likely: number; high: number };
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
export type Forecast =
  | { ok: false; reason: string; months: number }
  | { ok: true; method: "LOG" | "LINEAR"; months: number; fromMonth: string; toMonth: string; seasonal: boolean; trendGrowth: number; points: ForecastPoint[] };
export type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type SignalFigure = { label: string; value: number | string | null; unit?: Unit | "DAYS" };
export type Signal = {
  key: string;
  rule: string;
  title: string;
  severity: Severity;
  detail: string;
  figures: SignalFigure[];
  href: string;
  ack?: { note: string; month: string; by: string | null; at: string } | null;
  since?: string | null;
  recommendations?: Recommendation[];
};
export type Recommendation = { signalKey: string; rule: string; text: string; figures: SignalFigure[]; href: string };
export type MilestoneRule =
  | { shape: "AT_SEAL"; metric: string; op: "GTE" | "LTE"; value: number }
  | { shape: "CONSECUTIVE"; metric: string; op: "GTE" | "LTE"; value: number; months: number }
  | { shape: "PERIOD_SUM"; metric: string; op: "GTE" | "LTE"; value: number; period: "QUARTER" | "YEAR" };
export type SealedMilestone = { ref: string; name: string; rule: MilestoneRule; description: string; met: boolean; evidence: Array<{ month: string; value: number | null }>; progress: string };

/** A milestone rule in words, with the level in the metric's unit. */
export function ruleText(rule: MilestoneRule, metricLabel: string, unit: Unit) {
  const op = rule.op === "GTE" ? "at least" : "at most";
  const level = fmt(rule.value, unit, true);
  if (rule.shape === "AT_SEAL") return `${metricLabel} ${op} ${level} at a seal`;
  if (rule.shape === "CONSECUTIVE") return `${metricLabel} ${op} ${level} for ${rule.months} sealed months in a row`;
  return `${metricLabel} adding up to ${op} ${level} over a calendar ${rule.period === "QUARTER" ? "quarter" : "year"}`;
}

/** Rule-based next steps under a signal, each naming its rule. */
export function Recommendations({ items }: { items: Recommendation[] | undefined }) {
  if (!items?.length) return null;
  return (
    <ul className="m-0 mt-3 list-none space-y-2 p-0">
      {items.map((r, i) => (
        <li key={i} className="rounded-lg border border-solid border-emerald-100 bg-emerald-50/60 px-3 py-2">
          <p className="m-0 text-xs text-neutral-800">{r.text}</p>
          <p className="m-0 mt-1 flex flex-wrap items-center gap-x-3 text-[10px] text-neutral-500">
            <span>Rule: {r.rule}</span>
            <Link href={r.href} className="font-semibold text-[#02665e] no-underline hover:underline">Where to act</Link>
          </p>
        </li>
      ))}
    </ul>
  );
}

const ROUTE: Record<RouteStatus, { label: string; tone: string; hint: string }> = {
  ON_ROUTE: { label: "On route", tone: "bg-emerald-100 text-emerald-800", hint: "The likely forecast reaches the target by the deadline" },
  AT_RISK: { label: "At risk", tone: "bg-amber-100 text-amber-800", hint: "The target is inside the forecast range but past the likely value" },
  OFF_ROUTE: { label: "Off route", tone: "bg-rose-100 text-rose-800", hint: "The target is outside the forecast range" },
  NO_FORECAST: { label: "No forecast", tone: "bg-neutral-100 text-neutral-600", hint: "Fewer than 4 sealed months, or the deadline is sealed" },
  MET: { label: "Met", tone: "bg-emerald-600 text-white", hint: "Settled by the seal of the deadline month" },
  MISSED: { label: "Missed", tone: "bg-rose-600 text-white", hint: "Settled by the seal of the deadline month" },
  RETIRED: { label: "Retired", tone: "bg-neutral-200 text-neutral-600", hint: "No longer tracked" },
};

export function RouteTag({ route }: { route: Pick<GoalRoute, "status" | "reason"> | null | undefined }) {
  if (!route) return null;
  const r = ROUTE[route.status] ?? ROUTE.NO_FORECAST;
  return <span title={route.reason ?? r.hint} className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${r.tone}`}>{r.label}</span>;
}

const SEVERITY: Record<Severity, string> = {
  CRITICAL: "bg-rose-600 text-white",
  HIGH: "bg-rose-100 text-rose-800",
  MEDIUM: "bg-amber-100 text-amber-800",
  LOW: "bg-neutral-100 text-neutral-600",
};
export function SeverityTag({ severity }: { severity: Severity }) {
  return <span className={`inline-flex shrink-0 items-center rounded-[4px] px-1.5 py-0.5 text-[11px] font-semibold ${SEVERITY[severity] ?? SEVERITY.LOW}`}>{severity.charAt(0) + severity.slice(1).toLowerCase()}</span>;
}

/** A signal's figure in its unit. */
export function fmtSignalFigure(f: SignalFigure) {
  if (f.value == null) return "Not available";
  if (typeof f.value === "string") return f.value;
  if (f.unit === "DAYS") return `${Math.round(f.value)} days`;
  if (!f.unit) return Math.abs(f.value) >= 10_000 ? compact(f.value) : String(Math.round(f.value * 10) / 10);
  return fmt(f.value, f.unit);
}

const compact = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(a >= 10_000_000_000 ? 1 : 2)}B`;
  if (a >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (a >= 10_000) return `${Math.round(v / 1000)}K`;
  return Math.round(v).toLocaleString("en-US");
};

/** A metric value in its unit. `full` writes TZS amounts out in full. */
export function fmt(value: number | null | undefined, unit: Unit, full = false): string {
  if (value == null || !Number.isFinite(value)) return "Not available";
  if (unit === "TZS") return `TZS ${full ? Math.round(value).toLocaleString("en-US") : compact(value)}`;
  if (unit === "PERCENT") return `${value.toFixed(Math.abs(value) >= 100 ? 0 : 1)}%`;
  if (unit === "MONTHS") return `${value.toFixed(1)} months`;
  return Math.round(value).toLocaleString("en-US");
}

/** A metric value, including the valuation range. */
export function fmtValue(v: MetricValue | undefined, unit: Unit, full = false): string {
  if (!v) return "Not available";
  if (v.low != null && v.high != null) return `${fmt(v.low, unit, full)} to ${fmt(v.high, unit, full)}`;
  return fmt(v.value, unit, full);
}

export const monthName = (month: string, short = false) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: short ? "short" : "long", year: "numeric", timeZone: "UTC" });

const BASIS: Record<Basis, { label: string; tone: string; hint: string }> = {
  RECORDED: { label: "Recorded", tone: "bg-emerald-50 text-emerald-800 ring-emerald-200", hint: "Read from a ledger NoLSAF writes when the money moves" },
  ESTIMATED: { label: "Estimated", tone: "bg-amber-50 text-amber-800 ring-amber-200", hint: "Computed by a written rule because the real figure is not recorded yet" },
  DECLARED: { label: "Declared", tone: "bg-sky-50 text-sky-800 ring-sky-200", hint: "Entered by an admin with evidence" },
  MISSING: { label: "Missing", tone: "bg-rose-50 text-rose-800 ring-rose-200", hint: "Needed but not available" },
};

export function BasisTag({ basis, dark = false }: { basis: Basis; dark?: boolean }) {
  const b = BASIS[basis] ?? BASIS.MISSING;
  if (dark) {
    const tone = basis === "RECORDED" ? "text-emerald-300 ring-emerald-300/30" : basis === "ESTIMATED" ? "text-amber-300 ring-amber-300/30" : basis === "DECLARED" ? "text-sky-300 ring-sky-300/30" : "text-rose-300 ring-rose-300/30";
    return <span title={b.hint} className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${tone}`}>{b.label}</span>;
  }
  return <span title={b.hint} className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${b.tone}`}>{b.label}</span>;
}

export function GoalState({ goal }: { goal: Pick<GoalLine, "status" | "reached" | "progress" | "monthsLeft"> }) {
  const s =
    goal.status === "MET" ? { label: "Met", tone: "bg-emerald-600 text-white" }
    : goal.status === "MISSED" ? { label: "Missed", tone: "bg-rose-600 text-white" }
    : goal.status === "RETIRED" ? { label: "Retired", tone: "bg-neutral-200 text-neutral-600" }
    : goal.reached ? { label: "At target", tone: "bg-emerald-100 text-emerald-800" }
    : goal.progress == null ? { label: "No figure yet", tone: "bg-neutral-100 text-neutral-600" }
    : { label: `${goal.monthsLeft} month${goal.monthsLeft === 1 ? "" : "s"} left`, tone: "bg-neutral-100 text-neutral-700" };
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${s.tone}`}>{s.label}</span>;
}

/** Progress from baseline to target, with the target line at 100%. */
export function ProgressBar({ progress, reached }: { progress: number | null; reached: boolean }) {
  const p = progress == null ? 0 : Math.min(1, progress);
  return (
    <span className="relative block h-1.5 w-full overflow-hidden rounded-full bg-neutral-100" aria-hidden>
      <span className={`block h-full rounded-full transition-[width] duration-700 ${reached ? "bg-emerald-500" : p >= 0.66 ? "bg-[#02665e]" : p >= 0.33 ? "bg-amber-400" : "bg-rose-400"}`} style={{ width: `${Math.max(progress == null ? 0 : 3, p * 100)}%` }} />
    </span>
  );
}

export function Card({ title, note, action, children, className = "" }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 overflow-hidden rounded-md border border-solid border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className}`}>
      <div className="flex flex-wrap items-center gap-3 border-0 border-b border-solid border-neutral-100 px-5 py-3.5">
        <div className="mr-auto min-w-0">
          <p className="m-0 text-sm font-bold text-neutral-900">{title}</p>
          {note ? <p className="m-0 mt-0.5 text-xs text-neutral-500">{note}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return (
    <div className="px-5 py-10 text-center">
      <p className="m-0 text-sm font-semibold text-neutral-900">{title}</p>
      <p className="mx-auto m-0 mt-1 max-w-md text-xs text-neutral-500">{detail}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
