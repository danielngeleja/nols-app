import { Router } from "express";
import type { RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { notifyUser } from "../lib/notifications.js";
import { isAdvanceRow, loadAdvanceTotalsFor, loadOperatorStanding } from "../lib/tourPayouts.js";
import { checkAdvanceExposure, loadTourPayoutControls } from "../lib/tourPayoutControls.js";
import { balanceAfterAdvances } from "../lib/tourPayoutPolicy.js";
import { guestPaid, guestPaymentProblem } from "../lib/tourGuestPayment.js";
import { BalanceFullyOffsetError, loadEligiblePayoutSource } from "../services/payouts/eligibility.js";
import { settleBalanceByRecoveryOffset } from "../lib/tourRecoveryOffset.js";

const router = Router();
const PAYMENT_ACCESS_TOKEN_HOURS = 12;

router.use(requireAuth as unknown as RequestHandler);
router.use(requireRole("ADMIN") as unknown as RequestHandler);

type RevenueStatus = "DRAFT" | "NEW" | "CLAIMED" | "VERIFIED" | "APPROVED" | "DISBURSED" | "REJECTED";

type RevenueHistoryActor = {
  id: number;
  name: string | null;
};

type RevenueHistoryStep = {
  at?: string;
  reason?: string;
  actor?: RevenueHistoryActor;
  paymentRef?: string;
};

type RevenueHistoryMetadata = {
  revenueHistory?: {
    verified?: RevenueHistoryStep;
    approved?: RevenueHistoryStep;
    disbursed?: RevenueHistoryStep;
    rejected?: RevenueHistoryStep;
  };
};

type RevenueAuditTrailItem = {
  action: "VERIFY" | "APPROVE" | "DISBURSE" | "REJECT";
  at: string;
  reason: string | null;
  paymentRef: string | null;
  admin: RevenueHistoryActor | null;
};

function toRevenueMetadata(value: unknown): RevenueHistoryMetadata {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as RevenueHistoryMetadata;
}

function safeObject(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, any>) : {};
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function paymentAccessSnapshot(metadata: unknown, createdAt: Date) {
  const access = safeObject(safeObject(metadata).paymentAccess);
  const createdAtMs = createdAt instanceof Date && Number.isFinite(createdAt.getTime()) ? createdAt.getTime() : Date.now();
  const expiresAt = new Date(createdAtMs + PAYMENT_ACCESS_TOKEN_HOURS * 60 * 60 * 1000).toISOString();
  const issuedAt = String(access.issuedAt || new Date(createdAtMs).toISOString()).trim();
  const expiresAtMs = new Date(expiresAt).getTime();
  return {
    status: Number.isFinite(expiresAtMs) && expiresAtMs > Date.now() ? "ACTIVE" : "EXPIRED",
    issuedAt,
    expiresAt,
    tokenHours: Number(access.tokenHours || PAYMENT_ACCESS_TOKEN_HOURS),
    source: String(access.source || "CREATED_AT_FALLBACK"),
  };
}

function deriveRevenueStatus(
  paymentStatusValue: unknown,
  payoutStatusValue: unknown,
  payoutRequestedAt: unknown,
  payoutApprovedAt: unknown,
  payoutPaidAt: unknown,
  paidAt?: unknown,
): RevenueStatus {
  const paymentStatus = String(paymentStatusValue || "").toUpperCase();
  const payoutStatus = String(payoutStatusValue || "").toUpperCase();
  const customerPaymentComplete = paymentStatus === "PAID" || Boolean(paidAt);

  // paymentStatus legacy checks remain so older rows that stored payout workflow
  // states in the wrong column still render correctly until they are cleaned.
  if (paymentStatus === "REJECTED" || payoutStatus === "REJECTED") return "REJECTED";
  if (payoutPaidAt || paymentStatus === "DISBURSED" || payoutStatus === "DISBURSED" || payoutStatus === "PAID") return "DISBURSED";
  if (payoutApprovedAt || paymentStatus === "APPROVED" || payoutStatus === "APPROVED") return "APPROVED";
  if (payoutStatus === "VERIFIED" || paymentStatus === "VERIFIED") return "VERIFIED";
  if (payoutRequestedAt || payoutStatus === "REQUESTED" || payoutStatus === "CLAIMED") return "CLAIMED";
  if (!customerPaymentComplete) return "DRAFT";
  return "NEW";
}

/**
 * GET /api/admin/tour-revenue/overview
 * Admin view: Returns revenue summary and all revenue records across all operators
 */
router.get("/overview", async (req: any, res) => {
  try {
    // Fetch all tour revenue records
    const bookings = await prisma.tourBooking.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        bookingCode: true,
        operatorAgentId: true,
        operator: {
          select: {
            id: true,
            user: {
              select: {
                fullName: true,
                name: true,
              },
            },
          },
        },
        title: true,
        destination: true,
        travelerCount: true,
        grossAmount: true,
        commissionPercent: true,
        commissionAmount: true,
        currency: true,
        status: true,
        paymentStatus: true,
        payoutStatus: true,
        paymentRef: true,
        metadata: true,
        notes: true,
        payoutRequestedAt: true,
        payoutApprovedAt: true,
        payoutPaidAt: true,
        paidAt: true,
        startDate: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    // Fetch system commission setting
    const settings = await prisma.systemSetting.findFirst({
      select: { agentCommissionCurrency: true, taxPercent: true } as any,
    });
    const agentCommissionCurrency: string = (settings as any)?.agentCommissionCurrency ?? "TZS";
    const taxPercent = num((settings as any)?.taxPercent ?? 0);

    // Map bookings to revenue records with status
    const revenueRecords = bookings.map((booking) => {
      const grossAmount = num(booking.grossAmount || 0);
      const commissionAmount = num(booking.commissionAmount || 0);
      const netAmount = grossAmount - commissionAmount;
      // Use the commission percent stamped on the booking at creation time
      const commissionPercent = num((booking as any).commissionPercent ?? 0);
      const taxAmount = Math.round(grossAmount * taxPercent) / 100;
      const operatorName = booking.operator?.user?.fullName || booking.operator?.user?.name || `Operator #${booking.operatorAgentId}`;

      const workflowStatus = deriveRevenueStatus(
        booking.paymentStatus,
        booking.payoutStatus,
        booking.payoutRequestedAt,
        booking.payoutApprovedAt,
        booking.payoutPaidAt,
        booking.paidAt,
      );
      // Display only: a cancelled or refunded booking is not payable, whatever stage its
      // payout reached. Money already disbursed stays DISBURSED (recovery runs elsewhere).
      const bookingCancelled =
        ["CANCELED", "CANCELLED", "REFUNDED"].includes(String((booking as any).status || "").toUpperCase()) ||
        String(booking.paymentStatus || "").toUpperCase() === "REFUNDED";
      const status: RevenueStatus | "CANCELLED" =
        bookingCancelled && workflowStatus !== "DISBURSED" && workflowStatus !== "REJECTED" ? "CANCELLED" : workflowStatus;

      const metadata = toRevenueMetadata((booking as any)?.metadata);
      // When the record entered its current stage, so the page can show how long it has waited.
      const verifiedAt = metadata?.revenueHistory?.verified?.at || null;
      const stageSince =
        status === "NEW" ? booking.paidAt
          : status === "CLAIMED" ? booking.payoutRequestedAt
            : status === "VERIFIED" ? verifiedAt
              : status === "APPROVED" ? booking.payoutApprovedAt
                : status === "DISBURSED" ? booking.payoutPaidAt
                  : null;
      const historyDisbursedRef = String(metadata?.revenueHistory?.disbursed?.paymentRef || "").trim();
      const paymentRef = String((booking as any)?.paymentRef || "").trim() || historyDisbursedRef || null;
      const historyRejectedReason = String(metadata?.revenueHistory?.rejected?.reason || "").trim();
      const rejectionReason = historyRejectedReason || String((booking as any)?.notes || "").trim() || null;

      return {
        id: booking.id,
        bookingId: booking.id,
        bookingCode: booking.bookingCode,
        operatorAgentId: booking.operatorAgentId,
        operatorName,
        tourTitle: booking.title || "Untitled Tour",
        destination: booking.destination || "Unknown",
        numberOfPeople: booking.travelerCount || 0,
        grossAmount,
        commissionPercent,
        commissionAmount,
        taxPercent,
        taxAmount,
        netAmount,
        currency: booking.currency || "TZS",
        status,
        // A payout can only come out of money the guest paid, so the desk says when none is recorded.
        guestPaid: guestPaid(booking),
        paymentAccess: paymentAccessSnapshot(booking.metadata, booking.createdAt),
        paymentRef,
        rejectionReason,
        stageSince: stageSince ? new Date(stageSince as any).toISOString() : null,
        paidAt: booking.paidAt,
        tripStart: (booking as any).startDate ?? null,
        createdAt: booking.createdAt,
        updatedAt: booking.updatedAt,
      };
    });

    // Calculate summary
    const summary = {
      total: revenueRecords.length,
      draft: revenueRecords.filter((r) => r.status === "DRAFT").length,
      new: revenueRecords.filter((r) => r.status === "NEW").length,
      claimed: revenueRecords.filter((r) => r.status === "CLAIMED").length,
      verified: revenueRecords.filter((r) => r.status === "VERIFIED").length,
      approved: revenueRecords.filter((r) => r.status === "APPROVED").length,
      disbursed: revenueRecords.filter((r) => r.status === "DISBURSED").length,
      rejected: revenueRecords.filter((r) => r.status === "REJECTED").length,
      cancelled: revenueRecords.filter((r) => r.status === "CANCELLED").length,
      totalAmount: revenueRecords.reduce((sum, r) => sum + r.grossAmount, 0),
      disbursedAmount: revenueRecords
        .filter((r) => r.status === "DISBURSED")
        .reduce((sum, r) => sum + r.netAmount, 0),
    };

    return res.json({
      ok: true,
      summary,
      revenues: revenueRecords,
      agentCommissionCurrency,
    });
  } catch (err: any) {
    console.error("[GET /api/admin/tour-revenue/overview] Error:", err);
    return res.status(500).json({ ok: false, error: "Failed to load revenue overview" });
  }
});

/**
 * POST /api/admin/tour-revenue/action
 * Admin execute revenue action (verify, approve, disburse, reject)
 * Body: { revenueId: number, action: "verify"|"approve"|"disburse"|"reject", paymentRef?: string, reason?: string }
 */
router.post("/action", async (req: any, res) => {
  try {
    const adminId = Number(req.user?.id);
    const { revenueId, action, paymentRef, reason } = req.body || {};

    if (!adminId) return res.status(401).json({ ok: false, error: "Unauthorized" });
    if (!revenueId || !action) return res.status(400).json({ ok: false, error: "Missing required fields" });

    // "disburse" was retired — operator payouts now move exclusively through
    // the AzamPay Disbursement ledger (services/payouts/ledger.ts), reached
    // from this record once it is APPROVED. See admin.disbursements.ts.
    const validActions = ["verify", "approve", "reject"];
    if (!validActions.includes(action)) {
      return res.status(400).json({ ok: false, error: "Invalid action" });
    }

    // Fetch the booking
    const booking = await prisma.tourBooking.findUnique({
      where: { id: Number(revenueId) },
    });

    if (!booking) {
      return res.status(404).json({ ok: false, error: "Revenue record not found" });
    }

    const currentStatus = deriveRevenueStatus(
      (booking as any).paymentStatus,
      (booking as any).payoutStatus,
      (booking as any).payoutRequestedAt,
      (booking as any).payoutApprovedAt,
      (booking as any).payoutPaidAt,
      (booking as any).paidAt,
    );
    const actionReason = String(reason || "").trim();

    // The operator is paid out of the traveller's money, so nothing moves forward without it.
    const unpaid = action === "reject" ? null : guestPaymentProblem(booking);
    if (unpaid) {
      return res.status(409).json({ ok: false, error: `This payout is held: ${unpaid}.`, code: "GUEST_PAYMENT_MISSING" });
    }

    if (action === "verify" && currentStatus !== "CLAIMED") {
      return res.status(400).json({ ok: false, error: "Only CLAIMED records can be verified" });
    }
    if (action === "verify" && !actionReason) {
      return res.status(400).json({ ok: false, error: "Verification reason is required" });
    }

    if (action === "approve" && currentStatus !== "VERIFIED") {
      return res.status(400).json({ ok: false, error: "Record must be VERIFIED before APPROVE" });
    }
    if (action === "approve" && !actionReason) {
      return res.status(400).json({ ok: false, error: "Approval reason is required" });
    }
    if (action === "approve") {
      const verifierId = Number(toRevenueMetadata((booking as any)?.metadata).revenueHistory?.verified?.actor?.id);
      if (verifierId === adminId && (await loadTourPayoutControls()).separateApprover) {
        return res.status(409).json({
          ok: false,
          error: "You verified this payout, so another admin must approve it.",
          code: "SEPARATE_APPROVER_REQUIRED",
        });
      }
    }

    if (action === "reject") {
      if (currentStatus === "DISBURSED" || currentStatus === "REJECTED") {
        return res.status(400).json({ ok: false, error: "Cannot reject a DISBURSED or already REJECTED record" });
      }
      if (!actionReason) {
        return res.status(400).json({ ok: false, error: "Rejection reason is required" });
      }
    }

    const adminUser = await prisma.user.findUnique({
      where: { id: adminId },
      select: { id: true, name: true, fullName: true },
    });
    const adminName = (adminUser as any)?.fullName || (adminUser as any)?.name || null;

    const metadata = toRevenueMetadata((booking as any)?.metadata);
    const history = metadata.revenueHistory || {};
    const nowIso = new Date().toISOString();

    // Perform action
    let updatedData: any = { updatedAt: new Date() };

    if (action === "verify") {
      updatedData.payoutStatus = "VERIFIED";
      updatedData.notes = actionReason;
      history.verified = {
        ...(history.verified || {}),
        at: nowIso,
        reason: actionReason,
        actor: { id: adminId, name: adminName },
      };
    } else if (action === "approve") {
      updatedData.payoutStatus = "APPROVED";
      updatedData.payoutApprovedAt = new Date();
      history.approved = {
        ...(history.approved || {}),
        at: nowIso,
        reason: actionReason,
        actor: { id: adminId, name: adminName },
      };
    } else if (action === "reject") {
      updatedData.payoutStatus = "REJECTED";
      updatedData.notes = actionReason;
      history.rejected = {
        ...(history.rejected || {}),
        at: nowIso,
        reason: actionReason,
        actor: { id: adminId, name: adminName },
      };
    }

    updatedData.metadata = {
      ...metadata,
      revenueHistory: history,
    };

    let updated = await prisma.tourBooking.update({
      where: { id: Number(revenueId) },
      data: updatedData,
    });

    // When the operator's unpaid recoveries absorb the whole balance there is
    // no money to send: approving settles it as an offset (policy 6.4).
    let recoveryOffset: Awaited<ReturnType<typeof settleBalanceByRecoveryOffset>> = null;
    if (action === "approve") {
      try {
        await loadEligiblePayoutSource("TOUR_BOOKING", Number(revenueId));
      } catch (error) {
        if (error instanceof BalanceFullyOffsetError) {
          recoveryOffset = await settleBalanceByRecoveryOffset(Number(revenueId), adminId);
          if (recoveryOffset) {
            updated = (await prisma.tourBooking.findUnique({ where: { id: Number(revenueId) } })) ?? updated;
          }
        }
        // Any other ineligibility is reported when finance requests the disbursement.
      }
    }

    // Log audit trail
    try {
      await (prisma as any).auditLog?.create?.({
        data: {
          actorId: adminId,
          actorRole: "ADMIN",
          action: `TOUR_REVENUE_${action.toUpperCase()}`,
          entity: `tour-booking:${revenueId}`,
          entityId: Number(revenueId),
          afterJson: { action, reason: actionReason || null, paymentRef: paymentRef || null, ...updatedData } as any,
        },
      });
    } catch {
      // Audit logging is optional
    }

    try {
      const operatorAgent = await prisma.agent.findUnique({
        where: { id: (booking as any).operatorAgentId },
        select: { userId: true },
      });
      if (operatorAgent?.userId) {
        const template =
          action === "verify" ? "agent_payout_verified" :
          action === "approve" ? "agent_payout_approved" :
          "agent_payout_rejected";
        await notifyUser(operatorAgent.userId, template, {
          tourBookingId: updated.id,
          bookingCode: (updated as any).bookingCode,
          reason: actionReason || null,
        });
      }
    } catch {
      // non-fatal
    }

    return res.json({
      ok: true,
      message: recoveryOffset
        ? `Approved. The whole balance (${recoveryOffset.currency} ${recoveryOffset.grossBalance.toLocaleString("en-US")}) was applied to the operator's unpaid recovery, so no money is sent.`
        : `Revenue ${action}ed successfully`,
      booking: updated,
      recoveryOffset,
    });
  } catch (err: any) {
    console.error("[POST /api/admin/tour-revenue/action] Error:", err);
    return res.status(500).json({ ok: false, error: "Action failed" });
  }
});

/**
 * POST /api/admin/tour-revenue/advances/:advanceId/action
 * Finance review of a pre-trip advance (Tour Operator Disbursement Policy):
 * CLAIMED -> VERIFIED -> APPROVED, or REJECTED at any point before payment.
 * Approval only queues it: the money moves through the disbursement ledger as
 * source TOUR_ADVANCE, which re-checks the booking, cases and the 70% cap.
 */
router.post("/advances/:advanceId/action", async (req: any, res) => {
  try {
    const adminId = Number(req.user?.id);
    const advanceId = Number(req.params.advanceId);
    const action = String(req.body?.action || "").toLowerCase();
    const reason = String(req.body?.reason || "").trim();
    if (!adminId) return res.status(401).json({ ok: false, error: "Unauthorized" });
    if (!Number.isFinite(advanceId) || advanceId <= 0) return res.status(400).json({ ok: false, error: "Invalid advance id" });
    if (!["verify", "approve", "reject"].includes(action)) return res.status(400).json({ ok: false, error: "Invalid action" });
    if (!reason) return res.status(400).json({ ok: false, error: "A reason is required" });

    const row = await prisma.tourFinancialTransaction.findUnique({
      where: { id: advanceId },
      select: { id: true, kind: true, status: true, amount: true, currency: true, metadata: true, booking: { select: { id: true, bookingCode: true, status: true, paymentStatus: true, paidAt: true, operatorAgentId: true } } },
    });
    if (!row || row.kind !== "PAYOUT" || !isAdvanceRow(row.metadata)) {
      return res.status(404).json({ ok: false, error: "Advance not found" });
    }
    const status = String(row.status || "").toUpperCase();
    const next = action === "verify" ? "VERIFIED" : action === "approve" ? "APPROVED" : "REJECTED";
    if (action === "verify" && status !== "CLAIMED") return res.status(409).json({ ok: false, error: "Only a CLAIMED advance can be verified" });
    if (action === "approve" && status !== "VERIFIED") return res.status(409).json({ ok: false, error: "An advance must be VERIFIED before it is approved" });
    if (action === "reject" && !["CLAIMED", "VERIFIED", "APPROVED"].includes(status)) {
      return res.status(409).json({ ok: false, error: "Only an advance that has not been paid can be rejected" });
    }
    if (action === "approve" && ["CANCELED", "CANCELLED", "REFUNDED"].includes(String(row.booking.status || "").toUpperCase())) {
      return res.status(409).json({ ok: false, error: "The booking is cancelled; reject this advance instead" });
    }
    const unpaid = action === "reject" ? null : guestPaymentProblem(row.booking);
    if (unpaid) return res.status(409).json({ ok: false, error: `This advance is held: ${unpaid}.`, code: "GUEST_PAYMENT_MISSING" });
    if (action === "approve") {
      const controls = await loadTourPayoutControls();
      const priorHistory = Array.isArray((row.metadata as any)?.history) ? (row.metadata as any).history : [];
      const verifiedBy = [...priorHistory].reverse().find((h: any) => h?.action === "VERIFIED")?.actor?.id;
      if (controls.separateApprover && Number(verifiedBy) === adminId) {
        return res.status(409).json({
          ok: false,
          error: "You verified this advance, so another admin must approve it.",
          code: "SEPARATE_APPROVER_REQUIRED",
        });
      }
      // Show the operator-wide limit at approval, not only when the money moves.
      const operator = await prisma.agent.findUnique({ where: { id: row.booking.operatorAgentId }, select: { id: true, userId: true } });
      if (operator) {
        const standing = await loadOperatorStanding(operator);
        const exposure = await checkAdvanceExposure({
          operatorAgentId: operator.id,
          tier: standing.tier,
          addAmount: Number(row.amount),
          currency: row.currency,
          alreadyCounted: true,
          controls,
        });
        if (!exposure.ok) {
          return res.status(409).json({ ok: false, error: `${exposure.message} Reject this advance or wait for an earlier trip to finish.`, code: "ADVANCE_EXPOSURE_LIMIT" });
        }
      }
    }

    const adminUser = await prisma.user.findUnique({ where: { id: adminId }, select: { fullName: true, name: true } });
    const metadata = (row.metadata as Record<string, any>) || {};
    const history = Array.isArray(metadata.history) ? metadata.history : [];
    const nowIso = new Date().toISOString();
    const updated = await prisma.tourFinancialTransaction.updateMany({
      // Conditional on the status we read, so two admins cannot both move it.
      where: { id: row.id, status },
      data: {
        status: next,
        metadata: {
          ...metadata,
          history: [...history, { action: next, at: nowIso, reason, actor: { id: adminId, name: adminUser?.fullName || adminUser?.name || null } }],
          ...(next === "REJECTED" ? { rejectedReason: reason, rejectedAt: nowIso, rejectedBy: adminId } : {}),
        } as any,
      },
    });
    if (updated.count !== 1) return res.status(409).json({ ok: false, error: "This advance was changed by someone else. Reload and try again." });

    try {
      await prisma.auditLog.create({
        data: {
          actorId: adminId,
          actorRole: "ADMIN",
          action: `TOUR_ADVANCE_${next}`,
          entity: `tour-booking:${row.booking.id}`,
          entityId: row.booking.id,
          afterJson: { advanceId: row.id, amount: Number(row.amount), status: next, reason } as any,
        },
      });
    } catch {
      // Audit logging is optional
    }
    if (next !== "VERIFIED") {
      try {
        const operatorAgent = await prisma.agent.findUnique({ where: { id: row.booking.operatorAgentId }, select: { userId: true } });
        if (operatorAgent?.userId) {
          await notifyUser(operatorAgent.userId, next === "APPROVED" ? "agent_advance_approved" : "agent_advance_rejected", {
            advanceId: row.id,
            tourBookingId: row.booking.id,
            bookingCode: row.booking.bookingCode,
            reason: next === "REJECTED" ? reason : null,
          });
        }
      } catch {
        // non-fatal
      }
    }

    return res.json({ ok: true, advance: { id: row.id, status: next } });
  } catch (err: any) {
    console.error("[POST /api/admin/tour-revenue/advances/:advanceId/action] Error:", err);
    return res.status(500).json({ ok: false, error: "Action failed" });
  }
});

/**
 * GET /api/admin/tour-revenue/:id
 * Admin detail view: Returns one tour revenue record with full booking context
 */
router.get("/:id", async (req: any, res) => {
  try {
    const revenueId = Number(req.params.id);
    if (!Number.isFinite(revenueId) || revenueId <= 0) {
      return res.status(400).json({ ok: false, error: "Invalid revenue id" });
    }

    const [booking, settings, auditTrailRows] = await Promise.all([
      prisma.tourBooking.findUnique({
        where: { id: revenueId },
        include: {
          operator: {
            select: {
              id: true,
              user: {
                select: {
                  id: true,
                  fullName: true,
                  name: true,
                  email: true,
                  phone: true,
                  payout: true,
                },
              },
            },
          },
          customer: {
            select: {
              id: true,
              fullName: true,
              name: true,
              email: true,
              phone: true,
            },
          },
        },
      }),
      prisma.systemSetting.findFirst({
        select: { taxPercent: true, agentCommissionCurrency: true } as any,
      }),
      prisma.auditLog.findMany({
        where: {
          entity: `tour-booking:${revenueId}`,
          action: {
            in: [
              "TOUR_REVENUE_VERIFY",
              "TOUR_REVENUE_APPROVE",
              "TOUR_REVENUE_DISBURSE",
              "TOUR_REVENUE_REJECT",
            ],
          },
        },
        orderBy: { createdAt: "asc" },
        select: {
          action: true,
          createdAt: true,
          afterJson: true,
          actor: {
            select: {
              id: true,
              fullName: true,
              name: true,
            },
          },
        },
      }),
    ]);

    if (!booking) {
      return res.status(404).json({ ok: false, error: "Revenue record not found" });
    }

    const advanceTotals = await loadAdvanceTotalsFor(booking.id);
    const grossAmount = num((booking as any).grossAmount || 0);
    const commissionAmount = num((booking as any).commissionAmount || 0);
    const commissionPercent = num((booking as any).commissionPercent || 0);
    const taxPercent = num((settings as any)?.taxPercent ?? 0);
    const taxAmount = Math.round(grossAmount * taxPercent) / 100;
    const netAmount = grossAmount - commissionAmount;
    const metadata = toRevenueMetadata((booking as any).metadata);
    const history = metadata.revenueHistory || {};
    const auditTrail: RevenueAuditTrailItem[] = (auditTrailRows || [])
      .map((row: any) => {
        const actionRaw = String(row?.action || "").toUpperCase();
        const action =
          actionRaw === "TOUR_REVENUE_VERIFY"
            ? "VERIFY"
            : actionRaw === "TOUR_REVENUE_APPROVE"
              ? "APPROVE"
              : actionRaw === "TOUR_REVENUE_DISBURSE"
                ? "DISBURSE"
                : actionRaw === "TOUR_REVENUE_REJECT"
                  ? "REJECT"
                  : null;
        if (!action) return null;

        const afterJson = row?.afterJson && typeof row.afterJson === "object" ? row.afterJson : {};
        const reason =
          typeof (afterJson as any)?.reason === "string"
            ? String((afterJson as any).reason).trim()
            : null;
        const paymentRef =
          typeof (afterJson as any)?.paymentRef === "string"
            ? String((afterJson as any).paymentRef).trim()
            : null;

        return {
          action,
          at: new Date(row.createdAt).toISOString(),
          reason: reason || null,
          paymentRef: paymentRef || null,
          admin: row?.actor
            ? {
                id: Number(row.actor.id),
                name: row.actor.fullName || row.actor.name || `User #${row.actor.id}`,
              }
            : null,
        } as RevenueAuditTrailItem;
      })
      .filter(Boolean) as RevenueAuditTrailItem[];

    const latestByAction = {
      verify: auditTrail.filter((x) => x.action === "VERIFY").slice(-1)[0] || null,
      approve: auditTrail.filter((x) => x.action === "APPROVE").slice(-1)[0] || null,
      disburse: auditTrail.filter((x) => x.action === "DISBURSE").slice(-1)[0] || null,
      reject: auditTrail.filter((x) => x.action === "REJECT").slice(-1)[0] || null,
    };
    const operatorPayout =
      booking.operator?.user && typeof (booking.operator.user as any).payout === "object" && (booking.operator.user as any).payout !== null
        ? ((booking.operator.user as any).payout as Record<string, any>)
        : {};

    return res.json({
      ok: true,
      revenue: {
        id: booking.id,
        bookingId: booking.id,
        bookingCode: booking.bookingCode,
        status: deriveRevenueStatus(
          (booking as any).paymentStatus,
          (booking as any).payoutStatus,
          (booking as any).payoutRequestedAt,
          (booking as any).payoutApprovedAt,
          (booking as any).payoutPaidAt,
          (booking as any).paidAt,
        ),
        paymentStatus: (booking as any).paymentStatus || "UNPAID",
        payoutStatus: (booking as any).payoutStatus || "NOT_READY",
        paymentRef: (booking as any).paymentRef || null,
        rejectionReason: history.rejected?.reason || latestByAction.reject?.reason || null,
        verifiedAt: history.verified?.at || latestByAction.verify?.at || null,
        approvedAt: history.approved?.at || latestByAction.approve?.at || null,
        disbursedAt: history.disbursed?.at || latestByAction.disburse?.at || null,
        verifiedReason: history.verified?.reason || latestByAction.verify?.reason || null,
        approvedReason: history.approved?.reason || latestByAction.approve?.reason || null,
        verifiedByUser: history.verified?.actor || latestByAction.verify?.admin || null,
        approvedByUser: history.approved?.actor || latestByAction.approve?.admin || null,
        title: (booking as any).title || "Untitled Tour",
        destination: (booking as any).destination || "Unknown",
        category: (booking as any).category || null,
        travelerCount: (booking as any).travelerCount || 0,
        guestName: (booking as any).guestName || null,
        guestEmail: (booking as any).guestEmail || null,
        guestPhone: (booking as any).guestPhone || null,
        startDate: (booking as any).startDate || null,
        endDate: (booking as any).endDate || null,
        currency: (booking as any).currency || "TZS",
        grossAmount,
        commissionPercent,
        commissionAmount,
        taxPercent,
        taxAmount,
        netAmount,
        operatorPayoutAmount: num((booking as any).operatorPayoutAmount || netAmount),
        createdAt: booking.createdAt,
        updatedAt: booking.updatedAt,
        paidAt: (booking as any).paidAt || null,
        payoutRequestedAt: (booking as any).payoutRequestedAt || null,
        payoutApprovedAt: (booking as any).payoutApprovedAt || null,
        payoutPaidAt: (booking as any).payoutPaidAt || null,
        operator: {
          id: booking.operator?.id || (booking as any).operatorAgentId,
          name: booking.operator?.user?.fullName || booking.operator?.user?.name || `Operator #${(booking as any).operatorAgentId}`,
          email: booking.operator?.user?.email || null,
          phone: booking.operator?.user?.phone || null,
          payoutPreferred: operatorPayout.payoutPreferred ?? null,
          bankAccountName: operatorPayout.bankAccountName ?? null,
          bankName: operatorPayout.bankName ?? null,
          bankAccountNumber: operatorPayout.bankAccountNumber ?? null,
          bankBranch: operatorPayout.bankBranch ?? null,
          mobileMoneyProvider: operatorPayout.mobileMoneyProvider ?? null,
          mobileMoneyNumber: operatorPayout.mobileMoneyNumber ?? null,
        },
        customer: {
          id: booking.customer?.id || null,
          name: booking.customer?.fullName || booking.customer?.name || (booking as any).guestName || "Guest",
          email: booking.customer?.email || (booking as any).guestEmail || null,
          phone: booking.customer?.phone || (booking as any).guestPhone || null,
        },
        auditTrail,
        // Tour Operator Disbursement Policy: pre-trip advances on this booking
        // and the balance left for the post-trip payout.
        advancePaid: Math.round(advanceTotals.paid * 100) / 100,
        advanceInFlight: Math.round(advanceTotals.inFlight * 100) / 100,
        balanceAmount: balanceAfterAdvances(num((booking as any).operatorPayoutAmount || netAmount), advanceTotals.paid),
        advances: advanceTotals.rows.map((row) => ({
          id: row.id,
          status: row.status,
          amount: row.amount,
          createdAt: row.createdAt,
          percentOfNet: (row.metadata as any)?.percentOfNet ?? null,
          inFullWindow: Boolean((row.metadata as any)?.inFullWindow),
          hoursBeforeStart: (row.metadata as any)?.hoursBeforeStart ?? null,
          operatorTier: (row.metadata as any)?.operatorTier ?? null,
          evidence: Array.isArray((row.metadata as any)?.evidence) ? (row.metadata as any).evidence : [],
          evidenceTotal: Number((row.metadata as any)?.evidenceTotal ?? 0) || 0,
          history: (row.metadata as any)?.history ?? [],
          rejectedReason: (row.metadata as any)?.rejectedReason ?? null,
        })),
      },
      agentCommissionCurrency: (settings as any)?.agentCommissionCurrency ?? "TZS",
    });
  } catch (err: any) {
    console.error("[GET /api/admin/tour-revenue/:id] Error:", err);
    return res.status(500).json({ ok: false, error: "Failed to load revenue details" });
  }
});

export default router;
