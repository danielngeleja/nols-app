import { entryMoney, settleOrder, tellGuest, withEntryMoney } from "../lib/eventEntries.js";
import { callbackTrace } from "../lib/security/callbackEvidence.js";
// apps/api/src/routes/webhooks.payments.ts
import { Router } from "express";
import { prisma } from "@nolsaf/prisma";

/** Read the global referral credit rate from SystemSetting (default 0.35%). */
async function getReferralCreditRate(): Promise<number> {
  try {
    const s = await prisma.systemSetting.findUnique({
      where: { id: 1 },
      select: { referralCreditPercent: true },
    });
    const v = Number(s?.referralCreditPercent ?? NaN);
    // Stored as decimal (e.g. 0.0035 = 0.35%) — use directly as rate
    if (Number.isFinite(v) && v > 0 && v <= 1) return v;
  } catch { /* fallback */ }
  return 0.0035; // 0.35% fallback only when DB is unavailable
}
import { makeQR } from "../lib/qr.js";
import bodyParser from "body-parser"; // for raw parser here
import { invalidateOwnerReports } from "../lib/cache.js";
import { sendSms } from "../lib/sms.js";
import { sendMail } from "../lib/mailer.js";
import { getBookingReceivedEmail, getTourBookingConfirmedEmail, getGroupStayConfirmedEmail, getOwnerNewBookingEmail, getOperatorTourBookedEmail } from "../lib/bookingEmailTemplates.js";
import { generateBookingTicketPdf } from "../lib/pdfDocuments.js";
import { stayBookingStyle } from "../lib/stayBookingStyle.js";
import { notifyAdmins, notifyUser } from "../lib/notifications.js";
import { notifyAgencyPartnerAboutGroup } from "../lib/salesAgencyGroups.js";
import { allocateReceiptNumber } from "../lib/documentSequence.js";
import crypto from "crypto";
import { generateBookingCodeForBooking } from "../lib/bookingCodeService.js";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { safeEq } from "../lib/signature.js";
import { normalizePhone } from "../lib/azampay.helpers.js";
import { ensurePaidGroupStayAvailabilityBlock } from "../lib/groupStayAvailabilityBlocks.js";
import { markNrmsPaymentFailed, reconcileNrmsPaymentAndAccrue } from "../lib/nrmsBilling.js";
import { accrueMarketplaceSalesCommission } from "../lib/salesCommission.js";
import { confirmNoLsafBooking, MARKETPLACE_CONNECT_TX_OPTIONS } from "../lib/nolsafMarketplaceNrms.js";
import { customerBookingReference } from "../lib/customerBookingReference.js";
import { releaseFailedBookingPayment } from "../lib/bookingPaymentAttempt.js";
import { recognizeGroupStayRevenue, recognizeInvoiceRevenue, recognizeTourRevenue, REVENUE_TX_OPTIONS } from "../lib/revenueRecognition.js";
import { adminRecordReference } from "../lib/adminRecordReference.js";
import { startPaidRidesNow } from "../lib/rideNow.js";
import { failRidePayment, rideOfPayment, settleRidePayment } from "../lib/rideAddon.js";
import {
  expectedInvoicePaymentAmount,
  isPaymentAmountWithinTolerance,
  PaymentAmountMismatchError,
} from "../lib/paymentAmount.js";
import { refusalCode } from "../lib/payRefusal.js";

const router = Router();

// Webhooks are authenticated via signature, but still rate-limit to reduce abuse/DoS.
const webhookLimiter = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { ok: false, error: "Too many requests" },
});

async function notifyOwnerInvoicePaid(params: {
  ownerId: number;
  invoiceId: number;
  bookingId: number;
  receiptNumber?: string | null;
  propertyTitle?: string | null;
  checkIn?: Date | string | null;
  checkOut?: Date | string | null;
  amount?: number | null;
}) {
  const { ownerId, invoiceId, bookingId, receiptNumber, propertyTitle, checkIn, checkOut, amount } = params;
  if (!ownerId) return;

  const title = "New paid booking";
  const bookingReference = customerBookingReference(bookingId);
  const body =
    `Booking ${bookingReference} has been paid` +
    (propertyTitle ? ` for ${propertyTitle}` : "") +
    (receiptNumber ? `. Receipt: ${receiptNumber}` : ".") +
    (checkIn ? ` Check-in: ${new Date(checkIn).toISOString().slice(0, 10)}` : "") +
    (checkOut ? ` Check-out: ${new Date(checkOut).toISOString().slice(0, 10)}` : "") +
    (amount ? ` Amount: ${Number(amount).toLocaleString()} TZS` : "");

  let already = false;
  try {
    // Best-effort idempotency via JSON path. If DB doesn't support this filter, we'll fallback.
    const existing = await prisma.notification.findFirst({
      where: {
        ownerId,
        type: "invoice",
        meta: { path: "$.invoiceId", equals: invoiceId } as any,
      } as any,
      select: { id: true },
    });
    already = !!existing;
  } catch {
    already = false;
  }

  let createdId: number | null = null;
  if (!already) {
    try {
      const n = await prisma.notification.create({
        data: {
          ownerId,
          userId: ownerId, // also populate userId for future-proofing
          title,
          body,
          type: "invoice",
          meta: {
            kind: "invoice_paid",
            invoiceId,
            bookingId,
            bookingReference,
            actionUrl: `/owner/bookings/checked-in/${bookingReference}`,
          },
        },
        select: { id: true },
      });
      createdId = Number(n.id);
    } catch {
      // non-fatal
    }

    // Email + SMS to the owner — so they know to prepare, not only at disbursement.
    // Gated on !already so duplicate webhooks don't re-notify.
    try {
      const [owner, booking] = await Promise.all([
        prisma.user.findUnique({ where: { id: ownerId }, select: { email: true, phone: true, name: true, fullName: true } }),
        prisma.booking.findUnique({ where: { id: bookingId }, select: { guestName: true, roomsQty: true, property: { select: { roomsSpec: true } } } }),
      ]);
      const ownerName = owner?.fullName || owner?.name || "there";
      if (owner?.email) {
        const { subject, html } = getOwnerNewBookingEmail({
          ownerName,
          propertyName: propertyTitle || "your property",
          guestName: booking?.guestName || undefined,
          checkIn: checkIn || new Date(),
          checkOut: checkOut || new Date(),
          roomsQty: Number(booking?.roomsQty ?? 1),
          bookingStyle: stayBookingStyle(booking?.property?.roomsSpec),
          netPayout: amount ?? null,
          bookingId,
        });
        await sendMail(owner.email, subject, html, undefined, { replyTo: "support@nolsaf.com" });
      }
      if (owner?.phone) {
        const smsText =
          `New booking!\n` +
          `Booking ${bookingReference}` + (propertyTitle ? ` at ${String(propertyTitle).slice(0, 40)}` : "") + `\n` +
          (checkIn ? `Check-in: ${new Date(checkIn).toISOString().slice(0, 10)}\n` : "") +
          (amount ? `Your payout: ${Number(amount).toLocaleString("en-US")} TZS\n` : "") +
          `support@nolsaf.com`;
        await sendSms(owner.phone, smsText);
      }
    } catch (notifyErr) {
      console.error(`[Owner] Failed to email/SMS new booking ${bookingId}:`, (notifyErr as any)?.message ?? notifyErr);
    }
  }

  const io = (global as any).io;
  if (io) {
    // Targeted: owners can join owner room; payload has no sensitive data.
    io.to(`owner:${ownerId}`).emit("owner:bookings:updated", { bookingId, invoiceId });
    io.to(`owner:${ownerId}`).emit("notification:new", { id: createdId, title, type: "invoice" });
    // Backward-compat: some owner pages don't join rooms yet; broadcast a lightweight refresh signal.
    io.emit("owner:bookings:updated", { bookingId, invoiceId });
  }

}

async function notifyAdminsInvoicePaid(params: {
  invoiceId: number;
  invoiceNumber?: string | null;
  bookingId: number;
  ownerId?: number | null;
  receiptNumber?: string | null;
  propertyTitle?: string | null;
  totalPaid?: number | null;
  ownerPayout?: number | null;
  commissionAmount?: number | null;
  transportFare?: number | null;
  currency?: string | null;
}) {
  const {
    invoiceId,
    invoiceNumber,
    bookingId,
    ownerId,
    receiptNumber,
    propertyTitle,
    totalPaid,
    ownerPayout,
    commissionAmount,
    transportFare,
    currency,
  } = params;

  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", isDisabled: { not: true } },
    select: { id: true },
  });
  if (!admins.length) return;

  const fmt = (v?: number | null) =>
    typeof v === "number" && Number.isFinite(v) ? `${Math.round(v).toLocaleString()} ${currency || "TZS"}` : null;

  const title = "Invoice paid";
  const body =
    `${invoiceNumber ? `Invoice ${invoiceNumber}` : `Invoice #${invoiceId}`} paid` +
    ` for Booking #${bookingId}` +
    (propertyTitle ? ` (${propertyTitle})` : "") +
    (receiptNumber ? `. Receipt: ${receiptNumber}` : ".") +
    (fmt(totalPaid) ? ` Customer paid: ${fmt(totalPaid)}.` : "") +
    (fmt(ownerPayout) ? ` Owner payout: ${fmt(ownerPayout)}.` : "") +
    (fmt(commissionAmount) ? ` NoLSAF commission: ${fmt(commissionAmount)}.` : "") +
    (fmt(transportFare) ? ` Transport: ${fmt(transportFare)}.` : "") +
    (ownerId ? ` OwnerId: ${ownerId}.` : "");

  try {
    await prisma.notification.createMany({
      data: admins.map((a) => ({
        userId: a.id,
        title,
        body,
        type: "invoice",
        meta: {
          kind: "invoice_paid_admin",
          invoiceId,
          invoiceNumber: invoiceNumber ?? null,
          bookingId,
          ownerId: ownerId ?? null,
          receiptNumber: receiptNumber ?? null,
          propertyTitle: propertyTitle ?? null,
          totals: {
            customerPaid: totalPaid ?? null,
            ownerPayout: ownerPayout ?? null,
            commission: commissionAmount ?? null,
            transport: transportFare ?? null,
            currency: currency ?? "TZS",
          },
          actionUrl: "/admin/invoices",
        },
      })),
    });
  } catch {
    // Best-effort.
  }
}

