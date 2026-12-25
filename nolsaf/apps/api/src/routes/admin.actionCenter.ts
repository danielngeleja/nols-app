import { Router } from "express";
import type { RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { CLOSED_BY_NOTE, HEALTH_NAMES, actionPage, deadlineFrom, isActionableOwnerPayout, normalizeSeverity, type ActionCenterItem, type ActionSeverity } from "../lib/adminActionCenter.js";
import { cancelStep } from "../services/cancellationDesk.js";
import { synchronizeAdminWorkItems } from "../lib/adminSlaWorkItems.js";
import { retentionClassForActionCenter, retentionFields } from "../lib/auditRetention.js";
import { adminRecordReferenceOrNull as recordRef } from "../lib/adminRecordReference.js";
import { bookingPaymentCaseReference } from "../lib/bookingPaymentCaseReference.js";
import { checkBookings } from "../services/bookingHealth.js";

const router = Router();
router.use(requireAuth as unknown as RequestHandler, requireRole("ADMIN") as unknown as RequestHandler);

/** Newest-needed rows read from each source. A full source is never closed by guesswork. */
const SOURCE_LIMIT = 500;
/** A guest who was asked for more gets this long before the request comes back to us. */
const GUEST_ANSWER_HOURS = 72;
const text = (value: unknown) => String(value ?? "").trim();
const upper = (value: unknown) => text(value).toUpperCase();
const number = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const eatDay = (value: Date) => value.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
const iso = (value: Date) => value.toISOString();

function elevateWhenOverdue(severity: ActionSeverity, dueAt: Date, now: Date): ActionSeverity {
  if (dueAt.getTime() >= now.getTime()) return severity;
  if (severity === "LOW") return "MEDIUM";
  if (severity === "MEDIUM") return "HIGH";
  return "CRITICAL";
}

/** Everything that needs an administrator, read from the records themselves. */
router.get("/", async (req, res) => {
  try {
    const now = new Date();
    const transportHorizon = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [
      invoices,
      transports,
      cancellations,
      tourCases,
      pendingProperties,
      bookingCheck,
      channelAlerts,
      stopSellRequests,
      guestCodeRequests,
      paymentCases,
    ] = await Promise.all([
      prisma.invoice.findMany({
        // INV-* PROCESSING is a guest checkout attempt, not money owed to an
        // owner. Only OINV-* rows represent owner payout claims.
        where: {
          invoiceNumber: { startsWith: "OINV-" },
          status: { in: ["APPROVED", "PROCESSING"] },
          // A still-NEW checkout is not an owner-payable stay, even if a
          // provider payment event exists and needs separate reconciliation.
          booking: { is: { status: { not: "NEW" } } },
        },
        orderBy: { updatedAt: "asc" },
        take: SOURCE_LIMIT,
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          netPayable: true,
          approvedAt: true,
          updatedAt: true,
          owner: { select: { name: true, fullName: true, email: true } },
          booking: { select: { id: true, property: { select: { title: true } } } },
        },
      }),
      prisma.transportBooking.findMany({
        where: {
          driverId: null,
          paymentStatus: "PAID",
          status: { notIn: ["COMPLETED", "CANCELED", "CANCELLED"] },
          scheduledDate: { gte: now, lte: transportHorizon },
        },
        orderBy: { scheduledDate: "asc" },
        take: SOURCE_LIMIT,
        select: {
          id: true,
          tripCode: true,
          status: true,
          scheduledDate: true,
          pickupTime: true,
          amount: true,
          currency: true,
          fromRegion: true,
          toRegion: true,
          createdAt: true,
          user: { select: { name: true, fullName: true, email: true } },
          property: { select: { title: true } },
        },
      }),
      prisma.cancellationRequest.findMany({
        where: { status: { in: ["SUBMITTED", "REVIEWING", "NEED_INFO", "APPROVED", "REFUND_PENDING"] } },
        orderBy: { updatedAt: "asc" },
        take: SOURCE_LIMIT,
        select: {
          id: true,
          bookingCode: true,
          status: true,
          refundAmount: true,
          createdAt: true,
          updatedAt: true,
          user: { select: { name: true, fullName: true, email: true } },
          booking: { select: { property: { select: { title: true } } } },
        },
      }),
      prisma.tourCase.findMany({
        where: { type: "CANCELLATION", status: { notIn: ["CLOSED", "RESOLVED", "WITHDRAWN", "REJECTED"] } },
        orderBy: { updatedAt: "asc" },
        take: SOURCE_LIMIT,
        select: {
          id: true,
          status: true,
          severity: true,
          resolutionAmount: true,
          createdAt: true,
          updatedAt: true,
          booking: { select: { bookingCode: true, title: true, guestName: true, guestEmail: true, currency: true } },
        },
      }),
      prisma.property.findMany({
        where: { status: "PENDING" },
        orderBy: { updatedAt: "asc" },
        take: SOURCE_LIMIT,
        select: {
          id: true,
          ownerId: true,
          title: true,
          type: true,
          regionName: true,
          lastSubmittedAt: true,
          createdAt: true,
          updatedAt: true,
          owner: { select: { name: true, fullName: true, email: true } },
        },
      }),
      // The same check the Lifecycle health page shows, so both always agree.
      checkBookings(),
      prisma.channelOperationalAlert.findMany({
        where: { status: "OPEN" },
        orderBy: [{ severity: "desc" }, { lastSeenAt: "asc" }],
        take: SOURCE_LIMIT,
        include: {
          connection: {
            select: {
              id: true,
              property: { select: { title: true } },
              provider: { select: { name: true, code: true } },
            },
          },
        },
      }),
      prisma.channelStopSellRequest.findMany({
        where: { status: "PENDING_APPROVAL" },
        orderBy: { requestedAt: "asc" },
        take: SOURCE_LIMIT,
        include: {
          connection: {
            select: {
              id: true,
              property: { select: { title: true } },
              provider: { select: { name: true, code: true } },
            },
          },
        },
      }),
      // Guest code requests the system could not send on its own. Empty until
      // the guest_code_request migration is applied.
      (prisma as any).guestCodeRequest.findMany({
        where: { status: { in: ["NEEDS_REVIEW", "UNREACHABLE"] } },
        orderBy: { createdAt: "asc" },
        take: SOURCE_LIMIT,
        select: {
          id: true, status: true, reason: true, createdAt: true,
          booking: { select: { guestName: true, property: { select: { title: true } } } },
        },
      }).catch(() => null as any[] | null),
      prisma.bookingPaymentCase.findMany({
        where: { status: { not: "RESOLVED" } },
        orderBy: { createdAt: "asc" },
        take: SOURCE_LIMIT,
        select: { id: true, status: true, createdAt: true, booking: { select: { guestName: true, property: { select: { title: true } } } } },
      }).catch(() => null),
    ]);

    const items: ActionCenterItem[] = [];

    // Match the payout eligibility gate: successful provider events on the
    // customer INV-* invoice are the evidence of collected money. Invoice
    // status alone is not proof, even for an admin-approved owner claim.
    const bookingIds = [...new Set(invoices.map((invoice) => invoice.booking.id))];
    const confirmedCheckoutPayments = bookingIds.length ? await prisma.paymentEvent.findMany({
      where: {
        status: "SUCCESS",
        invoice: { is: { bookingId: { in: bookingIds }, invoiceNumber: { startsWith: "INV-" } } },
      },
      select: { amount: true, currency: true, invoice: { select: { bookingId: true } } },
    }) : [];
    const confirmedByBooking = new Map<number, { confirmedTzs: number; hasOtherCurrency: boolean }>();
    for (const payment of confirmedCheckoutPayments) {
      const bookingId = payment.invoice?.bookingId;
      if (bookingId == null) continue;
      const confirmed = confirmedByBooking.get(bookingId) ?? { confirmedTzs: 0, hasOtherCurrency: false };
      if (payment.currency.trim().toUpperCase() === "TZS") confirmed.confirmedTzs += number(payment.amount);
      else confirmed.hasOtherCurrency = true;
      confirmedByBooking.set(bookingId, confirmed);
    }

    for (const invoice of invoices) {
      if (!isActionableOwnerPayout(invoice, confirmedByBooking.get(invoice.booking.id))) continue;
      const processing = upper(invoice.status) === "PROCESSING";
      const openedAt = invoice.approvedAt ?? invoice.updatedAt;
      const dueAt = deadlineFrom(processing ? invoice.updatedAt : openedAt, processing ? 6 : 24);
      const owner = invoice.owner.fullName || invoice.owner.name || invoice.owner.email || "Owner";
      items.push({
        id: `PAYOUT-${invoice.id}`,
        category: "PAYMENTS",
        severity: elevateWhenOverdue(processing ? "HIGH" : "MEDIUM", dueAt, now),
        title: processing ? "Payout still processing" : "Owner payout to send",
        summary: invoice.booking.property?.title || "Property",
        subject: owner,
        sourceType: "INVOICE",
        sourceId: String(invoice.id),
        createdAt: iso(openedAt),
        dueAt: iso(dueAt),
        detailHref: "/admin/payments?view=send",
        actionLabel: "Review payout",
        exposure: { amount: number(invoice.netPayable), currency: "TZS" },
        metadata: { status: invoice.status, bookingId: invoice.booking.id, payoutVerified: true },
      });
    }

    for (const trip of transports) {
      const scheduledAt = trip.pickupTime || trip.scheduledDate;
      const minutesUntil = (scheduledAt.getTime() - now.getTime()) / 60000;
      const severity: ActionSeverity = minutesUntil <= 120 ? "CRITICAL" : minutesUntil <= 24 * 60 ? "HIGH" : "MEDIUM";
      const customer = trip.user.fullName || trip.user.name || trip.user.email || "Customer";
      const route = [trip.fromRegion, trip.toRegion].filter(Boolean).join(" to ") || trip.property?.title || "Scheduled transport";
      items.push({
        id: `TRANSPORT-${trip.id}`,
        category: "TRANSPORT",
        severity,
        title: "Paid trip has no driver",
        summary: route,
        subject: [customer, trip.tripCode].filter(Boolean).join(" · "),
        sourceType: "TRANSPORT_BOOKING",
        sourceId: String(trip.id),
        createdAt: iso(trip.createdAt),
        dueAt: iso(scheduledAt),
        detailHref: "/admin/drivers/trips/scheduled",
        actionLabel: "Assign driver",
        exposure: trip.amount ? { amount: number(trip.amount), currency: trip.currency || "TZS" } : null,
        metadata: { status: trip.status, scheduledAt: iso(scheduledAt) },
      });
    }

    // Bookings already being decided here must not be reported twice by the booking check.
    const deciding = new Set<string>();
    for (const cancellation of cancellations) {
      const status = upper(cancellation.status), refundPending = status === "REFUND_PENDING", approved = status === "APPROVED", asked = status === "NEED_INFO";
      const href = `/admin/cancellations/${recordRef("cancellation", cancellation.id) ?? cancellation.id}`;
      deciding.add(href);
      const dueAt = deadlineFrom(cancellation.updatedAt, asked ? GUEST_ANSWER_HOURS : refundPending ? 6 : approved ? 12 : 24);
      if (asked && dueAt > now) continue;
      const baseSeverity: ActionSeverity = refundPending || approved ? "HIGH" : "MEDIUM";
      const customer = cancellation.user.fullName || cancellation.user.name || cancellation.user.email || "Guest";
      items.push({
        id: `CANCELLATION-${cancellation.id}`,
        category: "CANCELLATIONS",
        severity: elevateWhenOverdue(baseSeverity, dueAt, now),
        title: refundPending ? "Refund to send" : approved ? "Approved refund not started" : asked ? "Guest has not answered" : "Cancellation to decide",
        summary: cancellation.booking.property?.title || "Stay",
        subject: `${customer} · ${cancellation.bookingCode}`,
        sourceType: "CANCELLATION_REQUEST",
        sourceId: String(cancellation.id),
        createdAt: iso(cancellation.createdAt),
        dueAt: iso(dueAt),
        detailHref: href,
        actionLabel: refundPending || approved ? "Open refund" : "Open request",
        exposure: cancellation.refundAmount ? { amount: number(cancellation.refundAmount), currency: "TZS" } : null,
        metadata: { status: cancellation.status },
      });
    }

    for (const tourCase of tourCases) {
      if (cancelStep(tourCase.status, tourCase.resolutionAmount) === "closed") continue;
      const approved = upper(tourCase.status) === "APPROVED", href = `/admin/cancellations/tours/${recordRef("tour-case", tourCase.id) ?? tourCase.id}`;
      deciding.add(href);
      const dueAt = deadlineFrom(tourCase.updatedAt, approved ? 6 : 24);
      const baseSeverity = normalizeSeverity(tourCase.severity, "MEDIUM");
      const customer = tourCase.booking.guestName || tourCase.booking.guestEmail || "Tour guest";
      items.push({
        id: `TOUR-CASE-${tourCase.id}`,
        category: "CANCELLATIONS",
        severity: elevateWhenOverdue(baseSeverity, dueAt, now),
        title: approved ? "Tour refund to send" : "Tour cancellation to decide",
        summary: tourCase.booking.title || "Tour",
        subject: `${customer} · ${tourCase.booking.bookingCode}`,
        sourceType: "TOUR_CASE",
        sourceId: String(tourCase.id),
        createdAt: iso(tourCase.createdAt),
        dueAt: iso(dueAt),
        detailHref: href,
        actionLabel: approved ? "Open refund" : "Open request",
        exposure: tourCase.resolutionAmount
          ? { amount: number(tourCase.resolutionAmount), currency: tourCase.booking.currency || "TZS" }
          : null,
        metadata: { status: tourCase.status },
      });
    }

    for (const property of pendingProperties) {
      const submittedAt = property.lastSubmittedAt || property.updatedAt || property.createdAt;
      const dueAt = deadlineFrom(submittedAt, 48);
      const owner = property.owner.fullName || property.owner.name || property.owner.email || "Owner";
      items.push({
        id: `PROPERTY-APPROVAL-${property.id}`,
        category: "APPROVALS",
        severity: elevateWhenOverdue("MEDIUM", dueAt, now),
        title: "Property to approve",
        summary: [property.type.replace(/_/g, " ").toLowerCase(), property.regionName].filter(Boolean).join(" in "),
        subject: `${property.title} · ${owner}`,
        sourceType: "PROPERTY",
        sourceId: String(property.id),
        createdAt: iso(submittedAt),
        dueAt: iso(dueAt),
        detailHref: `/admin/properties/previews?propertyId=${recordRef("property", property.id) ?? property.id}`,
        actionLabel: "Review property",
        exposure: null,
      });
    }

    for (const booking of bookingCheck.bookings) {
      if (deciding.has(booking.href)) continue;
      for (const problem of booking.problems) {
        const since = problem.since ?? booking.createdAt, wrong = problem.level === "wrong", dueAt = deadlineFrom(since, wrong ? 6 : 24);
        items.push({
          id: `LIFECYCLE-${booking.kind}-${booking.id}-${problem.code}`,
          category: "LIFECYCLE",
          severity: elevateWhenOverdue(wrong ? "HIGH" : "MEDIUM", dueAt, now),
          title: HEALTH_NAMES[problem.code] ?? "Booking needs a look",
          summary: problem.says,
          subject: [booking.title, booking.who].filter(Boolean).join(" · "),
          sourceType: "BOOKING_HEALTH",
          sourceId: `${booking.kind}:${booking.id}:${problem.code}`,
          createdAt: iso(since),
          dueAt: iso(dueAt),
          detailHref: booking.href,
          actionLabel: "Open booking",
          exposure: null,
          metadata: { code: problem.code, step: problem.step },
        });
      }
    }

    for (const alert of channelAlerts) {
      const dueAt = deadlineFrom(alert.firstSeenAt, upper(alert.severity) === "CRITICAL" ? 1 : 6);
      const provider = alert.connection.provider.name || alert.connection.provider.code;
      items.push({
        id: `CHANNEL-${alert.id}`,
        category: "NRMS",
        severity: elevateWhenOverdue(normalizeSeverity(alert.severity, "HIGH"), dueAt, now),
        title: "Channel connection broken",
        summary: `${provider} reported ${text(alert.kind).toLowerCase().replace(/_/g, " ")}.`,
        subject: alert.connection.property.title,
        sourceType: "CHANNEL_ALERT",
        sourceId: String(alert.id),
        createdAt: iso(alert.firstSeenAt),
        dueAt: iso(dueAt),
        detailHref: "/admin/nrms/channels",
        actionLabel: "Open channels",
        exposure: null,
        metadata: { occurrences: alert.occurrenceCount, lastSeenAt: iso(alert.lastSeenAt) },
      });
    }

    for (const request of stopSellRequests) {
      const dueAt = deadlineFrom(request.requestedAt, 1);
      const provider = request.connection.provider.name || request.connection.provider.code;
      items.push({
        id: `STOP-SELL-${request.id}`,
        category: "NRMS",
        severity: elevateWhenOverdue("HIGH", dueAt, now),
        title: "Stop-sell to approve",
        summary: `${request.action.toLowerCase()} request for ${provider} inventory from ${eatDay(request.fromDate)} to ${eatDay(request.toDate)}.`,
        subject: request.connection.property.title,
        sourceType: "CHANNEL_STOP_SELL_REQUEST",
        sourceId: String(request.id),
        createdAt: iso(request.requestedAt),
        dueAt: iso(dueAt),
        detailHref: "/admin/nrms/channels",
        actionLabel: "Review request",
        exposure: null,
      });
    }

    for (const request of guestCodeRequests ?? []) {
      // A guest may be standing at the desk: 30 minutes to act.
      const dueAt = new Date(new Date(request.createdAt).getTime() + 30 * 60 * 1000);
      const unreachable = request.status === "UNREACHABLE";
      items.push({
        id: `GUEST-CODE-${request.id}`,
        category: "BOOKINGS",
        severity: elevateWhenOverdue("HIGH", dueAt, now),
        title: unreachable ? "Guest cannot be reached for a code" : "Check-in code request to check",
        summary: `${request.booking?.guestName || "A guest"} at ${request.booking?.property?.title || "a property"}. ${request.reason || ""}`.trim(),
        subject: request.booking?.property?.title || "Booking",
        sourceType: "GUEST_CODE_REQUEST",
        sourceId: String(request.id),
        createdAt: iso(new Date(request.createdAt)),
        dueAt: iso(dueAt),
        detailHref: "/admin/payment-cases",
        actionLabel: "Handle request",
        exposure: null,
      });
    }

    for (const paymentCase of paymentCases ?? []) {
      const unverified = paymentCase.status === "UNVERIFIED_REPORT";
      const dueAt = new Date(paymentCase.createdAt.getTime() + (unverified ? 48 : 2) * 60 * 60 * 1000);
      const reference = bookingPaymentCaseReference(paymentCase.id);
      items.push({
        id: `PAYMENT-CASE-${reference}`,
        category: "BOOKINGS",
        severity: elevateWhenOverdue(paymentCase.status === "INVENTORY_CONFLICT" ? "CRITICAL" : unverified ? "LOW" : "HIGH", dueAt, now),
        title: paymentCase.status === "INVENTORY_CONFLICT" ? "Paid, but the room is taken" : unverified ? "Payment claim to check" : "Paid, but no booking code",
        summary: `${paymentCase.booking.guestName || "A traveller"} at ${paymentCase.booking.property?.title || "a property"}. ${paymentCase.status.replace(/_/g, " ").toLowerCase()}.`,
        subject: paymentCase.booking.property?.title || "Booking",
        sourceType: "BOOKING_PAYMENT_CASE",
        sourceId: reference,
        createdAt: iso(paymentCase.createdAt),
        dueAt: iso(dueAt),
        detailHref: `/admin/payment-cases/${reference}`,
        actionLabel: unverified ? "Review claim" : "Reconcile payment",
        exposure: null,
      });
    }

    // Work closes itself once its record no longer needs anybody. A source that
    // was cut short or could not be read proves nothing, so it closes nothing.
    const whole = (rows: unknown[] | null) => rows !== null && rows.length < SOURCE_LIMIT;
    const read = Object.entries({
      INVOICE: whole(invoices), TRANSPORT_BOOKING: whole(transports), CANCELLATION_REQUEST: whole(cancellations), TOUR_CASE: whole(tourCases), PROPERTY: whole(pendingProperties), BOOKING_HEALTH: !bookingCheck.capped.length,
      CHANNEL_ALERT: whole(channelAlerts), CHANNEL_STOP_SELL_REQUEST: whole(stopSellRequests), GUEST_CODE_REQUEST: whole(guestCodeRequests), BOOKING_PAYMENT_CASE: whole(paymentCases),
    }).filter(([, complete]) => complete).map(([source]) => source);
    const tracked = await synchronizeAdminWorkItems(items, read, now);
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(actionPage(tracked, { view: text(req.query.view), kind: text(req.query.kind), q: text(req.query.q), page: Number(req.query.page) || 1, size: 10, me: Number((req as any).user?.id) }, now));
  } catch (error: any) {
    console.error("GET /api/admin/action-center error:", error);
    return res.status(500).json({ error: "The work list could not be read. Try again." });
  }
});

