/**
 * Goals and Route, phase 3 (docs/GOALS_AND_ROUTE.md section 6): milestones.
 *
 * A milestone is a name plus an evidence rule over sealed months, built from
 * a fixed set of shapes so it can be checked and printed. It is met only by a
 * seal, never ticked, and once met it stays met. Pure functions only.
 */
import type { MetricValue } from "./companyMetrics.js";
import { metricDef, shiftMonth } from "./companyMetrics.js";

export type Comparison = "GTE" | "LTE";
export type MilestoneRule =
  | { shape: "AT_SEAL"; metric: string; op: Comparison; value: number }
  | { shape: "CONSECUTIVE"; metric: string; op: Comparison; value: number; months: number }
  | { shape: "PERIOD_SUM"; metric: string; op: Comparison; value: number; period: "QUARTER" | "YEAR" };

export type MilestoneEvaluation = {
  met: boolean;
  /** The sealed figures the result rests on, oldest first. */
  evidence: Array<{ month: string; value: number | null }>;
  /** How far along it is, in words, for the screen. */
  progress: string;
};

const NOT_ALLOWED = new Set(["valuation"]);

/** Checks a rule sent from the screen; returns the rule or a reason it was refused. */
export function parseRule(raw: unknown): { ok: true; rule: MilestoneRule } | { ok: false; error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const metric = String(r.metric ?? "");
  const def = metricDef(metric);
  if (!def) return { ok: false, error: "Pick a metric from the catalogue" };
  if (NOT_ALLOWED.has(metric)) return { ok: false, error: "Valuation is always a range. Use the revenue run rate." };
  const op = r.op === "LTE" ? "LTE" : r.op === "GTE" ? "GTE" : null;
  if (!op) return { ok: false, error: "Pick at least or at most" };
  const value = Number(r.value);
  if (!Number.isFinite(value)) return { ok: false, error: "Enter the level to reach" };
  if ((def.unit === "COUNT" || def.unit === "MONTHS") && value < 0) return { ok: false, error: "The level cannot be negative" };
  if (r.shape === "AT_SEAL") return { ok: true, rule: { shape: "AT_SEAL", metric, op, value } };
  if (r.shape === "CONSECUTIVE") {
    const months = Number(r.months);
    if (!Number.isInteger(months) || months < 2 || months > 24) return { ok: false, error: "Pick 2 to 24 months in a row" };
    return { ok: true, rule: { shape: "CONSECUTIVE", metric, op, value, months } };
  }
  if (r.shape === "PERIOD_SUM") {
    if (def.unit !== "TZS" && def.unit !== "COUNT") return { ok: false, error: "Only amounts and counts can be added up over a period" };
    if (metric === "revenueRunRate" || metric === "cash") return { ok: false, error: "This figure cannot be added up over months" };
    const period = r.period === "YEAR" ? "YEAR" : r.period === "QUARTER" ? "QUARTER" : null;
    if (!period) return { ok: false, error: "Pick a quarter or a year" };
    return { ok: true, rule: { shape: "PERIOD_SUM", metric, op, value, period } };
  }
  return { ok: false, error: "Pick how the milestone is met" };
}

const cmp = (op: Comparison, v: number, target: number) => (op === "GTE" ? v >= target : v <= target);
const num = (v: MetricValue | undefined) => (typeof v?.value === "number" && Number.isFinite(v.value) ? v.value : null);

/** The rule in plain words. Numbers are left raw; the screen formats them. */
export function describeRule(rule: MilestoneRule) {
  const label = metricDef(rule.metric)?.label ?? rule.metric;
  const op = rule.op === "GTE" ? "at least" : "at most";
  if (rule.shape === "AT_SEAL") return `${label} ${op} ${rule.value} at a seal`;
  if (rule.shape === "CONSECUTIVE") return `${label} ${op} ${rule.value} for ${rule.months} sealed months in a row`;
  return `${label} adding up to ${op} ${rule.value} over a calendar ${rule.period === "QUARTER" ? "quarter" : "year"}`;
}

/** The months of the calendar period that `month` falls in. */
export function periodMonths(month: string, period: "QUARTER" | "YEAR") {
  const [y, m] = month.split("-").map(Number);
  const first = period === "YEAR" ? 1 : Math.floor((m - 1) / 3) * 3 + 1;
  const count = period === "YEAR" ? 12 : 3;
  return Array.from({ length: count }, (_, i) => `${y}-${String(first + i).padStart(2, "0")}`);
}

/**
 * Judge a rule on sealed history (oldest first). The newest entry is the
 * month being sealed (or the latest seal, when only checking progress).
 */
export function evaluateMilestone(rule: MilestoneRule, history: Array<{ month: string; values: Record<string, MetricValue> }>): MilestoneEvaluation {
  const last = history[history.length - 1];
  if (!last) return { met: false, evidence: [], progress: "No sealed month yet" };
  const at = (month: string) => {
    const h = history.find((x) => x.month === month);
    return h ? num(h.values[rule.metric]) : null;
  };

  if (rule.shape === "AT_SEAL") {
    const v = at(last.month);
    return { met: v != null && cmp(rule.op, v, rule.value), evidence: [{ month: last.month, value: v }], progress: v == null ? "No figure at the latest seal" : `${v} at the ${last.month} seal` };
  }

  if (rule.shape === "CONSECUTIVE") {
    // The run of consecutive sealed months, ending at the newest, that meet the level.
    let streak = 0;
    for (let m = last.month; ; m = shiftMonth(m, -1)) {
      const v = at(m);
      if (v == null || !cmp(rule.op, v, rule.value)) break;
      streak += 1;
      if (streak >= rule.months) break;
    }
    const evidence = Array.from({ length: Math.max(1, streak) }, (_, i) => shiftMonth(last.month, -(Math.max(1, streak) - 1 - i))).map((month) => ({ month, value: at(month) }));
    return { met: streak >= rule.months, evidence, progress: `${streak} of ${rule.months} months in a row` };
  }

  const months = periodMonths(last.month, rule.period);
  const sealedSoFar = months.filter((m) => m <= last.month);
  const values = sealedSoFar.map((m) => ({ month: m, value: at(m) }));
  const sum = values.reduce((a, b) => a + (b.value ?? 0), 0);
  const complete = last.month === months[months.length - 1] && values.every((v) => v.value != null);
  const label = rule.period === "QUARTER" ? "quarter" : "year";
  return {
    met: complete && cmp(rule.op, sum, rule.value),
    evidence: values,
    progress: complete ? `${Math.round(sum * 100) / 100} over the ${label}` : `${Math.round(sum * 100) / 100} so far, ${months.length - sealedSoFar.length} month${months.length - sealedSoFar.length === 1 ? "" : "s"} of the ${label} left`,
  };
}
