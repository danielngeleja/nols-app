/**
 * Stops a landlord transfer that has not reached AzamPay yet.
 *
 * Once an admin approves a payout, a TENANCY disbursement moves through the
 * shared ledger. A problem reported after that, or an admin decision to refund
 * the tenant, must pull the money back out of that pipeline at once:
 *
 *  - not sent yet: the disbursement is closed (FAILED, never submitted), its
 *    source is freed, claims it had recovered are owed again, and the tenancy
 *    goes back to review;
 *  - already with AzamPay, or paid: nothing can be pulled back, and the caller
 *    is told so.
 *
 * Runs inside the caller's transaction, so the tenancy and the transfer always
 * change together. The send step re-checks the tenancy as a second line
 * (services/payouts/ledger.ts).
 */
import { randomBytes } from "node:crypto";
import { TenancyError } from "./tenancyService.js";
import { revertClaimRecovery } from "./claims.js";

const STOPPABLE = ["REQUESTED", "APPROVED", "BATCHED", "AUTHORIZED", "SECURITY_REVIEW"];
const RACED = "The payout moved a moment ago. Refresh and try again.";

export type StopResult = {
  /** SENT: AzamPay has it (or has paid it), so it can no longer be stopped. */
  outcome: "NONE" | "STOPPED" | "SENT";
  /** Other approved payouts went back to waiting for a new batch. */
  batchReopened: boolean;
};

/**
 * Takes the payout out of its batch. A batch waiting for release is locked by
 * a fingerprint over all its members, so it cannot lose one quietly: it is
 * closed and the other payouts return, still approved, to the next batch.
 */
async function leaveBatch(tx: any, row: any, actorId: number | null, now: Date): Promise<boolean> {
  const batch = row.batch;
  if (!batch) return false;
  if (row.status === "BATCHED") {
    const closed = await tx.disbursementBatch.updateMany({
      where: { id: batch.id, status: "DRAFT" },
      data: { status: "ABANDONED", completedAt: now },
    });
    if (closed.count !== 1) throw new TenancyError(RACED, 409);
    const others = await tx.disbursement.updateMany({
      where: { batchId: batch.id, status: "BATCHED", id: { not: row.id } },
      data: { status: "APPROVED", batchId: null },
    });
    await tx.auditLog.create({ data: {
      actorId, actorRole: actorId ? "USER" : "SYSTEM", action: "DISBURSEMENT_BATCH_ABANDONED", entity: "DISBURSEMENT_BATCH", entityId: batch.id,
      beforeJson: { status: "DRAFT" },
      afterJson: { status: "ABANDONED", reason: "a long-stay payout in it was stopped", stoppedDisbursementId: row.id, returnedToApproved: others.count },
    } });
    return others.count > 0;
  }
  if (row.status === "SECURITY_REVIEW" && batch.status === "SECURITY_REVIEW") {
    const left = await tx.disbursement.count({ where: { batchId: batch.id, id: { not: row.id } } });
    if (left === 0) {
      await tx.disbursementBatch.updateMany({ where: { id: batch.id, status: "SECURITY_REVIEW" }, data: { status: "ABANDONED", completedAt: now } });
    }
  }
  return false;
}

/**
 * Claims this payout had paid towards are owed again. A claim closed since
 * then stays as it is (that money was already dealt with), and its part stays
 * recorded as this tenancy's deduction. Returns what is still deducted.
 */
async function giveBackClaims(tx: any, tenancyId: number): Promise<{ kept: number; returned: number }> {
  const last = await tx.tenancyEvent.findFirst({
    where: { tenancyId, type: { in: ["PAYOUT_DEDUCTION", "PAYOUT_STOPPED"] } },
    orderBy: { id: "desc" }, select: { type: true, data: true },
  });
  const allocations: Array<{ claimId: number; amount: number }> =
    last?.type === "PAYOUT_DEDUCTION" && Array.isArray(last.data?.allocations) ? last.data.allocations : [];
  if (!allocations.length) {
    const row = await tx.tenancy.findUnique({ where: { id: tenancyId }, select: { payoutDeduction: true } });
    return { kept: Number(row?.payoutDeduction ?? 0), returned: 0 };
  }
  const open = await tx.tenancyClaim.findMany({ where: { id: { in: allocations.map((a) => a.claimId) }, closedAt: null }, select: { id: true } });
  const openIds = new Set(open.map((c: { id: number }) => c.id));
  const back = allocations.filter((a) => openIds.has(a.claimId));
  await revertClaimRecovery(tx, back);
  const sum = (rows: typeof allocations) => Math.round(rows.reduce((s, a) => s + Number(a.amount), 0) * 100) / 100;
  const row = await tx.tenancy.findUnique({ where: { id: tenancyId }, select: { payoutDeduction: true } });
  const returned = sum(back);
  return { kept: Math.max(0, Math.round((Number(row?.payoutDeduction ?? 0) - returned) * 100) / 100), returned };
}

