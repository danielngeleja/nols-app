/**
 * Admin Disbursements — review, approve, batch, authorize, reconcile
 *
 * REQUESTED -> APPROVED -> BATCHED -> AUTHORIZED -> PROCESSING -> PAID/FAILED,
 * with a SECURITY_REVIEW off-ramp at batch formation and authorize time. See
 * services/payouts/batching.ts for the batch security architecture and
 * docs/AZAMPAY_DISBURSEMENT_DEV_GUIDE.md.
 *
 * There is no per-item "send to AzamPay". ledger.submitToAzamPay accepts only
 * AUTHORIZED, so the sole route to money leaving NoLSAF is a batch that a
 * second admin released. /:id/submit is a retry of an already-authorized item
 * whose submission never reached AzamPay; it cannot be used to skip batching.
 *
 * Separation of duties, enforced end to end:
 *   - approve requires a finance grant (OTP re-auth)
 *   - the batch authorizer may not have formed the batch or approved any
 *     member (services/payouts/batching.ts)
 *   - clearing a SECURITY_REVIEW hold may not be done by the admin who
 *     approved that payout
 * A finance grant proves the session is live; it does not make one admin
 * sufficient. Read endpoints and batch formation (grouping only, no money
 * movement) are plain ADMIN + rate-limited.
 */

import { Router, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import type { Prisma } from "@prisma/client";
import { type AuthedRequest, blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { requireAdminFinanceGrant } from "../middleware/financeGrant.js";
import { limitDisbursementAdminRead, limitDisbursementAdminWrite } from "../middleware/rateLimit.js";
import { highValue } from "../lib/privilegedPolicy.js";
import { auditOrThrow } from "../lib/audit.js";
import { accountNumberSearch } from "../services/payouts/accountSearch.js";
import { loadAutoLaneSettings } from "../services/payouts/autoLane.js";
import { ownerWithdrawalLimit } from "../services/payouts/ownerWithdrawalLimit.js";
import { payoutStops } from "../services/payouts/payoutStop.js";
import { loadPayoutSafeguards } from "../services/payouts/riskScoring.js";
import { disbursementSendingEnabled } from "../services/payouts/senderSwitch.js";
import { approveDisbursement, requestDisbursement, singlePayoutCeiling, submitToAzamPay, PayoutStateError } from "../services/payouts/ledger.js";
import { PayoutIneligibleError } from "../services/payouts/eligibility.js";
import { checkDisbursementStatus } from "../services/payouts/reconciliation.js";
import { recordRecovery, RecoveryError, waiveRecovery } from "../services/payouts/recovery.js";
import { ownerPayoutStage, payoutReleaseEnabled } from "../services/payouts/release.js";
import { resolveWithdrawalHandoff, WithdrawalError } from "../services/payouts/withdrawal.js";
import { resolveAmountWithdrawalHandoff } from "../services/payouts/partialWithdrawal.js";
import { adminBookingReference, resolveAdminBookingReference } from "../lib/adminBookingReference.js";
import { retentionFields } from "../lib/auditRetention.js";
import { coversEntries, voidEntries } from "../lib/eventEntries.js";
import { reverseAccommodationChargeback, REVENUE_TX_OPTIONS } from "../lib/revenueRecognition.js";
import { routeOfSource } from "../services/payouts/route.js";
import { provisionPayoutAccountFromProfile, NoPayoutProfileError } from "../services/payouts/provisioning.js";
import { READY_TO_BATCH_WHERE, readyToBatchSummary, syncReadyToBatchAlert } from "../services/payouts/readyToBatch.js";
import { AzamPayDisburseError } from "../services/azampay/disbursement/errors.js";
import {
  formBatch,
  authorizeBatch,
  autoLaneAuthorizedToday,
  batchTotalCeiling,
  closeAbandonedBatchIfEmpty,
  describeSelfRelease,
  BatchStateError,
  SeparationOfDutiesError,
} from "../services/payouts/batching.js";
import {
  countReportRows,
  loadReportRecipients,
  loadReportRows,
  loadReportSummary,
  parseReportDate,
  reportFileName,
  toReportCsv,
  DESTINATION_TYPES,
  REPORT_DATE_FIELDS,
  REPORT_GROUPS,
  type ReportFilters,
} from "../services/payouts/report.js";
import {
  consumeBatchReleaseChallenge,
  consumePasskeyRelease,
  issueBatchReleaseChallenge,
  issuePasskeyReleaseOptions,
  releaseMethodFor,
  twoPersonReleaseRequired,
  ReleaseChallengeError,
} from "../services/payouts/releaseChallenge.js";

/** HTTP status for a refused release challenge. */
function challengeStatus(err: ReleaseChallengeError, fallback: number): number {
  if (err.reason === "LOCKED") return 429;
  if (err.reason === "PASSKEY_REQUIRED" || err.reason === "NO_PASSKEY") return 409;
  return fallback;
}

/**
 * Payout destinations are shown truncated in list views. The queue is a
 * whole-population view of every partner's account number, and its free-text
 * search matches on that column, so returning them in full turned the list
 * into an enumeration oracle for any ADMIN. The full number is available one
 * payout at a time from POST /:id/account-number, which needs finance re-auth
 * and records who looked.
 */
function maskAccountNumber(accountNumber: string): string {
  const value = String(accountNumber ?? "");
  if (value.length <= 4) return "•".repeat(value.length);
  return `${"•".repeat(Math.min(value.length - 4, 8))}${value.slice(-4)}`;
}

/** Fields no screen needs: provider payloads and the integrity hashes. */
function forScreen<T extends Record<string, any>>(row: T) {
  const { rawRequest, rawResponse, approvalFingerprint, securityClearedFingerprint, activeSourceKey, batchFingerprint, ...rest } = row;
  return rest;
}

/**
 * Every money-touching admin action here leaves a trace. Approve, batch
 * formation and batch authorization already wrote AuditLog rows from the
 * service layer; submit-retry, check-status and security-review clear did
 * not, which meant the one action that re-admits a flagged payout into the
 * pipeline left no record of who did it. Best effort: auditing must not fail
 * the action it is recording.
 */
async function writeAdminAudit(
  req: AuthedRequest,
  action: string,
  disbursementId: number,
  afterJson?: Record<string, unknown>
): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: req.user?.id ?? null,
        actorRole: "ADMIN",
        action,
        entity: "DISBURSEMENT",
        entityId: disbursementId,
        afterJson: (afterJson ?? null) as any,
      },
    });
  } catch {
    // Never block the underlying action on an audit write.
  }
}

export const router = Router();
router.use(requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler, blockImpersonated as RequestHandler);
// A non-numeric :id is a missing record, not a server error. Page data requests
// such as "db_<ref>.rsc" used to reach these routes and fail idSchema with a 500.
router.param("id", (_req, res, next, value) => {
  if (!/^[1-9]\d{0,15}$/.test(String(value))) return void res.status(404).json({ error: "Not found" });
  next();
});

// ---------------------------------------------------------------------------
// Owner payout recoveries (owner policy 6.3.3; docs/OWNER_PAYOUT_WITHDRAWAL_PLAN.md
// Phase 4). Registered before the "/:id" routes so "/recoveries" is not read
// as a disbursement id.
// ---------------------------------------------------------------------------

/**
 * GET /admin/disbursements/owner-payouts?stage=ON_HOLD — the payout date lock
 * across all owners (docs/OWNER_PAYOUT_WITHDRAWAL_PLAN.md): what is unlocking,
 * ready, on hold and why, and which lane each withdrawal took. Read only.
 */