// raw parser just for webhooks
router.use(bodyParser.raw({ type: "*/*", limit: "1mb" }));

// Receipt numbers come from lib/documentSequence (the document_sequence table).
// The old local nextReceiptNumber() derived them from COUNT(*) WHERE status='PAID',
// which collided on the unique index and was copy-pasted into three files.

async function ensurePaidBookingReady(bookingId: number) {
  // Preserve the webhook's historical idempotency: a late/replayed payment
  // notification must never attempt to revive a cancelled accommodation.
  const current = await prisma.booking.findUnique({ where: { id: bookingId }, select: { status: true } });
  if (!current || current.status === "CANCELED") return;
  const booking = await prisma.$transaction((tx: any) => confirmNoLsafBooking(tx, bookingId), MARKETPLACE_CONNECT_TX_OPTIONS);
  if (!booking) return;
  if (["CONFIRMED", "PENDING_CHECKIN", "CHECKED_IN", "CHECKED_OUT"].includes(booking.status)) {
    await generateBookingCodeForBooking(bookingId);
    // A report opened before the provider callback should rejoin the normal
    // code-delivery queue once settlement succeeds. A support-case failure
    // must never interrupt the paid invoice's confirmation or notifications.
    try {
      const pendingCase = await prisma.bookingPaymentCase.findUnique({ where: { bookingId }, select: { id: true, status: true } });
      if (pendingCase && ["UNVERIFIED_REPORT", "OPEN", "AWAITING_PROVIDER"].includes(pendingCase.status)) {
        const moved = await prisma.bookingPaymentCase.updateMany({
          where: { id: pendingCase.id, status: pendingCase.status }, data: { status: "CODE_READY" },
        });
        if (moved.count === 1) await prisma.bookingPaymentCaseEvent.create({ data: {
          caseId: pendingCase.id, type: "PAYMENT_SETTLED", actorRole: "SYSTEM",
          note: "The normal payment settlement path confirmed the booking and issued a code. Check secure delivery.",
        } });
      }
    } catch (error: any) {
      console.error("[booking-payment-case] post-settlement case sync failed", { bookingId, message: error?.message });
    }
  }
}

async function notifyTravellerInvoicePaid(updatedInvoice: any, sourceInvoice: any, confirmedAmount?: number) {
  let context = { refCode: "?", guestEmail: false, guestPhone: false };
  try {
    const booking = sourceInvoice.booking;
    const bookingId = Number(updatedInvoice.bookingId ?? booking?.id);
    if (!Number.isFinite(bookingId) || bookingId <= 0 || !booking) return;

    const guestEmail = booking.guestEmail || booking.user?.email || null;
    const guestPhone = booking.guestPhone || booking.user?.phone || null;
    if (!guestEmail && !guestPhone) return;

    const currency = booking.property?.currency || "TZS";
    const totalPaid = Number.isFinite(Number(confirmedAmount))
      ? Number(confirmedAmount)
      : Number(updatedInvoice.total ?? updatedInvoice.netPayable ?? booking.totalAmount ?? 0);
    const guestName = booking.guestName || booking.user?.name || "Guest";
    const roomsQty = Math.max(1, Number((booking as any).roomsQty ?? 1));
    const code = await generateBookingCodeForBooking(bookingId);
    const bookingCode = code.code;
    const refCode = bookingCode;
    context = { refCode, guestEmail: !!guestEmail, guestPhone: !!guestPhone };

    const stay = {
      guestName,
      propertyName: String(booking.property?.title || "your property"),
      bookingCode,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      totalAmount: totalPaid,
      bookingStyle: stayBookingStyle(booking.property?.roomsSpec),
    };

    const { subject, html } = getBookingReceivedEmail({
      ...stay,
      bookingId,
      roomsQty,
    });

    if (guestEmail) {
      // The code is in the email itself, so a PDF problem must not stop it.
      const pdf = await generateBookingTicketPdf({
        ...stay,
        guestPhone,
        propertyLocation: [booking.property?.city, booking.property?.district, booking.property?.regionName].filter(Boolean).join(", ") || null,
        rooms: roomsQty,
        currency,
        paidAt: updatedInvoice.paidAt ?? new Date(),
        receiptNumber: updatedInvoice.receiptNumber ?? null,
      }).catch((error: any) => {
        console.warn("[PAYMENT_CONFIRMED] Booking PDF failed; the email is still sent:", error?.message || String(error));
        return null;
      });
      await sendMail(guestEmail, subject, html,
        pdf ? [{ filename: `NoLSAF-Booking-${refCode}.pdf`, content: pdf }] : undefined,
        { replyTo: "bookings@nolsaf.com" });
    }

    if (guestPhone) {
      const ci = new Date(booking.checkIn).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
      const co = new Date(booking.checkOut).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
      const smsText =
        `Payment confirmed!\n` +
        `Ref: ${refCode}\n` +
        `Property: ${String(booking.property?.title || "").slice(0, 40)}\n` +
        `Check-in: ${ci}\n` +
        `Check-out: ${co}\n` +
        `Paid: ${currency} ${totalPaid.toLocaleString("en-US")}\n` +
        `Show your ref code on arrival. support@nolsaf.com`;
      await sendSms(guestPhone, smsText);
    }
  } catch (confirmErr) {
    console.error(
      `[PAYMENT_CONFIRMED] Guest notification FAILED for booking ${sourceInvoice.booking?.id ?? "?"} ` +
      `(invoiceId=${sourceInvoice.id}, refCode=${context.refCode}). ` +
      `guestEmail=${context.guestEmail ? "set" : "none"}, guestPhone=${context.guestPhone ? "set" : "none"}. ` +
      `Error: ${(confirmErr as any)?.message ?? String(confirmErr)}`
    );
  }
}

