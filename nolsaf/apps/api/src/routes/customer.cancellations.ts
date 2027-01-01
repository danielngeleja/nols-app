import { Router } from "express";
import type { RequestHandler } from "express";
import crypto from "crypto";
import { prisma } from "@nolsaf/prisma";
import { AuthedRequest, blockImpersonated, requireAuth } from "../middleware/auth.js";
import { audit, auditOrThrow } from "../lib/audit.js";
import { customerBookingReference, customerRecordReference } from "../lib/customerBookingReference.js";
import { notifyAdmins, notifyOwner } from "../lib/notifications.js";
import { limitCancellationLookup, limitCancellationSubmit, limitCancellationMessages } from "../middleware/rateLimit.js";
import { guestPayment, refundCharges, refundFor } from "../services/cancellationDesk.js";
import {
  askToCancel, cancelQuote, CancelRefused, canWithdraw, FINAL_REQUEST, OPEN_REQUEST, ownRequestId, ownStay, STAY_SELECT, staysToCancel, UNDECIDED, type Stay,
} from "../services/stayCancellation.js";

export const router = Router();
router.use(requireAuth as RequestHandler);
// Codes, reasons and money: never kept by a browser or anything between.
router.use(((_req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); }) as RequestHandler);

const NOT_FOUND = { error: "Booking not found for this code" };
const CONTACT = "Please contact us directly via email or phone for assistance with cancellations that don't meet our automated policy requirements.";
const normalizeCode = (input: unknown) => String(input || "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 64);
const requestReference = (id: number) => customerRecordReference("cancellation", id);

function fail(res: any, where: string, error: any, says: string) {
  if (error instanceof CancelRefused) return res.status(error.status).json({ error: error.message });
  console.error(`${where} error:`, error?.message || error);
  return res.status(500).json({ error: says });
}

/** By code, for the app. Someone else's code answers exactly like a code that does not exist. */
async function stayByCode(userId: number, code: string): Promise<Stay | null> {
  const codeHash = crypto.createHash("sha256").update(code).digest("hex");
  const found = await prisma.checkinCode.findFirst({ where: { OR: [{ code }, { codeHash }] }, select: { booking: { select: STAY_SELECT } } });
  return found?.booking && found.booking.userId === userId ? (found.booking as Stay) : null;
}

/** GET /stays: the guest's own stays that have not begun, each with what comes back if it is cancelled now. */
router.get("/stays", (async (req: AuthedRequest, res) => {
  try {
    return res.json({ items: await staysToCancel(prisma, req.user!.id) });
  } catch (error: any) {
    return fail(res, "GET /customer/cancellations/stays", error, "Your stays could not be read. Try again.");
  }
}) as RequestHandler);

/** GET /lookup?code=XXXX: the same answer for one typed code. Used by the app. */
router.get("/lookup", limitCancellationLookup, (async (req: AuthedRequest, res) => {
  try {
    const code = normalizeCode((req.query as any).code);
    if (!code) return res.status(400).json({ error: "Booking code is required" });
    const stay = await stayByCode(req.user!.id, code);
    if (!stay) return res.status(404).json(NOT_FOUND);
    const { eligibility, money, open } = await cancelQuote(prisma, stay);
    return res.json({
      booking: {
        id: stay.id, status: stay.status, createdAt: stay.createdAt, checkIn: stay.checkIn, checkOut: stay.checkOut,
        // A refund follows what was paid, so that is the amount shown beside it.
        totalAmount: money.paid || stay.totalAmount, bookingCode: stay.code?.code, codeStatus: stay.code?.status, property: stay.property,
      },
      eligibility, money,
      existingRequest: open ? { id: open.id, reference: requestReference(open.id), status: open.status, createdAt: open.createdAt } : null,
    });
  } catch (error: any) {
    return fail(res, "GET /customer/cancellations/lookup", error, "Failed to validate booking code");
  }
}) as RequestHandler);

/** POST /request { reference | code, reason?, confirmPolicy, percent? }. The percent is what the guest saw and agreed to. */
router.post("/request", blockImpersonated, limitCancellationSubmit, (async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id, { code: rawCode, reference, reason, confirmPolicy, percent } = req.body || {};
    const code = normalizeCode(rawCode);
    if (!code && !reference) return res.status(400).json({ error: "Booking code is required" });
    if (confirmPolicy !== true) return res.status(400).json({ error: "Please confirm the cancellation policy to proceed." });

    const stay = reference ? await ownStay(prisma, userId, String(reference).slice(0, 64)) : await stayByCode(userId, code);
    if (!stay) return res.status(404).json(NOT_FOUND);
    const { eligibility, open } = await cancelQuote(prisma, stay);
    if (open) return res.status(409).json({ error: "A cancellation request is already pending for this booking." });
    if (!eligibility.eligible) return res.status(400).json({ error: eligibility.reason, eligibility, contactEmail: "cancellation@nolsaf.com", contactMessage: CONTACT });
    if (percent !== undefined && Number(percent) !== eligibility.refundPercent)
      return res.status(409).json({ error: "The refund for this stay changed while this page was open. Look at the new amount, then decide.", code: "REFUND_CHANGED" });

    const created = await askToCancel(
      prisma, { userId, stay, reason: typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 2000) : null, percent: eligibility.refundPercent ?? 0, rule: eligibility.rule ?? null },
      (tx, id) => auditOrThrow(tx, req as any, "CANCELLATION_ASKED", "BOOKING", null, { requestId: id, percent: eligibility.refundPercent, rule: eligibility.rule }, stay.id),
    );
    void notifyAdmins("cancellation_submitted" as any, {
      requestId: created.id, bookingId: stay.id, bookingCode: stay.code?.code, userId, policyEligible: created.policyEligible, policyRefundPercent: created.policyRefundPercent, policyRule: created.policyRule,
    });
    return res.status(201).json({
      request: { ...created, reference: requestReference(created.id) }, eligibility,
      message: "Cancellation request submitted. Our team will review it according to the cancellation policy.",
    });
  } catch (error: any) {
    return fail(res, "POST /customer/cancellations/request", error, "Failed to submit cancellation request");
  }
}) as RequestHandler);