router.get(
  "/owner-payouts",
  limitDisbursementAdminRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    if (!payoutReleaseEnabled()) {
      res.json({ ok: true, enabled: false, payouts: [], counts: {} });
      return;
    }
    const wanted = String(req.query.stage || "").toUpperCase();
    // Read apart, so newer finished payouts can never push an old stuck one off the list.
    const readReleases = (where: Prisma.PayoutReleaseWhereInput, take: number) => prisma.payoutRelease.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take,
      include: {
        booking: { select: { checkIn: true, checkOut: true, guestName: true, property: { select: { title: true } } } },
        withdrawalJobs: { orderBy: { id: "desc" }, take: 1, select: {
          status: true, attempts: true, lastError: true, payoutAccountId: true, plannedDeduction: true,
        } },
      },
    });
    const over = ["RELEASED", "CANCELLED"], stopped = ["WITHDRAWING", "HELD"];
    const rows = (await Promise.all([
      readReleases({ status: { in: stopped } }, 500),
      readReleases({ status: { notIn: [...stopped, ...over] } }, 500),
      readReleases({ status: { in: over } }, 500),
    ])).flat();
    const claimIds = rows.map((r) => r.sourceId);
    const ownerIds = [...new Set(rows.map((r) => r.ownerId))];
    const [claims, owners, recovered, otpGuards, allocations] = await Promise.all([
      prisma.invoice.findMany({ where: { id: { in: claimIds } }, select: { id: true, netPayable: true, status: true, paidAt: true, invoiceNumber: true } }),
      prisma.user.findMany({
        where: { id: { in: ownerIds } },
        select: { id: true, name: true, fullName: true },
      }),
      prisma.ownerPayoutRecoveryApplication.groupBy({ by: ["invoiceId"], where: { invoiceId: { in: claimIds } }, _sum: { amount: true } }),
      prisma.payoutWithdrawalOtpGuard.findMany({ where: { ownerId: { in: ownerIds } }, select: { ownerId: true, lockedAt: true, failedAttempts: true } }),
      prisma.payoutWithdrawalAllocation.findMany({ where: { releaseId: { in: rows.map((row) => row.id) }, cancelledAt: null },
        select: { releaseId: true, grossAmount: true, recoveryDeduction: true, challengeId: true } }),
    ]);
    const claimById = new Map<number, (typeof claims)[number]>(claims.map((c) => [c.id, c]));
    const ownerName = new Map(owners.map((o) => [o.id, o.fullName || o.name || "Unnamed owner"]));
    const recoveredById = new Map(recovered.map((r) => [r.invoiceId, Number(r._sum.amount ?? 0)]));
    const otpByOwner = new Map<number, { lockedAt: Date | null }>(otpGuards.map((g) => [g.ownerId, g]));
    const transfers = await prisma.disbursement.findMany({
      where: { sourceType: "OWNER_WITHDRAWAL", sourceId: { in: [...new Set(allocations.map((row) => row.challengeId))] } },
      select: { sourceId: true, status: true },
    });
    const transferStatus = new Map(transfers.map((transfer) => [transfer.sourceId, transfer.status]));
    const allocationsByRelease = new Map<number, typeof allocations>();
    for (const allocation of allocations) allocationsByRelease.set(allocation.releaseId, [
      ...(allocationsByRelease.get(allocation.releaseId) ?? []), allocation,
    ]);

    const all = rows.map((r) => {
      const claim = claimById.get(r.sourceId);
      const parts = allocationsByRelease.get(r.id) ?? [];
      const remaining = Math.max(0, Math.round((Number(claim?.netPayable ?? 0) - parts.reduce((sum, part) => sum + Number(part.grossAmount), 0)) * 100) / 100);
      const inProgressAmount = parts.filter((part) => transferStatus.get(part.challengeId) !== "PAID")
        .reduce((sum, part) => sum + Number(part.grossAmount) - Number(part.recoveryDeduction), 0);
      const paidAmount = parts.filter((part) => transferStatus.get(part.challengeId) === "PAID")
        .reduce((sum, part) => sum + Number(part.grossAmount) - Number(part.recoveryDeduction), 0);
      const baseStage = ownerPayoutStage({ status: r.status, lane: r.lane, holdReason: r.holdReason, claimStatus: claim?.status ?? null, handoffStatus: r.withdrawalJobs[0]?.status ?? null });
      const stage = parts.length && r.status === "AVAILABLE"
        ? remaining > 0 ? "READY" : inProgressAmount > 0 ? "UNDER_REVIEW" : "PAID"
        : baseStage;
      return {
        id: r.id,
        status: r.status,
        stage,
        handoffStatus: r.withdrawalJobs[0]?.status ?? null,
        handoffAttempts: r.withdrawalJobs[0]?.attempts ?? null,
        handoffError: r.withdrawalJobs[0]?.lastError ?? null,
        handoffPayoutAccountId: r.withdrawalJobs[0]?.payoutAccountId ?? null,
        handoffPlannedDeduction: r.withdrawalJobs[0]?.plannedDeduction ?? null,
        ownerId: r.ownerId,
        withdrawalOtpLockedAt: otpByOwner.get(r.ownerId)?.lockedAt ?? null,
        ownerName: ownerName.get(r.ownerId) ?? null,
        propertyTitle: r.booking.property?.title ?? null,
        guestName: r.booking.guestName ?? null,
        checkIn: r.booking.checkIn,
        checkOut: r.booking.checkOut,
        bookingReference: adminBookingReference(r.bookingId),
        claimNumber: claim?.invoiceNumber ?? null,
        amount: parts.length ? (stage === "READY" ? remaining : stage === "PAID" ? paidAmount : inProgressAmount) : claim?.netPayable ?? null,
        partialPaidAmount: paidAmount,
        partialInProgressAmount: inProgressAmount,
        recoveryDeducted: recoveredById.get(r.sourceId) ?? 0,
        rule: r.rule,
        releaseAt: r.releaseAt,
        availableAt: r.availableAt,
        reason: r.status === "WITHDRAWING" && stage === "UNDER_REVIEW" ? "Withdrawal handoff needs finance reconciliation" : r.holdReason,
        lane: r.lane,
        releasedAt: r.releasedAt,
        paidAt: claim?.paidAt ?? null,
        updatedAt: r.updatedAt,
      };
    });
    const counts: Record<string, number> = {};
    for (const p of all) counts[p.stage] = (counts[p.stage] ?? 0) + 1;
    res.json({ ok: true, enabled: true, counts, payouts: wanted ? all.filter((p) => p.stage === wanted) : all });
  })
);

const unlockWithdrawalOtpSchema = z.object({
  verifiedVia: z.enum(["PHONE", "VIDEO", "IN_PERSON"]),
  verificationNote: z.string().trim().min(20).max(1000),
  supportCaseRef: z.string().trim().max(80).optional(),
}).strict();

/** Support clears only the withdrawal OTP lock after identity verification. */
router.post(
  "/owner-payouts/:ownerId/withdrawal-otp/unlock",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant as RequestHandler,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const ownerId = Number(req.params.ownerId);
    const parsed = unlockWithdrawalOtpSchema.safeParse(req.body);
    if (!Number.isSafeInteger(ownerId) || ownerId <= 0 || !parsed.success) {
      res.status(400).json({ error: "Owner ID and identity verification details are required." });
      return;
    }
    const owner = await prisma.user.findUnique({ where: { id: ownerId }, select: { id: true, role: true } });
    if (!owner || owner.role !== "OWNER") {
      res.status(404).json({ error: "Owner not found." });
      return;
    }
    const now = new Date();
    const unlocked = await prisma.$transaction(async (tx) => {
      const changed = await tx.payoutWithdrawalOtpGuard.updateMany({
        where: { ownerId, OR: [{ lockedAt: { not: null } }, { failedAttempts: { gte: 3 } }] },
        data: { failedAttempts: 0, lockedAt: null },
      });
      if (changed.count !== 1) return false;
      await tx.payoutWithdrawalChallenge.updateMany({
        where: { userId: ownerId, usedAt: null, expiresAt: { gt: now } },
        data: { expiresAt: now },
      });
      await tx.auditLog.create({ data: {
        actorId: req.user!.id, actorRole: "ADMIN", action: "OWNER_WITHDRAWAL_OTP_UNLOCKED", entity: "OWNER", entityId: ownerId,
        afterJson: { verifiedVia: parsed.data.verifiedVia, verificationNote: parsed.data.verificationNote, supportCaseRef: parsed.data.supportCaseRef ?? null },
        ...retentionFields("FINANCIAL"),
      } });
      return true;
    });
    if (!unlocked) {
      res.status(409).json({ error: "This owner's withdrawal OTP is not locked." });
      return;
    }
    res.json({ ok: true, ownerId, message: "Withdrawal OTP unlocked. The owner must request a new code." });
  })
);

const resolveWithdrawalHandoffSchema = z.object({
  action: z.enum(["RETRY", "RESET"]),
  note: z.string().trim().min(20).max(1000),
}).strict();

