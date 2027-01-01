/**
 * Payout Ledger — the shared Disbursement state machine
 *
 * REQUESTED -> APPROVED -> SUBMITTED -> PROCESSING -> PAID / FAILED
 * (see "Reference IDs and lifecycle" and "Response handling: accepted is
 * not paid" in docs/AZAMPAY_DISBURSEMENT_DEV_GUIDE.md).
 *
 * Rules enforced here, not left to callers:
 *  - A Disbursement can only be created from a source that eligibility.ts
 *    confirms is approved-but-unpaid in its own flow, and only against a
 *    PayoutAccount that belongs to that source's payee and is verified.
 *  - submitToAzamPay() never marks a payout PAID. A 200/success response
 *    only means AzamPay accepted it for processing.
 *  - applyProviderEvent() is the only path to PAID/FAILED, is idempotent
 *    on eventHash, and runs inside a transaction so the event log and the
 *    status transition can never desync.
 */

import { highValue } from "../../lib/privilegedPolicy.js";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@nolsaf/prisma";
import type { Disbursement, Prisma } from "@prisma/client";
import { loadEligiblePayoutSource, type PayoutSourceType } from "./eligibility.js";
import { guestPaymentProblem } from "../../lib/tourGuestPayment.js";
import { computeApprovalFingerprint } from "./fingerprint.js";
import { guestCheckInAlertAccepted } from "../../lib/checkInConfirmationSms.js";
import { customerBookingReference } from "../../lib/customerBookingReference.js";
import { payoutReleaseEnabled } from "./release.js";
import { payoutStops } from "./payoutStop.js";
import { disbursementSendingEnabled } from "./senderSwitch.js";
import { lockOwnerWithdrawalDay, ownerWithdrawalDay, ownerWithdrawalLimit } from "./ownerWithdrawalLimit.js";
import { azamPayDisburse } from "../azampay/disbursement/client.js";
import { loadAzamPayDisbursementRequestConfig } from "../azampay/disbursement/config.js";
import { AzamPayDisburseError } from "../azampay/disbursement/errors.js";
import { azamPayBankNames } from "../azampay/disbursement/client.js";
import { agreedAccount } from "./route.js";
import { canonicalAzamPayProvider } from "../azampay/disbursement/providers.js";
import { azamPayOperatorMatchesPayout } from "../azampay/disbursement/contract.js";
import type { AzamPayDisburseCallback } from "../azampay/disbursement/types.js";
import { notifyOwnerWithdrawalPaid } from "./ownerWithdrawalPaid.js";
import { notifyEventHirePaid, notifyOwnerPayoutNotSent } from "./ownerPayoutNotices.js";
import { notifyAdmins, notifyOwner, notifyUser } from "../../lib/notifications.js";
import { retentionFields } from "../../lib/auditRetention.js";
import { markEventTransferPaid } from "../../lib/eventHireBookings.js";
import { applyRecoveryDeduction, grossBalanceOf } from "../../lib/tourRecoveryOffset.js";

export const SOURCE_LABEL: Record<string, string> = {
  OWNER_INVOICE: "owner payout",
  OWNER_WITHDRAWAL: "owner withdrawal",
  TOUR_BOOKING: "tour operator payout",
  TOUR_ADVANCE: "tour operator advance",
  DRIVER_TRIP: "driver payout",
  SALES_PAYOUT: "sales partner payout",
  TENANCY: "long-stay first month",
  EVENT_HIRE: "event hire settlement",
};

/** Admin alert about a payout. Never throws: the payout state is already committed. */
async function alertPayoutAdmins(kind: string, disbursementId: number, extra: Record<string, unknown> = {}): Promise<void> {
  try {
    const row = await prisma.disbursement.findUnique({
      where: { id: disbursementId },
      select: { amount: true, currency: true, sourceType: true },
    });
    await notifyAdmins(kind, {
      disbursementId,
      amount: row ? Number(row.amount) : null,
      currency: row?.currency ?? "TZS",
      sourceType: row?.sourceType ?? null,
      sourceLabel: (row && SOURCE_LABEL[row.sourceType]) || "payout",
      href: "/admin/disbursements",
      ...extra,
    });
  } catch (err) {
    console.error(`[payout-ledger] admin alert ${kind} failed for disbursement ${disbursementId}`, err);
  }
}
import { syncReadyToBatchAlert } from "./readyToBatch.js";
import { sendMail } from "../../lib/mailer.js";
import { markTenancyPayoutPaid, tenancySendRefusal } from "../../lib/longStay/payout.js";
import { getOwnerDisbursementEmail } from "../../lib/bookingEmailTemplates.js";
import { generateOwnerDisbursementPdf } from "../../lib/pdfDocuments.js";
import QRCode from "qrcode";
import {
  buildOwnerPayoutReceiptVerificationUrl,
  createOwnerPayoutReceiptSnapshot,
  maskPayoutDestination,
  signOwnerPayoutReceipt,
  type OwnerPayoutReceiptSnapshot,
} from "../../lib/ownerPayoutReceiptSeal.js";

export class PayoutStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayoutStateError";
  }
}

/**
 * Optional hard ceiling on a single disbursement, in the payout currency's
 * major unit (e.g. TZS). Set AZAMPAY_DISBURSE_MAX_AMOUNT to a positive number
 * to cap every submission; unset/invalid/<=0 disables the cap. Enforced at the
 * money-out boundary (submitToAzamPay) so no single request can send more than
 * the operator has authorized, regardless of what the source record claims.
 */
export function singlePayoutCeiling(): number | null {
  const raw = Number(process.env.AZAMPAY_DISBURSE_MAX_AMOUNT);
  return Number.isFinite(raw) && raw > 0 ? raw : null;
}

function assertWithinAmountCeiling(amount: Prisma.Decimal): void {
  const raw = singlePayoutCeiling();
  if (raw === null) return;
  if (Number(amount) > raw) {
    throw new PayoutStateError(
      `Disbursement amount ${amount.toString()} exceeds the configured ceiling AZAMPAY_DISBURSE_MAX_AMOUNT=${raw}. ` +
        `Raise the limit deliberately or split the payout.`
    );
  }
}

const SOURCE_REF_CODE: Record<PayoutSourceType, string> = {
  OWNER_INVOICE: "O",
  OWNER_WITHDRAWAL: "W",
  TOUR_BOOKING: "T",
  TOUR_ADVANCE: "A",
  DRIVER_TRIP: "D",
  SALES_PAYOUT: "S",
  TENANCY: "L",
  EVENT_HIRE: "E",
};

// Alphanumeric only (no ambiguous chars excluded — collisions are guarded by
// the DB unique constraint and the retry in requestDisbursement, not by the
// character set), matching the shape AzamPay's own examples use.
const REFERENCE_RANDOM_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function randomReferenceSuffix(length: number): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += REFERENCE_RANDOM_CHARS[bytes[i] % REFERENCE_RANDOM_CHARS.length];
  }
  return out;
}

/**
 * e.g. "NoLSAF-T-2608081645-D51QVX" — 26 chars, under AzamPay's 30-char
 * externalReferenceId limit. Minute-precision timestamp (YYMMDDHHmm) plus 6
 * random alphanumeric chars keeps collisions astronomically unlikely even
 * within the same minute; the DB unique constraint plus the retry in
 * requestDisbursement is the real guarantee, not the randomness.
 */
function generateExternalReferenceId(sourceType: PayoutSourceType): string {
  const datePart = new Date().toISOString().replace(/[-T:]/g, "").slice(2, 12);
  const randomPart = randomReferenceSuffix(6);
  return `NoLSAF-${SOURCE_REF_CODE[sourceType]}-${datePart}-${randomPart}`;
}

/** securityReviewReason is VarChar(300) and some of what lands in it is provider-supplied text. Truncate rather than let an overlong provider message throw mid-flag. */
export const SECURITY_REVIEW_REASON_MAX = 300;
export function truncateReason(reason: string): string {
  const clean = reason.replace(/\s+/g, " ").trim();
  return clean.length <= SECURITY_REVIEW_REASON_MAX ? clean : `${clean.slice(0, SECURITY_REVIEW_REASON_MAX - 1)}…`;
}

/**
 * Stable receipt number for an owner invoice settled through the shared
 * disbursement ledger. The invoice id is the uniqueness anchor; the payment
 * month keeps the format aligned with the existing admin revenue receipts.
 */
export function ownerDisbursementReceiptNumber(invoiceId: number, paidAt: Date): string {
  const ym = `${paidAt.getFullYear()}${String(paidAt.getMonth() + 1).padStart(2, "0")}`;
  return `RCPT-${ym}-${String(invoiceId).padStart(7, "0")}`;
}

/**
 * Moves a payout out of the money pipeline and into the security queue, and
 * records why in the append-only event log as well as on the row. Used by
 * every integrity check that can fire after approval. Deliberately does not
 * clear activeSourceKey: the payout is still live (just held), and the source
 * must stay blocked from spawning a second one.
 */
export async function divertToSecurityReview(disbursementId: number, reason: string): Promise<void> {
  const message = truncateReason(reason);
  let diverted = false;
  await prisma.$transaction(async (tx) => {
    const moved = await tx.disbursement.updateMany({
      where: { id: disbursementId, status: "AUTHORIZED", pgReferenceId: null },
      data: { status: "SECURITY_REVIEW", securityReviewReason: message },
    });
    if (moved.count !== 1) return;
    diverted = true;
    await tx.disbursementEvent.create({
      data: {
        disbursementId,
        eventType: "SECURITY_REVIEW",
        eventHash: eventHashFor(disbursementId, "SECURITY_REVIEW", { reason: message, at: new Date().toISOString() }),
        status: "SECURITY_REVIEW",
        message,
      },
    });
  });
  if (diverted) await alertPayoutAdmins("payout_security_review", disbursementId, { reason: message });
}

