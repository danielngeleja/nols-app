/**
 * Landlord payout of the first month (docs/LONG_STAY_RENTALS.md section 5.3,
 * milestone 7).
 *
 * Tenancy payoutStatus:
 *   HELD     paid by the tenant, before move-in is confirmed
 *   READY    move-in confirmed and the balance matched the lease
 *   REVIEW   a mismatch or a dispute: an admin must look first
 *   APPROVED an admin approved it; a TENANCY disbursement goes through the
 *            shared payout ledger (batching, fingerprint, authorisation)
 *   RELEASED settled by ledger payment or fully applied to claims
 *   REFUND_DUE / REFUNDED   the money goes back to the tenant instead
 *
 * All transfers require admin approval and are sent in TZS to the landlord's
 * verified bank or mobile money account.
 */
import { TenancyError } from "./tenancyService.js";
import { cancellationOf } from "./revenueFigures.js";
import { openReports } from "./problems.js";
import { applyClaimRecovery, planClaimRecovery, revertClaimRecovery } from "./claims.js";

const PAYABLE_TENANCY_STATUSES = ["ACTIVE", "ENDING", "ENDED", "OVERDUE"];

/** Moved in, or cancelled late by the tenant (the landlord keeps the first month less 5%). */
export function payable(tenancy: any): boolean {
  if (PAYABLE_TENANCY_STATUSES.includes(tenancy.status)) return true;
  const c = cancellationOf(tenancy);
  return tenancy.status === "CANCELLED" && Boolean(c && c.landlordPayout > 0);
}

/** What NoLSAF owes the landlord: the frozen first-month payout, never more than was paid. */
export function landlordPayoutGross(tenancy: any): number {
  const c = cancellationOf(tenancy);
  const payout = c ? Number(c.landlordPayout ?? 0) : Number((tenancy?.termsSnapshot as any)?.landlordPayout ?? 0);
  const paid = Number(tenancy?.paidAmount ?? 0);
  const rent = Number(tenancy?.monthlyRent ?? 0);
  if (!(payout > 0) || !(paid > 0) || payout > paid || payout > rent) return 0;
  return payout;
}

/** What the landlord actually receives: the payout less what went to their open claims. */
export function landlordPayoutOf(tenancy: any): number {
  const gross = landlordPayoutGross(tenancy);
  const deduction = Number(tenancy?.payoutDeduction ?? 0);
  return Math.max(0, Math.round((gross - (deduction > 0 ? deduction : 0)) * 100) / 100);
}

// Keep claims and booking accounts in the original currency. Convert only
// the frozen owner's share, rounding once to whole shillings at disbursement.
export function settlementTzs(t: any, leaseAmount: number): number | null {
  if (!Number.isFinite(leaseAmount) || leaseAmount < 0) return null;
  if (t.currency === "TZS") return Number.isSafeInteger(leaseAmount) ? leaseAmount : null;
  const total = Number(t.settlementTzs);
  const paid = Math.round(Number(t.paidAmount) * 100);
  const share = Math.round(leaseAmount * 100);
  if (t.currency !== "USD" || !t.paidAt || !t.settlementReference || !t.settlementVerifiedAt || !t.settlementVerifiedBy ||
      !Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(paid) || paid <= 0 ||
      !Number.isSafeInteger(share) || share > paid) return null;
  return Number((BigInt(share) * BigInt(total) + BigInt(paid) / 2n) / BigInt(paid));
}

/** The landlord's verified, active payout account, bank or mobile money (default first). */
export async function landlordPayoutAccount(db: any, landlordId: number) {
  const accounts = await db.payoutAccount.findMany({
    where: { userId: landlordId, isActive: true, isVerified: true, type: { in: ["BANK", "MOBILE_MONEY"] } },
    orderBy: [{ isDefault: "desc" }, { id: "asc" }],
    take: 1,
  });
  return accounts[0] ?? null;
}