const STAY_OF_REQUEST = { checkIn: true, checkOut: true, status: true, property: { select: { title: true, regionName: true, city: true, district: true } } } as const;
const REQUEST = {
  id: true, status: true, bookingId: true, bookingCode: true, reason: true, decisionNote: true, policyEligible: true, policyRefundPercent: true, policyRule: true,
  refundAmount: true, refundProvider: true, refundReference: true, refundInitiatedAt: true, refundedAt: true, createdAt: true, updatedAt: true,
} as const;

/** GET /: the guest's own requests, newest first. */
router.get("/", (async (req: AuthedRequest, res) => {
  try {
    const items = await prisma.cancellationRequest.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: "desc" }, take: 100, select: { ...REQUEST, booking: { select: STAY_OF_REQUEST } } });
    return res.json({ items: items.map((item) => ({ ...item, reference: requestReference(item.id) })) });
  } catch (error: any) {
    return fail(res, "GET /customer/cancellations", error, "Failed to fetch cancellation requests");
  }
}) as RequestHandler);

/** GET /:id: one request with its messages and its money. */
router.get("/:id", (async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id, id = await ownRequestId(prisma, userId, req.params.id);
    const item = id && await prisma.cancellationRequest.findFirst({
      where: { id, userId },
      select: {
        ...REQUEST, approvedAt: true, refundChargesJson: true, booking: { select: { ...STAY_OF_REQUEST, createdAt: true, totalAmount: true } },
        messages: { orderBy: { createdAt: "asc" }, select: { id: true, senderId: true, senderRole: true, body: true, createdAt: true } },
      },
    });
    if (!item) return res.status(404).json({ error: "Cancellation request not found" });
    const { refundChargesJson, messages, ...rest } = item, payment = await guestPayment(prisma, item.bookingId);
    const refund = item.refundAmount == null ? refundFor(payment.paid, item.policyRefundPercent) : Number(item.refundAmount);
    const kept = refundChargesJson as ReturnType<typeof refundCharges> | null, charges = kept ?? refundCharges({ refund, provider: payment.method, rule: item.policyRule, bookedAt: item.booking.createdAt });
    return res.json({
      item: {
        ...rest, reference: requestReference(item.id), stay: customerBookingReference(item.bookingId), canWithdraw: canWithdraw(item),
        money: {
          paid: payment.paid, percent: item.policyRefundPercent ?? 0, refund, card: charges.cardSurcharge, admin: charges.adminCharge, bank: charges.bankCharges, back: charges.netRefundAmount,
          transferFee: !kept && refund > 0 && !charges.exempt && charges.channel !== "CARD",
        },
        // The guest sees "NoLSAF", never which member of staff wrote.
        messages: messages.map((one) => ({ ...one, senderId: one.senderId === userId ? userId : 0 })),
      },
    });
  } catch (error: any) {
    return fail(res, "GET /customer/cancellations/:id", error, "Failed to fetch cancellation request");
  }
}) as RequestHandler);