/** A replacement in one of these states has not reached AzamPay and can still be stopped. */
const STOPPABLE_STATUSES = ["REQUESTED", "APPROVED", "BATCHED", "AUTHORIZED"] as const;

/**
 * A payout we recorded as FAILED was later reported PAID by AzamPay.
 *
 * FAILED gave the source back (and, for an owner withdrawal, the balance), so
 * a replacement may already be on its way to the same payee. Every payout to
 * that payee that has not reached AzamPay yet is held in SECURITY_REVIEW, and
 * finance gets a critical alert naming what was held and what is already with
 * the provider. Holding unrelated payouts to the same payee is deliberate: a
 * person must confirm with AzamPay before any more money goes to them.
 */
export async function freezeReplacementsAfterLateSuccess(failedPayoutId: number): Promise<{ frozen: number[]; inFlight: number[] }> {
  const failed = await prisma.disbursement.findUnique({
    where: { id: failedPayoutId },
    select: { id: true, externalReferenceId: true, payoutAccount: { select: { userId: true } } },
  });
  if (!failed) return { frozen: [], inFlight: [] };

  const live = await prisma.disbursement.findMany({
    where: {
      id: { not: failed.id },
      payoutAccount: { is: { userId: failed.payoutAccount.userId } },
      status: { in: [...STOPPABLE_STATUSES, "SUBMITTED", "PROCESSING"] },
    },
    select: { id: true, status: true, pgReferenceId: true },
  });
  const reason = truncateReason(
    `Earlier payout ${failed.externalReferenceId} to this payee was reported FAILED, then PAID by AzamPay. ` +
      `Held so the payee is not paid twice. Confirm with AzamPay before clearing.`
  );

  const frozen: number[] = [];
  const inFlight: number[] = [];
  for (const row of live) {
    const stoppable = (STOPPABLE_STATUSES as readonly string[]).includes(row.status) && !row.pgReferenceId;
    if (!stoppable) {
      inFlight.push(row.id);
      continue;
    }
    await prisma.$transaction(async (tx) => {
      const moved = await tx.disbursement.updateMany({
        where: { id: row.id, status: { in: [...STOPPABLE_STATUSES] }, pgReferenceId: null },
        data: { status: "SECURITY_REVIEW", securityReviewReason: reason },
      });
      if (moved.count !== 1) {
        inFlight.push(row.id);
        return;
      }
      frozen.push(row.id);
      await tx.disbursementEvent.create({
        data: {
          disbursementId: row.id,
          eventType: "SECURITY_REVIEW",
          eventHash: eventHashFor(row.id, "SECURITY_REVIEW", { reason, cause: failed.id, at: new Date().toISOString() }),
          status: "SECURITY_REVIEW",
          message: reason,
        },
      });
    });
  }

  await alertPayoutAdmins("payout_failed_then_paid", failed.id, {
    reference: failed.externalReferenceId,
    frozenCount: frozen.length,
    inFlightCount: inFlight.length,
    frozenIds: frozen,
    inFlightIds: inFlight,
  });
  return { frozen, inFlight };
}

/**
 * Records a provider-reported amount that does not match what NoLSAF is owed,
 * from a callback or a status poll. Persisted rather than logged: a mismatch
 * used to exist only as a line in stdout, so nothing in the product could tell
 * an operator that a payout had reported the wrong figure.
 *
 * The status is deliberately left alone. The payout stays PROCESSING so the
 * reconciliation worker keeps chasing the real outcome; what changes is that
 * the discrepancy is now on the record and surfaced on the detail view.
 */
export async function recordAmountMismatch(
  disbursementId: number,
  details: { expected: string; received: string; source: "CALLBACK" | "STATUS_POLL"; payload?: unknown }
): Promise<void> {
  const message = truncateReason(
    `Provider reported ${details.received} for a payout of ${details.expected} (${details.source.toLowerCase()})`
  );
  let firstRecord = false;
  try {
    await prisma.disbursementEvent.create({
      data: {
        disbursementId,
        eventType: "AMOUNT_MISMATCH",
        eventHash: eventHashFor(disbursementId, "AMOUNT_MISMATCH", {
          expected: details.expected,
          received: details.received,
          source: details.source,
        }),
        status: "AMOUNT_MISMATCH",
        message,
        payload: (details.payload ?? null) as Prisma.InputJsonValue,
      },
    });
    firstRecord = true;
  } catch (err: any) {
    // P2002 means this exact mismatch is already recorded — nothing to add.
    if (err?.code !== "P2002") {
      console.error(`[payout-ledger] could not record amount mismatch for disbursement ${disbursementId}`, err);
    }
  }
  try {
    await prisma.disbursement.update({
      where: { id: disbursementId },
      data: { securityReviewReason: message },
    });
  } catch (err) {
    console.error(`[payout-ledger] could not flag amount mismatch on disbursement ${disbursementId}`, err);
  }
  // Once per distinct mismatch: a repeated poll of the same figures is not a new alert.
  if (firstRecord) await alertPayoutAdmins("payout_amount_mismatch", disbursementId, { reason: message });
}

/**
 * We sent this payout and never learned whether AzamPay took it. It has no
 * AzamPay reference, so no status check can settle it: a person has to look at
 * the AzamPay statement. It used to wait silently in SUBMITTED.
 */
export async function recordUnknownOutcome(disbursementId: number, why: string): Promise<void> {
  const reason = truncateReason(`AzamPay submission outcome is unknown; reconcile before retrying: ${why}`);
  const noted = await prisma.disbursement.updateMany({
    where: { id: disbursementId, status: "SUBMITTED", pgReferenceId: null },
    data: { securityReviewReason: reason },
  });
  if (noted.count === 1) await alertPayoutAdmins("payout_outcome_unknown", disbursementId, { reason });
}

/** Persists a callback identifier/provider mismatch without settling or stopping reconciliation. */
export async function recordProviderCorrelationMismatch(
  disbursementId: number,
  details: {
    code: "initiator_reference_mismatch" | "pg_reference_mismatch" | "operator_mismatch";
    expected: string;
    received: string;
    payload?: unknown;
  }
): Promise<void> {
  const message = truncateReason(
    `Provider callback ${details.code.replace(/_/g, " ")}: expected ${details.expected}, received ${details.received}`
  );
  let firstRecord = false;
  try {
    await prisma.disbursementEvent.create({
      data: {
        disbursementId,
        eventType: "PROVIDER_CORRELATION_MISMATCH",
        eventHash: eventHashFor(disbursementId, "PROVIDER_CORRELATION_MISMATCH", {
          code: details.code,
          expected: details.expected,
          received: details.received,
        }),
        status: "CORRELATION_MISMATCH",
        message,
        payload: (details.payload ?? null) as Prisma.InputJsonValue,
      },
    });
    firstRecord = true;
  } catch (err: any) {
    if (err?.code !== "P2002") {
      console.error(
        `[payout-ledger] could not record provider correlation mismatch for disbursement ${disbursementId}`,
        err
      );
    }
  }
  try {
    await prisma.disbursement.update({
      where: { id: disbursementId },
      data: { securityReviewReason: message },
    });
  } catch (err) {
    console.error(
      `[payout-ledger] could not flag provider correlation mismatch on disbursement ${disbursementId}`,
      err
    );
  }
  if (firstRecord) await alertPayoutAdmins("payout_correlation_mismatch", disbursementId, { reason: message });
}

/**
 * The value held in Disbursement.activeSourceKey while a payout is live. The
 * column is uniquely indexed, so this is what makes "one live payout per
 * source" a database guarantee: FAILED releases the key (set to NULL) so a
 * fresh attempt is allowed, every other state holds it.
 */
export function activeSourceKeyFor(sourceType: PayoutSourceType, sourceId: number): string {
  return `${sourceType}:${sourceId}`;
}

/**
 * Written inside the transaction it describes, and strict: a payout must not be
 * requested or approved without a record of who did it.
 */
async function writeAudit(
  tx: Prisma.TransactionClient,
  params: { actorId: number | null; action: string; disbursementId: number; beforeJson?: unknown; afterJson?: unknown }
): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: params.actorId,
      actorRole: params.actorId === null ? "SYSTEM" : "ADMIN",
      action: params.action,
      entity: "DISBURSEMENT",
      entityId: params.disbursementId,
      beforeJson: (params.beforeJson ?? null) as Prisma.InputJsonValue,
      afterJson: (params.afterJson ?? null) as Prisma.InputJsonValue,
    },
  });
}

function eventHashFor(disbursementId: number, eventType: string, payload: Record<string, unknown>): string {
  // Deterministic on content, not wall-clock time, so a replayed callback with
  // identical content always hashes to the same key and is a no-op on retry.
  const stable = JSON.stringify(payload, Object.keys(payload).sort());
  return createHash("sha256").update(`${disbursementId}:${eventType}:${stable}`).digest("hex").slice(0, 64);
}

async function requirePayableBank(sourceType: string, currency: string, provider: string, refresh = false) {
  // Sales partners may be paid to a bank as well as mobile money (2026-11-27).
  if (!["OWNER_INVOICE", "OWNER_WITHDRAWAL", "TOUR_BOOKING", "TOUR_ADVANCE", "SALES_PAYOUT", "TENANCY", "EVENT_HIRE"].includes(sourceType) ||
      currency !== "TZS" || !(await azamPayBankNames(refresh)).includes(provider)) {
    throw new PayoutStateError("This bank is unavailable for this payout.");
  }
}

/**
 * Creates a REQUESTED disbursement from an already-approved source. Retries
 * once on a reference-id collision (astronomically unlikely, but the unique
 * constraint is the real guarantee, not the randomness).
 */