export async function markInvoicePaid(invId: number, method: string, paymentRef: string, phoneNumber?: string, provider?: string, transactionId?: string, confirmedAmount?: number) {
  const inv = await prisma.invoice.findUnique({
    where: { id: invId },
    include: { booking: { include: { property: true, user: true } } },
  });
  if (!inv) throw new Error("invoice not found");
  if (inv.status === "PAID") {
    await ensurePaidBookingReady(inv.bookingId);
    return inv;
  }

  const entries = await entryMoney(inv.bookingId);

  // This helper is called by webhooks and background reconciliation. Validate
  // here as the final safety boundary so no caller can accidentally bypass the
  // provider amount check and settle an underpayment as the full invoice.
  if (confirmedAmount != null) {
    const expectedAmount = expectedInvoicePaymentAmount({ ...(inv as any), entryMoney: entries });
    const receivedAmount = Math.round(Number(confirmedAmount));
    if (!isPaymentAmountWithinTolerance(receivedAmount, expectedAmount)) {
      throw new PaymentAmountMismatchError(expectedAmount, receivedAmount);
    }
  }

  // Determine payment method from provider or method parameter
  const finalPaymentMethod = provider || method || inv.paymentMethod || "AZAMPAY";

  // Claim the invoice atomically, then build the receipt for whoever won.
  //
  // The status read above is a read, not a lock: the AzamPay webhook and an
  // admin's manual mark-paid can both pass it for the same invoice and both
  // go on to run the settlement side effects (commission accrual, guest email,
  // SMS, transport publish). Only the writer whose conditional update actually
  // matches a row is allowed to continue.
  //
  // The receipt number comes from the document_sequence allocator, so it is
  // unique by construction and cannot collide on invoice.receiptNumber the way
  // the old COUNT(*) derivation could. Allocating before the claim means a lost
  // claim burns a number; that is the documented, accepted gap.
  const receiptNumber = inv.receiptNumber ?? await allocateReceiptNumber();

  const payload = JSON.stringify({
    receipt: receiptNumber,
    invoice: inv.invoiceNumber,
    // Receipt/QR should reflect what the customer actually paid.
    amount: Number((inv as any).total ?? inv.netPayable) + entries,
    property: inv.booking.property?.title,
    bookingId: inv.bookingId,
    issuedAt: inv.issuedAt,
    ref: paymentRef,
    phoneNumber: phoneNumber || null,
    provider: provider || method,
  });
  const { png, payload: qrPayload } = await makeQR(payload);

  // The claim and the revenue record commit together (lib/revenueRecognition).
  const claimed = await prisma.$transaction(async (tx: any) => {
    const result = await tx.invoice.updateMany({
      where: { id: invId, status: { not: "PAID" } },
      data: {
        status: "PAID",
        paidBy: null, // webhook/system
        paidAt: new Date(),
        paymentMethod: finalPaymentMethod,
        paymentRef: paymentRef || inv.paymentRef,
        checkoutSessionId: transactionId || inv.checkoutSessionId,
        payerPhone:        phoneNumber  || inv.payerPhone,
        receiptNumber,
        receiptQrPayload: qrPayload,
        receiptQrPng: png,
      },
    });
    if (result.count === 1) {
      await settleOrder(tx, invId);
      await recognizeInvoiceRevenue(tx, invId, { priorStatus: inv.status });
    }
    return result;
  }, REVENUE_TX_OPTIONS);

  let updated: any = null;
  if (claimed.count === 0) {
    // Another settlement path won between our read and our write. It owns the
    // side effects; we only make sure the booking is ready and return current state.
    await ensurePaidBookingReady(inv.bookingId);
    return await prisma.invoice.findUnique({ where: { id: invId }, include: { booking: true } }) ?? inv;
  }

  updated = await prisma.invoice.findUniqueOrThrow({ where: { id: invId }, include: { booking: true } });
  await prisma.$transaction((tx: any) => accrueMarketplaceSalesCommission(tx, updated.id)).catch((error: any) => {
    console.warn("[sales commission] Marketplace accrual deferred:", error?.message || String(error));
  });

  // A public booking is only confirmed after payment succeeds, and the check-in
  // code must exist before it appears in My Bookings.
  await ensurePaidBookingReady(updated.bookingId);
  await notifyTravellerInvoicePaid(updated, inv, confirmedAmount);
  await tellGuest(updated.bookingId);

  // If the booking included scheduled transport, publish it to drivers now.
  try {
    const bookingId = Number(updated.bookingId);
    if (Number.isFinite(bookingId) && bookingId > 0) {
      const pending = await prisma.transportBooking.findMany({
        where: {
          paymentRef: `BOOKING:${bookingId}`,
          status: "PAYMENT_PENDING",
        },
        select: {
          id: true,
          vehicleType: true,
          scheduledDate: true,
          fromAddress: true,
          toAddress: true,
          amount: true,
        },
      });

      if (pending.length) {
        const activated = await prisma.transportBooking.updateMany({
          where: {
            paymentRef: `BOOKING:${bookingId}`,
            status: "PAYMENT_PENDING",
          },
          data: {
            status: "PENDING_ASSIGNMENT",
            paymentStatus: "PAID",
            paymentMethod: updated.paymentMethod ?? method ?? null,
            paymentRef: updated.paymentRef ?? paymentRef ?? `BOOKING:${bookingId}`,
          },
        });

        // NOTE: do not broadcast transport offers here.
        // The transport auto-dispatch worker issues targeted offers (top drivers) based on live locations.

        if (activated.count) await startPaidRidesNow(pending.map((ride) => ride.id));
      }
    }
  } catch (e) {
    console.warn("Failed to activate scheduled transport booking on invoice paid:", e);
  }

  await invalidateOwnerReports(updated.ownerId);
  // Notify owner ASAP (in-app notification + realtime refresh)
  try {
    await notifyOwnerInvoicePaid({
      ownerId: updated.ownerId,
      invoiceId: updated.id,
      bookingId: updated.bookingId,
      receiptNumber: updated.receiptNumber,
      propertyTitle: (inv as any).booking?.property?.title ?? null,
      checkIn: (inv as any).booking?.checkIn ?? null,
      checkOut: (inv as any).booking?.checkOut ?? null,
      // Notify owners with the amount they actually receive.
      amount:
        (updated as any).netPayable != null
          ? Number((updated as any).netPayable)
          : null,
    });
  } catch {}

  // Notify admins (classified breakdown: customer paid vs payout vs commission vs transport)
  try {
    const bookingAny = (inv as any).booking;
    await notifyAdminsInvoicePaid({
      invoiceId: updated.id,
      invoiceNumber: updated.invoiceNumber ?? null,
      bookingId: updated.bookingId,
      ownerId: updated.ownerId,
      receiptNumber: updated.receiptNumber ?? null,
      propertyTitle: bookingAny?.property?.title ?? null,
      totalPaid: (updated as any).total != null ? Number((updated as any).total) : null,
      ownerPayout: (updated as any).netPayable != null ? Number((updated as any).netPayable) : null,
      commissionAmount:
        (updated as any).commissionAmount != null ? Number((updated as any).commissionAmount) : null,
      transportFare: bookingAny?.transportFare != null ? Number(bookingAny.transportFare) : null,
      currency: "TZS",
    });
  } catch {}
  // Best-effort: create a payout record so paid invoices show up in payouts views.
  try {
    if ((prisma as any).payout) {
      const b = (updated as any).booking;
      await (prisma as any).payout.create({
        data: {
          invoiceId: updated.id,
          invoiceNumber: updated.invoiceNumber ?? null,
          tripCode: b?.tripCode ?? b?.code ?? null,
          paidAt: updated.paidAt ?? new Date(),
          paymentMethod: updated.paymentMethod ?? null,
          paymentRef: updated.paymentRef ?? null,
          gross: (updated as any).total ?? null,
          commissionAmount: (updated as any).commissionAmount ?? null,
          netPaid: (updated as any).netPayable ?? null,
          ownerId: updated.ownerId ?? null,
          driverId: b?.driverId ?? null,
          receiptNumber: updated.receiptNumber ?? null,
          createdAt: new Date(),
        },
      });
    }
  } catch (err) {
    console.warn('create payout (webhook) skipped or failed:', String(err));
  }
  // real-time toast for admins
  // Access io from global context (set in index.ts)
  const io = (global as any).io;
  if (io) {
    io.emit("admin:invoice:paid", {
      invoiceId: updated.id,
      ownerId: updated.ownerId,
      bookingId: updated.bookingId,
      receiptNumber: updated.receiptNumber ?? null,
      totalPaid: (updated as any).total ?? null,
      ownerPayout: (updated as any).netPayable ?? null,
      commissionAmount: (updated as any).commissionAmount ?? null,
      transportFare: (inv as any).booking?.transportFare ?? null,
    });
    
    // Emit referral credit update if booking belongs to a referred user
    try {
      const booking = updated.booking;
      if (booking?.userId) {
        // Check if this user was referred by a driver
        const user = await prisma.user.findUnique({
          where: { id: booking.userId },
          select: { referredBy: true, role: true }
        });
        
        if (user?.referredBy) {
          // Only emit for CUSTOMER/USER roles (they earn credits)
          if (user.role === 'CUSTOMER' || user.role === 'USER') {
            const bookingAmount = Number(updated.total || updated.netPayable || 0);
            const creditRate = await getReferralCreditRate();
            const creditsEarned = Math.round(bookingAmount * creditRate);
            io.to(`user:${booking.userId}`).emit('credits-earned', {
              message: `You earned ${creditsEarned.toLocaleString()} TZS credits from a booking!`,
              referralData: {
                userId: booking.userId,
                bookingId: booking.id,
                amount: bookingAmount,
                creditsEarned,
              }
            });
            
            // Emit referral update to refresh dashboard
            io.to(`driver:${user.referredBy}`).emit('referral-update', {
              driverId: user.referredBy,
              timestamp: Date.now(),
              action: 'credits_earned',
            });
          }
        }
      }
    } catch (e) {
      console.warn('Failed to emit referral credit update', e);
    }
  }

  return updated;
}

/** Helper: number close enough
 * Allows up to 1% drift OR 10 TZS absolute (whichever is larger), but never more than 500 TZS.
 * This catches legitimate rounding differences from payment gateways while blocking
 * deliberate underpayment of meaningful amounts. */
function near(a: number, b: number): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return false;
  const percentTolerance = b * 0.01;          // 1% of expected
  const absTolerance = Math.min(Math.max(percentTolerance, 10), 500); // clamp: 10–500 TZS
  return Math.abs(a - b) <= absTolerance;
}

/**
 * Record an expected-vs-received difference on the payment event and alert admins.
 *
 * `near()` accepts up to 1% short (capped at 500 TZS) so gateway rounding does not
 * block a real payment. That is reasonable, but absorbing the difference without a
 * trace is not: it is money that was expected and never arrived, invisible to every
 * report. The delta goes into PaymentEvent.payload (already Json, so no schema
 * change) and raises an admin notification.
 *
 * `outcome` is "absorbed" when the payment was settled anyway, "held" when it was
 * outside tolerance and deliberately not settled.
 */
async function adminPaymentAlertExists(notificationKind: string, paymentEventId: number): Promise<boolean> {
  try {
    return !!(await prisma.notification.findFirst({
      where: {
        userId: null,
        ownerId: null,
        AND: [
          { meta: { path: "$.paymentEventId", equals: paymentEventId } as any },
          { meta: { path: "$.notificationKind", equals: notificationKind } as any },
        ],
      } as any,
      select: { id: true },
    }));
  } catch {
    // Alerting remains best-effort; a query failure must not block settlement.
    return false;
  }
}

export async function recordPaymentVariance(
  paymentEventId: number,
  expected: number,
  received: number,
  target: string,
  outcome: "absorbed" | "held" = "absorbed"
): Promise<void> {
  const shortfall = Math.round(expected - received);
  if (outcome === "absorbed" && shortfall === 0) return; // exact payment, nothing to record

  try {
    const current = await prisma.paymentEvent.findUnique({
      where: { id: paymentEventId },
      select: { payload: true },
    });
    const basePayload =
      current?.payload && typeof current.payload === "object" && !Array.isArray(current.payload)
        ? (current.payload as any)
        : {};
    await prisma.paymentEvent.update({
      where: { id: paymentEventId },
      data: {
        payload: {
          ...basePayload,
          variance: { expected, received, shortfall, outcome, recordedAt: new Date().toISOString() },
        },
      },
    });
  } catch (e: any) {
    console.error(`[PAYMENT] Failed to record variance on event ${paymentEventId}:`, e?.message ?? e);
  }

  try {
    const notificationKind = outcome === "held" ? "payment_amount_mismatch" : "payment_shortfall_absorbed";
    if (!(await adminPaymentAlertExists(notificationKind, paymentEventId))) {
      await notifyAdmins(notificationKind, {
        paymentEventId,
        target,
        expected,
        received,
        shortfall,
        actionUrl: outcome === "held" ? "/admin/payments?view=lost" : "/admin/payments?view=in",
      });
    }
  } catch {
    // Notification failure must never block settlement.
  }
}