router.get(
  "/owner-payouts/amount-withdrawals/review",
  limitDisbursementAdminRead,
  asyncHandler(async (_req: AuthedRequest, res: Response) => {
    const rows = await prisma.payoutWithdrawalChallenge.findMany({
      where: { planVersion: 2, handoffStatus: "REVIEW_REQUIRED" },
      orderBy: { createdAt: "desc" }, take: 100,
      select: {
        id: true, userId: true, totalAmount: true, destinationMasked: true, handoffAttempts: true, createdAt: true,
        allocations: { where: { cancelledAt: null }, select: {
          releaseId: true, invoiceId: true, grossAmount: true, recoveryDeduction: true,
        } },
      },
    });
    const owners = await prisma.user.findMany({
      where: { id: { in: rows.map((row) => row.userId) } },
      select: { id: true, name: true, fullName: true },
    });
    const names = new Map(owners.map((row) => [row.id, row.fullName || row.name || "Unnamed owner"]));
    const invoiceIds = [...new Set(rows.flatMap((row) => row.allocations.map((part) => part.invoiceId)))];
    const [invoices, transfers, recovered] = await Promise.all([
      prisma.invoice.findMany({ where: { id: { in: invoiceIds } }, select: { id: true, invoiceNumber: true, bookingId: true } }),
      prisma.disbursement.findMany({ where: { sourceType: "OWNER_WITHDRAWAL", sourceId: { in: rows.map((row) => row.id) } },
        select: { id: true, sourceId: true, status: true, amount: true, externalReferenceId: true, pgReferenceId: true } }),
      prisma.ownerPayoutRecoveryApplication.groupBy({ by: ["invoiceId"], where: { invoiceId: { in: invoiceIds } }, _sum: { amount: true } }),
    ]);
    const invoiceById = new Map<number, (typeof invoices)[number]>(invoices.map((row) => [row.id, row]));
    const recoveredById = new Map(recovered.map((row) => [row.invoiceId, Number(row._sum.amount ?? 0)]));
    res.json({ ok: true, reviews: rows.map((row) => ({
      ...row, ownerName: names.get(row.userId) ?? null,
      allocations: row.allocations.map((part) => ({
        ...part, bookingId: invoiceById.get(part.invoiceId)?.bookingId ?? null,
        invoiceNumber: invoiceById.get(part.invoiceId)?.invoiceNumber ?? null,
        recoveredOnInvoice: recoveredById.get(part.invoiceId) ?? 0,
      })),
      transfers: transfers.filter((transfer) => transfer.sourceId === row.id),
    })) });
  })
);

router.post(
  "/owner-payouts/amount-withdrawals/:challengeId/handoff/resolve",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant as RequestHandler,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const challengeId = Number(req.params.challengeId);
    const parsed = resolveWithdrawalHandoffSchema.safeParse(req.body);
    if (!Number.isSafeInteger(challengeId) || challengeId <= 0 || !parsed.success) {
      res.status(400).json({ error: "A withdrawal, action and finance note of at least 20 characters are required." });
      return;
    }
    try {
      const action = await resolveAmountWithdrawalHandoff({ challengeId, adminId: req.user!.id, ...parsed.data });
      res.json({ ok: true, challengeId, action });
    } catch (error) {
      if (!(error instanceof WithdrawalError)) throw error;
      res.status(error.httpStatus).json({ error: error.message, code: error.code });
    }
  })
);

/** Finance retries a reviewed handoff or returns it for a new OTP only when no money step exists. */
router.post(
  "/owner-payouts/:releaseId/withdrawal-handoff/resolve",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant as RequestHandler,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const releaseId = Number(req.params.releaseId);
    const parsed = resolveWithdrawalHandoffSchema.safeParse(req.body);
    if (!Number.isSafeInteger(releaseId) || releaseId <= 0 || !parsed.success) {
      res.status(400).json({ error: "A payout release, action and finance note of at least 20 characters are required." });
      return;
    }
    try {
      const action = await resolveWithdrawalHandoff({ releaseId, adminId: req.user!.id, ...parsed.data });
      res.json({ ok: true, releaseId, action });
    } catch (error) {
      if (!(error instanceof WithdrawalError)) throw error;
      res.status(error.httpStatus).json({ error: error.message, code: error.code });
    }
  })
);

/** GET /admin/disbursements/recoveries?status=OPEN — owner debts from refunds and chargebacks. */
router.get(
  "/recoveries",
  limitDisbursementAdminRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const status = String(req.query.status || "").toUpperCase();
    const rows = await prisma.ownerPayoutRecovery.findMany({
      where: ["OPEN", "RECOVERED", "WAIVED"].includes(status) ? { status } : {},
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { applications: { select: { invoiceId: true, amount: true, createdAt: true } } },
    });
    // Totals cover every debt, whichever ones are listed.
    const [byStatus, overdue] = await Promise.all([
      prisma.ownerPayoutRecovery.groupBy({ by: ["status"], _count: { _all: true }, _sum: { amount: true, recoveredAmount: true } }),
      prisma.ownerPayoutRecovery.count({ where: { status: "OPEN", dueAt: { lt: new Date() } } }),
    ]);
    const open = byStatus.find((row) => row.status === "OPEN");
    const owners = await prisma.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.ownerId))] } },
      select: { id: true, name: true, fullName: true },
    });
    const ownerName = new Map(owners.map((o) => [o.id, o.fullName || o.name || "Unnamed owner"]));
    res.json({
      ok: true,
      totals: {
        counts: Object.fromEntries(byStatus.map((row) => [row.status, row._count._all])),
        owed: Number(open?._sum.amount ?? 0),
        recovered: Number(open?._sum.recoveredAmount ?? 0),
        overdue,
      },
      recoveries: rows.map((r) => ({
        id: r.id,
        ownerId: r.ownerId,
        ownerName: ownerName.get(r.ownerId) ?? null,
        bookingReference: adminBookingReference(r.bookingId),
        kind: r.kind,
        reference: r.reference,
        guestAmount: r.guestAmount,
        amount: r.amount,
        recoveredAmount: r.recoveredAmount,
        outstanding: Number(r.amount) - Number(r.recoveredAmount),
        status: r.status,
        dueAt: r.dueAt,
        repayRequestedAt: r.repayRequestedAt,
        closedAt: r.closedAt,
        note: r.note,
        createdAt: r.createdAt,
        applications: r.applications,
      })),
    });
  })
);

const chargebackSchema = z
  .object({
    bookingReference: z.string().trim().min(3).max(80),
    amount: z.coerce.number().positive().max(1_000_000_000),
    providerReference: z.string().trim().min(3).max(100),
    note: z.string().trim().max(400).optional(),
  })
  .strict();

/**
 * POST /admin/disbursements/recoveries/chargeback — record a card chargeback
 * from the provider's notice. Creates the owner's share as a recovery when
 * the owner was already paid; refuses otherwise (the payout hold applies).
 */
router.post(
  "/recoveries/chargeback",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant as RequestHandler,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const body = chargebackSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ ok: false, error: "Booking reference, amount and provider reference are required." });
      return;
    }
    const bookingId = await resolveAdminBookingReference(body.data.bookingReference);
    if (!bookingId) {
      res.status(404).json({ ok: false, error: "Booking not found." });
      return;
    }
    try {
      const recovery = await recordRecovery({
        kind: "CHARGEBACK",
        reference: `cb:${body.data.providerReference}`,
        bookingId,
        guestAmount: body.data.amount,
        createdById: req.user!.id,
        note: body.data.note ?? `Chargeback ${body.data.providerReference}`,
      });
      // Idempotent on the recovery id, so a retried request cannot reverse twice.
      await prisma.$transaction(async (tx: any) => {
        await reverseAccommodationChargeback(tx, recovery);
        if (await coversEntries(bookingId, body.data.amount, tx)) await voidEntries(tx, bookingId);
      }, REVENUE_TX_OPTIONS);
      res.status(201).json({ ok: true, recovery });
    } catch (err) {
      if (err instanceof RecoveryError) {
        // The owner has nothing to give back yet, but tickets the bank took back must not get anyone in.
        if (err.code === "NOT_PAID" && (await coversEntries(bookingId, body.data.amount))) await prisma.$transaction((tx: any) => voidEntries(tx, bookingId), REVENUE_TX_OPTIONS);
        res.status(409).json({ ok: false, code: err.code, error: err.message });
        return;
      }
      throw err;
    }
  })
);