export async function requestDisbursement(params: {
  sourceType: PayoutSourceType;
  sourceId: number;
  payoutAccountId: number;
  requestedById: number;
  remarks?: string;
}): Promise<Disbursement> {
  const source = await loadEligiblePayoutSource(params.sourceType, params.sourceId);

  const payoutAccount = await prisma.payoutAccount.findUnique({ where: { id: params.payoutAccountId } });
  if (!payoutAccount) throw new PayoutStateError(`PayoutAccount ${params.payoutAccountId} not found`);
  if (payoutAccount.userId !== source.payeeUserId) {
    throw new PayoutStateError(
      `PayoutAccount ${params.payoutAccountId} belongs to user ${payoutAccount.userId}, not payee ${source.payeeUserId}`
    );
  }
  if (!payoutAccount.isVerified) {
    throw new PayoutStateError(`PayoutAccount ${params.payoutAccountId} is not verified (Name Lookup required first)`);
  }
  // An account agreed for a sponsored event is kept beside the usual one, so it is not "active".
  if (!payoutAccount.isActive && !(await agreedAccount(source.payeeUserId, payoutAccount.id))) {
    throw new PayoutStateError(`PayoutAccount ${params.payoutAccountId} is not active`);
  }
  if (payoutAccount.type === "BANK") {
    await requirePayableBank(params.sourceType, source.currency, payoutAccount.provider);
  } else if (payoutAccount.type !== "MOBILE_MONEY" || !canonicalAzamPayProvider(payoutAccount.provider)) {
    throw new PayoutStateError(
      `PayoutAccount ${params.payoutAccountId} uses unsupported provider ${JSON.stringify(payoutAccount.provider)}`
    );
  }

  // Fast, friendly pre-check. It is NOT the guarantee — two concurrent
  // requests for the same source can both pass it. The guarantee is the
  // unique constraint on activeSourceKey below, whose violation is caught and
  // reported as the same conflict.
  const existing = await prisma.disbursement.findFirst({
    where: { sourceType: params.sourceType, sourceId: params.sourceId, status: { notIn: ["FAILED"] } },
  });
  if (existing) {
    throw new PayoutStateError(
      `Source ${params.sourceType}:${params.sourceId} already has a non-failed disbursement (id ${existing.id}, status ${existing.status})`
    );
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        if (params.sourceType === "OWNER_INVOICE") {
          await lockOwnerWithdrawalDay(tx, source.payeeUserId);
          const reserved = await tx.payoutWithdrawalAllocation.findFirst({
            where: { invoiceId: params.sourceId, cancelledAt: null }, select: { id: true },
          });
          if (reserved) throw new PayoutStateError("This owner invoice has an amount-based withdrawal and cannot also be paid in full.");
        }
        const created = await tx.disbursement.create({
          data: {
            externalReferenceId: generateExternalReferenceId(params.sourceType),
            sourceType: params.sourceType,
            sourceId: params.sourceId,
            activeSourceKey: activeSourceKeyFor(params.sourceType, params.sourceId),
            payoutAccountId: params.payoutAccountId,
            amount: source.amount,
            currency: source.currency,
            status: "REQUESTED",
            bankName: payoutAccount.provider,
            remarks: params.remarks,
          },
        });
        await writeAudit(tx, {
          actorId: params.requestedById,
          action: "DISBURSEMENT_REQUESTED",
          disbursementId: created.id,
          afterJson: { sourceType: created.sourceType, sourceId: created.sourceId, amount: created.amount.toString() },
        });
        return created;
      });
    } catch (err: any) {
      const target = String(err?.meta?.target ?? "");
      if (err?.code === "P2002" && target.includes("activeSourceKey")) {
        // Lost the race against a concurrent request for the same source.
        // Surfaced as the same conflict the pre-check reports, so the caller
        // and the operator see one consistent message either way.
        throw new PayoutStateError(
          `Source ${params.sourceType}:${params.sourceId} already has a non-failed disbursement ` +
            `(a concurrent request created it first)`
        );
      }
      const isRefCollision = err?.code === "P2002" && target.includes("externalReferenceId");
      if (isRefCollision && attempt === 0) continue;
      throw err;
    }
  }
  throw new PayoutStateError("Could not allocate a unique externalReferenceId after retry");
}

/**
 * REQUESTED -> APPROVED. Separate step from creation so approval is a
 * deliberate, auditable action. Also freezes the approval fingerprint —
 * a snapshot hash of every financial field (amount, currency, account) at
 * this exact moment. batching.ts recomputes and compares it right before
 * this payout enters a batch; a mismatch means something changed after
 * approval and routes the payout to SECURITY_REVIEW instead of paying it.
 */
export async function approveDisbursement(disbursementId: number, approvedById: number): Promise<Disbursement> {
  const approved = await approveDisbursementTx(disbursementId, approvedById);
  // An approved admin-lane payout now waits for someone to form a batch; say so.
  await syncReadyToBatchAlert(approvedById);
  return approved;
}

function approveDisbursementTx(disbursementId: number, approvedById: number): Promise<Disbursement> {
  return prisma.$transaction(async (tx) => {
    const current = await tx.disbursement.findUnique({ where: { id: disbursementId }, include: { payoutAccount: true } });
    if (!current) throw new PayoutStateError(`Disbursement ${disbursementId} not found`);
    if (current.status !== "REQUESTED") {
      throw new PayoutStateError(`Disbursement ${disbursementId} is ${current.status}, expected REQUESTED`);
    }
    const approvalFingerprint = computeApprovalFingerprint(current, current.payoutAccount);
    const updated = await tx.disbursement.update({
      where: { id: disbursementId },
      data: { status: "APPROVED", approvedById, approvedAt: new Date(), approvalFingerprint },
    });
    await writeAudit(tx, {
      actorId: approvedById,
      action: "DISBURSEMENT_APPROVED",
      disbursementId,
      beforeJson: { status: current.status },
      afterJson: { status: updated.status },
    });
    return updated;
  });
}

/**
 * REQUESTED -> APPROVED by the AUTO lane (docs/OWNER_PAYOUT_WITHDRAWAL_PLAN.md).
 * Same fingerprint lock as approveDisbursement, but with no approving admin:
 * approvedById stays null and releaseLane is AUTO, which keeps the payout out
 * of human batches (their authorization refuses unattributed approvals) and
 * routes it to the system's AUTO batches instead. Only callers that have
 * already passed the AUTO-lane rules may use this.
 */
export async function approveDisbursementAutomatically(disbursementId: number): Promise<Disbursement> {
  return prisma.$transaction(async (tx) => {
    const current = await tx.disbursement.findUnique({ where: { id: disbursementId }, include: { payoutAccount: true } });
    if (!current) throw new PayoutStateError(`Disbursement ${disbursementId} not found`);
    if (current.status !== "REQUESTED") {
      throw new PayoutStateError(`Disbursement ${disbursementId} is ${current.status}, expected REQUESTED`);
    }
    if (highValue({ currency: current.currency, totalAmount: current.amount })) {
      throw new PayoutStateError("Independent approval is required for this payout");
    }
    const approvalFingerprint = computeApprovalFingerprint(current, current.payoutAccount);
    const updated = await tx.disbursement.update({
      where: { id: disbursementId },
      data: { status: "APPROVED", approvedById: null, approvedAt: new Date(), approvalFingerprint, releaseLane: "AUTO" },
    });
    await writeAudit(tx, {
      actorId: null,
      action: "DISBURSEMENT_APPROVED_AUTO",
      disbursementId,
      beforeJson: { status: current.status },
      afterJson: { status: updated.status, releaseLane: "AUTO" },
    });
    return updated;
  });
}

/**
 * AUTHORIZED -> PROCESSING. Calls AzamPay. A successful response is NOT a
 * paid state — only applyProviderEvent() can move this to PAID.
 *
 * AUTHORIZED is the ONLY accepted entry state. It used to also accept
 * APPROVED, which made the entire batch architecture optional: a single
 * admin could approve an item and immediately submit it, skipping bulk
 * re-verification, risk scoring, the batch fingerprint and the second
 * authorizer. There is now no path to AzamPay that does not go through a
 * batch someone other than the approver released.
 *
 * The approval fingerprint is re-checked here, immediately before the
 * money-out call, against the live payout account. Batch formation checks it
 * too, but that check is minutes-to-hours old by the time a batch is
 * released; this one closes the window entirely. A payout whose destination
 * changed after approval is diverted to SECURITY_REVIEW rather than paid.
 */
