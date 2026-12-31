import { Router } from "express";
import type { RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { AuthedRequest, blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { requireAdminFinanceGrant } from "../middleware/financeGrant.js";
import { auditOrThrow } from "../lib/audit.js";
import { destinationOf, MOVE_FAILED, MoveConflict, ownerWords, referenceUsed, refundTo, secondPerson, startedBy, USED_REFERENCE } from "../lib/moveGuards.js";
import { notifyUser, notifyOwner } from "../lib/notifications.js";
import { limitCancellationMessages } from "../middleware/rateLimit.js";
import adminTourCasesRouter from "./admin.tourCases.js";
import {
  ACCOMMODATION_CANCELLATION_TRANSITIONS,
  accommodationCancellationMessage,
  normalizeAccommodationCancellationStatus,
  validateAccommodationCancellationTransition,
  validateAccommodationCancellationRequirements,
  type AccommodationCancellationStatus,
} from "../lib/accommodationCancellationWorkflow.js";
import { FINAL_REQUEST, stayWasUsed } from "../services/stayCancellation.js";
import { returnEntriesWithStay } from "../lib/eventEntries.js";
import { cancellationDesk, guestPayment, refundCharges, refundFor } from "../services/cancellationDesk.js";
import { updateNoLsafBookingStatus } from "../lib/nolsafMarketplaceNrms.js";
import { recordRefundRecovery } from "../services/payouts/recovery.js";
import { reverseAccommodationRefund } from "../lib/revenueRecognition.js";
import { customerBookingReference } from "../lib/customerBookingReference.js";

export const router = Router();
router.use(requireAuth as RequestHandler);
router.use(requireRole("ADMIN") as RequestHandler);

// Keep every cancellation workflow under the established admin cancellation
// namespace while retaining the tour-specific policy and finance controls.
router.use("/tours", adminTourCasesRouter as RequestHandler);

const normalizeStatus = normalizeAccommodationCancellationStatus;

/** Every cancellation, stays and tours on one list: ?service=&step=&q=&page= */
router.get("/", (async (req: AuthedRequest, res) => {
  try {
    const { service, step, q, page } = req.query as Record<string, string | undefined>;
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(await cancellationDesk(prisma, { service, step, q, page: Number(page) || 1, size: 10 }));
  } catch (error: any) {
    console.error("GET /admin/cancellations error:", error);
    return res.status(500).json({ error: "The cancellations could not be read. Try again." });
  }
}) as RequestHandler);

/**
 * GET /api/admin/cancellations/:id
 */
router.get("/:id", (async (req: AuthedRequest, res) => {
  try {
    const id = Number(req.params.id);
    const item = await prisma.cancellationRequest.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        bookingId: true,
        bookingCode: true,
        reason: true,
        decisionNote: true,
        reviewedAt: true,
        reviewedBy: true,
        approvedAt: true,
        approvedByAdminId: true,
        refundAmount: true,
        refundProvider: true,
        refundReference: true,
        refundInitiatedAt: true,
        refundedAt: true,
        refundChargesJson: true,
        policyEligible: true,
        policyRefundPercent: true,
        policyRule: true,
        createdAt: true,
        updatedAt: true,
        user: { select: { id: true, name: true, email: true, phone: true } },
        booking: {
          select: {
            id: true,
            userId: true,
            checkIn: true,
            checkOut: true,
            totalAmount: true,
            status: true,
            guestName: true,
            guestPhone: true,
            createdAt: true,
            property: { 
              select: { 
                id: true,
                title: true, 
                regionName: true, 
                city: true, 
                district: true,
                type: true,
              } 
            },
            code: {
              select: {
                id: true,
                code: true,
                codeVisible: true,
                status: true,
                generatedAt: true,
                usedAt: true,
              },
            },
          },
        },
        messages: {
          orderBy: { createdAt: "asc" },
          select: { id: true, senderId: true, senderRole: true, body: true, createdAt: true },
        },
      },
    });
    if (!item) return res.status(404).json({ error: "Cancellation request not found" });

    const { userId: bookedBy, ...booking } = item.booking, same = (one?: string | null) => String(one ?? "").trim().toUpperCase();
    const payment = await guestPayment(prisma, item.bookingId);
    const refund = item.refundAmount == null ? refundFor(payment.paid, item.policyRefundPercent) : Number(item.refundAmount);
    return res.json({
      item: { ...item, booking },
      payment,
      refund,
      // A preview until the refund joins the queue, then what was recorded.
      charges: item.refundChargesJson ?? refundCharges({ refund, provider: item.refundProvider || payment.method, rule: item.policyRule, bookedAt: booking.createdAt }),
      checks: {
        payment: payment.proved,
        code: [booking.code?.code, booking.code?.codeVisible].some((one) => one && same(one) === same(item.bookingCode)),
        guest: item.user.id === bookedBy,
        policy: item.policyEligible,
        unused: !stayWasUsed(booking),
      },
      next: ACCOMMODATION_CANCELLATION_TRANSITIONS[item.status as AccommodationCancellationStatus] ?? [],
    });
  } catch (error: any) {
    console.error("GET /admin/cancellations/:id error:", error);
    return res.status(500).json({ error: "Failed to fetch cancellation request" });
  }
}) as RequestHandler);