/** POST /admin/disbursements/recoveries/:id/waive { note } — close a debt without collecting it. */
router.post(
  "/recoveries/:id/waive",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant as RequestHandler,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    const note = String(req.body?.note ?? "").trim();
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ ok: false, error: "Invalid recovery." });
      return;
    }
    if (note.length < 5 || note.length > 500) {
      res.status(400).json({ ok: false, error: "Explain the waiver in 5 to 500 characters." });
      return;
    }
    try {
      await waiveRecovery(id, req.user!.id, note);
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof RecoveryError) {
        res.status(err.code === "NOT_FOUND" ? 404 : 409).json({ ok: false, code: err.code, error: err.message });
        return;
      }
      throw err;
    }
  })
);

const idSchema = z.object({ id: z.coerce.number().int().positive() });

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  status: z.string().trim().max(20).optional(),
  sourceType: z.enum(["OWNER_INVOICE", "OWNER_WITHDRAWAL", "TOUR_BOOKING", "TOUR_ADVANCE", "DRIVER_TRIP", "SALES_PAYOUT", "TENANCY", "EVENT_HIRE"]).optional(),
  q: z.string().trim().max(120).optional(),
  // AUTO: approved by the system under the automatic caps. ADMIN: everything a
  // person approves, including rows created before lanes existed (null).
  lane: z.enum(["AUTO", "ADMIN"]).optional(),
});

/** Matches the frontend STALE_MINUTES and the reconciliation worker's threshold. */
const STALE_THRESHOLD_MINUTES = 30;

/** Every state a Disbursement.status can hold, per the schema. Used to validate report status filters. */
const DISBURSEMENT_STATUSES: readonly string[] = [
  "REQUESTED",
  "APPROVED",
  "BATCHED",
  "AUTHORIZED",
  "SUBMITTED",
  "PROCESSING",
  "PAID",
  "FAILED",
  "SECURITY_REVIEW",
  "RECOVERY_PENDING",
  "RECOVERED",
];

const createSchema = z
  .object({
    sourceType: z.enum(["OWNER_INVOICE", "OWNER_WITHDRAWAL", "TOUR_BOOKING", "TOUR_ADVANCE", "DRIVER_TRIP", "SALES_PAYOUT", "TENANCY", "EVENT_HIRE"]),
    sourceId: z.coerce.number().int().positive(),
    payoutAccountId: z.coerce.number().int().positive(),
    remarks: z.string().trim().max(300).optional(),
  })
  .strict();

const provisionSchema = z
  .object({
    sourceType: z.enum(["OWNER_INVOICE", "OWNER_WITHDRAWAL", "TOUR_BOOKING", "TOUR_ADVANCE", "DRIVER_TRIP", "SALES_PAYOUT", "TENANCY", "EVENT_HIRE"]),
    sourceId: z.coerce.number().int().positive(),
  })
  .strict();

function handlePayoutServiceError(err: unknown, res: Response) {
  // 403, not 409: this is an authorization refusal about who the actor is,
  // not a state conflict the actor can resolve by retrying.
  if (err instanceof SeparationOfDutiesError) {
    return res.status(403).json({ error: err.message, separationOfDuties: true });
  }
  if (err instanceof PayoutIneligibleError) {
    return res.status(409).json({ error: `This payout is held: ${err.reason}.` });
  }
  if (err instanceof PayoutStateError || err instanceof NoPayoutProfileError || err instanceof BatchStateError) {
    return res.status(409).json({ error: err.message });
  }
  if (err instanceof AzamPayDisburseError) {
    return res.status(502).json({
      error: err.providerMessage ?? err.message,
      retryClass: err.retryClass,
      httpStatus: err.httpStatus,
    });
  }
  throw err;
}

/**
 * POST /admin/disbursements/payout-accounts/provision — reads the payee's
 * existing User.payout profile details and creates + verifies a
 * PayoutAccount from them, so the request form below has an ID to submit.
 * Does not move money — a normal admin write action, not finance-grant
 * gated.
 */
router.post(
  "/payout-accounts/provision",
  limitDisbursementAdminWrite,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const body = provisionSchema.parse(req.body);
    try {
      const result = await provisionPayoutAccountFromProfile(body.sourceType, body.sourceId);
      res.status(result.reused ? 200 : 201).json({
        ok: true,
        ...result,
        account: { ...result.account, accountNumber: maskAccountNumber(result.account.accountNumber) },
      });
    } catch (err) {
      handlePayoutServiceError(err, res);
    }
  })
);

/** GET /admin/disbursements — list, filterable by status and source flow, free-text searchable. */
router.get(
  "/",
  limitDisbursementAdminRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const query = listSchema.parse(req.query);

    // Free-text search across the columns the operator can actually see on a
    // row: our own reference, AzamPay's reference, and the payout account.
    // MySQL doesn't support `mode: "insensitive"`; its default collations are
    // case-insensitive, so plain `contains` already matches either case.
    const byAccount = query.q ? accountNumberSearch(query.q) : null;
    const search = query.q
      ? {
          OR: [
            { externalReferenceId: { contains: query.q } },
            { pgReferenceId: { contains: query.q } },
            { payoutAccount: { is: { accountName: { contains: query.q } } } },
            ...(byAccount ? [{ payoutAccount: { is: byAccount } }] : []),
          ],
        }
      : {};

    const laneFilter = query.lane === "AUTO"
      ? { releaseLane: "AUTO" }
      : query.lane === "ADMIN"
        ? { OR: [{ releaseLane: null }, { releaseLane: { not: "AUTO" } }] }
        : null;
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.sourceType ? { sourceType: query.sourceType } : {}),
      // Search and lane both use OR, so they are combined under AND.
      AND: [search, ...(laneFilter ? [laneFilter] : [])],
    };

    // Operations tiles are a queue-health overview, so they span every page and
    // ignore the status/search filters — they only follow the sourceType scope.
    const scope = query.sourceType ? { sourceType: query.sourceType } : {};
    const staleCutoff = new Date(Date.now() - STALE_THRESHOLD_MINUTES * 60 * 1000);

    // Start of today in Tanzania time (UTC+3, no DST), for "paid today".
    const eatNow = new Date(Date.now() + 3 * 60 * 60 * 1000);
    const startOfTodayEat = new Date(Date.UTC(eatNow.getUTCFullYear(), eatNow.getUTCMonth(), eatNow.getUTCDate()) - 3 * 60 * 60 * 1000);

    const [total, disbursements, stuck, failed, autoWaiting, adminToApprove, byStatus, paidToday, batchesAwaitingRelease] = await Promise.all([
      prisma.disbursement.count({ where }),
      prisma.disbursement.findMany({
        where,
        include: { payoutAccount: { select: { id: true, provider: true, accountNumber: true, accountName: true, userId: true } } },
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.disbursement.count({
        where: { ...scope, status: { in: ["SUBMITTED", "PROCESSING"] }, submittedAt: { lt: staleCutoff } },
      }),
      prisma.disbursement.count({ where: { ...scope, status: "FAILED" } }),
      // Lane health: automatic payouts waiting for the release worker's batch,
      // and payouts waiting for a person to approve them.
      prisma.disbursement.count({ where: { ...scope, status: "APPROVED", batchId: null, releaseLane: "AUTO" } }),
      prisma.disbursement.count({ where: { ...scope, status: "REQUESTED" } }),
      // How many payouts, and how much money, sit at each pipeline stage.
      prisma.disbursement.groupBy({ by: ["status"], where: scope, _count: { _all: true }, _sum: { amount: true } }),
      prisma.disbursement.aggregate({
        where: { ...scope, status: "PAID", paidAt: { gte: startOfTodayEat } },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      // Manual batches formed and waiting for a person to release them.
      prisma.disbursementBatch.count({ where: { status: "DRAFT", mode: { not: "AUTO" } } }),
    ]);

    // Why a payout on its way is not moving, so nobody has to guess.
    const stops = await payoutStops(
      disbursements
        .filter((d) => ["APPROVED", "BATCHED", "AUTHORIZED"].includes(d.status))
        .map((d) => ({ ...d, payeeUserId: d.payoutAccount.userId }))
    );
    const masked = disbursements.map((d) => ({
      ...forScreen(d),
      stoppedBecause: stops.get(d.id) ?? null,
      payoutAccount: { ...d.payoutAccount, accountNumber: maskAccountNumber(d.payoutAccount.accountNumber) },
    }));

    const pipeline: Record<string, { count: number; amount: number }> = {};
    for (const row of byStatus) {
      pipeline[row.status] = { count: row._count._all, amount: Number(row._sum.amount ?? 0) };
    }

    res.json({
      ok: true,
      total,
      page: query.page,
      pageSize: query.pageSize,
      disbursements: masked,
      stats: {
        stuck,
        failed,
        autoWaiting,
        adminToApprove,
        pipeline,
        paidToday: { count: paidToday._count._all, amount: Number(paidToday._sum.amount ?? 0) },
        batchesAwaitingRelease,
      },
    });
  })
);

/** GET /admin/disbursements/controls — the limits and switches money passes on its way out. Read only. */
router.get(
  "/controls",
  limitDisbursementAdminRead,
  asyncHandler(async (_req: AuthedRequest, res: Response) => {
    const [auto, usedToday, safeguards, ownerDailyTzs] = await Promise.all([
      loadAutoLaneSettings(),
      autoLaneAuthorizedToday(),
      loadPayoutSafeguards(),
      ownerWithdrawalLimit(prisma),
    ]);
    res.json({
      ok: true,
      sending: disbursementSendingEnabled(),
      automatic: { on: auto.enabled && auto.dailyCapTzs !== null, dailyCapTzs: auto.dailyCapTzs, usedTodayTzs: usedToday },
      limits: {
        onePayoutTzs: singlePayoutCeiling(),
        oneBatchTzs: batchTotalCeiling(),
        ownerDailyTzs,
        payeeDailyTzs: safeguards.dailyCapPerPayeeTzs,
        reviewFromTzs: safeguards.reviewThresholdTzs,
      },
      twoPeople: twoPersonReleaseRequired(),
    });
  })
);

/** POST /admin/disbursements — create a REQUESTED disbursement for any eligible source. */
router.post(
  "/",
  limitDisbursementAdminWrite,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const body = createSchema.parse(req.body);
    const route = await routeOfSource(body.sourceType, body.sourceId);
    if (route && route.account.id !== body.payoutAccountId) {
      return void res.status(409).json({ error: `This place is paid into the owner's ${route.sponsor} account until ${route.until} (${route.event}). Use that account.` });
    }
    try {
      const disbursement = await requestDisbursement({ ...body, requestedById: req.user!.id });
      res.status(201).json({ ok: true, disbursement: forScreen(disbursement) });
    } catch (err) {
      handlePayoutServiceError(err, res);
    }
  })
);