export async function submitToAzamPay(disbursementId: number): Promise<Disbursement> {
  // The worker gate alone is insufficient: an authorized payout can also be
  // retried through the finance-admin route. Enforce the same off switch at
  // the shared money-out boundary before any state change or provider call.
  if (!disbursementSendingEnabled()) {
    throw new PayoutStateError("AzamPay disbursement sending is disabled (DISBURSEMENTS_ENABLED=false)");
  }

  const disbursement = await prisma.disbursement.findUnique({
    where: { id: disbursementId },
    include: { payoutAccount: true },
  });
  if (!disbursement) throw new PayoutStateError(`Disbursement ${disbursementId} not found`);
  if (disbursement.status !== "AUTHORIZED") {
    throw new PayoutStateError(`Disbursement ${disbursementId} is ${disbursement.status}, expected AUTHORIZED`);
  }

  // Fail closed on a missing fingerprint: "not locked" must never read as
  // "nothing changed". Only rows approved before the column existed can be
  // NULL, and those must be re-approved rather than silently paid.
  if (!disbursement.approvalFingerprint) {
    await divertToSecurityReview(
      disbursementId,
      "No approval fingerprint on file — payout was approved before approval locking existed and must be re-approved"
    );
    throw new PayoutStateError(
      `Disbursement ${disbursementId} has no approval fingerprint; diverted to SECURITY_REVIEW instead of being submitted`
    );
  }

  const liveFingerprint = computeApprovalFingerprint(disbursement, disbursement.payoutAccount);
  if (liveFingerprint !== disbursement.approvalFingerprint) {
    await divertToSecurityReview(
      disbursementId,
      "Approval fingerprint mismatch at submission time — a financial field or the destination account changed after approval"
    );
    throw new PayoutStateError(
      `Disbursement ${disbursementId} failed its approval fingerprint check at submission; diverted to SECURITY_REVIEW`
    );
  }
  if(disbursement.sourceType==="EVENT_HIRE"){
    try{
      const source=await loadEligiblePayoutSource("EVENT_HIRE",disbursement.sourceId);
      if(source.payeeUserId!==disbursement.payoutAccount.userId||Number(source.amount)!==Number(disbursement.amount)||source.currency!==disbursement.currency)throw new Error("Event settlement changed");
    }catch{
      await divertToSecurityReview(disbursementId,"Event settlement, funding or beneficiary changed before provider submission");
      throw new PayoutStateError("Event payout was held for financial review before submission");
    }
  }

  // A tour can be cancelled or refunded, or its payment reversed, after the
  // payout was approved. Look at the traveller's payment once more.
  if (disbursement.sourceType === "TOUR_BOOKING" || disbursement.sourceType === "TOUR_ADVANCE") {
    const select = { status: true, paymentStatus: true, paidAt: true } as const;
    const booking = disbursement.sourceType === "TOUR_BOOKING"
      ? await prisma.tourBooking.findUnique({ where: { id: disbursement.sourceId }, select })
      : (await prisma.tourFinancialTransaction.findUnique({ where: { id: disbursement.sourceId }, select: { booking: { select } } }))?.booking;
    const unpaid = booking ? guestPaymentProblem(booking) : "the tour booking was not found";
    if (unpaid) {
      await divertToSecurityReview(disbursementId, `Tour payout stopped before provider submission: ${unpaid}`);
      throw new PayoutStateError(`Tour payout held for review: ${unpaid}`);
    }
  }

  // A dispute can arrive after the owner confirms the withdrawal or after a
  // batch is authorized. Recheck the booking at the final provider boundary.
  // Older claims have no release, but still stop on an open cancellation.
  if (disbursement.sourceType === "OWNER_WITHDRAWAL") {
    const challenge = await prisma.payoutWithdrawalChallenge.findUnique({
      where: { id: disbursement.sourceId }, select: { accountFingerprint: true, payoutAccountId: true },
    });
    const accountFingerprint = createHash("sha256").update([
      disbursement.payoutAccount.id, disbursement.payoutAccount.provider,
      disbursement.payoutAccount.accountNumber,
      disbursement.payoutAccount.destinationChangedAt?.toISOString() ?? "-",
    ].join("|")).digest("hex");
    if (!challenge || challenge.payoutAccountId !== disbursement.payoutAccountId ||
      challenge.accountFingerprint !== accountFingerprint) {
      await divertToSecurityReview(disbursementId, "Confirmed owner withdrawal destination changed before provider submission");
      throw new PayoutStateError(`Disbursement ${disbursementId} was diverted to SECURITY_REVIEW before provider submission`);
    }
    try {
      const eligible = await loadEligiblePayoutSource("OWNER_WITHDRAWAL", disbursement.sourceId);
      if (eligible.payeeUserId !== disbursement.payoutAccount.userId ||
        Math.abs(Number(eligible.amount) - Number(disbursement.amount)) > 0.01) throw new Error("amount or owner changed");
    } catch (error) {
      await divertToSecurityReview(disbursementId, `Owner withdrawal eligibility changed before provider submission: ${String(error)}`);
      throw new PayoutStateError(`Disbursement ${disbursementId} was diverted to SECURITY_REVIEW before provider submission`);
    }
  }
  if (disbursement.sourceType === "OWNER_INVOICE") {
    const invoice = await prisma.invoice.findUnique({
      where: { id: disbursement.sourceId }, select: { bookingId: true },
    });
    if (!invoice?.bookingId) {
      await divertToSecurityReview(disbursementId, "Owner payout has no booking to verify before provider submission");
      throw new PayoutStateError(`Disbursement ${disbursementId} has no verifiable booking`);
    }
    const [booking, cancellation, release] = await Promise.all([
      prisma.booking.findUnique({ where: { id: invoice.bookingId }, select: {
        status: true, code: { select: { status: true, usedAt: true, usedByOwner: true } },
      } }),
      prisma.cancellationRequest.findFirst({
        where: { bookingId: invoice.bookingId, status: { in: ["SUBMITTED", "REVIEWING", "NEED_INFO", "APPROVED", "REFUND_PENDING", "REFUNDED"] } },
        select: { id: true },
      }),
      payoutReleaseEnabled()
        ? prisma.payoutRelease.findUnique({ where: { sourceType_sourceId: { sourceType: "OWNER_INVOICE", sourceId: disbursement.sourceId } }, select: { status: true } })
        : Promise.resolve(null),
    ]);
    const alertAccepted = release ? await guestCheckInAlertAccepted(invoice.bookingId) : true;
    if (!booking || !["CHECKED_IN", "CHECKED_OUT"].includes(String(booking.status).toUpperCase()) ||
        booking.code?.status !== "USED" || !booking.code.usedAt || booking.code.usedByOwner !== true || cancellation ||
        (release && (release.status !== "RELEASED" || !alertAccepted))) {
      await divertToSecurityReview(disbursementId, "Booking, dispute, release or guest alert changed before owner payout submission");
      throw new PayoutStateError(`Disbursement ${disbursementId} was diverted to SECURITY_REVIEW before provider submission`);
    }
  }

  assertWithinAmountCeiling(disbursement.amount);

  const amount = Number(disbursement.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new PayoutStateError(`Disbursement ${disbursementId} has an invalid amount`);
  }
  if (!String(disbursement.currency || "").trim()) {
    throw new PayoutStateError(`Disbursement ${disbursementId} has no currency`);
  }
  if (
    !String(disbursement.externalReferenceId || "").trim() ||
    disbursement.externalReferenceId.length > 30
  ) {
    throw new PayoutStateError(
      `Disbursement ${disbursementId} has an invalid externalReferenceId (required, maximum 30 characters)`
    );
  }
  if (
    !String(disbursement.payoutAccount.accountNumber || "").trim() ||
    !String(disbursement.payoutAccount.accountName || "").trim()
  ) {
    throw new PayoutStateError(
      `Disbursement ${disbursementId} has an incomplete destination account`
    );
  }
  const bankDestination = disbursement.payoutAccount.type === "BANK";
  if (bankDestination) {
    await requirePayableBank(disbursement.sourceType, disbursement.currency, disbursement.payoutAccount.provider, true);
  }
  const requestConfig = loadAzamPayDisbursementRequestConfig(
    disbursement.payoutAccount.provider, bankDestination
  );

  const sourceAccount = {
    countryCode: "TZ",
    fullName: requestConfig.sourceName,
    bankName: requestConfig.sourceProvider,
    accountNumber: requestConfig.sourceAccount,
    currency: disbursement.currency,
  };

  // Last step before money moves: an earlier FAILED payout to this payee must
  // still be a failure at AzamPay, or this one may be paying them twice.
  // Loaded lazily because the guard itself uses this module.
  const { assertPriorFailuresConfirmed } = await import("./failedPayoutGuard.js");
  await assertPriorFailuresConfirmed(disbursement, disbursement.payoutAccount.userId);

  // A pause placed after this payout was batched or released still stops it.
  const stop = (await payoutStops([{ ...disbursement, payeeUserId: disbursement.payoutAccount.userId }])).get(disbursementId);
  if (stop) throw new PayoutStateError(`${stop}. Disbursement ${disbursementId} was not sent and waits until this is lifted.`);

  // Cross-process submission claim. Without this, two workers (or a worker
  // racing the admin retry route) can both read AUTHORIZED and both call the
  // money-out API before either stores the provider response.
  let tenancyRefusal: string | null = null;
  const submissionClaim = disbursement.sourceType === "TENANCY"
    ? await prisma.$transaction(async (tx) => {
        // A problem can be reported after approval, batching or release. Checked
        // and claimed under one lock so nothing can slip in between.
        tenancyRefusal = await tenancySendRefusal(tx, disbursement, disbursement.payoutAccount.userId);
        if (tenancyRefusal) return { count: 0 };
        return tx.disbursement.updateMany({
          where: { id: disbursementId, status: "AUTHORIZED", pgReferenceId: null },
          data: { status: "SUBMITTED", submittedAt: new Date(), securityReviewReason: null },
        });
      })
    : ["OWNER_INVOICE", "OWNER_WITHDRAWAL"].includes(disbursement.sourceType)
    ? await prisma.$transaction(async (tx) => {
        // A request may have been queued on a previous day. The hard limit
        // also applies at the actual money-out boundary, across workers.
        const ownerId = disbursement.payoutAccount.userId;
        await lockOwnerWithdrawalDay(tx, ownerId);
        const limit = await ownerWithdrawalLimit(tx);
        const { start, end } = ownerWithdrawalDay(new Date());
        const earlier = await tx.disbursement.aggregate({
          where: {
            sourceType: { in: ["OWNER_INVOICE", "OWNER_WITHDRAWAL"] },
            payoutAccount: { userId: ownerId },
            submittedAt: { gte: start, lt: end },
            // A failed transfer sent nothing; it must not use up today's limit.
            status: { not: "FAILED" },
          },
          _sum: { amount: true },
        });
        if (Number(earlier._sum.amount ?? 0) + amount > limit + 0.005) {
          throw new PayoutStateError(`Owner's TZS ${limit.toLocaleString("en-US")} daily sending limit is reached. This payout remains queued for the next Tanzania day.`);
        }
        return tx.disbursement.updateMany({
          where: { id: disbursementId, status: "AUTHORIZED", pgReferenceId: null },
          data: { status: "SUBMITTED", submittedAt: new Date(), securityReviewReason: null },
        });
      })
    : await prisma.disbursement.updateMany({
        where: { id: disbursementId, status: "AUTHORIZED", pgReferenceId: null },
        data: { status: "SUBMITTED", submittedAt: new Date(), securityReviewReason: null },
      });
  if (tenancyRefusal) {
    await divertToSecurityReview(disbursementId, `Long stay changed before sending: ${tenancyRefusal}`);
    throw new PayoutStateError(`Disbursement ${disbursementId} was held before sending: ${tenancyRefusal}`);
  }
  if (submissionClaim.count !== 1) {
    throw new PayoutStateError(
      `Disbursement ${disbursementId} changed state before submission; provider call was not made`
    );
  }

  let response: Awaited<ReturnType<typeof azamPayDisburse>>;
  try {
    response = await azamPayDisburse({
      source: sourceAccount,
      destination: {
        countryCode: "TZ",
        fullName: disbursement.payoutAccount.accountName,
        bankName: requestConfig.destinationProvider,
        accountNumber: disbursement.payoutAccount.accountNumber,
        currency: disbursement.currency,
      },
      transferDetails: {
        type: requestConfig.transferType,
        amount,
        dateInEpoch: Math.floor(Date.now() / 1000),
      },
      externalReferenceId: disbursement.externalReferenceId,
      additionalProperties: { sourceType: disbursement.sourceType, sourceId: disbursement.sourceId },
      remarks: disbursement.remarks ?? undefined,
    });
  } catch (err) {
    if (err instanceof AzamPayDisburseError) {
      await prisma.disbursementEvent.create({
        data: {
          disbursementId,
          eventType: "SUBMIT_RESPONSE",
          eventHash: eventHashFor(disbursementId, "SUBMIT_ERROR", { message: err.providerMessage, status: err.httpStatus }),
          status: "ERROR",
          message: err.providerMessage ?? err.message,
          payload: (err.rawBody ?? null) as Prisma.InputJsonValue,
        },
      });
      // Retry policy follows the provider error classifier.
      if (err.retryClass === "AUTH_RETRY" || err.retryClass === "VALIDATION" || err.retryClass === "FRESHNESS") {
        // These documented failures prove the provider refused the request,
        // so releasing the claim for a corrected/safely rebuilt retry is valid.
        await prisma.disbursement.updateMany({
          where: { id: disbursementId, status: "SUBMITTED", pgReferenceId: null },
          data: { status: "AUTHORIZED", submittedAt: null },
        });
      } else {
        // Duplicate reference, network failure, or another unknown outcome may
        // mean the provider accepted the payout. Keep it claimed and visible;
        // an automatic retry here is a potential duplicate payment.
        await recordUnknownOutcome(disbursementId, err.providerMessage ?? err.message);
      }
    } else {
      // Token/configuration/checksum/crypto failures occur before the
      // disbursement HTTP request is sent, so the submission claim can be
      // released safely. Provider-response persistence happens below, outside
      // this catch, and therefore can never trigger an unsafe retry.
      await prisma.disbursement.updateMany({
        where: { id: disbursementId, status: "SUBMITTED", pgReferenceId: null },
        data: { status: "AUTHORIZED", submittedAt: null },
      });
    }
    throw err;
  }

  // Keep provider acceptance persistence outside the pre-transport catch.
  // If this transaction fails after AzamPay accepted the payout, the row
  // remains SUBMITTED and automatic retry stays blocked.
  return prisma.$transaction(async (tx) => {
    await tx.disbursementEvent.create({
      data: {
        disbursementId,
        eventType: "SUBMIT_RESPONSE",
        eventHash: eventHashFor(disbursementId, "SUBMIT_RESPONSE", { pgReferenceId: response.pgReferenceId }),
        status: "PROCESSING",
        message: response.message,
        pgReferenceId: response.pgReferenceId,
        payload: response as unknown as Prisma.InputJsonValue,
      },
    });
    const moved = await tx.disbursement.updateMany({
      where: { id: disbursementId, status: "SUBMITTED", pgReferenceId: null },
      data: {
        status: "PROCESSING",
        pgReferenceId: response.pgReferenceId,
        providerMessage: response.message,
        rawResponse: response as unknown as Prisma.InputJsonValue,
      },
    });
    if (moved.count !== 1) {
      throw new PayoutStateError(
        `Disbursement ${disbursementId} changed state while its AzamPay acceptance response was being stored`
      );
    }
    const processing = await tx.disbursement.findUnique({ where: { id: disbursementId } });
    if (!processing) throw new PayoutStateError(`Disbursement ${disbursementId} disappeared after submission`);
    await writeBackSourceProcessing(tx, processing);
    return processing;
  });
}

