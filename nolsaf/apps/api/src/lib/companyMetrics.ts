/**
 * Goals and Route (docs/GOALS_AND_ROUTE.md): the metric catalogue and the
 * figures for one EAT month.
 *
 * One rule: every actual is computed here from the books. Nothing in this
 * file reads a typed actual. Facts the platform cannot see (cash, the
 * valuation multiple) come only from company_declared_fact and are labelled
 * DECLARED. Every figure reuses the code that produces it on Finance and
 * Expenses, so the screens can never disagree.
 */
import { createHash } from "node:crypto";
import { prisma } from "@nolsaf/prisma";
import { computeFinanceOverview } from "./financeOverview.js";
import { monthBounds, monthCoverage } from "./payrollCoverage.js";
import { BASE_CURRENCY, getFxRates } from "./fx.js";

export type Basis = "RECORDED" | "ESTIMATED" | "DECLARED" | "MISSING";
export type Unit = "TZS" | "PERCENT" | "COUNT" | "MONTHS";
export type MetricDef = {
  key: string;
  label: string;
  unit: Unit;
  group: "Revenue" | "Margin" | "Costs" | "Supply" | "Company";
  /** Which way is good, the default direction for a goal on it. */
  better: "HIGHER" | "LOWER";
  formula: string;
};
export type MetricValue = { value: number | null; basis: Basis; low?: number | null; high?: number | null; note?: string };
export type MonthFigures = {
  month: string;
  /** True while the month is still running in EAT. */
  live: boolean;
  values: Record<string, MetricValue>;
  /** Every figure that is not RECORDED, said in words, for the data quality strip. */
  quality: Array<{ key: string; detail: string }>;
  /**
   * Figures the risk signals read that are not catalogue metrics. Optional so
   * seals made before phase 2 still read; a missing input raises nothing.
   */
  inputs?: {
    /** Completed guest refunds in the month, TZS. */
    refunds: number;
    /** Expenses in the month still without a locked rate. */
    unlockedFxExpenses: number;
    /** Unrecovered tour payout recoveries, TZS. */
    payoutRecoveryAtRisk: number;
    /** The single owner or operator bringing the most NoLSAF revenue. No identity is kept. */
    topPartner: { kind: "OWNER" | "OPERATOR"; revenue: number } | null;
  };
};

export const STREAMS = [
  { key: "accommodation", label: "Accommodation" },
  { key: "tours", label: "Tours" },
  { key: "transport", label: "Transport" },
  { key: "groupStay", label: "Group stay" },
  { key: "subscriptions", label: "Subscriptions" },
  { key: "longStay", label: "Long stay" },
  { key: "eventHire", label: "Event hire" },
] as const;