/** POST /admin/disbursements/:id/approve — REQUESTED -> APPROVED. Requires finance re-auth. */
router.post(
  "/:id/approve",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { id } = idSchema.parse(req.params);
    try {
      const disbursement = await approveDisbursement(id, req.user!.id);
      res.json({ ok: true, disbursement: forScreen(disbursement) });
    } catch (err) {
      handlePayoutServiceError(err, res);
    }
  })
);

/**
 * POST /admin/disbursements/:id/submit — retry ONE authorized payout whose
 * submission never reached AzamPay. Requires finance re-auth.
 *
 * This used to accept APPROVED, which made the entire batch architecture
 * optional: approve then submit, performed by one admin, skipped bulk
 * re-verification, risk scoring, the batch fingerprint and the second
 * authorizer. It is now strictly a retry:
 *   - the item must be AUTHORIZED (so a batch someone else released), and
 *   - it must have no pgReferenceId (so AzamPay never accepted it).
 * An item that already has a pgReferenceId is in flight and must be resolved
 * with check-status, never re-sent.
 *
 * The batch worker retries these on its own; this endpoint exists for an
 * operator who does not want to wait for the next pass.
 */
router.post(
  "/:id/submit",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { id } = idSchema.parse(req.params);

    const current = await prisma.disbursement.findUnique({
      where: { id },
      select: { id: true, status: true, pgReferenceId: true },
    });
    if (!current) return res.status(404).json({ error: "Not found" });
    if (current.status !== "AUTHORIZED") {
      return res.status(409).json({
        error:
          `Disbursement ${id} is ${current.status}. Only an AUTHORIZED payout can be submitted, and only through a batch ` +
          `a second admin released. Form and authorize a batch instead.`,
      });
    }
    if (current.pgReferenceId) {
      return res.status(409).json({
        error: `Disbursement ${id} was already accepted by AzamPay (${current.pgReferenceId}). Use check-status to resolve it; re-sending would pay it twice.`,
      });
    }

    try {
      const disbursement = await submitToAzamPay(id);
      await writeAdminAudit(req, "DISBURSEMENT_SUBMIT_RETRIED", id, { previousStatus: current.status });
      res.json({ ok: true, disbursement: forScreen(disbursement) });
    } catch (err) {
      handlePayoutServiceError(err, res);
    }
  })
);

/** POST /admin/disbursements/:id/check-status — manual reconciliation trigger. Requires finance re-auth (can apply PAID/FAILED). */
router.post(
  "/:id/check-status",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { id } = idSchema.parse(req.params);
    try {
      const disbursement = await checkDisbursementStatus(id);
      await writeAdminAudit(req, "DISBURSEMENT_STATUS_CHECKED", id, { resultStatus: disbursement.status });
      res.json({ ok: true, disbursement: forScreen(disbursement) });
    } catch (err) {
      handlePayoutServiceError(err, res);
    }
  })
);

/**
 * POST /admin/disbursements/batches — forms a new batch from every APPROVED,
 * unbatched disbursement: bulk re-verifies each payout account, re-checks
 * the approval fingerprint, and risk-scores it. Items that fail any check
 * are excluded and routed to SECURITY_REVIEW rather than blocking the rest.
 * No money moves here — this only groups and locks — so it is a normal
 * admin write, not finance-grant gated. See batching.ts.
 */
router.post(
  "/batches",
  limitDisbursementAdminWrite,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    try {
      const result = await formBatch(req.user!.id);
      // Batched payouts no longer wait; resolve or refresh the admin alert.
      await syncReadyToBatchAlert(req.user!.id);
      res.status(result.batches.length ? 201 : 200).json({ ok: true, ...result });
    } catch (err) {
      handlePayoutServiceError(err, res);
    }
  })
);

const batchListSchema = z
  .object({ status: z.enum(["DRAFT", "AUTHORIZED", "PROCESSING", "COMPLETED", "SECURITY_REVIEW", "ABANDONED"]).optional() })
  .partial();

/**
 * GET /admin/disbursements/batches — list, newest first, capped at 100.
 *
 * ABANDONED batches are excluded by default. They are empty shells kept only
 * for the audit trail (a batch frozen at authorize time whose every member was
 * later cleared and re-queued), and letting them sit in the default list means
 * dead rows competing with live work for the 100 slots. They stay reachable
 * with ?status=ABANDONED, and the count is always returned so the UI can say
 * how many are hidden rather than silently dropping them.
 */
router.get(
  "/batches",
  limitDisbursementAdminRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { status } = batchListSchema.parse(req.query);

    const [batches, abandonedCount] = await Promise.all([
      prisma.disbursementBatch.findMany({
        where: status ? { status } : { status: { not: "ABANDONED" } },
        orderBy: { createdAt: "desc" },
        take: 100,
        include: {
          formedBy: { select: { id: true, name: true, email: true } },
          authorizedBy: { select: { id: true, name: true, email: true } },
          _count: { select: { items: true } },
        },
      }),
      prisma.disbursementBatch.count({ where: { status: "ABANDONED" } }),
    ]);

    // What the next "Form batch" would pick up, so the page can say it plainly.
    const [ready, readyPreview, autoWaiting] = await Promise.all([
      readyToBatchSummary(),
      prisma.disbursement.findMany({
        where: READY_TO_BATCH_WHERE,
        orderBy: { approvedAt: "asc" },
        take: 8,
        select: {
          id: true, externalReferenceId: true, amount: true, currency: true, sourceType: true, approvedAt: true, riskLevel: true,
          payoutAccount: { select: { accountName: true, provider: true, accountNumber: true } },
        },
      }),
      prisma.disbursement.count({ where: { status: "APPROVED", batchId: null, releaseLane: "AUTO" } }),
    ]);

    res.json({
      ok: true,
      batches: batches.map(forScreen),
      abandonedCount,
      status: status ?? null,
      readyToBatch: {
        ...ready,
        autoWaiting,
        preview: readyPreview.map((d) => ({
          ...d,
          amount: Number(d.amount),
          payoutAccount: d.payoutAccount
            ? { ...d.payoutAccount, accountNumber: maskAccountNumber(d.payoutAccount.accountNumber) }
            : null,
        })),
      },
    });
  })
);