/**
 * Mirrors provider acceptance onto the legacy owner invoice so the owner sees
 * APPROVED -> PROCESSING while AzamPay is settling the transfer. This is a
 * projection only: the Disbursement remains authoritative. The conditional
 * update cannot reverse a terminal or independently rejected invoice.
 */
async function writeBackSourceProcessing(
  tx: Prisma.TransactionClient,
  disbursement: Disbursement
): Promise<void> {
  if (disbursement.sourceType !== "OWNER_INVOICE") return;

  try {
    await tx.invoice.updateMany({
      where: { id: disbursement.sourceId, status: "APPROVED" },
      data: { status: "PROCESSING" },
    });
  } catch (err) {
    // A projection failure must not discard a successful AzamPay acceptance.
    // Reconciliation still settles from the authoritative Disbursement row.
    console.error(
      `[payout-ledger] write-back to OWNER_INVOICE:${disbursement.sourceId} failed after disbursement ${disbursement.id} entered PROCESSING`,
      err
    );
  }
}

/** Return a failed owner payout to the approved queue so a new disbursement
 * can be requested after the failed row releases its activeSourceKey. */
async function writeBackSourceFailed(
  tx: Prisma.TransactionClient,
  disbursement: Disbursement
): Promise<void> {
  if (disbursement.sourceType !== "OWNER_INVOICE") return;

  try {
    await tx.invoice.updateMany({
      where: { id: disbursement.sourceId, status: "PROCESSING" },
      data: { status: "APPROVED" },
    });
  } catch (err) {
    console.error(
      `[payout-ledger] write-back to OWNER_INVOICE:${disbursement.sourceId} failed after disbursement ${disbursement.id} entered FAILED`,
      err
    );
  }
}

/**
 * A failed owner amount withdrawal sent no money, so the booking balance it
 * reserved goes back to the owner's ready balance and it stops counting
 * against today's withdrawal limit. Before this, the reservation stayed in
 * place with no way back (first production payout, 2026-11-25).
 *
 * Only when the withdrawal took no refund-debt recovery: recovery is booked
 * per claim, not per withdrawal, so undoing it automatically could misstate
 * what an owner still owes. Those stay with finance, as before.
 */
async function releaseFailedOwnerWithdrawal(
  tx: Prisma.TransactionClient,
  disbursement: Disbursement
): Promise<{ ownerId: number; amount: number; released: boolean } | null> {
  if (disbursement.sourceType !== "OWNER_WITHDRAWAL") return null;
  const challenge = await tx.payoutWithdrawalChallenge.findUnique({
    where: { id: disbursement.sourceId },
    select: { id: true, userId: true, planVersion: true, totalAmount: true },
  });
  if (!challenge || challenge.planVersion !== 2) return null;
  const allocations = await tx.payoutWithdrawalAllocation.findMany({
    where: { challengeId: challenge.id, cancelledAt: null },
    select: { id: true, recoveryDeduction: true },
  });
  const base = { ownerId: challenge.userId, amount: Number(challenge.totalAmount) };
  if (!allocations.length) return { ...base, released: false };
  if (allocations.some((row) => Number(row.recoveryDeduction) > 0.005)) return { ...base, released: false };

  const now = new Date();
  await tx.payoutWithdrawalAllocation.updateMany({
    where: { challengeId: challenge.id, cancelledAt: null },
    data: { cancelledAt: now },
  });
  // CANCELLED is what frees today's limit (ownerWithdrawalUsedToday).
  await tx.payoutWithdrawalChallenge.update({
    where: { id: challenge.id },
    data: { handoffStatus: "CANCELLED", handoffLeaseUntil: null, handoffNextAttemptAt: null },
  });
  await tx.auditLog.create({
    data: {
      actorId: null,
      actorRole: "SYSTEM",
      action: "OWNER_AMOUNT_WITHDRAWAL_FAILED_RELEASED",
      entity: "PayoutWithdrawalChallenge",
      entityId: challenge.id,
      afterJson: {
        ownerId: challenge.userId,
        disbursementId: disbursement.id,
        amount: Number(challenge.totalAmount),
        providerMessage: disbursement.providerMessage ?? null,
        allocationsReleased: allocations.length,
      },
      ...retentionFields("FINANCIAL", now),
    },
  });
  return { ...base, released: true };
}

/**
 * Mirrors the terminal PAID state back onto the record each legacy
 * dashboard (Owners, Tours, Drivers, Sales) actually reads. Without this,
 * a payout that went out through AzamPay still shows as "APPROVED,
 * awaiting payout" in its own dashboard — which is what let someone click
 * the old manual pay button a second time. This is best-effort: a failure
 * here must never undo the Disbursement's own PAID status, which is the
 * authoritative record, so every branch is caught and logged rather than
 * thrown.
 */