export const METRICS: MetricDef[] = [
  { key: "revenue", label: "NoLSAF revenue", unit: "TZS", group: "Revenue", better: "HIGHER", formula: "Finance overview: totals.nolsafRevenue for the month" },
  ...STREAMS.map((s) => ({ key: `revenue.${s.key}`, label: `${s.label} revenue`, unit: "TZS" as Unit, group: "Revenue" as const, better: "HIGHER" as const, formula: `Finance overview: ${s.key} stream revenue` })),
  { key: "gmv", label: "Guest money through NoLSAF", unit: "TZS", group: "Revenue", better: "HIGHER", formula: "Finance overview: totals.gmv" },
  { key: "takeRate", label: "Take rate", unit: "PERCENT", group: "Revenue", better: "HIGHER", formula: "revenue / gmv" },
  { key: "bookings", label: "Paid bookings", unit: "COUNT", group: "Revenue", better: "HIGHER", formula: "Finance overview: totals.realizedCount" },
  ...STREAMS.map((s) => ({ key: `bookings.${s.key}`, label: `${s.label} paid bookings`, unit: "COUNT" as Unit, group: "Revenue" as const, better: "HIGHER" as const, formula: `Finance overview: ${s.key} realizedCount` })),
  { key: "avgValue", label: "Average booking value", unit: "TZS", group: "Revenue", better: "HIGHER", formula: "gmv / paid bookings" },
  ...STREAMS.map((s) => ({ key: `avgValue.${s.key}`, label: `${s.label} average booking value`, unit: "TZS" as Unit, group: "Revenue" as const, better: "HIGHER" as const, formula: `Finance overview: ${s.key} gmv / realizedCount` })),
  { key: "repeatGuestRate", label: "Repeat guests", unit: "PERCENT", group: "Revenue", better: "HIGHER", formula: "accommodation guests with an account who paid a booking this month and had paid one before it, / all such guests this month" },
  { key: "revenueRunRate", label: "Annual revenue run rate", unit: "TZS", group: "Company", better: "HIGHER", formula: "average monthly revenue of this month and up to 2 sealed months before it, x 12 (at a seal: the 3 months ending with the sealed month)" },
  { key: "contribution", label: "Contribution", unit: "TZS", group: "Margin", better: "HIGHER", formula: "Margin: revenue less commissions, referrals, gateway fees and bonuses" },
  { key: "contributionMargin", label: "Contribution margin", unit: "PERCENT", group: "Margin", better: "HIGHER", formula: "contribution / revenue" },
  { key: "net", label: "Net result", unit: "TZS", group: "Margin", better: "HIGHER", formula: "Margin: contribution less running costs" },
  { key: "netMargin", label: "Net margin", unit: "PERCENT", group: "Margin", better: "HIGHER", formula: "net / revenue" },
  { key: "totalCosts", label: "Total costs incl. payroll", unit: "TZS", group: "Costs", better: "LOWER", formula: "Coverage: costs of revenue + running costs + payroll" },
  { key: "payrollCost", label: "Payroll cost", unit: "TZS", group: "Costs", better: "LOWER", formula: "Coverage: the month's payroll (paid run, open run or projected)" },
  { key: "coverage", label: "Revenue covers costs", unit: "PERCENT", group: "Costs", better: "HIGHER", formula: "revenue / total costs" },
  { key: "commissionShare", label: "Sales cost per revenue", unit: "PERCENT", group: "Costs", better: "LOWER", formula: "(sales commissions + referral earnings) / revenue" },
  { key: "liveSupply", label: "Properties on sale", unit: "COUNT", group: "Supply", better: "HIGHER", formula: "approved properties, counted when the month is read" },
  { key: "partnerOnboarded", label: "Properties onboarded by sales partners", unit: "COUNT", group: "Supply", better: "HIGHER", formula: "approved properties with a verified or active sales attribution" },
  { key: "cash", label: "Cash in bank and wallets", unit: "TZS", group: "Company", better: "HIGHER", formula: "latest declared cash position on or before the month end" },
  { key: "runwayMonths", label: "Months of runway", unit: "MONTHS", group: "Company", better: "HIGHER", formula: "cash / average monthly loss (this month and up to 2 sealed months before); blank when not losing money" },
  { key: "valuation", label: "Indicative valuation", unit: "TZS", group: "Company", better: "HIGHER", formula: "revenue run rate x declared multiple range; always a range" },
];
export const METRIC_KEYS = new Set(METRICS.map((m) => m.key));
export const metricDef = (key: string) => METRICS.find((m) => m.key === key) ?? null;

// ── Months (EAT) ─────────────────────────────────────────────────────────────

export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export function eatMonthOf(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit" }).format(date).slice(0, 7);
}
export function eatDayOfMonth(date: Date) {
  return Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", day: "2-digit" }).format(date));
}
export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
export function monthsBetween(from: string, to: string) {
  const [a, b] = [from, to].map((s) => s.split("-").map(Number));
  return (b[0] - a[0]) * 12 + (b[1] - a[1]);
}

/**
 * Can `month` be sealed now? It must have ended, the 3rd EAT day of the next
 * month must have arrived (late bills land), it must not be sealed, and seals
 * run in order: after the first, only the month right after the latest seal.
 */
export function sealBlocker(month: string, now: Date, sealedMonths: string[]): string | null {
  if (!MONTH.test(month)) return "Pick a month.";
  const current = eatMonthOf(now);
  if (month >= current) return "A month can be sealed only after it has ended.";
  if (month === shiftMonth(current, -1) && eatDayOfMonth(now) < 3) return "Wait until the 3rd so late bills and statements can land.";
  if (sealedMonths.includes(month)) return "This month is already sealed.";
  const latest = [...sealedMonths].sort().pop();
  if (latest && month < latest) return "A later month is already sealed.";
  if (latest && month !== shiftMonth(latest, 1)) return `Seal ${shiftMonth(latest, 1)} first. Months are sealed in order.`;
  return null;
}

// ── Hash ─────────────────────────────────────────────────────────────────────