router.patch("/work-items/:id", async (req, res) => {
  const id = Number(req.params.id);
  const action = upper(req.body?.action);
  const actorId = Number((req as any).user?.id);
  const actorRole = upper((req as any).user?.role);
  const note = text(req.body?.note).slice(0, 1000);

  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Valid work item id is required" });
  if (!Number.isInteger(actorId) || actorId <= 0 || actorRole !== "ADMIN") return res.status(401).json({ error: "Admin session is required" });
  if (!["CLAIM", "UNASSIGN", "RESOLVE", "REOPEN"].includes(action)) {
    return res.status(400).json({ error: "Unsupported work item action" });
  }
  if (action === "RESOLVE" && note.length < 5) {
    return res.status(400).json({ error: "Write what you checked, in a few words." });
  }

  try {
    const current = await prisma.adminWorkItem.findUnique({ where: { id } });
    if (!current) return res.status(404).json({ error: "This work is no longer on the list." });

    const now = new Date();
    const retentionClass = retentionClassForActionCenter(current.category);
    const data: Record<string, unknown> = {};
    // Taking work is also saying it was seen: one step, not two.
    if (action === "CLAIM") {
      if (current.assignedToId && current.assignedToId !== actorId) return res.status(409).json({ error: "Somebody else has already taken this." });
      Object.assign(data, { assignedToId: actorId, status: "ACKNOWLEDGED", acknowledgedAt: current.acknowledgedAt || now, acknowledgedById: current.acknowledgedById || actorId });
    }
    if (action === "UNASSIGN") Object.assign(data, { assignedToId: null, status: "OPEN" });
    if (["CLAIM", "UNASSIGN"].includes(action) && current.status === "RESOLVED") return res.status(409).json({ error: "This is already closed." });
    // A refund, payout or approval is finished on its own record. Closing it by
    // note would only hide it, so a note can close a booking check and nothing else.
    if (action === "RESOLVE" && !CLOSED_BY_NOTE.has(current.sourceType)) return res.status(409).json({ error: "This closes by itself once the record is finished." });
    if (action === "RESOLVE") {
      data.status = "RESOLVED";
      data.resolvedAt = now;
      data.resolvedById = actorId;
      data.resolutionNote = note;
      Object.assign(data, retentionFields(retentionClass, now));
      if (!current.assignedToId) data.assignedToId = actorId;
    }
    if (action === "REOPEN") {
      data.status = current.acknowledgedAt ? "ACKNOWLEDGED" : "OPEN";
      data.resolvedAt = null;
      data.resolvedById = null;
      data.resolutionNote = null;
      data.expiresAt = null;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const workItem = await tx.adminWorkItem.update({
        where: { id },
        data,
      });
      const beforeJson = {
        status: current.status,
        assignedToId: current.assignedToId,
                acknowledgedAt: current.acknowledgedAt,
        resolvedAt: current.resolvedAt,
      };
      const afterJson = {
        action,
        status: workItem.status,
        assignedToId: workItem.assignedToId,
        acknowledgedAt: workItem.acknowledgedAt,
        resolvedAt: workItem.resolvedAt,
        note: note || null,
        sourceType: workItem.sourceType,
        sourceId: workItem.sourceId,
      };
      await tx.auditLog.create({
        data: {
          actorId,
          actorRole,
          action: `ACTION_CENTER_${action}`,
          entity: "ADMIN_WORK_ITEM",
          entityId: workItem.id,
          beforeJson,
          afterJson,
          ip: req.headers["x-forwarded-for"]?.toString()?.split(",")[0]?.trim() || req.socket.remoteAddress || null,
          ua: req.headers["user-agent"]?.toString() || null,
          createdAt: now,
          ...retentionFields(retentionClass, now),
        },
      });
      await tx.adminAudit.create({
        data: {
          adminId: actorId,
          performedBy: actorId,
          action: `ACTION_CENTER_${action}`,
          details: afterJson,
          createdAt: now,
          ...retentionFields(retentionClass, now),
        },
      });
      return workItem;
    });

    return res.json({ ok: true });
  } catch (error: any) {
    console.error("PATCH /api/admin/action-center/work-items/:id error:", error);
    return res.status(500).json({ error: "That could not be saved. Try again." });
  }
});

export default router;