async function writeBackSourcePaid(
  tx: Prisma.TransactionClient,
  disbursement: Disbursement
): Promise<void> {
  const { sourceType, sourceId, externalReferenceId, amount, currency } = disbursement;
  if (sourceType === "EVENT_HIRE") {
    await markEventTransferPaid(tx, sourceId, Number(amount), externalReferenceId);
    return;
  }
  const now = new Date();

  try {
    if (sourceType === "OWNER_INVOICE") {
      const invoice = await tx.invoice.findUnique({
        where: { id: sourceId },
        select: {
          id: true,
          ownerId: true,
          bookingId: true,
          invoiceNumber: true,
          receiptNumber: true,
          total: true,
          commissionPercent: true,
          commissionAmount: true,
          taxPercent: true,
          netPayable: true,
          paymentRef: true,
          receiptSnapshot: true,
          receiptIssuedAt: true,
          receiptQrPayload: true,
          owner: { select: { email: true, name: true, fullName: true } },
          booking: {
            select: {
              code: { select: { codeVisible: true } },
              checkIn: true,
              checkOut: true,
              property: { select: { title: true } },
            },
          },
        },
      });
      if (!invoice) throw new PayoutStateError(`Owner invoice ${sourceId} not found during settlement`);

      const payoutAccount = await tx.payoutAccount.findUnique({
        where: { id: disbursement.payoutAccountId },
        select: { accountNumber: true },
      });
      if (!payoutAccount) throw new PayoutStateError(`Payout account ${disbursement.payoutAccountId} not found during settlement`);

      const settledAt = disbursement.paidAt ?? now;
      const receiptNumber = invoice.receiptNumber ?? ownerDisbursementReceiptNumber(sourceId, settledAt);
      const invoiceNumber = invoice.invoiceNumber ?? `INV-${sourceId}`;
      const ownerName = invoice.owner.fullName || invoice.owner.name || `Owner #${invoice.ownerId}`;
      const providerReference = disbursement.fspReferenceId || disbursement.pgReferenceId || externalReferenceId;
      const netPayable = Number(invoice.netPayable ?? amount);
      const snapshot: OwnerPayoutReceiptSnapshot = invoice.receiptSnapshot
        ? (invoice.receiptSnapshot as unknown as OwnerPayoutReceiptSnapshot)
        : createOwnerPayoutReceiptSnapshot({
            receiptNumber,
            invoiceId: invoice.id,
            invoiceNumber,
            ownerId: invoice.ownerId,
            ownerName,
            ownerEmail: invoice.owner.email,
            bookingId: invoice.bookingId,
            bookingCode: customerBookingReference(invoice.bookingId),
            propertyName: invoice.booking.property?.title || "Property",
            checkIn: invoice.booking.checkIn.toISOString(),
            checkOut: invoice.booking.checkOut.toISOString(),
            totalRevenue: Number(invoice.total),
            commissionPercent: invoice.commissionPercent == null ? null : Number(invoice.commissionPercent),
            commissionAmount: invoice.commissionAmount == null ? null : Number(invoice.commissionAmount),
            taxPercent: invoice.taxPercent == null ? null : Number(invoice.taxPercent),
            taxAmount: null,
            netPayable,
            currency,
            paymentMethod: disbursement.bankName,
            payoutProvider: disbursement.provider,
            providerReference,
            nolsafReference: externalReferenceId,
            maskedDestination: maskPayoutDestination(payoutAccount.accountNumber),
            settledAt: settledAt.toISOString(),
            issuedAt: settledAt.toISOString(),
          });
      const verificationUrl = invoice.receiptQrPayload || buildOwnerPayoutReceiptVerificationUrl(signOwnerPayoutReceipt(snapshot));

      await tx.invoice.update({
        where: { id: sourceId },
        data: {
          status: "PAID",
          paidAt: settledAt,
          paymentRef: invoice?.paymentRef ?? externalReferenceId,
          receiptNumber,
          receiptSnapshot: snapshot as unknown as Prisma.InputJsonValue,
          receiptIssuedAt: invoice.receiptIssuedAt ?? settledAt,
          receiptQrPayload: verificationUrl,
        },
      });
      return;
    }

    if (sourceType === "OWNER_WITHDRAWAL") {
      const allocations = await tx.payoutWithdrawalAllocation.findMany({
        where: { challengeId: sourceId, cancelledAt: null }, select: { invoiceId: true, releaseId: true },
      });
      for (const invoiceId of [...new Set(allocations.map((row) => row.invoiceId))]) {
        const invoice = await tx.invoice.findUnique({ where: { id: invoiceId }, select: { netPayable: true, status: true } });
        if (!invoice?.netPayable) throw new PayoutStateError(`Owner invoice ${invoiceId} is missing during amount settlement`);
        const pieces = await tx.payoutWithdrawalAllocation.findMany({
          where: { invoiceId, cancelledAt: null }, select: { challengeId: true, grossAmount: true },
        });
        const paid = await tx.disbursement.findMany({
          where: { sourceType: "OWNER_WITHDRAWAL", sourceId: { in: [...new Set(pieces.map((row) => row.challengeId))] }, status: "PAID" },
          select: { sourceId: true },
        });
        const paidIds = new Set(paid.map((row) => row.sourceId));
        const settledGross = pieces.reduce((sum, row) => sum + (paidIds.has(row.challengeId) ? Number(row.grossAmount) : 0), 0);
        if (settledGross + 0.005 >= Number(invoice.netPayable)) {
          await tx.invoice.updateMany({
            where: { id: invoiceId, status: { not: "PAID" } },
            data: { status: "PAID", paidAt: now, notes: "Settled through verified amount withdrawals. See the related disbursement records for each transfer." },
          });
          const releaseId = allocations.find((row) => row.invoiceId === invoiceId)?.releaseId;
          if (releaseId) await tx.payoutRelease.updateMany({
            where: { id: releaseId, status: "AVAILABLE" },
            data: { status: "RELEASED", releasedAt: now, lane: "MANUAL" },
          });
        }
      }
      return;
    }

    if (sourceType === "TOUR_BOOKING") {
      const booking = await tx.tourBooking.update({
        where: { id: sourceId },
        data: { payoutStatus: "DISBURSED", operatorPayoutRef: externalReferenceId, payoutPaidAt: now },
        select: { id: true, operatorAgentId: true, bookingCode: true, operatorPayoutAmount: true },
      });
      // Whatever the balance did not pay out went to the operator's unpaid
      // recoveries (eligibility.ts, policy 6.4). Apply it now, oldest first.
      const grossBalance = await grossBalanceOf(tx, booking.id, Number(booking.operatorPayoutAmount));
      const recoveryDeduction = Math.max(0, Math.round((grossBalance - Number(amount)) * 100) / 100);
      const offset = await applyRecoveryDeduction(tx, {
        operatorAgentId: booking.operatorAgentId,
        currency,
        deduction: recoveryDeduction,
        sourceBookingId: booking.id,
        sourceBookingCode: booking.bookingCode,
        reference: externalReferenceId,
        now,
      });
      await tx.tourFinancialTransaction.upsert({
        where: { reference: externalReferenceId },
        create: {
          tourBookingId: sourceId,
          kind: "PAYOUT",
          status: "DISBURSED",
          reference: externalReferenceId,
          currency,
          amount,
          metadata: {
            via: "azampay_disbursement",
            disbursementId: disbursement.id,
            ...(recoveryDeduction > 0
              ? { grossBalance, recoveryDeduction, recoveryApplied: offset.applied, recoveryUnallocated: offset.unallocated, recoveryAllocations: offset.allocations }
              : {}),
          } as Prisma.InputJsonValue,
        },
        update: { status: "DISBURSED" },
      });
      const operatorAgent = await tx.agent.findUnique({ where: { id: booking.operatorAgentId }, select: { userId: true } });
      if (operatorAgent?.userId) {
        void notifyUser(operatorAgent.userId, "agent_payout_disbursed", {
          tourBookingId: booking.id,
          bookingCode: booking.bookingCode,
          paymentRef: externalReferenceId,
        }).catch(() => {});
      }
      return;
    }

    if (sourceType === "TOUR_ADVANCE") {
      const current = await tx.tourFinancialTransaction.findUniqueOrThrow({
        where: { id: sourceId },
        select: { metadata: true },
      });
      const row = await tx.tourFinancialTransaction.update({
        where: { id: sourceId },
        data: {
          status: "DISBURSED",
          reference: externalReferenceId,
          metadata: {
            ...((current.metadata as Record<string, unknown>) || {}),
            paidAt: now.toISOString(),
            via: "azampay_disbursement",
            disbursementId: disbursement.id,
          } as Prisma.InputJsonValue,
        },
        select: { id: true, tourBookingId: true },
      });
      // The booking's own payoutStatus tracks the balance. Mark that an
      // advance left NoLSAF so a cancellation from here on is treated as
      // "money already released" and opens a recovery, never a plain hold.
      const booking = await tx.tourBooking.findUnique({
        where: { id: row.tourBookingId },
        select: { id: true, operatorAgentId: true, bookingCode: true, payoutStatus: true },
      });
      if (booking && ["", "NOT_READY", "AVAILABLE"].includes(String(booking.payoutStatus || "").toUpperCase())) {
        await tx.tourBooking.update({ where: { id: booking.id }, data: { payoutStatus: "ADVANCE_PAID" } });
      }
      const operatorAgent = booking ? await tx.agent.findUnique({ where: { id: booking.operatorAgentId }, select: { userId: true } }) : null;
      if (booking && operatorAgent?.userId) {
        void notifyUser(operatorAgent.userId, "agent_payout_disbursed", {
          tourBookingId: booking.id,
          bookingCode: booking.bookingCode,
          paymentRef: externalReferenceId,
          advanceId: row.id,
          tranche: "ADVANCE",
          amount: Number(amount),
          currency,
        }).catch(() => {});
      }
      return;
    }

    if (sourceType === "DRIVER_TRIP") {
      await tx.transportPayout.update({
        where: { id: sourceId },
        data: { status: "PAID", paidAt: now, paymentRef: externalReferenceId },
      });
      return;
    }

    if (sourceType === "TENANCY") {
      const marked = await markTenancyPayoutPaid(tx, sourceId, Number(amount), externalReferenceId, now);
      if (!marked) {
        // Money left but the tenancy was not waiting for it. Never stay silent.
        console.error(`[payout-ledger] TENANCY:${sourceId} was paid by disbursement ${disbursement.id} but is not APPROVED; not marked released`);
        void alertPayoutAdmins("payout_security_review", disbursement.id, { reason: "Long-stay payout was paid, but the tenancy had changed and was not marked as paid. Check it before paying or refunding anything." });
      }
      return;
    }

    if (sourceType === "SALES_PAYOUT") {
      const request = await tx.salesPayoutRequest.update({
        where: { id: sourceId },
        data: {
          status: "PAID",
          paidAt: now,
          paymentReference: externalReferenceId,
          receiptUrl: `/api/sales/payouts/${sourceId}/receipt`,
        },
        include: { items: { select: { commissionId: true } }, salesPartner: { select: { userId: true } } },
      });
      const commissionIds = request.items.map((item) => item.commissionId);
      if (commissionIds.length) {
        await tx.salesCommission.updateMany({
          where: { id: { in: commissionIds }, status: "AVAILABLE" },
          data: { status: "PAID", paidAt: now },
        });
      }
      void notifyUser(request.salesPartner.userId, "sales_partner_payout_paid", {
        referenceNumber: request.referenceNumber,
        amount: Number(amount),
        currency: "TSh",
        paymentReference: externalReferenceId,
      }).catch(() => {});
      return;
    }
  } catch (err) {
    console.error(
      `[payout-ledger] write-back to ${sourceType}:${sourceId} failed after disbursement ${disbursement.id} was marked PAID`,
      err
    );
  }
}