/** JSON with object keys sorted at every level, so the same record always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.keys(value as Record<string, unknown>)
    .filter((k) => (value as any)[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as any)[k])}`);
  return `{${entries.join(",")}}`;
}
export const sealHash = (snapshot: unknown) => createHash("sha256").update(canonicalJson(snapshot)).digest("hex");

// ── Goal progress ────────────────────────────────────────────────────────────

/**
 * How far a goal has come from its baseline to its target, 0 to 1 (can pass
 * 1). Null when there is no actual or no movement to measure against.
 */
export function goalProgress(direction: string, baseline: number | null, target: number, actual: number | null) {
  if (actual == null) return { progress: null as number | null, reached: false };
  const reached = direction === "AT_MOST" ? actual <= target : actual >= target;
  const start = baseline ?? 0;
  const span = target - start;
  if (span === 0) return { progress: reached ? 1 : 0, reached };
  const raw = (actual - start) / span;
  return { progress: Math.max(0, Math.round(raw * 1000) / 1000), reached };
}

// ── The month's figures ──────────────────────────────────────────────────────

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const r2 = (x: number) => Math.round(x * 100) / 100;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

export type DeclaredFact = { kind: string; value: number | null; low: number | null; high: number | null; asOf: string; evidence: string };

/** The newest declaration of each kind on or before `asOf`. */
export async function declaredFactsAt(asOf: Date) {
  const rows = await prisma.companyDeclaredFact.findMany({ where: { asOf: { lte: asOf } }, orderBy: [{ asOf: "desc" }, { id: "desc" }] });
  const out = new Map<string, DeclaredFact>();
  for (const r of rows) {
    if (out.has(r.kind)) continue;
    out.set(r.kind, {
      kind: r.kind,
      value: r.value == null ? null : n(r.value),
      low: r.valueLow == null ? null : n(r.valueLow),
      high: r.valueHigh == null ? null : n(r.valueHigh),
      asOf: r.asOf.toISOString(),
      evidence: r.evidence,
    });
  }
  return out;
}

/**
 * Every catalogue metric for one EAT month. `priorSealed` holds the sealed
 * figures of earlier months (newest last), used for the run rate and runway;
 * those are never recomputed, so a sealed month's figures cannot drift.
 */