/** GET /admin/disbursements/batches/:id — detail with every member disbursement. */
router.get(
  "/batches/:id",
  limitDisbursementAdminRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { id } = idSchema.parse(req.params);
    const batch = await prisma.disbursementBatch.findUnique({
      where: { id },
      include: {
        formedBy: { select: { id: true, name: true, email: true } },
        authorizedBy: { select: { id: true, name: true, email: true } },
        items: {
          // Only what the page shows; the account row holds more than a releaser needs.
          include: { payoutAccount: { select: { id: true, userId: true, provider: true, type: true, accountNumber: true, accountName: true } } },
          orderBy: { id: "asc" },
        },
      },
    });
    if (!batch) return res.status(404).json({ error: "Not found" });

    // Tell the UI up front how this caller may release the batch, so it can
    // present the release-code step instead of discovering the requirement
    // through a 403 after the admin clicks Authorize.
    const self = describeSelfRelease(batch, req.user!.id);
    const { method } = await releaseMethodFor(req.user!.id);
    const dual = highValue(batch);
    const independent = dual || twoPersonReleaseRequired();
    const release = {
      /** PASSKEY when this admin has one; CODE (emailed) only when they do not. */
      method,
      isSelfRelease: self.isSelfRelease,
      formedByActor: self.formedByActor,
      approvedByActorCount: self.approvedByActor.length,
      twoPersonRequired: independent,
      challengeRequired: self.isSelfRelease ? !independent : dual,
      blocked: self.isSelfRelease && independent,
    };

    const stops = await payoutStops(
      batch.items
        .filter((item) => ["BATCHED", "AUTHORIZED"].includes(item.status))
        .map((item) => ({ ...item, payeeUserId: item.payoutAccount.userId }))
    );

    // Same reasoning as the queue list: this is many partners' destinations in
    // one response. Last four digits is enough for the authorizer to sanity
    // check a row against what the partner told them.
    res.json({
      ok: true,
      release,
      batch: {
        ...forScreen(batch),
        items: batch.items.map((item) => ({
          ...forScreen(item),
          stoppedBecause: stops.get(item.id) ?? null,
          payoutAccount: { ...item.payoutAccount, accountNumber: maskAccountNumber(item.payoutAccount.accountNumber) },
        })),
      },
    });
  })
);

/**
 * POST /admin/disbursements/batches/:id/authorize — the deliberate release
 * step. Requires finance re-auth. Recomputes the batch fingerprint against
 * the live payout accounts before authorizing; a mismatch freezes the batch
 * to SECURITY_REVIEW instead. Refused when the caller formed the batch or
 * approved any member (see batching.authorizeBatch).
 *
 * Authorization is the decision only. Submission is performed by
 * workers/processAuthorizedBatches.ts, which picks the batch up within a
 * minute. It used to run inline here, which meant a gateway timeout partway
 * through a batch stranded the remainder with no way back in.
 */
const authorizeSchema = z
  .object({
    releaseCode: z.string().trim().regex(/^\d{6}$/).optional(),
    /** A WebAuthn assertion over the batch-bound challenge from /release-passkey/options. */
    passkey: z
      .object({
        id: z.string().max(1024),
        rawId: z.string().max(1024),
        type: z.literal("public-key"),
        response: z.object({
          authenticatorData: z.string().max(4096),
          clientDataJSON: z.string().max(4096),
          signature: z.string().max(4096),
          userHandle: z.string().max(1024).nullable().optional(),
        }),
        clientExtensionResults: z.record(z.string(), z.unknown()).optional(),
        authenticatorAttachment: z.string().max(40).nullable().optional(),
      })
      .optional(),
  })
  .strict();

/** Loads a DRAFT batch and works out whether this caller would be releasing their own work. */
async function loadDraftBatchForRelease(batchId: number, actorId: number) {
  const batch = await prisma.disbursementBatch.findUnique({
    where: { id: batchId },
    include: { items: { select: { id: true, approvedById: true } } },
  });
  if (!batch) return { batch: null as null, self: null as null };
  return { batch, self: describeSelfRelease(batch, actorId) };
}

/**
 * POST /admin/disbursements/batches/:id/release-challenge — sends a
 * single-use release code, bound to this batch, to the admin's registered
 * email or phone.
 *
 * Only needed for a self-release (the caller formed the batch or approved a
 * member). A different admin releasing someone else's batch is already the
 * stronger two-person path and needs no code.
 */
router.post(
  "/batches/:id/release-challenge",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { id } = idSchema.parse(req.params);
    const { batch, self } = await loadDraftBatchForRelease(id, req.user!.id);
    if (!batch) return res.status(404).json({ error: "Not found" });
    if (batch.status !== "DRAFT") {
      return res.status(409).json({ error: `Batch ${id} is ${batch.status}, expected DRAFT` });
    }
    if (!self!.isSelfRelease && !highValue(batch)) {
      return res.status(409).json({
        error: "This batch was formed and approved by other admins, so you can authorize it directly without a release code.",
        challengeRequired: false,
      });
    }
    if (self!.isSelfRelease && (twoPersonReleaseRequired() || highValue(batch))) {
      return res.status(403).json({
        error: "Two-person release is required in this environment. A different admin must authorize this batch.",
        separationOfDuties: true,
      });
    }

    try {
      const issued = await issueBatchReleaseChallenge(
        req.user!.id,
        {
          id: batch.id,
          batchReference: batch.batchReference,
          itemCount: batch.itemCount,
          totalAmount: batch.totalAmount.toString(),
          currency: batch.currency,
        },
        batch.batchFingerprint
      );
      await writeAdminAudit(req, "DISBURSEMENT_BATCH_RELEASE_CHALLENGE_SENT", id, {
        sentVia: issued.sentVia,
        totalAmount: batch.totalAmount.toString(),
        currency: batch.currency,
        itemCount: batch.itemCount,
      });
      res.json({ ok: true, ...issued });
    } catch (err) {
      if (err instanceof ReleaseChallengeError) {
        return res.status(challengeStatus(err, 409)).json({ error: err.message, reason: err.reason });
      }
      throw err;
    }
  })
);

/**
 * POST /admin/disbursements/batches/:id/release-passkey/options — WebAuthn
 * request options whose challenge is committed to this batch's id,
 * fingerprint and total. The admin's passkey signs it in the browser and the
 * assertion goes to /authorize as `passkey`.
 */
router.post(
  "/batches/:id/release-passkey/options",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { id } = idSchema.parse(req.params);
    const { batch, self } = await loadDraftBatchForRelease(id, req.user!.id);
    if (!batch) return res.status(404).json({ error: "Not found" });
    if (batch.status !== "DRAFT") {
      return res.status(409).json({ error: `Batch ${id} is ${batch.status}, expected DRAFT` });
    }
    if (!self!.isSelfRelease && !highValue(batch)) {
      return res.status(409).json({ error: "Another admin formed this batch, so you can release it directly.", challengeRequired: false });
    }
    if (self!.isSelfRelease && (twoPersonReleaseRequired() || highValue(batch))) {
      return res.status(403).json({ error: "Two-person release is required. A different admin must release this batch.", separationOfDuties: true });
    }
    try {
      const issued = await issuePasskeyReleaseOptions(
        req.user!.id,
        { id: batch.id, batchReference: batch.batchReference, itemCount: batch.itemCount, totalAmount: batch.totalAmount.toString(), currency: batch.currency },
        batch.batchFingerprint
      );
      res.json({ ok: true, ...issued });
    } catch (err) {
      if (err instanceof ReleaseChallengeError) {
        return res.status(challengeStatus(err, 409)).json({ error: err.message, reason: err.reason });
      }
      throw err;
    }
  })
);

/**
 * POST /admin/disbursements/batches/:id/authorize — the deliberate release
 * step. Requires finance re-auth. Recomputes the batch fingerprint against
 * the live payout accounts before authorizing; a mismatch freezes the batch
 * to SECURITY_REVIEW instead.
 *
 * Release authority: a different admin needs nothing beyond the finance
 * grant. An admin releasing their own batch must additionally supply the
 * six-digit `releaseCode` sent by /release-challenge, which is single-use and
 * bound to this batch's id and fingerprint. See services/payouts/batching.ts
 * and services/payouts/releaseChallenge.ts for why the ambient finance grant
 * is not considered sufficient on its own for a self-release.
 *
 * Authorization is the decision only. Submission is performed by
 * workers/processAuthorizedBatches.ts, which picks the batch up within a
 * minute. It used to run inline here, which meant a gateway timeout partway
 * through a batch stranded the remainder with no way back in.
 */
