/**
 * Sales finance views for admins (read-only): what NoLSAF owes its sales
 * partners, how that moved month by month, who owes NoLSAF after a clawback,
 * whether payouts agree with the AzamPay disbursement ledger, and a monthly
 * statement per partner. TZS only, like withdrawals. Months are EAT months.
 */
import { eatMonthRange } from "./salesDistributionReferral.js";

const DAY_MS = 86_400_000;
const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
/** Eligible earnings waiting longer than this for approval are flagged. */
export const APPROVAL_AGE_DAYS = 3;
/** Approved payouts with no money movement after this long are flagged. */
export const STUCK_PAYOUT_DAYS = 2;
const OPEN_PAYOUT = ["REQUESTED", "UNDER_REVIEW"];
const APPROVED_UNPAID = ["APPROVED", "PROCESSING"];

const n = (value: unknown) => Math.round(Number(value || 0) * 100) / 100;
const sumOf = (agg: any, field = "commissionAmount") => n(agg?._sum?.[field]);

export function monthKeyEat(at: Date): string {
  const eat = new Date(at.getTime() + EAT_OFFSET_MS);
  return `${eat.getUTCFullYear()}-${String(eat.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function monthRangeFromKey(key: string): { start: Date; end: Date } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(key);
  if (!match) return null;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return eatMonthRange(new Date(Date.UTC(Number(match[1]), month - 1, 15)));
}

/** The last `count` EAT months, oldest first, ending with the current one. */
export function lastMonths(now: Date, count: number): string[] {
  const out: string[] = [];
  let cursor = eatMonthRange(now).start;
  for (let i = 0; i < count; i += 1) {
    out.unshift(monthKeyEat(cursor));
    cursor = eatMonthRange(new Date(cursor.getTime() - DAY_MS)).start;
  }
  return out;
}

export async function financeOverview(db: any, now = new Date()) {
  const tzs = { currency: "TZS" };
  const [validating, held, eligible, eligibleOld, available, openPayouts, approvedPayouts, stuckPayouts] = await Promise.all([
    db.salesCommission.aggregate({ where: { ...tzs, status: { in: ["PENDING", "VALIDATING"] }, heldForReviewAt: null }, _sum: { commissionAmount: true }, _count: { _all: true } }),
    db.salesCommission.aggregate({ where: { ...tzs, status: "VALIDATING", heldForReviewAt: { not: null } }, _sum: { commissionAmount: true }, _count: { _all: true } }),
    db.salesCommission.aggregate({ where: { ...tzs, status: "ELIGIBLE" }, _sum: { commissionAmount: true }, _count: { _all: true } }),
    db.salesCommission.count({ where: { ...tzs, status: "ELIGIBLE", eligibleAt: { lt: new Date(now.getTime() - APPROVAL_AGE_DAYS * DAY_MS) } } }),
    db.salesCommission.aggregate({ where: { ...tzs, status: "AVAILABLE", payoutItem: null }, _sum: { commissionAmount: true }, _count: { _all: true } }),
    db.salesPayoutRequest.aggregate({ where: { ...tzs, status: { in: OPEN_PAYOUT } }, _sum: { requestedAmount: true }, _count: { _all: true } }),
    db.salesPayoutRequest.aggregate({ where: { ...tzs, status: { in: APPROVED_UNPAID } }, _sum: { netPaidAmount: true }, _count: { _all: true } }),
    db.salesPayoutRequest.count({ where: { ...tzs, status: { in: APPROVED_UNPAID }, approvedAt: { lt: new Date(now.getTime() - STUCK_PAYOUT_DAYS * DAY_MS) } } }),
  ]);

  const owed = {
    validating: { amount: sumOf(validating), count: validating._count._all },
    heldForReview: { amount: sumOf(held), count: held._count._all },
    eligible: { amount: sumOf(eligible), count: eligible._count._all, waitingTooLong: eligibleOld },
    available: { amount: sumOf(available), count: available._count._all },
    inReview: { amount: sumOf(openPayouts, "requestedAmount"), count: openPayouts._count._all },
    approvedUnpaid: { amount: sumOf(approvedPayouts, "netPaidAmount"), count: approvedPayouts._count._all, stuck: stuckPayouts },
  };
  // Money partners have earned and NoLSAF has not paid yet (held amounts are not promised).
  const total = n(owed.validating.amount + owed.eligible.amount + Math.max(0, owed.available.amount) + owed.inReview.amount + owed.approvedUnpaid.amount);

  const months = lastMonths(now, 6);
  const trend = await Promise.all(months.map(async (month) => {
    const range = monthRangeFromKey(month)!;
    const window = { gte: range.start, lt: range.end };
    const [earned, reversed, paid] = await Promise.all([
      db.salesCommission.aggregate({ where: { ...tzs, earnedAt: window, commissionAmount: { gt: 0 }, type: { not: "MANUAL_ADJUSTMENT" } }, _sum: { commissionAmount: true, eligibleNetRevenue: true } }),
      db.salesCommission.aggregate({ where: { ...tzs, reversedAt: window, status: "REVERSED" }, _sum: { commissionAmount: true } }),
      db.salesPayoutRequest.aggregate({ where: { ...tzs, status: "PAID", paidAt: window }, _sum: { netPaidAmount: true, withholdingTaxAmount: true } }),
    ]);
    const revenue = sumOf(earned, "eligibleNetRevenue");
    const earnedAmount = sumOf(earned);
    return {
      month,
      earned: earnedAmount,
      reversed: sumOf(reversed),
      paid: sumOf(paid, "netPaidAmount"),
      withholdingTax: sumOf(paid, "withholdingTaxAmount"),
      revenue,
      // Cost of sales: the share of the revenue behind these earnings that went to partners.
      sharePercent: revenue > 0 ? Math.round((earnedAmount / revenue) * 1000) / 10 : null,
    };
  }));

  return { currency: "TZS", owed, total, trend, owing: await partnersOwing(db) };
}

/** Partners whose withdrawable balance is below zero after a paid earning was clawed back. */
export async function partnersOwing(db: any) {
  const grouped = await db.salesCommission.groupBy({
    by: ["salesPartnerId"],
    where: { currency: "TZS", status: "AVAILABLE", payoutItem: null },
    _sum: { commissionAmount: true },
    having: { commissionAmount: { _sum: { lt: 0 } } },
  });
  if (!grouped.length) return [];
  const partners = await db.salesPartnerProfile.findMany({
    where: { id: { in: grouped.map((g: any) => g.salesPartnerId) } },
    select: { id: true, agentCode: true, user: { select: { name: true, fullName: true } } },
  });
  const byId = new Map<number, any>(partners.map((p: any) => [p.id, p]));
  return grouped
    .map((g: any) => {
      const p = byId.get(g.salesPartnerId);
      return { agentCode: p?.agentCode ?? null, name: p?.user?.fullName || p?.user?.name || "Partner", owes: Math.abs(n(g._sum.commissionAmount)) };
    })
    .sort((a: any, b: any) => b.owes - a.owes)
    .slice(0, 50);
}

export type ReconciliationIssue = { referenceNumber: string; kind: string; detail: string };

/**
 * Every approved or paid payout of the last 90 days against the AzamPay
 * disbursement ledger. Agreement means: a live disbursement exists once a payout
 * is approved, it carries the payout's net amount, and both sides say PAID together.
 */
export async function reconcilePayouts(db: any, now = new Date()): Promise<{ checked: number; issues: ReconciliationIssue[] }> {
  const payouts = await db.salesPayoutRequest.findMany({
    where: { status: { in: [...APPROVED_UNPAID, "PAID"] }, approvedAt: { gte: new Date(now.getTime() - 90 * DAY_MS) } },
    select: { id: true, referenceNumber: true, status: true, netPaidAmount: true, approvedAt: true },
    take: 2000,
  });
  if (!payouts.length) return { checked: 0, issues: [] };
  const disbursements = await db.disbursement.findMany({
    where: { sourceType: "SALES_PAYOUT", sourceId: { in: payouts.map((p: any) => p.id) }, status: { not: "FAILED" } },
    select: { sourceId: true, status: true, amount: true },
  });
  const bySource = new Map<number, any[]>();
  for (const d of disbursements) bySource.set(d.sourceId, [...(bySource.get(d.sourceId) || []), d]);
  const issues: ReconciliationIssue[] = [];
  for (const p of payouts) {
    const rows = bySource.get(p.id) || [];
    const ref = p.referenceNumber;
    const paidRow = rows.find((d) => d.status === "PAID");
    if (rows.length > 1) issues.push({ referenceNumber: ref, kind: "DUPLICATE", detail: `${rows.length} live disbursements for one payout.` });
    if (p.status === "PAID" && !paidRow) {
      issues.push({ referenceNumber: ref, kind: "PAID_WITHOUT_TRANSFER", detail: "Marked paid, but no paid AzamPay transfer is recorded." });
    } else if (p.status !== "PAID" && paidRow) {
      issues.push({ referenceNumber: ref, kind: "TRANSFER_NOT_RECORDED", detail: "AzamPay transfer is paid, but the payout is not marked paid." });
    } else if (!rows.length && p.approvedAt && new Date(p.approvedAt).getTime() < now.getTime() - STUCK_PAYOUT_DAYS * DAY_MS) {
      issues.push({ referenceNumber: ref, kind: "NO_TRANSFER", detail: `Approved over ${STUCK_PAYOUT_DAYS} days ago and not sent to AzamPay.` });
    }
    const live = paidRow || rows[0];
    if (live && p.netPaidAmount != null && Math.abs(n(live.amount) - n(p.netPaidAmount)) >= 0.01) {
      issues.push({ referenceNumber: ref, kind: "AMOUNT_MISMATCH", detail: `Transfer is TSh ${n(live.amount).toLocaleString("en-US")}, payout net is TSh ${n(p.netPaidAmount).toLocaleString("en-US")}.` });
    }
  }
  return { checked: payouts.length, issues };
}

export type StatementRow = {
  agentCode: string;
  name: string;
  earned: number;
  reversed: number;
  adjustments: number;
  paidGross: number;
  deductions: number;
  withholdingTax: number;
  paidNet: number;
};

/** One EAT month, one row per partner with any movement. */
export async function monthlyStatement(db: any, month: string): Promise<{ month: string; rows: StatementRow[]; totals: Omit<StatementRow, "agentCode" | "name"> } | null> {
  const range = monthRangeFromKey(month);
  if (!range) return null;
  const window = { gte: range.start, lt: range.end };
  const tzs = { currency: "TZS" };
  const [earned, reversed, adjustments, paid] = await Promise.all([
    db.salesCommission.groupBy({ by: ["salesPartnerId"], where: { ...tzs, earnedAt: window, commissionAmount: { gt: 0 }, type: { not: "MANUAL_ADJUSTMENT" } }, _sum: { commissionAmount: true } }),
    db.salesCommission.groupBy({ by: ["salesPartnerId"], where: { ...tzs, reversedAt: window, status: "REVERSED" }, _sum: { commissionAmount: true } }),
    db.salesCommission.groupBy({ by: ["salesPartnerId"], where: { ...tzs, earnedAt: window, type: "MANUAL_ADJUSTMENT" }, _sum: { commissionAmount: true } }),
    db.salesPayoutRequest.groupBy({ by: ["salesPartnerId"], where: { ...tzs, status: "PAID", paidAt: window }, _sum: { approvedAmount: true, deductionAmount: true, withholdingTaxAmount: true, netPaidAmount: true } }),
  ]);
  const ids = new Set<number>([...earned, ...reversed, ...adjustments, ...paid].map((g: any) => g.salesPartnerId));
  const partners = ids.size
    ? await db.salesPartnerProfile.findMany({ where: { id: { in: [...ids] } }, select: { id: true, agentCode: true, user: { select: { name: true, fullName: true } } } })
    : [];
  const pick = (list: any[], id: number, field: string) => n(list.find((g: any) => g.salesPartnerId === id)?._sum?.[field]);
  const rows: StatementRow[] = partners.map((p: any) => ({
    agentCode: p.agentCode,
    name: p.user?.fullName || p.user?.name || "Partner",
    earned: pick(earned, p.id, "commissionAmount"),
    reversed: pick(reversed, p.id, "commissionAmount"),
    adjustments: pick(adjustments, p.id, "commissionAmount"),
    paidGross: pick(paid, p.id, "approvedAmount"),
    deductions: pick(paid, p.id, "deductionAmount"),
    withholdingTax: pick(paid, p.id, "withholdingTaxAmount"),
    paidNet: pick(paid, p.id, "netPaidAmount"),
  })).sort((a: StatementRow, b: StatementRow) => a.agentCode.localeCompare(b.agentCode));
  const keys = ["earned", "reversed", "adjustments", "paidGross", "deductions", "withholdingTax", "paidNet"] as const;
  const totals = Object.fromEntries(keys.map((k) => [k, n(rows.reduce((s, r) => s + r[k], 0))])) as Omit<StatementRow, "agentCode" | "name">;
  return { month, rows, totals };
}

const csvCell = (value: unknown) => {
  const text = String(value ?? "");
  // Spreadsheet formula injection: a cell starting with = + - @ is shown as text.
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function statementCsv(statement: { month: string; rows: StatementRow[]; totals: Omit<StatementRow, "agentCode" | "name"> }): string {
  const header = ["Agent code", "Partner", "Earned", "Reversed", "Adjustments", "Paid gross", "Deductions", "Withholding tax", "Paid net"];
  const line = (r: Partial<StatementRow>) => [r.agentCode, r.name, r.earned, r.reversed, r.adjustments, r.paidGross, r.deductions, r.withholdingTax, r.paidNet].map(csvCell).join(",");
  return [
    `NoLSAF sales partner statement,${statement.month} (EAT),TZS`,
    header.join(","),
    ...statement.rows.map(line),
    line({ agentCode: "Total", name: "", ...statement.totals }),
  ].join("\n") + "\n";
}