export async function monthFigures(month: string, priorSealed: Array<Record<string, MetricValue>> = [], now = new Date()): Promise<MonthFigures> {
  const { start, end } = monthBounds(month);
  const live = month === eatMonthOf(now);
  const overview = await computeFinanceOverview(start.toISOString(), end.toISOString());
  const [coverage, liveSupply, attributed, facts] = await Promise.all([
    monthCoverage(month, overview),
    prisma.property.count({ where: { status: "APPROVED" } }),
    prisma.propertySalesAttribution.findMany({ where: { status: { in: ["VERIFIED", "ACTIVE"] }, property: { status: "APPROVED" } }, distinct: ["propertyId"], select: { propertyId: true } }),
    declaredFactsAt(end),
  ]);

  const values: Record<string, MetricValue> = {};
  const quality: MonthFigures["quality"] = [];
  const margin = overview.margin;
  const gateway = margin?.costs.find((c) => c.key === "gatewayFees");
  const marginBasis: Basis = !margin ? "MISSING" : gateway && gateway.basis !== "STATEMENTS" ? "ESTIMATED" : "RECORDED";
  if (gateway && gateway.basis === "ESTIMATE") quality.push({ key: "gatewayFees", detail: "Gateway fees are estimated from rates, not recorded from settlement statements." });
  if (gateway && gateway.basis === "MISSING") quality.push({ key: "gatewayFees", detail: "Gateway fees are not recorded or estimated." });
  for (const c of margin?.notRecorded ?? []) if (c.key !== "gatewayFees") quality.push({ key: c.key, detail: `${c.label}: ${c.detail}` });

  const revenue = n(overview.totals.nolsafRevenue);
  const gmv = n(overview.totals.gmv);
  values.revenue = { value: r2(revenue), basis: "RECORDED" };
  values.gmv = { value: r2(gmv), basis: "RECORDED" };
  values.takeRate = { value: pct(revenue, gmv), basis: "RECORDED" };
  values.bookings = { value: n(overview.totals.realizedCount), basis: "RECORDED" };
  values.avgValue = { value: overview.totals.realizedCount > 0 ? r2(gmv / overview.totals.realizedCount) : null, basis: "RECORDED" };
  for (const s of STREAMS) {
    const row = overview.streams.find((x) => x.key === s.key);
    values[`revenue.${s.key}`] = { value: row ? r2(n(row.nolsafRevenue)) : 0, basis: "RECORDED" };
    values[`bookings.${s.key}`] = { value: row ? n(row.realizedCount) : 0, basis: "RECORDED" };
    values[`avgValue.${s.key}`] = { value: row && n(row.realizedCount) > 0 ? r2(n(row.gmv) / n(row.realizedCount)) : null, basis: "RECORDED" };
  }
  const repeat = await repeatGuests(start, end);
  values.repeatGuestRate = { value: pct(repeat.returning, repeat.guests), basis: "RECORDED", note: repeat.guests ? `${repeat.returning} of ${repeat.guests} guests` : "No account guests paid this month" };

  values.contribution = { value: margin ? n(margin.contribution) : null, basis: marginBasis };
  values.contributionMargin = { value: margin ? margin.contributionMarginPercent : null, basis: marginBasis };
  const netBasis: Basis = marginBasis === "RECORDED" && (margin?.notRecorded ?? []).length ? "ESTIMATED" : marginBasis;
  values.net = { value: margin ? n(margin.net) : null, basis: netBasis, note: netBasis === "ESTIMATED" ? "Some costs are estimated or not recorded yet" : undefined };
  values.netMargin = { value: margin ? margin.netMarginPercent : null, basis: netBasis };

  const payrollBasis: Basis = coverage.payroll.basis === "PROJECTED" || coverage.payroll.basis === "DRAFT" || coverage.payroll.basis === "APPROVED" ? "ESTIMATED" : "RECORDED";
  if (payrollBasis === "ESTIMATED") quality.push({ key: "payroll", detail: `Payroll is ${coverage.payroll.basis === "PROJECTED" ? "projected from the register" : "from an open pay run"}, not yet paid.` });
  const costBasis: Basis = payrollBasis === "ESTIMATED" || marginBasis !== "RECORDED" ? "ESTIMATED" : "RECORDED";
  values.payrollCost = { value: r2(n(coverage.payroll.amount)), basis: payrollBasis };
  values.totalCosts = { value: r2(n(coverage.totalCosts)), basis: costBasis };
  values.coverage = { value: coverage.coveragePercent, basis: costBasis };
  const salesCost = n(margin?.costs.find((c) => c.key === "salesCommissions")?.amount) + n(margin?.costs.find((c) => c.key === "referralEarnings")?.amount);
  values.commissionShare = { value: pct(salesCost, revenue), basis: margin ? "RECORDED" : "MISSING" };

  values.liveSupply = { value: liveSupply, basis: "RECORDED", note: live ? undefined : "Counted when the month was read, not at its end" };
  values.partnerOnboarded = { value: attributed.length, basis: "RECORDED" };

  // Rolling figures: this month plus up to two sealed months before it.
  const window = [...priorSealed.slice(-2), values];
  const revs = window.map((v) => v.revenue?.value).filter((x): x is number => typeof x === "number");
  const runRate = revs.length ? r2((revs.reduce((a, b) => a + b, 0) / revs.length) * 12) : null;
  values.revenueRunRate = { value: runRate, basis: "RECORDED", note: revs.length < 3 ? `From ${revs.length} month${revs.length === 1 ? "" : "s"}` : undefined };

  const cash = facts.get("CASH");
  values.cash = cash ? { value: cash.value, basis: "DECLARED", note: `As of ${cash.asOf.slice(0, 10)}, ${cash.evidence}` } : { value: null, basis: "MISSING", note: "No cash position declared" };
  if (!cash) quality.push({ key: "cash", detail: "No cash position is declared, so runway cannot be computed." });
  const nets = window.map((v) => v.net?.value).filter((x): x is number => typeof x === "number");
  const avgNet = nets.length ? nets.reduce((a, b) => a + b, 0) / nets.length : null;
  if (!cash || cash.value == null) values.runwayMonths = { value: null, basis: "MISSING" };
  else if (avgNet == null) values.runwayMonths = { value: null, basis: "MISSING", note: "No net result yet" };
  else if (avgNet >= 0) values.runwayMonths = { value: null, basis: "DECLARED", note: "Not losing money, so no runway limit" };
  else values.runwayMonths = { value: Math.round((cash.value / -avgNet) * 10) / 10, basis: "DECLARED", note: `Average monthly loss over ${nets.length} month${nets.length === 1 ? "" : "s"}` };

  const multiple = facts.get("VALUATION_MULTIPLE");
  values.valuation = multiple && runRate != null && multiple.low != null && multiple.high != null
    ? { value: null, low: r2(runRate * multiple.low), high: r2(runRate * multiple.high), basis: "DECLARED", note: `Run rate x ${multiple.low} to ${multiple.high}` }
    : { value: null, basis: "MISSING", note: multiple ? "No revenue run rate yet" : "No valuation multiple declared" };

  const inputs = await signalInputs(start, end, n(margin?.atRisk?.payoutRecovery), revenue);
  if (inputs.unlockedFxExpenses > 0) quality.push({ key: "unlockedFx", detail: `${inputs.unlockedFxExpenses} expense${inputs.unlockedFxExpenses === 1 ? "" : "s"} still use today's rate, not a locked one.` });

  return { month, live, values, quality, inputs };
}