router.post(
  "/batches/:id/authorize",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { id } = idSchema.parse(req.params);
    const body = authorizeSchema.parse(req.body ?? {});
    const { batch, self } = await loadDraftBatchForRelease(id, req.user!.id);
    if (!batch) return res.status(404).json({ error: "Not found" });

    let releaseChallengePassed = false;
    let releasedWith: "PASSKEY" | "CODE" | null = null;

    // Spend the challenge before authorizing. It proves possession of the
    // second factor at this moment; it must be burned whether or not the
    // authorization that follows succeeds, so it cannot be reused after a
    // fingerprint mismatch or a state conflict. An admin with a passkey must
    // use it; the emailed code is only for an admin without one.
    const dual = highValue(batch);
    if (batch.status === "DRAFT" && (self!.isSelfRelease ? !dual && !twoPersonReleaseRequired() : dual)) {
      const { method } = await releaseMethodFor(req.user!.id);
      const target = { id: batch.id, batchReference: batch.batchReference };
      try {
        if (method === "PASSKEY") {
          if (!body.passkey) {
            return res.status(403).json({
              error: "Releasing this batch requires confirming with your passkey.",
              separationOfDuties: true,
              challengeRequired: true,
              method,
            });
          }
          await consumePasskeyRelease(req.user!.id, target, batch.batchFingerprint, body.passkey);
        } else {
          if (!body.releaseCode) {
            return res.status(403).json({
              error:
                "Releasing this batch requires a release code sent to your registered email or phone. " +
                "Request one for this batch, then authorize again with the code.",
              separationOfDuties: true,
              challengeRequired: true,
              method,
            });
          }
          await consumeBatchReleaseChallenge(req.user!.id, target, batch.batchFingerprint, body.releaseCode);
        }
        releaseChallengePassed = true;
        releasedWith = method;
      } catch (err) {
        if (err instanceof ReleaseChallengeError) {
          await writeAdminAudit(req, "DISBURSEMENT_BATCH_RELEASE_CHALLENGE_FAILED", id, { reason: err.reason, method });
          return res.status(challengeStatus(err, 403)).json({
            error: err.message,
            reason: err.reason,
            challengeRequired: true,
            method,
          });
        }
        throw err;
      }
    }

    try {
      const authorized = await authorizeBatch(id, req.user!.id, {
        releaseChallengePassed,
        ...(releasedWith ? { proof: { fingerprint: batch.batchFingerprint, method: releasedWith } } : {}),
      });
      res.json({
        ok: true,
        batch: authorized && forScreen(authorized),
        queued: true,
        releaseAuthority: self!.isSelfRelease
          ? releasedWith === "PASSKEY" ? "SELF_RELEASE_WITH_PASSKEY" : "SELF_RELEASE_WITH_CHALLENGE"
          : "TWO_PERSON",
        message: "Batch authorized. Submission to AzamPay runs in the background and starts within a minute.",
      });
    } catch (err) {
      handlePayoutServiceError(err, res);
    }
  })
);

/** GET /admin/disbursements/security-review — every disbursement currently flagged, most recent first. */
/**
 * Reporting — GET /report (preview + totals), /report/recipients (picker),
 * /report.csv (export). Registered above the /:id catch-all GET.
 *
 * The preview and the export run the same filters through the same
 * buildReportWhere, so the file an admin downloads is exactly the set they
 * were shown. Destinations are masked everywhere except the CSV, and only
 * when the caller asks for them unmasked with a live finance grant.
 */
const reportDay = z.string().trim().max(30).refine((value) => /^\d{4}-\d{2}-\d{2}(T.+)?$/.test(value) && !Number.isNaN(Date.parse(value)), "Choose a real date");
const reportFilterSchema = z.object({
  from: reportDay.optional(),
  to: reportDay.optional(),
  dateField: z.enum(REPORT_DATE_FIELDS).default("createdAt"),
  /** Comma-separated so one param covers "all owners" and "owners plus drivers" alike. */
  groups: z.string().trim().max(120).optional(),
  statuses: z.string().trim().max(200).optional(),
  recipientUserId: z.coerce.number().int().positive().optional(),
  payoutAccountId: z.coerce.number().int().positive().optional(),
  currency: z.string().trim().length(3).optional(),
  /** Institution, mobile money or bank alike: this is PayoutAccount.provider as copied onto the disbursement. */
  bankName: z.string().trim().max(160).optional(),
  destinationType: z.enum(DESTINATION_TYPES).optional(),
  batchReference: z.string().trim().max(40).optional(),
  q: z.string().trim().max(120).optional(),
});

const reportPreviewSchema = reportFilterSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

const reportCsvSchema = reportFilterSchema.extend({
  label: z.string().trim().max(120).optional(),
  /** Full destination numbers. Off by default; the route gates it on a finance grant. */
  unmasked: z
    .union([z.literal("1"), z.literal("true"), z.literal("0"), z.literal("false")])
    .optional()
    .transform((value) => value === "1" || value === "true"),
});

/** A CSV is a whole-population read. Beyond this, narrow the range rather than being handed a truncated file that looks complete. */
const MAX_REPORT_EXPORT_ROWS = 20000;

function toReportFilters(query: z.infer<typeof reportFilterSchema>): ReportFilters {
  const list = (value: string | undefined) =>
    (value ?? "")
      .split(",")
      .map((entry) => entry.trim().toUpperCase())
      .filter(Boolean);

  const groups = list(query.groups).filter((entry): entry is (typeof REPORT_GROUPS)[number] =>
    (REPORT_GROUPS as readonly string[]).includes(entry)
  );
  const statuses = list(query.statuses).filter((entry) => DISBURSEMENT_STATUSES.includes(entry));

  return {
    from: query.from ? parseReportDate(query.from, "start") : undefined,
    to: query.to ? parseReportDate(query.to, "end") : undefined,
    dateField: query.dateField,
    groups,
    statuses,
    recipientUserId: query.recipientUserId,
    payoutAccountId: query.payoutAccountId,
    currency: query.currency?.toUpperCase(),
    bankName: query.bankName?.toLowerCase(),
    destinationType: query.destinationType,
    batchReference: query.batchReference,
    q: query.q,
  };
}

router.get(
  "/report",
  limitDisbursementAdminRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const query = reportPreviewSchema.parse(req.query);
    const filters = toReportFilters(query);

    const [summary, rows] = await Promise.all([
      loadReportSummary(filters),
      loadReportRows(filters, { skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    ]);

    res.json({
      ok: true,
      summary,
      page: query.page,
      pageSize: query.pageSize,
      exportLimit: MAX_REPORT_EXPORT_ROWS,
      filters: {
        ...filters,
        from: filters.from?.toISOString() ?? null,
        to: filters.to?.toISOString() ?? null,
      },
      rows: rows.map((row) => ({
        id: row.id,
        externalReferenceId: row.externalReferenceId,
        pgReferenceId: row.pgReferenceId,
        status: row.status,
        sourceType: row.sourceType,
        sourceId: row.sourceId,
        amount: row.amount.toString(),
        currency: row.currency,
        bankName: row.bankName,
        riskLevel: row.riskLevel,
        remarks: row.remarks,
        createdAt: row.createdAt,
        approvedAt: row.approvedAt,
        paidAt: row.paidAt,
        batch: row.batch,
        recipient: {
          userId: row.payoutAccount.userId,
          name: row.payoutAccount.user?.name || row.payoutAccount.accountName,
          accountName: row.payoutAccount.accountName,
          accountNumber: maskAccountNumber(row.payoutAccount.accountNumber),
          destinationType: row.payoutAccount.type,
          provider: row.payoutAccount.provider,
          isVerified: row.payoutAccount.isVerified,
        },
      })),
    });
  })
);

/** GET /admin/disbursements/report/recipients — beneficiaries present in the current scope, for the single-recipient picker. */
router.get(
  "/report/recipients",
  limitDisbursementAdminRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const query = reportFilterSchema.parse(req.query);
    const recipients = await loadReportRecipients(toReportFilters(query), query.q);
    res.json({ ok: true, recipients });
  })
);