/**
 * Determine which owner notification template to send and whether to
 * void the check-in code / cancel the booking for a given status transition.
 *
 * Progressive stages:
 *  REVIEWING  → notify owner the request is under review; no booking changes
 *  APPROVED   → notify owner it is approved; void code + cancel booking
 *  REFUNDED   → notify owner after provider-confirmed refund evidence is stored
 *  REJECTED   → notify owner request was denied; booking stays active
 */
function getOwnerSideEffects(nextStatus: AccommodationCancellationStatus | null, prevStatus: AccommodationCancellationStatus): {
  ownerTemplate: string | null;
  shouldVoidAndCancel: boolean;
} {
  if (!nextStatus || nextStatus === prevStatus) return { ownerTemplate: null, shouldVoidAndCancel: false };

  switch (nextStatus) {
    case "REVIEWING":
      return { ownerTemplate: "cancellation_reviewing", shouldVoidAndCancel: false };

    case "APPROVED":
      // Approval is the moment the owner loses the booking and check-in access.
      return { ownerTemplate: "cancellation_processing", shouldVoidAndCancel: true };

    case "REFUNDED":
      return { ownerTemplate: "cancellation_refunded", shouldVoidAndCancel: false };

    case "REJECTED":
      return { ownerTemplate: "cancellation_rejected", shouldVoidAndCancel: false };

    default:
      // SUBMITTED, NEED_INFO — no owner action required
      return { ownerTemplate: null, shouldVoidAndCancel: false };
  }
}

/**
 * PATCH /api/admin/cancellations/:id
 * Body: { status?: string, decisionNote?: string }
 *
 * Progressive side-effects by status:
 *  REVIEWING  → owner notified: "request is under review"
 *  APPROVED   → booking → CANCELED, code → VOID, owner notified: "approved"
 *  REFUND_PENDING → refund initiation is recorded
 *  REFUNDED   → provider reference is stored, owner notified: "refund complete"
 *  REJECTED   → owner notified: "request rejected, booking stays active"
 */
/** Approving or closing a refund moves money, so it wants a fresh finance code. */
const financeForMoney: RequestHandler = (req, res, next) =>
  ["APPROVED", "REFUND_PENDING", "REFUNDED"].includes(String(normalizeStatus(req.body?.status))) ? void requireAdminFinanceGrant(req, res, next) : next();

/** Where the money came from, whole. Only with a finance code, and every look is kept. */
router.get("/:id/refund-to", blockImpersonated, requireAdminFinanceGrant as RequestHandler, (async (req: AuthedRequest, res) => {
  try {
    const item = await prisma.cancellationRequest.findUnique({ where: { id: Number(req.params.id) || 0 }, select: { bookingId: true } });
    const to = item && (await refundTo(prisma, item.bookingId));
    if (!item || !to) return res.status(404).json({ error: "No payment was found for this stay." });
    await auditOrThrow(prisma, req as any, "REFUND_DESTINATION_VIEW", "BOOKING", null, { to: destinationOf(to) }, item.bookingId);
    return res.json(to);
  } catch (error: any) {
    console.error("GET /admin/cancellations/:id/refund-to error:", error?.message || error);
    return res.status(500).json({ error: "Failed to load the payment" });
  }
}) as RequestHandler);