/** Accommodation guests (with an account) who paid this month, and how many had paid before. */
async function repeatGuests(start: Date, end: Date) {
  const paid = await prisma.invoice.findMany({
    where: { ...BOOKING_INVOICE_WHERE, paidAt: { gte: start, lte: end }, booking: { userId: { not: null } } } as any,
    select: { booking: { select: { userId: true } } },
  });
  const guests = [...new Set(paid.map((p: any) => p.booking?.userId).filter((x: unknown): x is number => typeof x === "number"))];
  if (!guests.length) return { guests: 0, returning: 0 };
  const before = await prisma.invoice.findMany({
    where: { ...BOOKING_INVOICE_WHERE, paidAt: { lt: start }, booking: { userId: { in: guests } } } as any,
    select: { booking: { select: { userId: true } } },
    distinct: ["bookingId"],
  });
  const returning = new Set(before.map((p: any) => p.booking?.userId)).size;
  return { guests: guests.length, returning };
}
const BOOKING_INVOICE_WHERE = { OR: [{ invoiceNumber: null }, { NOT: { invoiceNumber: { startsWith: "OINV-" } } }] };

/** Inputs for the risk signals (spec section 8) that are not catalogue metrics. */
async function signalInputs(start: Date, end: Date, payoutRecoveryAtRisk: number, revenue: number): Promise<NonNullable<MonthFigures["inputs"]>> {
  const fx = await getFxRates();
  const toTzs = (amount: number, currency?: string | null) => {
    const cur = String(currency || BASE_CURRENCY).toUpperCase();
    if (cur === BASE_CURRENCY) return amount;
    const rate = fx.tzsPerUnit[cur];
    return Number.isFinite(rate) && rate > 0 ? amount * rate : amount;
  };
  const [refundRows, unlockedFxExpenses, owners, operators] = await Promise.all([
    prisma.paymentRefund.groupBy({ by: ["currency"], where: { status: "COMPLETED", completedAt: { gte: start, lte: end } }, _sum: { amount: true } }),
    prisma.platformExpense.count({ where: { incurredAt: { gte: start, lte: end }, fxTzsPerUnit: null, currency: { not: "TZS" } } as any }),
    prisma.invoice.groupBy({ by: ["ownerId"], where: { ...BOOKING_INVOICE_WHERE, paidAt: { gte: start, lte: end } } as any, _sum: { commissionAmount: true } }),
    prisma.tourBooking.groupBy({ by: ["operatorAgentId", "currency"], where: { paymentStatus: "PAID", paidAt: { gte: start, lte: end } }, _sum: { commissionAmount: true } }),
  ]);
  const refunds = r2(refundRows.reduce((a: number, r: any) => a + toTzs(n(r._sum.amount), r.currency), 0));
  let topPartner: { kind: "OWNER" | "OPERATOR"; revenue: number } | null = null;
  for (const o of owners as any[]) {
    const amount = n(o._sum.commissionAmount);
    if (amount > 0 && (!topPartner || amount > topPartner.revenue)) topPartner = { kind: "OWNER", revenue: r2(amount) };
  }
  const byOperator = new Map<number, number>();
  for (const o of operators as any[]) byOperator.set(o.operatorAgentId, (byOperator.get(o.operatorAgentId) ?? 0) + toTzs(n(o._sum.commissionAmount), o.currency));
  for (const amount of byOperator.values()) if (amount > 0 && (!topPartner || amount > topPartner.revenue)) topPartner = { kind: "OPERATOR", revenue: r2(amount) };
  if (topPartner && revenue <= 0) topPartner = null;
  return { refunds, unlockedFxExpenses, payoutRecoveryAtRisk: r2(payoutRecoveryAtRisk), topPartner };
}