/**
 * GET /admin/disbursements/report.csv — the export.
 *
 * Finance re-auth is required even though this writes nothing: an export is
 * the one read that removes every other control from the data, since the file
 * leaves the product entirely. Every export is recorded with its filters, its
 * row count and whether destinations were unmasked, so "who pulled a full list
 * of partner account numbers, and when" is answerable.
 */
router.get(
  "/report.csv",
  limitDisbursementAdminRead,
  requireAdminFinanceGrant,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const query = reportCsvSchema.parse(req.query);
    const filters = toReportFilters(query);

    const total = await countReportRows(filters);
    if (total > MAX_REPORT_EXPORT_ROWS) {
      return res.status(400).json({
        error:
          `This selection is ${total.toLocaleString("en-US")} rows, over the ${MAX_REPORT_EXPORT_ROWS.toLocaleString("en-US")} row export limit. ` +
          `Narrow the date range or the group and export in parts.`,
      });
    }

    const rows = await loadReportRows(filters, { skip: 0, take: MAX_REPORT_EXPORT_ROWS });
    const csv = toReportCsv(rows, { label: query.label, unmasked: query.unmasked });

    // entityId 0: an export is a set, not one record. The set is described by
    // the filters recorded alongside it. Strict: no record, no file.
    await auditOrThrow(prisma, req, "DISBURSEMENT_REPORT_EXPORTED", "DISBURSEMENT", null, {
      rows: rows.length,
      unmasked: query.unmasked,
      dateField: filters.dateField,
      from: filters.from?.toISOString() ?? null,
      to: filters.to?.toISOString() ?? null,
      groups: filters.groups,
      statuses: filters.statuses,
      destinationType: filters.destinationType ?? null,
      bankName: filters.bankName ?? null,
      recipientUserId: filters.recipientUserId ?? null,
      currency: filters.currency ?? null,
      batchReference: filters.batchReference ?? null,
      payoutAccountId: filters.payoutAccountId ?? null,
      search: filters.q ?? null,
    }, 0);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${reportFileName(filters)}"`);
    // A finance export must never be served from a shared cache.
    res.setHeader("Cache-Control", "no-store");
    // BOM so Excel reads the file as UTF-8 rather than the local codepage.
    res.send(`﻿${csv}`);
  })
);

router.get(
  "/security-review",
  limitDisbursementAdminRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const disbursements = await prisma.disbursement.findMany({
      where: { status: "SECURITY_REVIEW" },
      include: { payoutAccount: true, approvedBy: { select: { id: true, name: true, email: true } } },
      orderBy: { updatedAt: "desc" },
    });
    res.json({
      ok: true,
      disbursements: disbursements.map((d) => ({
        ...forScreen(d),
        /** The server refuses this admin's clearance; the page says so before they write a note. */
        approvedByYou: d.approvedById !== null && d.approvedById === req.user!.id,
        payoutAccount: { ...d.payoutAccount, accountNumber: maskAccountNumber(d.payoutAccount.accountNumber) },
      })),
    });
  })
);

const clearSchema = z.object({ note: z.string().trim().min(10).max(300) }).strict();

/**
 * POST /admin/disbursements/:id/security-review/clear — an admin has
 * confirmed out of band that the flagged item is legitimate (e.g. phoned the
 * partner about the account change) and returns it to APPROVED, unbatched, so
 * the next batch formation can pick it up again.
 *
 * Requires finance re-auth AND a different admin than the one who approved
 * the payout. Without that, risk scoring was advisory only: the same
 * compromised session that pushed a payout through approval could clear its
 * own CRITICAL flag and send it on. A written note is mandatory and recorded,
 * because "why was this released" is the question this queue exists to answer.
 */
router.post(
  "/:id/security-review/clear",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { id } = idSchema.parse(req.params);
    const body = clearSchema.parse(req.body);

    const current = await prisma.disbursement.findUnique({ where: { id } });
    if (!current) return res.status(404).json({ error: "Not found" });
    if (current.status !== "SECURITY_REVIEW") {
      return res.status(409).json({ error: `Disbursement ${id} is ${current.status}, expected SECURITY_REVIEW` });
    }
    if (current.approvedById && current.approvedById === req.user!.id) {
      return res.status(403).json({
        error:
          `You approved disbursement ${id}. Clearing its security hold must be done by a different admin, ` +
          `so that one person cannot both push a payout through and dismiss the check that caught it.`,
        separationOfDuties: true,
      });
    }

    const heldReason = current.securityReviewReason;
    // Read before the update nulls it: the batch this item is being detached
    // from is the one that may now be an empty frozen shell.
    const previousBatchId = current.batchId;
    const cleared = await prisma.$transaction(async (tx) => {
      // Claimed on the state that was read: a second click, or a payout that
      // moved in the meantime, clears nothing.
      const claimed = await tx.disbursement.updateMany({
        where: { id, status: "SECURITY_REVIEW", updatedAt: current.updatedAt },
        data: {
          status: "APPROVED",
          batchId: null,
          securityReviewReason: null,
          // Lets the next batch formation accept this payout despite the same
          // risk score, for as long as nothing about it changes.
          securityClearedAt: new Date(),
          securityClearedById: req.user!.id,
          securityClearedFingerprint: current.approvalFingerprint,
        },
      });
      if (claimed.count !== 1) return null;
      // Append-only: the hold and its clearance both stay readable on the
      // detail view after securityReviewReason has been wiped from the row.
      await tx.disbursementEvent.create({
        data: {
          disbursementId: id,
          eventType: "SECURITY_REVIEW",
          eventHash: `src-${id}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
          status: "CLEARED",
          message: `Cleared by admin #${req.user!.id}: ${body.note}`.slice(0, 300),
        },
      });
      await auditOrThrow(tx, req, "DISBURSEMENT_SECURITY_REVIEW_CLEARED", "DISBURSEMENT", { status: current.status }, {
        heldReason,
        riskLevel: current.riskLevel,
        riskFlags: current.riskFlags,
        note: body.note,
        approvedById: current.approvedById,
        previousBatchId,
      }, id);
      return tx.disbursement.findUnique({ where: { id } });
    });
    if (!cleared) return res.status(409).json({ error: "This payout changed while you were reviewing it. Open it again before clearing." });

    // The item is now unbatched and back in the APPROVED pool. If it was the
    // last member of a batch frozen at authorize time, that batch has nothing
    // left to review, so close it instead of leaving a dead SECURITY_REVIEW
    // row in the list forever. Never throws, and never affects this response.
    const batchClosed = previousBatchId ? await closeAbandonedBatchIfEmpty(previousBatchId, req.user!.id) : false;

    res.json({ ok: true, disbursement: forScreen(cleared), batchClosed });
  })
);

/**
 * POST /admin/disbursements/:id/account-number — the full destination of one
 * payout. Needs finance re-auth and is recorded before it is shown; every other
 * response carries the last four digits only.
 */
router.post(
  "/:id/account-number",
  limitDisbursementAdminWrite,
  requireAdminFinanceGrant,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { id } = idSchema.parse(req.params);
    const row = await prisma.disbursement.findUnique({
      where: { id },
      select: { payoutAccountId: true, payoutAccount: { select: { accountNumber: true } } },
    });
    if (!row) return res.status(404).json({ error: "Not found" });
    await auditOrThrow(prisma, req, "DISBURSEMENT_ACCOUNT_NUMBER_VIEWED", "DISBURSEMENT", null, { payoutAccountId: row.payoutAccountId }, id);
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true, accountNumber: row.payoutAccount.accountNumber });
  })
);

/**
 * GET /admin/disbursements/:id — detail, including the event audit trail.
 * MUST stay last among GETs: it is the single-segment catch-all, so the
 * literal routes (/batches, /security-review) have to be registered before
 * it or Express matches them here with id="batches" (NaN) instead.
 */
router.get(
  "/:id",
  limitDisbursementAdminRead,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { id } = idSchema.parse(req.params);
    const disbursement = await prisma.disbursement.findUnique({
      where: { id },
      include: {
        payoutAccount: true,
        approvedBy: { select: { id: true, name: true, email: true } },
        events: { orderBy: { createdAt: "desc" }, omit: { payload: true, eventHash: true } },
      },
    });
    if (!disbursement) return res.status(404).json({ error: "Not found" });
    res.json({
      ok: true,
      disbursement: {
        ...forScreen(disbursement),
        payoutAccount: { ...disbursement.payoutAccount, accountNumber: maskAccountNumber(disbursement.payoutAccount.accountNumber) },
      },
    });
  })
);

export default router;
