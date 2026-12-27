/**
 * Before money goes to a payee, make sure an earlier failure to that payee
 * really was a failure.
 *
 * FAILED gives the source back (and an owner withdrawal's balance), so a new
 * payout to the same person is often a replacement for the failed one. If
 * AzamPay ever reversed its verdict on the old payout, sending the new one
 * would pay the person twice. So, at the last step before submission, every
 * FAILED payout to the same payee from the last 30 days that reached AzamPay
 * is asked about again:
 *
 *  - AzamPay still says failure: recorded on the old payout once
 *    (FAILURE_RECONFIRMED), never asked again, and the new payout goes ahead.
 *  - AzamPay now says success: the old payout is run through the normal event
 *    path, which raises the critical alert and holds every replacement,
 *    including this one.
 *  - AzamPay answers but not with a final status: this payout is held in
 *    security review for a person to confirm. Nothing is guessed.
 *  - AzamPay cannot be reached: nothing changes, the payout stays AUTHORIZED
 *    and the worker tries again on its next pass.
 *
 * Failures that never reached AzamPay (no pgReferenceId) cannot have paid
 * anyone and are skipped.
 */
import { prisma } from "@nolsaf/prisma";
import type { Disbursement } from "@prisma/client";
import { azamPayTransactionStatus } from "../azampay/disbursement/client.js";
import { normalizeAzamPayFinalStatus } from "../azampay/disbursement/contract.js";
import { applyProviderEvent, divertToSecurityReview, freezeReplacementsAfterLateSuccess, PayoutStateError } from "./ledger.js";

export const PRIOR_FAILURE_LOOKBACK_DAYS = 30;
export const FAILURE_RECONFIRMED_EVENT = "FAILURE_RECONFIRMED";

/** Earlier FAILED payouts to this payee that reached AzamPay and have not been re-confirmed yet. */
export async function unconfirmedPriorFailures(disbursementId: number, payeeUserId: number) {
  return prisma.disbursement.findMany({
    where: {
      id: { not: disbursementId },
      status: "FAILED",
      pgReferenceId: { not: null },
      failedAt: { gte: new Date(Date.now() - PRIOR_FAILURE_LOOKBACK_DAYS * 86_400_000) },
      payoutAccount: { is: { userId: payeeUserId } },
      events: { none: { eventType: FAILURE_RECONFIRMED_EVENT } },
    },
    select: { id: true, externalReferenceId: true, pgReferenceId: true, bankName: true, amount: true },
    orderBy: { id: "asc" },
  });
}

/**
 * Throws, and never sends, unless every earlier failure to this payee is
 * confirmed by AzamPay as a failure.
 */
export async function assertPriorFailuresConfirmed(disbursement: Pick<Disbursement, "id">, payeeUserId: number): Promise<void> {
  const priors = await unconfirmedPriorFailures(disbursement.id, payeeUserId);
  for (const prior of priors) {
    let reply: Awaited<ReturnType<typeof azamPayTransactionStatus>>;
    try {
      reply = await azamPayTransactionStatus({ pgReferenceId: prior.pgReferenceId!, bankName: prior.bankName });
    } catch (err) {
      // Left AUTHORIZED: the next worker pass asks again.
      throw new PayoutStateError(
        `Could not re-confirm earlier failed payout ${prior.externalReferenceId} with AzamPay before sending; will retry. ${String((err as Error)?.message ?? err)}`
      );
    }

    const verdict = normalizeAzamPayFinalStatus(reply);
    if (verdict === "failure") {
      await prisma.disbursementEvent.create({
        data: {
          disbursementId: prior.id,
          eventType: FAILURE_RECONFIRMED_EVENT,
          // One per prior: a second confirmation is the same fact.
          eventHash: `failure-reconfirmed-${prior.id}`,
          status: "FAILED",
          message: `Re-confirmed as failed by AzamPay before payout #${disbursement.id} to the same payee was sent`,
        },
      }).catch((err: any) => {
        if (err?.code !== "P2002") throw err;
      });
      continue;
    }

    if (verdict === "success") {
      // The normal path records the conflict on the old payout. The status was
      // asked by the old payout's own pgReferenceId, so that is the reference
      // the event carries: a reply that omits or reformats it must not fail
      // correlation and skip the hold.
      await applyProviderEvent(prior.id, {
        eventType: "STATUS_POLL",
        callback: {
          initiatorReferenceId: "",
          fspReferenceId: String((reply as any).fspReferenceId ?? ""),
          pgReferenceId: prior.pgReferenceId!,
          amount: String((reply as any).amount ?? prior.amount),
          status: "success",
          message: reply.message ?? "",
          operator: String((reply as any).operator ?? ""),
        },
      });
      // Hold every other replacement directly too, whatever the event path
      // decided (an amount or operator mismatch only writes a note there).
      // Rows already held are skipped, so a second pass is harmless.
      await freezeReplacementsAfterLateSuccess(prior.id);
      await divertToSecurityReview(
        disbursement.id,
        `Earlier payout ${prior.externalReferenceId} to this payee was reported FAILED, then PAID by AzamPay. Held so the payee is not paid twice.`
      );
      throw new PayoutStateError(
        `Earlier payout ${prior.externalReferenceId} to this payee is now reported PAID; payout ${disbursement.id} was held instead of sent`
      );
    }

    await divertToSecurityReview(
      disbursement.id,
      `Earlier failed payout ${prior.externalReferenceId} to this payee could not be re-confirmed as failed by AzamPay. Check it with AzamPay before clearing.`
    );
    throw new PayoutStateError(
      `Earlier failed payout ${prior.externalReferenceId} could not be re-confirmed; payout ${disbursement.id} was held instead of sent`
    );
  }
}