/**
 * Applies a callback or status-poll result. Idempotent on eventHash — a
 * replayed callback with identical content is a no-op, never a duplicate
 * PAID transition. Only this function can move a Disbursement to
 * PAID/FAILED.
 */
/**
 * The landlord hears how the first-month transfer ended, once it is committed.
 * The provider's own message is never passed on.
 */
async function notifyTenancyTransfer(disbursement: Disbursement, paid: boolean): Promise<void> {
  try {
    const row = await prisma.tenancy.findUnique({
      where: { id: disbursement.sourceId },
      select: { publicRef: true, landlordId: true, payoutStatus: true, property: { select: { title: true } } },
    });
    // Paid but not marked released is an admin alert (writeBackSourcePaid), not good news.
    if (!row || (paid ? row.payoutStatus !== "RELEASED" : row.payoutStatus !== "APPROVED")) return;
    await notifyOwner(row.landlordId, paid ? "long_stay_payout_paid" : "long_stay_payout_failed_owner", {
      tenancyRef: row.publicRef, propertyTitle: row.property?.title,
      ...(paid ? { amount: Number(disbursement.amount), reference: disbursement.externalReferenceId } : {}),
    });
  } catch (err) {
    console.error(`[payout-ledger] landlord notice not sent for disbursement ${disbursement.id}`, err);
  }
}

async function notifyOwnerDisbursementPaid(disbursement: Disbursement): Promise<void> {
  if (disbursement.sourceType !== "OWNER_INVOICE") return;

  const invoice = await prisma.invoice.findUnique({
    where: { id: disbursement.sourceId },
    select: {
      id: true,
      status: true,
      invoiceNumber: true,
      receiptNumber: true,
      total: true,
      commissionPercent: true,
      commissionAmount: true,
      netPayable: true,
      paymentRef: true,
      paidAt: true,
      receiptSnapshot: true,
      receiptIssuedAt: true,
      receiptQrPayload: true,
      receiptQrPng: true,
      owner: { select: { id: true, email: true, name: true, fullName: true } },
      booking: {
        select: {
          id: true,
          codeVisible: true,
          checkIn: true,
          checkOut: true,
          property: { select: { title: true } },
        },
      },
    },
  });

  if (
    !invoice ||
    invoice.status !== "PAID" ||
    !invoice.receiptNumber ||
    !invoice.paidAt ||
    !invoice.receiptSnapshot ||
    !invoice.receiptQrPayload
  ) return;

  const snapshot = invoice.receiptSnapshot as unknown as OwnerPayoutReceiptSnapshot;

  const ownerName = snapshot.ownerName;
  const propertyName = snapshot.propertyName;
  const invoiceNumber = snapshot.invoiceNumber;
  const paymentReference = snapshot.providerReference;
  const amount = snapshot.netPayable;
  const title = "Payout disbursed";
  const body =
    `Your payout of ${amount.toLocaleString("en-US")} ${disbursement.currency} for booking ${customerBookingReference(invoice.booking.id)} has been sent.` +
    ` Receipt: ${invoice.receiptNumber}. Reference: ${paymentReference}.`;

  let notificationId: number | null = null;
  try {
    const notification = await prisma.notification.create({
      data: {
        ownerId: invoice.owner.id,
        userId: invoice.owner.id,
        title,
        body,
        type: "invoice",
        meta: {
          kind: "owner_payout_disbursed",
          invoiceId: invoice.id,
          bookingId: invoice.booking.id,
          disbursementId: disbursement.id,
          receiptNumber: invoice.receiptNumber,
          paymentReference,
          actionUrl: `/owner/revenue/receipts/${invoice.id}`,
        },
      },
      select: { id: true },
    });
    notificationId = notification.id;
  } catch (err) {
    console.warn(`[payout-ledger] could not create owner payout notification for disbursement ${disbursement.id}`, err);
  }

  try {
    const io = (global as any).io;
    io?.to?.(`owner:${invoice.owner.id}`)?.emit?.("notification:new", { id: notificationId, title, type: "invoice" });
    io?.to?.(`owner:${invoice.owner.id}`)?.emit?.("owner:bookings:updated", {
      bookingId: snapshot.bookingId,
      invoiceId: invoice.id,
    });
  } catch {
    // Realtime delivery is optional; the saved notification and email remain.
  }

  if (!snapshot.ownerEmail) {
    console.warn(`[payout-ledger] owner ${invoice.owner.id} has no email; disbursement ${disbursement.id} notice not sent`);
    return;
  }

  const email = getOwnerDisbursementEmail({
    ownerName,
    propertyName,
    bookingId: snapshot.bookingId,
    invoiceNumber,
    receiptNumber: snapshot.receiptNumber,
    checkIn: snapshot.checkIn,
    checkOut: snapshot.checkOut,
    netPayable: amount,
    paymentMethod: snapshot.paymentMethod,
    paidAt: snapshot.settledAt,
  });

  let attachments: Array<{ filename: string; content: Buffer }> | undefined;
  try {
    // Drawn fresh from the signed verification link: the stored image column
    // is written by several paths (one stores a data-URL string, not PNG
    // bytes), and the PDF silently drops a QR it cannot read.
    const qrPng = await QRCode.toBuffer(invoice.receiptQrPayload, { type: "png", margin: 1, width: 256, errorCorrectionLevel: "M" });
    if (!invoice.receiptQrPng) {
      await prisma.invoice.updateMany({
        where: { id: invoice.id, receiptQrPng: null },
        data: { receiptQrPng: qrPng },
      });
    }
    const pdf = await generateOwnerDisbursementPdf({
      ownerName,
      ownerEmail: snapshot.ownerEmail,
      receiptNumber: snapshot.receiptNumber,
      invoiceNumber,
      bookingId: snapshot.bookingId,
      bookingCode: customerBookingReference(snapshot.bookingId),
      propertyName,
      checkIn: snapshot.checkIn,
      checkOut: snapshot.checkOut,
      totalRevenue: snapshot.totalRevenue,
      commissionPercent: snapshot.commissionPercent,
      commissionAmount: snapshot.commissionAmount,
      taxPercent: snapshot.taxPercent,
      taxAmount: snapshot.taxAmount,
      netPayable: amount,
      paymentMethod: snapshot.paymentMethod,
      paymentRef: paymentReference,
      paidAt: snapshot.settledAt,
      currency: snapshot.currency,
      qrPng,
      maskedDestination: snapshot.maskedDestination,
      nolsafReference: snapshot.nolsafReference,
      timeZone: snapshot.timeZone,
      disclaimer: snapshot.disclaimer,
    });
    attachments = [{ filename: `Disbursement-${snapshot.receiptNumber}.pdf`, content: pdf }];
  } catch (err) {
    console.warn(`[payout-ledger] owner payout PDF failed for disbursement ${disbursement.id}`, err);
  }

  await sendMail(snapshot.ownerEmail, email.subject, email.html, attachments, { replyTo: "support@nolsaf.com" });
}

/** Start of the note a held provider event leaves on the payout. */
const CORRELATION_NOTE_PREFIX = "Provider event correlation failure";

/**
 * Once a provider event settles a payout, an earlier correlation note on it is
 * no longer true (the first production payout kept "operator does not match"
 * in red after the corrected rule failed it). Only that note is cleared: amount
 * mismatches and conflicting-event notes stay for a person. The held event
 * itself stays in the DisbursementEvent audit trail.
 */
async function clearSettledCorrelationNote(tx: Prisma.TransactionClient, disbursementId: number): Promise<void> {
  await tx.disbursement.updateMany({
    where: { id: disbursementId, securityReviewReason: { startsWith: CORRELATION_NOTE_PREFIX } },
    data: { securityReviewReason: null },
  });
}