/** POST /:id/withdraw: the guest is coming after all. Only while NoLSAF has not decided. */
router.post("/:id/withdraw", blockImpersonated, limitCancellationMessages, (async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id, id = await ownRequestId(prisma, userId, req.params.id);
    const item = id && await prisma.cancellationRequest.findFirst({
      where: { id, userId }, select: { id: true, status: true, bookingId: true, policyRule: true, booking: { select: { property: { select: { ownerId: true, title: true } } } } },
    });
    if (!item) return res.status(404).json({ error: "Cancellation request not found" });
    if (!canWithdraw(item)) return res.status(409).json({ error: FINAL_REQUEST.includes(item.status) ? "This request is already closed." : "NoLSAF already decided on this request, so it cannot be taken back here. Write to us below." });
    // Only the state we read: an approval at the same moment wins.
    const changed = await prisma.cancellationRequest.updateMany({ where: { id: item.id, userId, status: { in: UNDECIDED } }, data: { status: "WITHDRAWN" } });
    if (changed.count !== 1) return res.status(409).json({ error: "NoLSAF just decided on this request. Open it again to see the answer." });
    await audit(req as any, "CANCELLATION_TAKEN_BACK", "BOOKING", { status: item.status }, { requestId: item.id, status: "WITHDRAWN" }, item.bookingId);
    // The owner only heard about it once a review had begun.
    const property = item.booking.property;
    if (item.status !== "SUBMITTED" && property.ownerId) void notifyOwner(property.ownerId, "cancellation_withdrawn", { bookingId: item.bookingId, bookingReference: customerBookingReference(item.bookingId), propertyTitle: property.title });
    return res.json({ ok: true, status: "WITHDRAWN" });
  } catch (error: any) {
    return fail(res, "POST /customer/cancellations/:id/withdraw", error, "The request could not be taken back. Try again.");
  }
}) as RequestHandler);

/** POST /:id/messages { body } */
router.post("/:id/messages", blockImpersonated, limitCancellationMessages, (async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id, body = String(req.body?.body || "").trim();
    if (!body) return res.status(400).json({ error: "Message body is required" });
    const id = await ownRequestId(prisma, userId, req.params.id);
    const request = id && await prisma.cancellationRequest.findFirst({ where: { id, userId }, select: { id: true, status: true, bookingId: true, bookingCode: true } });
    if (!request) return res.status(404).json({ error: "Cancellation request not found" });
    if (!OPEN_REQUEST.includes(request.status)) return res.status(409).json({ error: "Messages are locked because this cancellation is final" });

    const created = await prisma.cancellationMessage.create({
      data: { cancellationRequestId: request.id, senderId: userId, senderRole: "USER", body: body.slice(0, 4000) }, select: { id: true, senderId: true, senderRole: true, body: true, createdAt: true },
    });
    // The guest answered what was asked, so the request is back with the reviewer.
    if (request.status === "NEED_INFO") await prisma.cancellationRequest.updateMany({ where: { id: request.id, status: "NEED_INFO" }, data: { status: "REVIEWING" } }).catch(() => {});
    void notifyAdmins("cancellation_message" as any, { requestId: request.id, bookingId: request.bookingId, bookingCode: request.bookingCode, userId });
    return res.status(201).json({ message: created });
  } catch (error: any) {
    return fail(res, "POST /customer/cancellations/:id/messages", error, "Failed to send message");
  }
}) as RequestHandler);

export default router;
