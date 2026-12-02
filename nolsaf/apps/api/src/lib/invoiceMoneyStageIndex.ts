import { prisma } from "@nolsaf/prisma";
import { MONEY_STAGES, moneyStageOf, type MoneyStage } from "./invoiceMoneyStage.js";
import { isOwnerSubmittedInvoice } from "./accommodationPayout.js";

export type StageIndexEntry = { stage: MoneyStage; manual: boolean };
export type StageTotals = { stage: MoneyStage; label: string; count: number; total: number; netPayable: number; commission: number };
export type StageDisbursement = { status: string; paidAt: Date | null; provider?: string | null };

/** Stages in which the guest's money has reached NoLSAF. */
export const GUEST_MONEY_IN = new Set<MoneyStage>(["GUEST_PAID", "IN_REVIEW", "DISBURSING", "ON_HOLD", "FAILED", "DISBURSED"]);
/** Stages in which NoLSAF holds money it still owes the payee. */
export const OWED_TO_PAYEE = new Set<MoneyStage>(["GUEST_PAID", "IN_REVIEW", "DISBURSING", "ON_HOLD", "FAILED"]);

/**
 * Owner-invoice disbursements keyed by invoice id, newest first. Pass ids to
 * narrow the scan; omit them for every owner-invoice disbursement.
 *
 * Includes amount withdrawals (OWNER_WITHDRAWAL), which reach an owner claim
 * through payout_withdrawal_allocation rather than sourceId. Cancelled
 * allocations count too, so a failed withdrawal still shows against its claim.
 * Without them a withdrawal that failed was invisible here.
 */
export async function loadOwnerInvoiceDisbursements(ids?: number[]): Promise<Map<number, StageDisbursement[]>> {
  const collected = new Map<number, Array<StageDisbursement & { id: number }>>();
  const add = (invoiceId: number, row: { id: number; status: string; paidAt: Date | null; provider: string | null }) => {
    const list = collected.get(invoiceId) ?? [];
    if (!list.some((d) => d.id === row.id)) list.push({ id: row.id, status: row.status, paidAt: row.paidAt, provider: row.provider });
    collected.set(invoiceId, list);
  };
  const chunks = ids ? Array.from({ length: Math.ceil(ids.length / 1000) }, (_, i) => ids.slice(i * 1000, i * 1000 + 1000)) : [undefined];
  for (const chunk of chunks) {
    if (chunk && !chunk.length) continue;
    const rows = await prisma.disbursement.findMany({
      where: { sourceType: "OWNER_INVOICE", ...(chunk ? { sourceId: { in: chunk } } : {}) },
      select: { id: true, sourceId: true, status: true, paidAt: true, provider: true },
    });
    rows.forEach((d) => add(d.sourceId, d));

    const allocations = await prisma.payoutWithdrawalAllocation.findMany({
      where: chunk ? { invoiceId: { in: chunk } } : {},
      select: { invoiceId: true, challengeId: true },
    });
    const challengeIds = [...new Set(allocations.map((a) => a.challengeId))];
    if (!challengeIds.length) continue;
    const withdrawals = await prisma.disbursement.findMany({
      where: { sourceType: "OWNER_WITHDRAWAL", sourceId: { in: challengeIds } },
      select: { id: true, sourceId: true, status: true, paidAt: true, provider: true },
    });
    for (const d of withdrawals) {
      for (const a of allocations) if (a.challengeId === d.sourceId) add(a.invoiceId, d);
    }
  }
  const bySource = new Map<number, StageDisbursement[]>();
  for (const [invoiceId, list] of collected) {
    bySource.set(invoiceId, list.sort((a, b) => b.id - a.id).map(({ status, paidAt, provider }) => ({ status, paidAt, provider })));
  }
  return bySource;
}

/** Claim stages that mean the owner has claimed this booking's money. */
const CLAIMED = new Set<MoneyStage>(["IN_REVIEW", "DISBURSING", "ON_HOLD", "FAILED", "DISBURSED"]);

/**
 * Money stage of every invoice matching `where`, plus per-stage totals. The
 * stage needs the disbursement rows, so it cannot be a plain SQL filter; both
 * scans are narrow (ids, status and amounts only).
 */
export async function indexMoneyStages(where: Record<string, unknown> = {}): Promise<{ byId: Map<number, StageIndexEntry>; totals: StageTotals[] }> {
  const invoices = await prisma.invoice.findMany({
    where,
    select: { id: true, bookingId: true, status: true, invoiceNumber: true, total: true, netPayable: true, commissionAmount: true },
  });
  const bySource = await loadOwnerInvoiceDisbursements(Object.keys(where).length ? invoices.map((i) => i.id) : undefined);

  // A booking has the guest's INV- invoice and, once the owner claims, an
  // OINV- claim. When the claim is in this set and has moved past draft, it
  // carries the booking's stage: the guest invoice shows that stage and is
  // left out of the totals, so one booking is never in two buckets (it used to
  // stay "Guest paid, not claimed" after the claim was already disbursed).
  const claimStageByBooking = new Map<number, StageIndexEntry>();
  invoices.forEach((inv) => {
    if (!isOwnerSubmittedInvoice(inv.invoiceNumber)) return;
    const entry = moneyStageOf(inv, bySource.get(inv.id) ?? []);
    const current = claimStageByBooking.get(inv.bookingId);
    if (CLAIMED.has(entry.stage) && (!current || entry.stage === "DISBURSED")) claimStageByBooking.set(inv.bookingId, entry);
  });

  // Bookings whose guest invoice is folded into the claim. For those the
  // booking counts once: the claim gives the count and the owner's share, the
  // guest invoice gives what the guest paid and NoLSAF's commission (a claim
  // does not reliably carry either).
  const folded = new Set<number>();
  invoices.forEach((inv) => {
    if (!isOwnerSubmittedInvoice(inv.invoiceNumber) && claimStageByBooking.has(inv.bookingId)) folded.add(inv.bookingId);
  });

  const byId = new Map<number, StageIndexEntry>();
  const sums = new Map<MoneyStage, { count: number; total: number; netPayable: number; commission: number }>();
  const bucket = (stage: MoneyStage) => {
    const sum = sums.get(stage) ?? { count: 0, total: 0, netPayable: 0, commission: 0 };
    sums.set(stage, sum);
    return sum;
  };
  invoices.forEach((inv) => {
    const ownerClaim = isOwnerSubmittedInvoice(inv.invoiceNumber);
    const claim = ownerClaim ? null : claimStageByBooking.get(inv.bookingId);
    if (claim) {
      byId.set(inv.id, claim);
      const sum = bucket(claim.stage);
      sum.total += Number(inv.total ?? 0);
      sum.commission += Number(inv.commissionAmount ?? 0);
      return;
    }
    const entry = moneyStageOf(inv, bySource.get(inv.id) ?? []);
    byId.set(inv.id, entry);
    const sum = bucket(entry.stage);
    sum.count += 1;
    sum.netPayable += Number(inv.netPayable ?? 0);
    if (ownerClaim && folded.has(inv.bookingId)) return;
    sum.total += Number(inv.total ?? 0);
    sum.commission += Number(inv.commissionAmount ?? 0);
  });

  const totals = MONEY_STAGES.map((s) => ({ stage: s.key, label: s.label, ...(sums.get(s.key) ?? { count: 0, total: 0, netPayable: 0, commission: 0 }) }));
  return { byId, totals };
}