type GroupBookingDepositTarget = {
  id: number;
  userId: number;
  depositAmount: any;
  depositPaid: boolean;
  currency: string;
  assignedOwnerId: number | null;
  confirmedPropertyId?: number | null;
  checkIn?: Date | string | null;
  checkOut?: Date | string | null;
  roomsNeeded?: number | null;
  toRegion: string | null;
  toDistrict: string | null;
};

/** Mark a group booking's deposit as paid (idempotent), notify the customer/owner, and send an SMS receipt. */
export async function markGroupBookingDepositPaid(
  groupBooking: GroupBookingDepositTarget,
  amount: number,
  provider: string
): Promise<{ ok: boolean; reason?: "already_paid" | "amount_mismatch" }> {
  if (groupBooking.depositPaid) return { ok: false, reason: "already_paid" };
  const want = Math.round(Number(groupBooking.depositAmount || 0));
  if (!isPaymentAmountWithinTolerance(amount, want)) return { ok: false, reason: "amount_mismatch" };

  const claimed = await prisma.$transaction(async (tx: any) => {
    const result = await tx.groupBooking.updateMany({
      where: { id: groupBooking.id, depositPaid: false },
      data: {
        depositPaid: true,
        depositPaidAt: new Date(),
        status: "CONFIRMED",
        paymentProvider: provider,
      },
    });
    if (result.count === 1) await recognizeGroupStayRevenue(tx, groupBooking.id);
    return result;
  }, REVENUE_TX_OPTIONS);
  if (claimed.count !== 1) return { ok: false, reason: "already_paid" };

  void notifyAdmins("group_stay_deposit_paid", {
    groupBookingId: groupBooking.id,
    reference: adminRecordReference("group-stay", groupBooking.id),
    amount: want,
    currency: groupBooking.currency || "TZS",
    provider,
    destination: [groupBooking.toDistrict, groupBooking.toRegion].filter(Boolean).join(", ") || null,
    href: "/admin/group-stays/bookings",
  }).catch(() => undefined);
  void notifyAgencyPartnerAboutGroup(prisma, groupBooking.id, "paid");

  // Now that the deposit is in, finalize the winning owner's claim as ACCEPTED.
  // Before this point the claim sits in REVIEWING so the owner never sees a premature
  // "accepted" status (the customer selecting the offer is not yet a confirmed deal).
  if (groupBooking.confirmedPropertyId) {
    try {
      await prisma.groupBookingClaim.updateMany({
        where: {
          groupBookingId: groupBooking.id,
          propertyId: groupBooking.confirmedPropertyId,
          status: { notIn: ["WITHDRAWN", "REJECTED"] },
        },
        data: { status: "ACCEPTED", reviewedAt: new Date() },
      });
    } catch (err: any) {
      console.error(`[GroupStay] Failed to accept winning claim for booking #${groupBooking.id}:`, err?.message ?? err);
    }
  }

  try {
    await ensurePaidGroupStayAvailabilityBlock(groupBooking);
  } catch (err: any) {
    console.error(`[GroupStay] Failed to create paid availability hold for booking #${groupBooking.id}:`, err?.message ?? err);
  }

  const destination = [groupBooking.toDistrict, groupBooking.toRegion].filter(Boolean).join(", ");

  // Notify customer
  try {
    await notifyUser(groupBooking.userId, "group_stay_update", {
      title: "Deposit received — booking confirmed",
      body: `We received your deposit of ${groupBooking.currency} ${want.toLocaleString("en-US")} for your group stay${destination ? ` to ${destination}` : ""}. Your booking is now confirmed.`,
      groupBookingId: groupBooking.id,
    });
  } catch { /* non-fatal */ }

  // Notify assigned owner
  if (groupBooking.assignedOwnerId) {
    try {
      await notifyUser(groupBooking.assignedOwnerId, "group_stay_update", {
        title: "Congratulations — your offer was accepted!",
        body: `Great news! The guest paid the deposit for group stay #${groupBooking.id}${destination ? ` to ${destination}` : ""}, so your offer is now confirmed. Open the booking to view your guest's details and get in touch.`,
        groupBookingId: groupBooking.id,
      });
    } catch { /* non-fatal */ }
  }

  // SMS + email to customer
  try {
    const user = await prisma.user.findUnique({
      where: { id: groupBooking.userId },
      select: { phone: true, email: true, name: true, fullName: true },
    });

    if (user?.phone) {
      const smsText =
        `Group stay confirmed!\n` +
        `Ref: #${groupBooking.id}\n` +
        (destination ? `Destination: ${destination.slice(0, 30)}\n` : "") +
        `Deposit paid: ${groupBooking.currency} ${want.toLocaleString("en-US")}\n` +
        `support@nolsaf.com`;
      await sendSms(user.phone, smsText);
    }

    if (user?.email) {
      let propertyName: string | undefined;
      if (groupBooking.confirmedPropertyId) {
        const prop = await prisma.property.findUnique({
          where: { id: groupBooking.confirmedPropertyId },
          select: { title: true },
        });
        propertyName = prop?.title || undefined;
      }
      const { subject, html } = getGroupStayConfirmedEmail({
        guestName: user.fullName || user.name || "Guest",
        propertyName,
        destination: destination || undefined,
        checkIn: groupBooking.checkIn ?? new Date(),
        checkOut: groupBooking.checkOut ?? new Date(),
        roomsNeeded: Number(groupBooking.roomsNeeded ?? 1),
        depositAmount: want,
        currency: groupBooking.currency || "TZS",
        bookingId: groupBooking.id,
      });
      await sendMail(user.email, subject, html, undefined, { replyTo: "bookings@nolsaf.com" });
    }
  } catch (notifyErr) {
    console.error(`[GroupStay] Failed to send deposit confirmation to customer for booking #${groupBooking.id}:`, (notifyErr as any)?.message ?? notifyErr);
  }

  return { ok: true };
}

/**
 * Mark a tour booking as paid and run all customer/operator notifications
 * (agent notify + guest SMS + guest email). Shared by every payment rail
 * (AzamPay MNO/bank webhook, CoralCommerce card) so a paid tour ALWAYS gets a
 * confirmation email regardless of how it was paid. Re-fetches the booking so
 * callers don't need a matching select. Idempotent + amount-guarded.
 */
export async function markTourBookingPaid(
  tourBookingId: number,
  amount: number,
  provider: string
): Promise<{ ok: boolean; reason?: "not_found" | "already_paid" | "amount_mismatch" }> {
  const tour = await prisma.tourBooking.findUnique({
    where: { id: tourBookingId },
    select: {
      id: true,
      bookingCode: true,
      grossAmount: true,
      currency: true,
      guestName: true,
      guestPhone: true,
      guestEmail: true,
      paymentStatus: true,
      paymentRef: true,
      customerPaymentRef: true,
      operatorAgentId: true,
      title: true,
      destination: true,
      startDate: true,
      travelerCount: true,
      operatorPayoutAmount: true,
    },
  });
  if (!tour) return { ok: false, reason: "not_found" };
  if (tour.paymentStatus === "PAID") return { ok: false, reason: "already_paid" };

  const want = Math.round(Number(tour.grossAmount));
  if (!near(amount, want)) return { ok: false, reason: "amount_mismatch" };

  const claimed = await prisma.$transaction(async (tx: any) => {
    const result = await tx.tourBooking.updateMany({
      where: { id: tour.id, paymentStatus: { not: "PAID" } },
      data: {
        paymentStatus: "PAID",
        status: "CONFIRMED",
        paidAt: new Date(),
        paymentProvider: provider,
        customerPaymentRef: tour.customerPaymentRef ?? tour.paymentRef,
      },
    });
    if (result.count === 1) await recognizeTourRevenue(tx, tour.id);
    return result;
  }, REVENUE_TX_OPTIONS);
  if (claimed.count !== 1) return { ok: false, reason: "already_paid" };

  void notifyAdmins("tour_booking_paid", {
    tourBookingId: tour.id,
    bookingCode: tour.bookingCode,
    title: tour.title,
    guestName: tour.guestName,
    amount: want,
    currency: tour.currency || "TZS",
    provider,
    href: "/admin/agents/tour-revenue",
  }).catch(() => undefined);

  const incomingRef = tour.customerPaymentRef ?? tour.paymentRef;
  if (incomingRef) {
    await prisma.tourFinancialTransaction.upsert({
      where: { reference: incomingRef },
      create: {
        tourBookingId: tour.id,
        kind: "PAYMENT",
        status: "PAID",
        provider,
        reference: incomingRef,
        currency: tour.currency,
        amount: tour.grossAmount,
      },
      update: { status: "PAID", provider },
    });
  }

  // Notify operator (agent): in-app + email + SMS, so they prepare immediately.
  if (tour.operatorAgentId) {
    try {
      const agent = await prisma.agent.findUnique({
        where: { id: tour.operatorAgentId },
        select: {
          userId: true,
          user: { select: { email: true, phone: true, name: true, fullName: true } },
        },
      });
      if (agent?.userId) {
        await notifyUser(agent.userId, "agent_tour_booking_paid", {
          kind: "tour_booking_paid",
          tourBookingId: tour.id,
          bookingCode: tour.bookingCode,
          guestName: tour.guestName,
          amount: want,
          currency: tour.currency,
        });
      }
      const operatorName = agent?.user?.fullName || agent?.user?.name || "there";
      if (agent?.user?.email) {
        const { subject, html } = getOperatorTourBookedEmail({
          operatorName,
          tourTitle: String(tour.title || "your tour"),
          destination: tour.destination || undefined,
          guestName: tour.guestName || undefined,
          startDate: tour.startDate,
          travelerCount: Number(tour.travelerCount ?? 1),
          operatorPayout: tour.operatorPayoutAmount != null ? Number(tour.operatorPayoutAmount) : null,
          bookingId: tour.id,
          bookingCode: tour.bookingCode || undefined,
          currency: tour.currency || "TZS",
        });
        await sendMail(agent.user.email, subject, html, undefined, { replyTo: "support@nolsaf.com" });
      }
      if (agent?.user?.phone) {
        const payout = tour.operatorPayoutAmount != null ? Number(tour.operatorPayoutAmount) : null;
        const smsText =
          `New tour booking!\n` +
          `Tour: ${String(tour.title || "").slice(0, 40)}\n` +
          `Travelers: ${tour.travelerCount}\n` +
          (payout ? `Your payout: ${tour.currency} ${payout.toLocaleString("en-US")}\n` : "") +
          `support@nolsaf.com`;
        await sendSms(agent.user.phone, smsText);
      }
    } catch (notifyErr) {
      console.error(`[Operator] Failed to notify tour booking ${tour.id}:`, (notifyErr as any)?.message ?? notifyErr);
    }
  }

  // SMS to guest
  if (tour.guestPhone) {
    try {
      const smsText =
        `Tour booking confirmed!\n` +
        `Ref: ${tour.bookingCode}\n` +
        `Tour: ${String(tour.title || "").slice(0, 40)}\n` +
        (tour.destination ? `Destination: ${String(tour.destination).slice(0, 30)}\n` : "") +
        `Travelers: ${tour.travelerCount}\n` +
        `Paid: ${tour.currency} ${want.toLocaleString("en-US")}\n` +
        `Keep this ref. support@nolsaf.com`;
      await sendSms(tour.guestPhone, smsText);
    } catch { /* non-fatal */ }
  }

  // Email to guest
  if (tour.guestEmail) {
    try {
      const { subject, html } = getTourBookingConfirmedEmail({
        guestName: tour.guestName || "Guest",
        tourTitle: String(tour.title || "your tour"),
        destination: tour.destination || undefined,
        startDate: tour.startDate,
        travelerCount: Number(tour.travelerCount ?? 1),
        totalAmount: want,
        currency: tour.currency || "TZS",
        bookingId: tour.id,
        bookingCode: tour.bookingCode || undefined,
      });
      await sendMail(tour.guestEmail, subject, html, undefined, { replyTo: "bookings@nolsaf.com" });
    } catch (mailErr) {
      console.error(`[Tour] Failed to email booking ${tour.id} confirmation:`, (mailErr as any)?.message ?? mailErr);
    }
  }

  return { ok: true };
}