/**
 * Admin approves the payout. For TZS it requests a TENANCY disbursement in the
 * shared ledger (which then needs the usual approval and batch release). The
 * status flip is compare-and-set, so it can only happen once.
 */
export async function approveTenancyPayout(
  db: any,
  tenancy: any,
  adminId: number,
  requestDisbursement: (params: { sourceType: "TENANCY"; sourceId: number; payoutAccountId: number; requestedById: number; remarks?: string }) => Promise<{ id: number }>,
  expectedAccountId?: number,
) {
  if (!payable(tenancy)) throw new TenancyError("Move-in is not confirmed yet.", 409);
  if (!["READY", "REVIEW"].includes(tenancy.payoutStatus)) throw new TenancyError(`The payout is ${String(tenancy.payoutStatus).toLowerCase()}, not waiting for approval.`, 409);
  const gross = landlordPayoutGross(tenancy);
  if (!(gross > 0)) throw new TenancyError("There is no payout amount on this tenancy.", 409);
  if (!settlementTzs(tenancy, gross)) throw new TenancyError("A verified TZS settlement is required before approval.", 409);
  const account = await landlordPayoutAccount(db, tenancy.landlordId);
  if (expectedAccountId != null && account?.id !== expectedAccountId) throw new TenancyError("Payout account changed. Refresh.", 409);
  if (!account) throw new TenancyError("The landlord has no verified payout account to pay into.", 409);

  // The landlord's unpaid claims on other tenancies come out of this payout first.
  // A deduction kept from an earlier, stopped approval still counts (payoutStop.ts).
  const kept = Math.max(0, Number(tenancy.payoutDeduction ?? 0));
  const available = Math.max(0, Math.round((gross - kept) * 100) / 100);
  const recovery = await planClaimRecovery(db, tenancy.landlordId, tenancy.currency, available, tenancy.id);
  const deduction = Math.round((kept + recovery.total) * 100) / 100;
  const net = Math.round((available - recovery.total) * 100) / 100;
  const netTzs = settlementTzs(tenancy, net);
  if (netTzs == null || (net > 0 && netTzs < 1)) throw new TenancyError("The settlement cannot cover a whole TZS transfer.", 409);
  const flipped = await db.tenancy.updateMany({
    where: { id: tenancy.id, payoutStatus: tenancy.payoutStatus, version: tenancy.version },
    data: net > 0
      ? { payoutStatus: "APPROVED", payoutDeduction: deduction || null, version: { increment: 1 } }
      : { payoutStatus: "RELEASED", payoutDeduction: deduction, payoutAmount: 0, payoutSentTzs: 0, payoutReleasedAt: new Date(), version: { increment: 1 } },
  });
  if (flipped.count !== 1) throw new TenancyError("This payout changed a moment ago. Refresh.", 409);
  await applyClaimRecovery(db, recovery.allocations);
  if (recovery.allocations.length) {
    await db.tenancyEvent.create({ data: { tenancyId: tenancy.id, actorId: adminId, actorRole: "ADMIN", type: "PAYOUT_DEDUCTION", data: { allocations: recovery.allocations, total: recovery.total } } });
  }
  if (!(net > 0)) return { disbursementId: null, recovered: recovery.total, net: 0 };
  try {
    const disbursement = await requestDisbursement({ sourceType: "TENANCY", sourceId: tenancy.id, payoutAccountId: account.id, requestedById: adminId, remarks: `Long stay ${tenancy.publicRef}` });
    await db.tenancyEvent.create({ data: { tenancyId: tenancy.id, actorId: adminId, actorRole: "ADMIN", type: "PAYOUT_APPROVED", data: { disbursementId: disbursement.id, amount: netTzs, currency: "TZS", recovered: recovery.total, recoveryCurrency: tenancy.currency } } });
    return { disbursementId: disbursement.id, recovered: recovery.total, net };
  } catch (error) {
    // Put everything back so the admin can try again once the cause is fixed.
    await db.tenancy.updateMany({ where: { id: tenancy.id, payoutStatus: "APPROVED" }, data: { payoutStatus: tenancy.payoutStatus, payoutDeduction: tenancy.payoutDeduction ?? null } });
    await revertClaimRecovery(db, recovery.allocations);
    // Closes the deduction above, so stopping a later payout cannot give it back twice.
    if (recovery.allocations.length) {
      await db.tenancyEvent.create({ data: { tenancyId: tenancy.id, actorId: adminId, actorRole: "ADMIN", type: "PAYOUT_DEDUCTION", data: { allocations: [], total: 0, reversed: true } } });
    }
    throw error;
  }
}