router.patch("/:id", blockImpersonated, financeForMoney, (async (req: AuthedRequest, res) => {
  try {
    const adminId = req.user!.id;
    const id = Number(req.params.id);
    const nextStatus = req.body?.status ? normalizeStatus(req.body.status) : null;
    const decisionNote = req.body?.decisionNote != null ? String(req.body.decisionNote).trim().slice(0, 4000) : undefined;

    if (req.body?.status && !nextStatus) {
      return res.status(400).json({ error: "Invalid status" });
    }

    // Always fetch current state — we need it for side-effect logic and owner notify.
    const current = await prisma.cancellationRequest.findUnique({
      where: { id },
      select: {
        status: true,
        createdAt: true,
        bookingId: true,
        userId: true,
        bookingCode: true,
        policyEligible: true,
        policyRefundPercent: true,
        policyRule: true,
        refundAmount: true,
        booking: {
          select: {
            id: true,
            status: true,
            totalAmount: true,
            createdAt: true,
            property: { select: { ownerId: true, title: true } },
            code: { select: { id: true, status: true, codeVisible: true } },
          },
        },
      },
    });
    if (!current) return res.status(404).json({ error: "Cancellation request not found" });

    if (!nextStatus) return res.status(400).json({ error: "A new status is required" });
    const transition = validateAccommodationCancellationTransition(current.status, nextStatus);
    if (!transition.valid) return res.status(409).json({ error: transition.error });

    // The guest asked, then came and slept there. The owner is owed for that stay, so no money goes back.
    if (["APPROVED", "REFUND_PENDING", "REFUNDED"].includes(nextStatus) && stayWasUsed(current.booking))
      return res.status(409).json({ error: "The guest already checked in with this code, so the stay was used and cannot be refunded. Refuse this request." });

    const payment = await guestPayment(prisma, current.bookingId);
    const hasPaymentProof = payment.proved;
    // It goes back the way it came. Typing a way only counts when the payment does not say.
    const refundProvider = String(payment.method || req.body?.refundProvider || "").trim().slice(0, 80);
    const refundReference = String(req.body?.refundReference || "").trim().slice(0, 160);
    const approvedRefundAmount = refundFor(payment.paid, current.policyRefundPercent);
    const requirements = validateAccommodationCancellationRequirements({
      to: nextStatus,
      decisionNote,
      policyEligible: current.policyEligible,
      hasPaymentProof,
      refundProvider,
      refundReference,
      approvedRefundAmount: nextStatus === "APPROVED" ? approvedRefundAmount : Number(current.refundAmount || 0),
    });
    if (!requirements.valid) return res.status(409).json({ error: requirements.error });

    if (nextStatus === "REFUNDED" && (await referenceUsed(prisma, refundReference))) return res.status(409).json({ error: USED_REFERENCE });
    // A full refund after a failed move is above the normal policy: whoever ran the move cannot also pay it out.
    let alone = false;
    if (current.policyRule === MOVE_FAILED && ["APPROVED", "REFUND_PENDING", "REFUNDED"].includes(nextStatus)) {
      const move = await prisma.bookingRelocation.findFirst({ where: { bookingId: current.bookingId, status: "REFUND_REQUIRED" }, orderBy: { id: "desc" }, select: { id: true, openedBy: true, fromOwnerId: true } });
      if (!move) return res.status(409).json({ error: "The move behind this refund is no longer open. Refuse this request." });
      ({ alone } = await secondPerson(prisma as any, Number(adminId), [
        move.openedBy,
        (await ownerWords(prisma, current.bookingId)).get(move.id)?.checkedBy,
        // No admin ran it: then whoever approves the refund does not also send it.
        startedBy(move.openedBy, current.userId, move.fromOwnerId) === "NOLSAF" || nextStatus === "APPROVED" ? null : current.approvedByAdminId,
      ], "You already had a hand in this refund, so another admin has to handle it."));
    }

    // Policy section 8.4: method-specific refund charges, computed once when
    // the refund joins the payment queue. Policy 10.2 keeps bookings made
    // before the charges policy exempt; the free-cancellation window stays a
    // true 100 percent refund.
    const charges = nextStatus === "REFUND_PENDING"
      ? refundCharges({ refund: Number(current.refundAmount || 0), provider: refundProvider, rule: current.policyRule, bookedAt: current.booking?.createdAt ?? null, bankCharges: Math.max(0, Number(req.body?.actualBankCharges) || 0) })
      : null;
    const chargesNote = charges
      ? (charges.exempt
        ? " No payment-channel or administrative charges apply to this refund."
        : ` Charges applied per the refund policy: card surcharge TZS ${charges.cardSurcharge.toLocaleString()}, bank charges TZS ${charges.bankCharges.toLocaleString()}, administrative charge TZS ${charges.adminCharge.toLocaleString()}. Net refund payable: TZS ${charges.netRefundAmount.toLocaleString()}.`)
      : "";

    const { ownerTemplate, shouldVoidAndCancel } = getOwnerSideEffects(
      nextStatus,
      current.status as AccommodationCancellationStatus,
    );

    const financial = ["APPROVED", "REFUND_PENDING", "REFUNDED"].includes(nextStatus);
    // Run all DB mutations atomically.
    const updated = await prisma.$transaction(async (tx) => {
      const changed = await tx.cancellationRequest.updateMany({
        where: { id, status: current.status },
        data: {
          ...(nextStatus ? { status: nextStatus, reviewedBy: adminId, reviewedAt: new Date() } : {}),
          ...(["NEED_INFO", "APPROVED", "REJECTED"].includes(nextStatus) ? { decisionNote } : {}),
          ...(nextStatus === "APPROVED" ? { approvedAt: new Date(), approvedByAdminId: adminId, refundAmount: approvedRefundAmount } : {}),
          ...(nextStatus === "REFUND_PENDING" ? { refundProvider, refundInitiatedAt: new Date(), refundChargesJson: charges as any } : {}),
          ...(nextStatus === "REFUNDED" ? { refundReference, refundedAt: new Date() } : {}),
        },
      });
      if (changed.count !== 1) throw new Error("CANCELLATION_STATE_CHANGED");
      // The refund left NoLSAF: take the matching share out of recognized revenue.
      if (nextStatus === "REFUNDED") await reverseAccommodationRefund(tx, id);
      if (nextStatus === "REFUNDED" && current.policyRule === MOVE_FAILED)
        await tx.bookingRelocation.updateMany({
          where: { bookingId: current.bookingId, active: true, status: "REFUND_REQUIRED" },
          data: { active: null, status: "CLOSED", closedAt: new Date(), closedBy: Number(adminId), revision: { increment: 1 } },
        });
      if (financial) await auditOrThrow(tx, req as any, `CANCELLATION_${nextStatus}`, "BOOKING", { status: current.status }, { requestId: id, status: nextStatus, rule: current.policyRule, amount: Number(nextStatus === "APPROVED" ? approvedRefundAmount : current.refundAmount || 0), ...(refundReference ? { refundReference } : {}), ...(alone ? { alone } : {}) }, current.bookingId);
      const request = await tx.cancellationRequest.findUniqueOrThrow({
        where: { id },
        select: {
          id: true,
          status: true,
          decisionNote: true,
          reviewedAt: true,
          reviewedBy: true,
          approvedAt: true,
          refundAmount: true,
          refundProvider: true,
          refundReference: true,
          refundInitiatedAt: true,
          refundedAt: true,
          refundChargesJson: true,
          userId: true,
          bookingCode: true,
        },
      });

      await tx.cancellationMessage.create({
        data: {
          cancellationRequestId: id,
          senderId: adminId,
          senderRole: "ADMIN",
          body: `${accommodationCancellationMessage(nextStatus, decisionNote)}${chargesNote}`.slice(0, 4000),
        },
      });

      // Money must never go back while the stay is still live: an older request
      // that was approved without closing its booking is closed here.
      const stillLive = ["REFUND_PENDING", "REFUNDED"].includes(nextStatus) && ["NEW", "CONFIRMED", "PENDING_CHECKIN"].includes(String(current.booking?.status));
      if ((shouldVoidAndCancel || stillLive) && current.booking) {
        // Void the check-in code so the owner cannot use it, then close the booking.
        // Only while it still works: a check-in at this very moment wins, and nothing here is kept.
        if (current.booking.code && current.booking.code.status === "ACTIVE") {
          const voided = await tx.checkinCode.updateMany({
            where: { id: current.booking.code.id, status: "ACTIVE" },
            data: {
              status: "VOID",
              voidReason: `Booking cancelled — cancellation request moved to ${nextStatus} by admin`,
              voidedAt: new Date(),
            },
          });
          if (voided.count !== 1) throw new Error("CANCELLATION_STATE_CHANGED");
        }
        if (current.booking.status !== "CANCELED") {
          await updateNoLsafBookingStatus(tx, current.booking.id, "CANCELED");
          await returnEntriesWithStay(tx, current.booking.id, current.createdAt);
        }
      }

      return request;
    }, {
      // This workflow contains only atomic database writes. Fifteen seconds
      // tolerates short database/commit stalls without masking sustained
      // contention behind an excessively long request.
      maxWait: 5_000,
      timeout: 15_000,
    });

    // A refund paid after the owner was already paid becomes a recovery of
    // the owner's share (owner policy 6.3.3). Never throws.
    if (nextStatus === "REFUNDED") {
      await recordRefundRecovery(id, adminId);
    }

    // Post-transaction side-effects: notify owner + real-time events.
    if (ownerTemplate && current.booking) {
      const ownerId = current.booking.property?.ownerId;
      const propertyTitle = current.booking.property?.title;
      const code = current.booking.code;

      if (ownerId) {
        try {
          await notifyOwner(ownerId, ownerTemplate, {
            bookingId: current.bookingId,
            bookingReference: customerBookingReference(current.bookingId),
            propertyTitle,
            requestId: id,
            newStatus: nextStatus,
            decisionNote: updated.decisionNote,
          });
        } catch {
          // ignore — notification failure must never block the response
        }
      }

      const io = req.app.get("io");
      if (io) {
        if (shouldVoidAndCancel && code) {
          io.to?.("admin")?.emit?.("admin:code:voided", { bookingId: current.bookingId });
        }
        if (ownerId) {
          io.to(`owner:${ownerId}`).emit("booking:cancellation_update", {
            bookingId: current.bookingId,
            bookingReference: customerBookingReference(current.bookingId),
            status: nextStatus,
            cancelled: shouldVoidAndCancel,
          });
        }
      }
    }

    // Notify the customer of the status change (best-effort).
    try {
      await notifyUser(updated.userId, "cancellation_status_update" as any, {
        requestId: updated.id,
        bookingCode: updated.bookingCode,
        status: updated.status,
        decisionNote: updated.decisionNote,
      });
    } catch {
      // ignore
    }

    return res.json({ item: updated });
  } catch (error: any) {
    if (error instanceof MoveConflict) return res.status(409).json({ error: error.message });
    if (error?.message === "CANCELLATION_STATE_CHANGED") {
      return res.status(409).json({ error: "This cancellation changed while you were reviewing it. Reload and try again." });
    }
    if (error?.code === "P2028") {
      return res.status(503).json({ error: "The database was temporarily busy. No cancellation change was completed; please retry." });
    }
    console.error("PATCH /admin/cancellations/:id error:", error);
    return res.status(500).json({ error: "Failed to update cancellation request" });
  }
}) as RequestHandler);