// ── Webhook security helpers (exported for unit tests) ─────────

/**
 * Check whether a client IP is in the configured allowlist.
 * Returns true when no allowlist is configured (empty → allow all; callers
 * that must fail closed check for an empty list themselves — see
 * routes/payments.azampay.disbursement.ts).
 * Strips IPv4-mapped IPv6 prefix (::ffff:) before comparing.
 *
 * Entries may be a bare IPv4 address or IPv4 CIDR ("196.192.0.0/16").
 * Providers egress from ranges, not single hosts, and without CIDR support an
 * operator with a range has no way to express it and is pushed toward
 * disabling the allowlist altogether.
 */
export function isWebhookIpAllowed(clientIp: string, allowedIps: string[]): boolean {
  if (allowedIps.length === 0) return true;
  const normalized = clientIp.replace("::ffff:", "").trim();
  if (allowedIps.includes(normalized)) return true;

  const client = ipv4ToInt(normalized);
  if (client === null) return false;

  return allowedIps.some((entry) => {
    const slash = entry.indexOf("/");
    if (slash < 0) return false;
    const base = ipv4ToInt(entry.slice(0, slash).trim());
    const bits = Number(entry.slice(slash + 1));
    if (base === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    // A /0 mask would allow everything; shifting by 32 is undefined in JS
    // bitwise ops, so handle the edge explicitly rather than accidentally.
    if (bits === 0) return true;
    const mask = (0xffffffff << (32 - bits)) >>> 0;
    return (client & mask) >>> 0 === (base & mask) >>> 0;
  });
}

/** Dotted-quad IPv4 to a 32-bit unsigned int. Returns null for anything that is not a strict IPv4 literal. */
function ipv4ToInt(value: string): number | null {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    result = (result << 8) | octet;
  }
  return result >>> 0;
}

/**
 * Detect the AzamPay payment channel from a webhook payload.
 * Returns "MNO", "BANK", "CARD", or null (unknown).
 */
export function detectPaymentChannel(payload: any): "MNO" | "BANK" | "CARD" | null {
  const p = String(payload.provider || payload.paymentMethod || payload.operator || "").toLowerCase();
  if (["airtel", "mpesa", "mixx", "halopesa", "halotel", "vodacom", "tigo", "yas"].some((x) => p.includes(x)))
    return "MNO";
  if (p === "card" || payload.cardType || payload.maskedPan)
    return "CARD";
  const bankCodes = ["crdb","nmb","nbc","stanbic","equity","im","absa","tcb","boa","dtb","uba","azania","kcb","ncba","yetu"];
  if (bankCodes.some((b) => p.includes(b)))
    return "BANK";
  // Presence of msisdn/phone strongly implies MNO
  if (payload.msisdn || payload.phoneNumber || String(payload.accountNumber || "").startsWith("+255"))
    return "MNO";
  return null;
}

/** Constant-time compare that also hides the secret's length. */
function secretEquals(a: string, b: string): boolean {
  const left = crypto.createHash("sha256").update(a, "utf8").digest();
  const right = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(left, right);
}

/** Headers our own edge adds. When present, req.ip is the edge, not AzamPay. */
const EDGE_PROXY_HEADERS = ["x-vercel-id", "x-vercel-forwarded-for", "x-vercel-proxied-for", "cf-ray", "cf-connecting-ip"];

export function arrivedThroughEdgeProxy(headers: Record<string, unknown>): boolean {
  return EDGE_PROXY_HEADERS.some((name) => headers[name] != null);
}

export type AzamPayWebhookAuth =
  | { ok: true; method: "SIGNATURE" | "URL_TOKEN" | "SOURCE_IP" }
  | { ok: false; status: number; error: string; reason: string };

/**
 * Decides whether a checkout callback really came from AzamPay. AzamPay's MNO
 * and bank callbacks carry no signature header (first production payment,
 * 2026-11-22, was rejected for that), so three proofs are accepted, strongest
 * first, and anything else is refused (fail closed):
 *
 *  1. SIGNATURE: an X-Azampay-Signature HMAC over the raw body. If a signature
 *     is present it must verify; a wrong one is never retried another way.
 *  2. URL_TOKEN: AZAMPAY_WEBHOOK_URL_TOKEN (32+ chars) set in the callback URL
 *     registered with AzamPay (`?token=`), compared in constant time. Access
 *     logs already redact `token=` (lib/safeAccessLog.ts). When configured it
 *     is required: an unsigned call without the right token is refused.
 *  3. SOURCE_IP: the caller's address is on AZAMPAY_WEBHOOK_ALLOWED_IPS and the
 *     request did NOT come through our edge (Cloudflare/Vercel). Through the
 *     edge, req.ip is the edge's address, so an allowlisted edge IP would let
 *     anyone in; that case is never trusted.
 *
 * Authentication is about the sender only. Every settlement path after this
 * still matches the payment to a target we created and checks the amount.
 */