/** Retain the old entry point only to fail closed for older callers. */
export async function recordManualPayout(..._args: unknown[]): Promise<never> {
  throw new TenancyError("Manual payouts are disabled. Use TZS disbursements.", 409);
}

/** Payout-ledger eligibility for a TENANCY disbursement (services/payouts/eligibility.ts). */
export async function tenancyPayoutSource(db: any, tenancyId: number) {
  const tenancy = await db.tenancy.findUnique({ where: { id: tenancyId } });
  if (!tenancy) return { ok: false as const, reason: "not found" };
  if (tenancy.payoutStatus !== "APPROVED") return { ok: false as const, reason: `payoutStatus is ${tenancy.payoutStatus}, not APPROVED` };
  if (!payable(tenancy)) return { ok: false as const, reason: `status is ${tenancy.status}` };
  // Danger reported: nobody is paid until NoLSAF has closed the report.
  if ((await openReports(db, [tenancy.id])).some((r) => r.severity === "EMERGENCY")) return { ok: false as const, reason: "a danger report is open; close it first" };
  const amount = settlementTzs(tenancy, landlordPayoutOf(tenancy));
  if (amount == null || amount <= 0) return { ok: false as const, reason: "no verified TZS payout amount" };
  return { ok: true as const, payeeUserId: tenancy.landlordId as number, amount, currency: "TZS" };
}

/**
 * The last look before money leaves: why this transfer must not be sent now,
 * or null. Takes a lock on the tenancy, so a problem reported at the same
 * moment either lands first and stops the transfer, or waits until it is sent.
 */
export async function tenancySendRefusal(tx: any, disbursement: { sourceId: number; amount: unknown; currency: string }, payeeUserId: number): Promise<string | null> {
  await tx.$queryRaw`SELECT id FROM tenancy WHERE id = ${disbursement.sourceId} FOR UPDATE`;
  const source = await tenancyPayoutSource(tx, disbursement.sourceId);
  if (!source.ok) return source.reason;
  if (source.payeeUserId !== payeeUserId || source.currency !== disbursement.currency || source.amount !== Number(disbursement.amount)) {
    return "the payee or the amount owed changed";
  }
  return null;
}

/** Ledger write-back when a TENANCY disbursement is PAID. Idempotent. */
export async function markTenancyPayoutPaid(tx: any, tenancyId: number, amount: number, reference: string, now: Date) {
  const tenancy = await tx.tenancy.findUnique({ where: { id: tenancyId } });
  if (!tenancy || tenancy.payoutStatus !== "APPROVED") return false;
  const original = landlordPayoutOf(tenancy);
  if (!(amount > 0) || settlementTzs(tenancy, original) !== amount) {
    throw new TenancyError("The transfer differs from the approved TZS settlement.", 409);
  }
  const updated = await tx.tenancy.updateMany({
    where: { id: tenancyId, payoutStatus: "APPROVED" },
    data: { payoutStatus: "RELEASED", payoutAmount: original, payoutSentTzs: amount, payoutReleasedAt: now },
  });
  if (updated.count === 1) {
    await tx.tenancyEvent.create({ data: { tenancyId, actorRole: "SYSTEM", type: "PAYOUT_PAID", data: { reference, amount, currency: "TZS" } } });
  }
  return updated.count === 1;
}