export async function stopUnsentTransfer(tx: any, tenancyId: number, cause: string, actorId: number | null, actorRole: string, now = new Date()): Promise<StopResult> {
  // Same lock order as the send step (tenancy, then transfer), so the two wait for each other.
  await tx.$queryRaw`SELECT id FROM tenancy WHERE id = ${tenancyId} FOR UPDATE`;
  const row = await tx.disbursement.findFirst({
    where: { sourceType: "TENANCY", sourceId: tenancyId, status: { not: "FAILED" } },
    orderBy: { id: "desc" },
    select: { id: true, status: true, pgReferenceId: true, submittedAt: true, externalReferenceId: true, batchId: true, batch: { select: { id: true, status: true } } },
  });
  if (row && (!STOPPABLE.includes(row.status) || row.pgReferenceId || row.submittedAt)) return { outcome: "SENT", batchReopened: false };

  let batchReopened = false;
  if (row) {
    batchReopened = await leaveBatch(tx, row, actorId, now);
    const message = `Stopped before sending: ${cause}`.replace(/\s+/g, " ").slice(0, 300);
    // The worker claims AUTHORIZED rows the same way, so only one of us wins.
    const stopped = await tx.disbursement.updateMany({
      where: { id: row.id, status: row.status, pgReferenceId: null, submittedAt: null },
      data: {
        status: "FAILED", failedAt: now, activeSourceKey: null, providerMessage: message, securityReviewReason: null,
        ...(row.status === "BATCHED" || row.batch?.status === "SECURITY_REVIEW" ? { batchId: null } : {}),
      },
    });
    if (stopped.count !== 1) throw new TenancyError(RACED, 409);
    await tx.disbursementEvent.create({ data: {
      disbursementId: row.id, eventType: "STOPPED", eventHash: `stop-${row.id}-${randomBytes(12).toString("hex")}`, status: "FAILED", message,
    } });
  }

  const claims = await giveBackClaims(tx, tenancyId);
  await tx.tenancy.updateMany({ where: { id: tenancyId }, data: { payoutDeduction: claims.kept || null } });
  if (row || claims.returned > 0) {
    await tx.tenancyEvent.create({ data: {
      tenancyId, actorId, actorRole, type: "PAYOUT_STOPPED",
      data: { reference: row?.externalReferenceId ?? null, cause, claimsReturned: claims.returned },
    } });
  }
  return { outcome: row ? "STOPPED" : "NONE", batchReopened };
}

/** Payouts sent back from a closed batch need a new one: refresh finance's alert. Never throws. */
export async function afterStop(result: StopResult, actorId: number | null) {
  if (!result.batchReopened) return;
  try {
    const { syncReadyToBatchAlert } = await import("../../services/payouts/readyToBatch.js");
    await syncReadyToBatchAlert(actorId);
  } catch (error) {
    console.error("[longStay] ready-to-batch alert failed after a stopped payout", error);
  }
}

/**
 * Runs a change that must hold the landlord's money. `hold` is what the change
 * writes on the tenancy: review when the money can still be held, nothing when
 * it is already gone or was never there.
 */
export async function withPayoutHeld<T>(
  db: any, tenancy: { id: number; payoutStatus: string }, cause: string, actorId: number | null, actorRole: string,
  change: (tx: any, hold: { payoutStatus?: "REVIEW" }) => Promise<T>,
): Promise<T> {
  if (tenancy.payoutStatus !== "APPROVED") {
    return change(db, ["HELD", "READY"].includes(tenancy.payoutStatus) ? { payoutStatus: "REVIEW" } : {});
  }
  const { value, stop } = await db.$transaction(async (tx: any) => {
    const stop = await stopUnsentTransfer(tx, tenancy.id, cause, actorId, actorRole);
    return { stop, value: await change(tx, stop.outcome === "SENT" ? {} : { payoutStatus: "REVIEW" }) };
  });
  await afterStop(stop, actorId);
  return value;
}