export function authenticateAzamPayWebhook(input: {
  rawBody: string;
  signature: string | null;
  urlToken: string | null;
  ip: string;
  throughEdge: boolean;
  env?: NodeJS.ProcessEnv;
}): AzamPayWebhookAuth {
  const env = input.env ?? process.env;
  const allowedIps = String(env.AZAMPAY_WEBHOOK_ALLOWED_IPS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const urlTokenSecret = String(env.AZAMPAY_WEBHOOK_URL_TOKEN || "").trim();
  const hmacSecret = String(env.AZAMPAY_WEBHOOK_SECRET || "");

  if (input.signature != null && input.signature !== "") {
    if (!hmacSecret) return { ok: false, status: 500, error: "Webhook secret not configured", reason: "signature sent but AZAMPAY_WEBHOOK_SECRET is not configured" };
    const computed = crypto.createHmac("sha256", hmacSecret).update(input.rawBody).digest("hex");
    if (!safeEq(computed, String(input.signature).trim().toLowerCase())) {
      return { ok: false, status: 401, error: "Invalid signature", reason: "signature mismatch" };
    }
    return { ok: true, method: "SIGNATURE" };
  }

  if (urlTokenSecret) {
    if (urlTokenSecret.length < 32) {
      return { ok: false, status: 500, error: "Webhook token misconfigured", reason: "AZAMPAY_WEBHOOK_URL_TOKEN is shorter than 32 characters" };
    }
    if (!input.urlToken) return { ok: false, status: 401, error: "Unauthorized", reason: "callback token missing" };
    if (!secretEquals(input.urlToken, urlTokenSecret)) return { ok: false, status: 401, error: "Unauthorized", reason: "callback token mismatch" };
    return { ok: true, method: "URL_TOKEN" };
  }

  if (allowedIps.length && !input.throughEdge && isWebhookIpAllowed(input.ip, allowedIps)) {
    return { ok: true, method: "SOURCE_IP" };
  }

  return {
    ok: false, status: 400, error: "Signature missing",
    reason: input.throughEdge && allowedIps.length
      ? "unsigned callback through the edge proxy; source IP cannot be trusted there"
      : "no signature, callback token or trusted source IP",
  };
}

/**
 * Reads the fields we need from either payload shape: our original camelCase
 * names, or AzamPay's documented checkout callback (utilityref, reference,
 * transactionstatus, operator), which the first production callback likely used.
 */
export function readAzamPayCallbackFields(payload: any) {
  const pick = (...values: unknown[]) => values.find((v) => v !== undefined && v !== null && String(v).trim() !== "");
  const text = (value: unknown) => (value === undefined ? undefined : String(value));
  return {
    eventId: text(pick(payload.transactionId, payload.id, payload.reference, payload.externalId, payload.utilityref)),
    paymentRef: text(pick(payload.externalId, payload.referenceId, payload.orderId, payload.utilityref)),
    amount: Math.round(Number(pick(payload.amount, payload.transactionAmount) ?? 0)),
    status: String(pick(payload.status, payload.transactionStatus, payload.transactionstatus) ?? "UNKNOWN"),
    provider: pick(payload.provider, payload.paymentMethod, payload.operator) as string | undefined,
  };
}

/** Field names only (never values): enough to see AzamPay's real shape in the logs. */
export function callbackFieldNames(payload: any): string {
  if (!payload || typeof payload !== "object") return "-";
  const top = Object.keys(payload).slice(0, 40);
  const extra = payload.additionalProperties && typeof payload.additionalProperties === "object"
    ? Object.keys(payload.additionalProperties).slice(0, 20).map((key) => `additionalProperties.${key}`)
    : [];
  return [...top, ...extra].join(",");
}

/**
 * POST /webhooks/azampay
 * AzamPay checkout callback (MNO and bank). See authenticateAzamPayWebhook.
 */
router.post("/azampay", webhookLimiter, async (req: any, res) => {
  const trace = callbackTrace(req, "Collections");
  let eventUpdated = false;
  try {
    const diagIp = String(req.ip || "");
    const diagCt = req.header("content-type") || "";
    const diagSigHeader = req.header("X-Azampay-Signature") || req.header("x-azampay-signature") || null;
    const diagBodyLen =
      Buffer.isBuffer(req.body) ? req.body.length
      : typeof req.body === "string" ? req.body.length
      : JSON.stringify(req.body ?? {}).length;
    // Trace every inbound call up front so a rejection further down (IP, content-type,
    // missing/invalid signature) still leaves a record of exactly what AzamPay sent.
    // Without this, a silently-rejected callback looks identical to one that never arrived.
    console.info(
      `[AzamPay Webhook] incoming ip=${diagIp} contentType=${diagCt || "-"} ` +
      `sigHeaderPresent=${diagSigHeader != null} sigHeaderLen=${diagSigHeader?.length ?? 0} ` +
      `bodyBytes=${diagBodyLen} headerNames=${Object.keys(req.headers || {}).join(",")}`
    );

    // ── Optional IP allowlist check ────
    // Only meaningful for direct calls: through Cloudflare/Vercel, req.ip is the
    // edge's address. Edge traffic is still authenticated below (signature or
    // URL token); the source-IP proof is never granted to it.
    const allowedIps = (process.env.AZAMPAY_WEBHOOK_ALLOWED_IPS || "")
      .split(",").map((s) => s.trim()).filter(Boolean);
    if (!arrivedThroughEdgeProxy(req.headers || {}) && !isWebhookIpAllowed(diagIp, allowedIps)) {
      console.warn(`[AzamPay Webhook] rejected: IP not allowlisted (ip=${diagIp}, allowlistSize=${allowedIps.length})`);
      trace.flag("Authentication failed", "Source IP outside the configured allowlist");
      return res.status(403).json({ ok: false, error: "forbidden" });
    }

    // Reject non-JSON content types immediately (before touching body)
    const ct = diagCt;
    if (!ct.includes("application/json") && !ct.includes("text/plain")) {
      console.warn(`[AzamPay Webhook] rejected: unsupported content-type "${ct}" (ip=${diagIp})`);
      trace.flag("Invalid payload", "Unsupported content type");
      return res.status(415).json({ ok: false, error: "Unsupported content type" });
    }

    const rawBody =
      Buffer.isBuffer(req.body)
        ? req.body.toString("utf8")
        : typeof req.body === "string"
          ? req.body
          : JSON.stringify(req.body ?? {});
    const throughEdge = arrivedThroughEdgeProxy(req.headers || {});
    const urlToken = typeof req.query?.token === "string" ? req.query.token : null;
    const auth = authenticateAzamPayWebhook({
      rawBody, signature: diagSigHeader, urlToken, ip: diagIp, throughEdge,
    });
    if (!auth.ok) {
      // Field names (never values) of a refused body, so its real shape is visible.
      let refusedFields = "-";
      try { refusedFields = callbackFieldNames(JSON.parse(rawBody)); } catch { /* not JSON */ }
      console.warn(
        `[AzamPay Webhook] rejected: ${auth.reason} (ip=${diagIp}, throughEdge=${throughEdge}, fields=${refusedFields})`
      );
      trace.signature = diagSigHeader ? (auth.status === 500 ? "Not checked" : "Invalid") : "Missing";
      trace.flag(auth.status === 500 ? "Integration error" : "Authentication failed", auth.reason);
      try {
        const body = JSON.parse(rawBody);
        trace.references(body.transactionId ?? body.id ?? body.reference, body.externalId ?? body.referenceId ?? body.orderId ?? body.utilityref);
      } catch { /* No usable identifiers. */ }
      return res.status(auth.status).json({ ok: false, error: auth.error });
    }
    console.info(`[AzamPay Webhook] authenticated by ${auth.method} (ip=${diagIp}, throughEdge=${throughEdge})`);

    trace.signature = auth.method === "SIGNATURE" ? "Verified" : "Not supplied";
    trace.authentication = { SIGNATURE: "Signature verified", SOURCE_IP: "Trusted source IP", URL_TOKEN: "Callback token verified" }[auth.method];
    let payload: any;
    try {
      payload = JSON.parse(rawBody);
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error();
    } catch {
      trace.flag("Invalid payload", "Expected a JSON object");
      return res.status(400).json({ ok: false, error: "bad request" });
    }
    trace.references(payload.transactionId ?? payload.id ?? payload.reference, payload.externalId ?? payload.referenceId ?? payload.orderId ?? payload.utilityref);
    console.info(`[AzamPay Webhook fields=${callbackFieldNames(payload)}`);

    // ── Optional timestamp replay protection ────────
    if (process.env.AZAMPAY_WEBHOOK_ENFORCE_TIMESTAMP === "true") {
      const tsRaw = payload.timestamp ?? payload.createdAt ?? null;
      if (tsRaw) {
        const tsMs = Number(tsRaw) < 1e12 ? Number(tsRaw) * 1000 : Number(tsRaw);
        if (Number.isFinite(tsMs) && Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
          console.warn("[Webhook] Stale timestamp rejected");
          trace.flag("Timing anomaly", "Timestamp outside the five-minute tolerance");
          return res.status(400).json({ ok: false, error: "stale_request" });
        }
      }
    }

    // Normalize AzamPay payload (camelCase or AzamPay's documented lowercase names)
    const fields     = readAzamPayCallbackFields(payload);
    const eventId    = fields.eventId;
    const paymentRef = fields.paymentRef;
    const amount     = fields.amount;
    const status     = fields.status;

    // Map AzamPay status to our internal status. AzamPay says "failure", which
    // the old /failed/ pattern missed, leaving a declined payment "pending".
    let normalizedStatus: "SUCCESS" | "FAILED" | "PENDING" = "PENDING";
    if (/fail|cancel|reject|declin|expired/i.test(status)) {
      normalizedStatus = "FAILED";
    } else if (/success|completed|paid|approved/i.test(status)) {
      normalizedStatus = "SUCCESS";
    }
    if (normalizedStatus === "SUCCESS" && (!Number.isSafeInteger(amount) || amount <= 0)) {
      trace.flag("Invalid payload", "Invalid amount on successful payment");
      return res.status(400).json({ ok: false, error: "Invalid successful payment amount" });
    }
    const webhookCurrency = String(payload.currency || "TZS").toUpperCase();

    // ── Detect channel, extract phone and raw status ─────
    const paymentChannel  = detectPaymentChannel(payload);
    const rawStatusStr    = String(status).slice(0, 80) || null;
    const phone           = normalizePhone(
      payload.msisdn || payload.phoneNumber || payload.accountNumber || ""
    );
    const checkoutUrlFromWebhook: string | null = payload.checkoutUrl
      ? String(payload.checkoutUrl).slice(0, 2048)
      : null;

    if (!eventId) {
      trace.flag("Invalid payload", "Missing event or transaction ID");
      return res.status(400).json({ ok: false, error: "Missing eventId/transactionId" });
    }

    // Idempotency: if same event+status already recorded, skip
    const existing = await prisma.paymentEvent.findFirst({
      where: { provider: "AZAMPAY", eventId: eventId.toString() },
    });

    if (existing) trace.link("payment", existing.id);

    // Seeing this event before does NOT mean it was settled. The event row is
    // written before markInvoicePaid / markTourBookingPaid / markGroupBookingDepositPaid
    // run, and those are not in the same transaction, so a crash, deploy or DB
    // blip in between leaves a SUCCESS event whose booking was never confirmed.
    // Short-circuiting on the event row alone made every AzamPay retry a no-op
    // and stranded the payment permanently. Resolve the target first and decide
    // below, once we can actually see whether settlement happened.
    const seenBefore = !!existing && existing.status === normalizedStatus;
    const priorPayload = existing?.payload && typeof existing.payload === "object" ? existing.payload as any : null;
    if (seenBefore && normalizedStatus === "SUCCESS" && priorPayload?.webhookVerified === true &&
      (Number(priorPayload.webhookAmount) !== amount || String(priorPayload.webhookCurrency || "TZS").toUpperCase() !== webhookCurrency)) {
      console.error("[AzamPay Webhook] conflicting amount or currency for signed replay", { eventId: String(eventId), paymentEventId: existing?.id });
      trace.flag("Reconciliation needed", "Repeated transaction conflicts with the recorded amount or currency");
      return res.status(409).json({ ok: false, error: "Conflicting provider event" });
    }

    if (existing && (!seenBefore || (normalizedStatus === "SUCCESS" && priorPayload?.webhookVerified !== true))) {
      // Status changed (e.g. PENDING → SUCCESS): update in place
      trace.impact = "Update attempted. Verify the payment event.";
      const updated = await prisma.paymentEvent.update({
        where: { id: existing.id },
        data:  {
          status:    normalizedStatus,
          rawStatus: rawStatusStr ?? undefined,
          ...(normalizedStatus === "SUCCESS" ? {
            amount,
            currency: webhookCurrency,
            payload: { ...(priorPayload || {}), webhookVerified: true, webhookAmount: amount, webhookCurrency, webhookAuth: auth.method },
          } : {}),
          ...(normalizedStatus === "FAILED" ? { payload: { ...(priorPayload || {}), refusal: refusalCode(`${status} ${payload.message ?? ""}`) } } : {}),
          // Only backfill channel if it was not already recorded
          ...(existing.paymentChannel ? {} : { paymentChannel: paymentChannel ?? undefined }),
          ...(existing.phone          ? {} : { phone: phone ?? undefined }),
        },
      });
      // Still run the paid-invoice logic below using the updated record id
      // by falling through with `recorded = updated`
      Object.assign(existing, updated);
      eventUpdated = true;
      trace.link("payment", updated.id);
      trace.impact = "Payment event updated. Check settlement separately.";
    }

    // AzamPay's MNO callback does not reliably echo `externalId` (our paymentRef),
    // which previously meant tour/group payments were never matched here and the
    // customer never got a confirmation email. Fall back to the signals we DO
    // control at checkout: the additionalProperties we sent, and the stored
    // checkoutSessionId (== the transactionId / eventId).
    let extraProps: any = payload.additionalProperties ?? payload.metadata ?? null;
    if (typeof extraProps === "string") {
      try { extraProps = JSON.parse(extraProps); } catch { extraProps = null; }
    }
    const tourIdHint  = Number(extraProps?.tourBookingId);
    const groupIdHint = Number(extraProps?.groupBookingId);
    const sessionHint = eventId ? eventId.toString() : null;
    const existingPayload = existing?.payload && typeof existing.payload === "object" ? existing.payload as any : null;
    const nrmsTokenHint = String(extraProps?.nrmsToken || existingPayload?.nrmsToken || (/^NRMS-/i.test(String(paymentRef || "")) ? paymentRef : "") || "");
    const nrmsOr: any[] = [];
    if (nrmsTokenHint) nrmsOr.push({ token: nrmsTokenHint });
    if (sessionHint) nrmsOr.push({ checkoutSessionId: sessionHint });
    const nrmsPaymentToken = nrmsOr.length
      ? await (prisma as any).nrmsServicePaymentToken.findFirst({ where: { OR: nrmsOr }, include: { statement: { include: { account: true } }, payment: true } })
      : null;

    // An existing PaymentEvent foreign key is the authoritative target on a
    // replay. AzamPay does not reliably repeat paymentRef, and ignoring this
    // relation could acknowledge a recorded SUCCESS event while its invoice
    // remained stranded.
    let invoice = null as any;
    if (existing?.invoiceId) {
      invoice = await prisma.invoice.findUnique({
        where: { id: existing.invoiceId },
        include: { booking: { include: { user: true, property: true } } },
      });
    } else {
      const invoiceOr: any[] = [];
      if (paymentRef) invoiceOr.push({ paymentRef: paymentRef.toString() });
      if (sessionHint) invoiceOr.push({ checkoutSessionId: sessionHint });
      if (invoiceOr.length) {
      invoice = await prisma.invoice.findFirst({
        where: { OR: invoiceOr },
        include: { booking: { include: { user: true, property: true } } },
      });
      }
    }

    // Also find tour booking (when no invoice found). Match on any signal we have:
    // paymentRef, the tourBookingId we sent in additionalProperties, or the
    // checkoutSessionId that equals this transactionId.
    let tourBooking = null as any;
    if (!invoice && existing?.tourBookingId) {
      tourBooking = await prisma.tourBooking.findUnique({
        where: { id: existing.tourBookingId },
        select: {
          id: true, bookingCode: true, grossAmount: true, currency: true,
          guestName: true, guestPhone: true, guestEmail: true, paymentStatus: true,
          status: true, operatorAgentId: true, title: true, destination: true,
          startDate: true, travelerCount: true,
        },
      });
    } else if (!invoice) {
      const tourOr: any[] = [];
      if (paymentRef) tourOr.push({ paymentRef: paymentRef.toString() });
      if (Number.isInteger(tourIdHint) && tourIdHint > 0) tourOr.push({ id: tourIdHint });
      if (sessionHint) tourOr.push({ checkoutSessionId: sessionHint });
      if (tourOr.length > 0) {
      tourBooking = await prisma.tourBooking.findFirst({
        where: { OR: tourOr },
        select: {
          id: true,
          bookingCode: true,
          grossAmount: true,
          currency: true,
          guestName: true,
          guestPhone: true,
          guestEmail: true,
          paymentStatus: true,
          status: true,
          operatorAgentId: true,
          title: true,
          destination: true,
          startDate: true,
          travelerCount: true,
        },
      });
      }
    }

    // Also find a group booking deposit (when no invoice/tour booking found). Same
    // robust matching as tours: paymentRef, groupBookingId hint, or checkoutSessionId.
    let groupBooking = null as any;
    if (!invoice && !tourBooking && existing?.groupBookingId) {
      groupBooking = await prisma.groupBooking.findUnique({
        where: { id: existing.groupBookingId },
        select: {
          id: true, userId: true, depositAmount: true, depositPaid: true,
          currency: true, status: true, assignedOwnerId: true,
          confirmedPropertyId: true, checkIn: true, checkOut: true,
          roomsNeeded: true, toRegion: true, toDistrict: true,
        },
      });
    } else if (!invoice && !tourBooking) {
      const groupOr: any[] = [];
      if (paymentRef) groupOr.push({ paymentRef: paymentRef.toString() });
      if (Number.isInteger(groupIdHint) && groupIdHint > 0) groupOr.push({ id: groupIdHint });
      if (sessionHint) groupOr.push({ checkoutSessionId: sessionHint });
      if (groupOr.length > 0) {
      groupBooking = await prisma.groupBooking.findFirst({
        where: { OR: groupOr },
        select: {
          id: true,
          userId: true,
          depositAmount: true,
          depositPaid: true,
          currency: true,
          status: true,
          assignedOwnerId: true,
          confirmedPropertyId: true,
          checkIn: true,
          checkOut: true,
          roomsNeeded: true,
          toRegion: true,
          toDistrict: true,
        },
      });
      }
    }

    // A ride added to a booked stay carries its own RDE- reference (lib/rideAddon.ts).
    const ride = invoice || tourBooking || groupBooking || nrmsPaymentToken ? null : await rideOfPayment(paymentRef, existing?.payload);

    // Visibility: which entity (if any) this callback resolved to, and via which signal.
    console.info(
      `[Webhook] match status=${normalizedStatus} ` +
      `invoice=${invoice?.id ?? "-"} tour=${tourBooking?.id ?? "-"} group=${groupBooking?.id ?? "-"} nrms=${nrmsPaymentToken?.id ?? "-"} ride=${ride?.id ?? "-"} ` +
      `(paymentRef=${paymentRef ? "y" : "n"} tourHint=${Number.isInteger(tourIdHint) ? tourIdHint : "-"} ` +
      `groupHint=${Number.isInteger(groupIdHint) ? groupIdHint : "-"} session=${sessionHint ? "y" : "n"})`
    );

    // Now that the target is resolved, a repeat delivery can be answered
    // honestly. Ack only when there is nothing left to settle: the target
    // already reached its paid state, this is not a SUCCESS, or nothing matched
    // at all (an unmatched event is surfaced by the reconciliation worker and
    // the admin unmatched view, not by looping AzamPay forever). Otherwise fall
    // through and let the settlement calls below run again — they are all
    // individually idempotent, so a retry can only complete work, never double it.
    if (seenBefore) {
      const targetSettled =
        normalizedStatus !== "SUCCESS" ||
        (invoice ? invoice.status === "PAID"
          : tourBooking ? tourBooking.paymentStatus === "PAID"
          : groupBooking ? !!groupBooking.depositPaid
          : nrmsPaymentToken ? !!nrmsPaymentToken.payment
          : ride ? ride.paymentStatus === "PAID"
          : true);
      if (targetSettled) {
        return res.json({ ok: true, id: existing!.id, message: "Event already processed" });
      }
      console.warn(
        `[Webhook] Replay of event ${eventId} whose target is still unsettled ` +
        `(invoice=${invoice?.id ?? "-"} tour=${tourBooking?.id ?? "-"} group=${groupBooking?.id ?? "-"} ` +
        `nrms=${nrmsPaymentToken?.id ?? "-"}). Re-running settlement.`
      );
    }

    // Record the payment event (only if not already existing)
    if (!existing) trace.impact = "Write attempted. Verify the payment event.";
    const recorded = existing ?? await prisma.paymentEvent.create({
      data: {
        provider:       "AZAMPAY",
        eventId:        eventId.toString(),
        invoiceId:      invoice?.id ?? null,
        tourBookingId:  tourBooking?.id ?? null,
        groupBookingId: groupBooking?.id ?? null,
        amount,
        currency:       webhookCurrency,
        status:         normalizedStatus,
        paymentChannel: paymentChannel ?? undefined,
        phone:          phone ?? undefined,
        rawStatus:      rawStatusStr ?? undefined,
        checkoutUrl:    checkoutUrlFromWebhook ?? undefined,
        // Store only reconciliation fields — not full raw payload (PII)
        payload: {
          transactionId: eventId,
          paymentRef:    paymentRef ?? null,
          nrmsToken:     nrmsPaymentToken?.token ?? null,
          ...(ride ? { rideId: ride.id, paymentRef: ride.paymentRef } : {}),
          status:        status ?? null,
          provider:      fields.provider ?? null,
          webhookAuth:   auth.method,
          ...(normalizedStatus === "SUCCESS" ? { webhookVerified: true, webhookAmount: amount, webhookCurrency } : {}),
          ...(normalizedStatus === "FAILED" ? { refusal: refusalCode(`${status} ${payload.message ?? ""}`) } : {}),
        },
      },
    });

    trace.link("payment", recorded.id);
    if (!existing) trace.impact = "Payment event created. Check settlement separately.";
    else if (!eventUpdated) trace.impact = "Existing event found. Settlement changes unknown.";
    // Money arrived and we cannot tell what it was for. Previously this wrote a
    // PaymentEvent with all three foreign keys null and surfaced nowhere, so the
    // customer was charged and nobody knew. Alert on the first delivery only
    // (a repeat with no target is acked above, before reaching here).
    if (normalizedStatus === "SUCCESS" && !invoice && !tourBooking && !groupBooking && !nrmsPaymentToken && !ride) {
      trace.flag("Reconciliation needed", "Successful payment has no matching booking or invoice");
      console.error(
        `[WEBHOOK] UNMATCHED successful payment: paymentEvent=${recorded.id} amount=${amount} ` +
        `channel=${paymentChannel ?? "UNKNOWN"}. External references and payer details are retained only in restricted records.`
      );
      await notifyAdmins("payment_unmatched", {
        paymentEventId: recorded.id,
        eventId: String(eventId),
        amount,
        status: normalizedStatus,
        paymentRef: paymentRef ?? null,
        actionUrl: "/admin/payments?view=lost",
      }).catch(() => { /* never block the ack */ });
    }

    // If payment is successful, mark invoice as paid
    if (invoice && normalizedStatus === "SUCCESS") {
      // TZS has no cents — compare as rounded integers to match what was sent to AzamPay.
      const want = expectedInvoicePaymentAmount(await withEntryMoney(invoice));
      
      // Extract phone number and provider from payment event payload or invoice
      const eventPayload = recorded.payload as any;
      const phoneNumber = eventPayload?.phoneNumber || eventPayload?.accountNumber || invoice.booking?.user?.phone || null;
      const provider = eventPayload?.provider || eventPayload?.paymentMethod || invoice.paymentMethod || "AZAMPAY";
      
      // Verify amount matches within tolerance
      if (isPaymentAmountWithinTolerance(amount, want)) {
        await markInvoicePaid(
          invoice.id,
          "AZAMPAY",
          paymentRef || eventId.toString(),
          phoneNumber || undefined,
          provider || undefined,
          eventId.toString(),
          amount
        );
        // A payment inside tolerance still may not be the full amount. Absorbing
        // the difference silently means unrecorded money; record the variance on
        // the event and tell admins so it can be chased or written off deliberately.
        await recordPaymentVariance(recorded.id, want, amount, `invoice ${invoice.id}`);
      } else {
        trace.flag("Reconciliation needed", "Invoice amount mismatch. Invoice not marked paid by this callback.");
        // Suspicious underpayment — log with enough detail for admin investigation.
        console.warn(
          `[WEBHOOK] Amount mismatch on invoice ${invoice?.id ?? "?"}: ` +
          `expected ${want} TZS, received ${amount} TZS ` +
          `(diff ${Math.abs(amount - want)} TZS). Invoice NOT marked paid.`
        );
        await recordPaymentVariance(recorded.id, want, amount, `Invoice ${invoice.id}`, "held");
      }
    }

    if (nrmsPaymentToken && normalizedStatus === "SUCCESS") {
      try {
        await reconcileNrmsPaymentAndAccrue(prisma, {
          token: nrmsPaymentToken.token,
          provider: "AZAMPAY",
          providerRef: eventId.toString(),
          idempotencyKey: `AZAMPAY:${eventId}`.slice(0, 120),
          amount,
        }, "AzamPay NRMS");
      } catch (nrmsError: any) {
        const message = String(nrmsError?.message || "");
        if (message.includes("AMOUNT_MISMATCH")) trace.flag("Reconciliation needed", "NRMS amount mismatch");
        else trace.flag("Processing error", "NRMS reconciliation failed");
        if (!message.includes("AMOUNT_MISMATCH")) console.error("[Webhook] NRMS reconciliation failed:", message || nrmsError);
      }
    }
    if (nrmsPaymentToken && normalizedStatus === "FAILED") {
      await prisma.$transaction((tx: any) => markNrmsPaymentFailed(tx, nrmsPaymentToken.token));
    }
    // A failed room-booking payment ends now: the traveller may pay again.
    if (invoice && normalizedStatus === "FAILED") {
      await releaseFailedBookingPayment(invoice.id, [eventId ? String(eventId) : null, paymentRef ? String(paymentRef) : null], "AZAMPAY");
    }

    if (ride && normalizedStatus === "SUCCESS") {
      // An error here answers "bad request", so AzamPay sends the notice again.
      const done = await settleRidePayment({ rideId: ride.id, paymentRef: ride.paymentRef, amount, method: String((existing?.payload as any)?.provider || fields.provider || "AZAMPAY").slice(0, 40) });
      if (!done.ok) {
        trace.flag("Reconciliation needed", done.expected ? "Amount mismatch on a ride" : "Payment for a ride that is already paid or closed");
        await recordPaymentVariance(recorded.id, done.expected, amount, done.expected ? `Ride ${ride.id}` : `Ride ${ride.id}, already paid or closed`, "held");
      }
    }
    if (ride && normalizedStatus === "FAILED") await failRidePayment(ride.paymentRef);

    // ── Tour booking payment success ──────────────────────────────────────────
    if (tourBooking && normalizedStatus === "SUCCESS" && tourBooking.paymentStatus !== "PAID") {
      try {
        const result = await markTourBookingPaid(tourBooking.id, amount, "AZAMPAY");
        const tourWant = Math.round(Number(tourBooking.grossAmount || 0));
        if (!result.ok && result.reason === "amount_mismatch") {
          trace.flag("Reconciliation needed", "Amount mismatch on tour booking");
          console.warn(
            `[WEBHOOK] Amount mismatch on tour booking ${tourBooking.id}: received ${amount} TZS.`
          );
          await recordPaymentVariance(recorded.id, tourWant, amount, `Tour booking ${tourBooking.id}`, "held");
        } else if (result.ok) {
          await recordPaymentVariance(recorded.id, tourWant, amount, `Tour booking ${tourBooking.id}`);
        }
      } catch (tourErr) {
        trace.flag("Processing error", "Could not complete tour payment processing");
        console.error(`[WEBHOOK] Failed to confirm tour booking ${tourBooking.id}:`, (tourErr as any)?.message ?? tourErr);
      }
    }

    // ── Group stay deposit payment success ─────────────────────────────────────
    if (groupBooking && normalizedStatus === "SUCCESS" && !groupBooking.depositPaid) {
      try {
        const result = await markGroupBookingDepositPaid(groupBooking, amount, "AZAMPAY");
        const groupWant = Math.round(Number(groupBooking.depositAmount || 0));
        if (!result.ok && result.reason === "amount_mismatch") {
          trace.flag("Reconciliation needed", "Amount mismatch on group booking deposit");
          console.warn(
            `[WEBHOOK] Amount mismatch on group booking deposit ${groupBooking.id}: ` +
            `expected ${groupWant} TZS, received ${amount} TZS.`
          );
          await recordPaymentVariance(recorded.id, groupWant, amount, `Group booking ${groupBooking.id}`, "held");
        } else if (result.ok) {
          await recordPaymentVariance(recorded.id, groupWant, amount, `Group booking ${groupBooking.id}`);
        }
      } catch (groupErr) {
        trace.flag("Processing error", "Could not complete group payment processing");
        console.error(`[WEBHOOK] Failed to mark group booking ${groupBooking.id} deposit as paid:`, (groupErr as any)?.message ?? groupErr);
      }
    }

    res.json({ ok: true, id: recorded.id });
  } catch (e: any) {
    if (process.env.NODE_ENV !== "production") {
      console.error("AzamPay webhook error:", e);
    } else {
      console.error("AzamPay webhook error:", e?.message ?? "unknown");
    }
    if (!trace.classification) trace.flag("Processing error", "Collection handler failed. Check server logs.");
    return res.status(400).json({ ok: false, error: "bad request" });
  }
});

export default router;