/**
 * POST /api/admin/cancellations/:id/messages
 * Body: { body: string, setStatus?: string }
 *
 * Messages are communication only. Status changes must use PATCH so the
 * authoritative transition checks and financial requirements cannot be bypassed.
 */
router.post("/:id/messages", limitCancellationMessages, (async (req: AuthedRequest, res) => {
  try {
    const adminUser = req.user;
    const adminRole = String((adminUser as any)?.role ?? "").toUpperCase();
    if (!adminUser || typeof adminUser.id !== "number" || !Number.isFinite(adminUser.id) || adminUser.id <= 0 || adminRole !== "ADMIN") {
      return res.status(401).json({ error: "Unauthorized" });
    }
    const adminId = adminUser.id;
    const id = Number(req.params.id);
    const body = String(req.body?.body || "").trim();
    if (!body) return res.status(400).json({ error: "Message body is required" });

    if (req.body?.setStatus) {
      return res.status(400).json({ error: "Status changes must use the enforced cancellation workflow" });
    }
    const current = await prisma.cancellationRequest.findUnique({
      where: { id },
      select: { id: true, userId: true, status: true, bookingCode: true },
    });
    if (!current) return res.status(404).json({ error: "Cancellation request not found" });
    if (FINAL_REQUEST.includes(current.status)) {
      return res.status(409).json({ error: "Messages are locked because this cancellation is final" });
    }

    const created = await prisma.cancellationMessage.create({
      data: {
        cancellationRequestId: id,
        senderId: adminId,
        senderRole: "ADMIN",
        body: body.slice(0, 4000),
      },
      select: { id: true, senderId: true, senderRole: true, body: true, createdAt: true },
    });

    // Notify customer (best-effort).
    try {
      await notifyUser(current.userId, "cancellation_message" as any, {
        requestId: current.id,
        bookingCode: current.bookingCode,
        status: current.status,
      });
    } catch {
      // ignore
    }

    return res.status(201).json({ message: created, status: current.status });
  } catch (error: any) {
    console.error("POST /admin/cancellations/:id/messages error:", error);
    return res.status(500).json({ error: "Failed to send message" });
  }
}) as RequestHandler);

export default router;