export async function applyProviderEvent(
  disbursementId: number,
  event: { eventType: "CALLBACK" | "STATUS_POLL"; callback: AzamPayDisburseCallback }
): Promise<Disbursement> {
  // Set inside the transaction by the one caller that wins PROCESSING -> FAILED.
  let transitionedToFailed = false;
  let failedWithdrawal: Awaited<ReturnType<typeof releaseFailedOwnerWithdrawal>> = null;
  let lateSuccessAfterFailure = false;
  const result = await prisma.$transaction(
    async (tx): Promise<{ disbursement: Disbursement; transitionedToPaid: boolean }> => {
    const disbursement = await tx.disbursement.findUnique({ where: { id: disbursementId } });
    if (!disbursement) throw new PayoutStateError(`Disbursement ${disbursementId} not found`);

    const hash = eventHashFor(disbursementId, event.eventType, {
      initiatorReferenceId: event.callback.initiatorReferenceId,
      pgReferenceId: event.callback.pgReferenceId,
      fspReferenceId: event.callback.fspReferenceId,
      status: event.callback.status,
      amount: event.callback.amount,
      operator: event.callback.operator,
      message: event.callback.message,
    });

    // Use the database's atomic insert-if-absent behavior instead of an
    // exception-driven read/insert sequence. The unique eventHash plus
    // skipDuplicates makes concurrent callback replays a genuine no-op on
    // this project's MySQL/MariaDB datastore.
    const inserted = await tx.disbursementEvent.createMany({
      data: [{
        disbursementId,
        eventType: event.eventType,
        eventHash: hash,
        status: event.callback.status,
        message: event.callback.message,
        pgReferenceId: event.callback.pgReferenceId,
        fspReferenceId: event.callback.fspReferenceId,
        amount: event.callback.amount ? Number(event.callback.amount) : null,
        operator: event.callback.operator,
        payload: event.callback as unknown as Prisma.InputJsonValue,
      }],
      skipDuplicates: true,
    });
    if (inserted.count === 0 && disbursement.status !== "PROCESSING") {
      // Same event already recorded and applied; leave state untouched.
      return { disbursement, transitionedToPaid: false };
    }
    // A repeat of an event that was recorded but never applied (for example
    // held by a correlation rule that was later corrected) is re-evaluated
    // while the payout is still PROCESSING. That is safe: the PAID/FAILED moves
    // below are atomic PROCESSING-only claims, so a replay can make the one
    // transition that never happened, and never a second one.

    // Never reverse a terminal state on a conflicting later event — freeze
    // for manual review instead, per "Transaction Status: fallback and
    // reconciliation" in the dev guide.
    const correlationFailures: string[] = [];
    if (!disbursement.pgReferenceId || event.callback.pgReferenceId !== disbursement.pgReferenceId) {
      correlationFailures.push("pgReferenceId does not match the submitted payout");
    }
    if (
      event.callback.initiatorReferenceId &&
      event.callback.initiatorReferenceId !== disbursement.externalReferenceId
    ) {
      correlationFailures.push("initiatorReferenceId does not match the payout");
    }
    if (event.callback.amount) {
      const reportedAmount = Number(event.callback.amount);
      if (!Number.isFinite(reportedAmount) || Math.abs(reportedAmount - Number(disbursement.amount)) > 0.01) {
        correlationFailures.push("reported amount does not match the payout");
      }
    }
    // Final events may name the destination network or the funding provider.
    // References and amount above still bind the event to this payout.
    if (
      event.callback.operator &&
      !azamPayOperatorMatchesPayout(event.callback.operator, disbursement.bankName, event.callback.status)
    ) {
      correlationFailures.push("operator does not match the payout destination");
    }
    if (correlationFailures.length > 0) {
      const reason = truncateReason(`${CORRELATION_NOTE_PREFIX}: ${correlationFailures.join("; ")}`);
      const flagged = await tx.disbursement.update({
        where: { id: disbursementId },
        data: { securityReviewReason: reason },
      });
      return { disbursement: flagged, transitionedToPaid: false };
    }

    const isFinalEvent = event.callback.status === "success" || event.callback.status === "failure";

    if (disbursement.status === "PAID" || disbursement.status === "FAILED") {
      const expectedTerminal =
        event.callback.status === "success"
          ? "PAID"
          : event.callback.status === "failure"
            ? "FAILED"
            : null;
      if (expectedTerminal && expectedTerminal !== disbursement.status) {
        // The one conflict that can mean money left twice: we gave the source
        // back on FAILED, and AzamPay now says it was paid after all.
        if (disbursement.status === "FAILED" && expectedTerminal === "PAID") lateSuccessAfterFailure = true;
        const conflicted = await tx.disbursement.update({
          where: { id: disbursementId },
          data: {
            securityReviewReason: truncateReason(
              `Conflicting provider event attempted ${expectedTerminal} after payout was already ${disbursement.status}`
            ),
          },
        });
        return { disbursement: conflicted, transitionedToPaid: false };
      }
      return { disbursement, transitionedToPaid: false };
    }

    if (isFinalEvent && disbursement.status !== "PROCESSING") {
      const flagged = await tx.disbursement.update({
        where: { id: disbursementId },
        data: {
          securityReviewReason: truncateReason(
            `Provider final status ${event.callback.status} received while payout was ${disbursement.status}, expected PROCESSING`
          ),
        },
      });
      return { disbursement: flagged, transitionedToPaid: false };
    }

    if (event.callback.status === "success") {
      // A callback and a status poll can report success concurrently. Claiming
      // the terminal transition atomically gives notification delivery one owner.
      const claimed = await tx.disbursement.updateMany({
        where: { id: disbursementId, status: "PROCESSING" },
        data: {
          status: "PAID",
          paidAt: new Date(),
          fspReferenceId: event.callback.fspReferenceId,
          operator: event.callback.operator,
          providerMessage: event.callback.message,
        },
      });
      if (claimed.count !== 1) {
        const current = await tx.disbursement.findUnique({ where: { id: disbursementId } });
        if (!current) throw new PayoutStateError(`Disbursement ${disbursementId} disappeared during settlement`);
        return { disbursement: current, transitionedToPaid: false };
      }
      await clearSettledCorrelationNote(tx, disbursementId);
      const paid = await tx.disbursement.findUnique({ where: { id: disbursementId } });
      if (!paid) throw new PayoutStateError(`Disbursement ${disbursementId} disappeared during settlement`);
      await writeBackSourcePaid(tx, paid);
      return { disbursement: paid, transitionedToPaid: true };
    }
    if (event.callback.status === "failure") {
      const claimed = await tx.disbursement.updateMany({
        where: { id: disbursementId, status: "PROCESSING" },
        data: {
          status: "FAILED",
          failedAt: new Date(),
          providerMessage: event.callback.message,
          // Release the source so a fresh payout can be requested for it.
          // FAILED is the only state that gives the key back; every other
          // state (including SECURITY_REVIEW) keeps the source blocked.
          activeSourceKey: null,
        },
      });
      if (claimed.count !== 1) {
        const current = await tx.disbursement.findUnique({ where: { id: disbursementId } });
        if (!current) throw new PayoutStateError(`Disbursement ${disbursementId} disappeared during settlement`);
        return { disbursement: current, transitionedToPaid: false };
      }
      await clearSettledCorrelationNote(tx, disbursementId);
      const failed = await tx.disbursement.findUnique({ where: { id: disbursementId } });
      if (!failed) throw new PayoutStateError(`Disbursement ${disbursementId} disappeared during settlement`);
      await writeBackSourceFailed(tx, failed);
      // Same transaction as FAILED: the balance comes back exactly once, or not at all.
      failedWithdrawal = await releaseFailedOwnerWithdrawal(tx, failed);
      transitionedToFailed = true;
      return { disbursement: failed, transitionedToPaid: false };
    }
    // Any other status: leave as-is (still PROCESSING), the event is recorded for audit.
    return { disbursement, transitionedToPaid: false };
  });

  // Outside the transaction: the conflict note is committed either way.
  if (lateSuccessAfterFailure) {
    try {
      await freezeReplacementsAfterLateSuccess(disbursementId);
    } catch (err) {
      console.error(`[payout-ledger] could not hold replacements after late success on disbursement ${disbursementId}`, err);
      await alertPayoutAdmins("payout_failed_then_paid", disbursementId, { reference: null, frozenCount: 0, inFlightCount: 0, holdFailed: true });
    }
  }

  // Exactly one caller wins the PROCESSING -> FAILED claim, so this alerts once.
  if (transitionedToFailed) {
    await alertPayoutAdmins("payout_disbursement_failed", disbursementId, { message: result.disbursement.providerMessage ?? null });
    // Assigned inside the transaction callback, which TypeScript cannot follow.
    const withdrawal = failedWithdrawal as Awaited<ReturnType<typeof releaseFailedOwnerWithdrawal>>;
    if (withdrawal?.released) {
      // The provider's own wording ("Balance can not be negative") is about our
      // wallet, not the owner's, so it is not passed on.
      try {
        await notifyOwner(withdrawal.ownerId, "owner_payout_withdrawal_failed", {
          amountText: `TZS ${Math.round(withdrawal.amount).toLocaleString("en-US")}`,
        });
      } catch (err) {
        // The balance is already back; a missed message must not fail settlement.
        console.warn(`[payout-ledger] owner withdrawal failure notice not sent for disbursement ${disbursementId}`, err);
      }
    } else if (["OWNER_INVOICE", "OWNER_WITHDRAWAL", "EVENT_HIRE"].includes(result.disbursement.sourceType)) {
      // Not back in the owner's balance: finance sends it again.
      await notifyOwnerPayoutNotSent(result.disbursement).catch((err) => {
        console.warn(`[payout-ledger] owner payout failure notice not sent for disbursement ${disbursementId}`, err);
      });
    }
  }

  if (result.disbursement.sourceType === "TENANCY" && (result.transitionedToPaid || transitionedToFailed)) {
    await notifyTenancyTransfer(result.disbursement, result.transitionedToPaid);
  }

  if (result.transitionedToPaid && result.disbursement.sourceType === "OWNER_WITHDRAWAL") {
    // The money is already sent; a missed message must not fail settlement.
    await notifyOwnerWithdrawalPaid(result.disbursement).catch((err) => {
      console.error(`[payout-ledger] owner withdrawal paid notice failed for disbursement ${disbursementId}`, err);
    });
  }

  if (result.transitionedToPaid && result.disbursement.sourceType === "EVENT_HIRE") {
    await notifyEventHirePaid(result.disbursement).catch((err) => {
      console.error(`[payout-ledger] event hire paid notice failed for disbursement ${disbursementId}`, err);
    });
  }

  if (result.transitionedToPaid && result.disbursement.sourceType === "OWNER_INVOICE") {
    try {
      await notifyOwnerDisbursementPaid(result.disbursement);
    } catch (err) {
      // Settlement is already committed. Notification failure must never
      // reverse or fail a confirmed payout.
      console.error(`[payout-ledger] owner payout notification failed for disbursement ${disbursementId}`, err);
    }
  }

  return result.disbursement;
}
