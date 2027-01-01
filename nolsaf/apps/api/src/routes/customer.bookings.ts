import { Router } from "express";
import type { RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { AuthedRequest, blockImpersonated, requireAuth } from "../middleware/auth.js";
import { generateCustomerBookingReceiptPdf } from "../lib/pdfDocuments.js";
import { generateBookingPDF } from "../lib/pdfGenerator.js";
import { makeQR } from "../lib/qr.js";
import { signPublicInvoiceAccessToken } from "../lib/publicInvoiceAccess.js";
import { computeDraftBookingAvailability } from "../lib/draftBookingAvailability.js";
import { buildPropertySlug } from "../lib/publicPropertyDto.js";
import { mapPropertyLifecycle } from "../lib/serviceLifecycle.js";
import { eventsOf } from "../lib/eventEntries.js";
import { paymentReportEligibility } from "../lib/bookingPaymentCaseEligibility.js";
import { bookingPaymentOutcome, PROVIDER_FAILED_STATUSES } from "../lib/bookingPaymentAttempt.js";
import {
  customerBookingReference,
  isCustomerBookingReference,
  matchesCustomerBookingReference,
} from "../lib/customerBookingReference.js";
import { z } from "zod";
import { StayReviewError, createStayReview, guestReviewSelect, guestReviewView, isFinishedStay } from "../lib/stayReviews.js";
import { stayBookingStyle } from "../lib/stayBookingStyle.js";
import { movedFrom } from "../lib/movedStay.js";
import { guestAct, guestMove, movePlaces, moveView, ownBooking, placesFor } from "../lib/selfMove.js";
import { refusalOf } from "../lib/bookingRelocation.js";
import { pickImages } from "../lib/publicPropertyDto.js";
import rateLimit from "express-rate-limit";

export const router = Router();

const stayReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  title: z.string().max(200).transform((v) => v.replace(/<[^>]*>/g, "")).optional().nullable(),
  comment: z.string().max(5000).transform((v) => v.replace(/<[^>]*>/g, "")).optional().nullable(),
  categoryRatings: z.record(z.string(), z.unknown()).optional().nullable(),
});

/**
 * Where a guest stands on reviewing a stay:
 *  - REVIEWED:   they already reviewed this property (from this stay or an earlier one)
 *  - CAN_REVIEW: the stay is finished and they have not reviewed the property yet
 *  - null:       not yet (stay not finished) or not applicable
 */
function stayReviewState(booking: { status: string; checkOut: Date; code?: unknown }, reviewed: boolean, now: Date) {
  if (reviewed) return "REVIEWED" as const;
  return isFinishedStay(booking, now) ? ("CAN_REVIEW" as const) : null;
}
router.use(requireAuth as RequestHandler);

/** Hours an unpaid booking draft stays payable before it flips to EXPIRED.
 *  Mirrors PAYMENT_ACCESS_TOKEN_HOURS used for tour-package drafts. */
const BOOKING_DRAFT_WINDOW_HOURS = 12;
const BOOKING_DRAFT_RETENTION_DAYS = 7;

function buildPhoneVariants(phoneRaw: string | null | undefined): string[] {
  const raw = String(phoneRaw ?? "").trim();
  if (!raw) return [];

  const compact = raw.replace(/\s+/g, "").replace(/-/g, "");
  const noPlus = compact.replace(/^\+/, "");
  const digitsOnly = noPlus.replace(/\D+/g, "");

  const variants = new Set<string>([raw, compact, noPlus]);
  if (digitsOnly) variants.add(digitsOnly);

  // Tanzania-friendly normalization: 0XXXXXXXXX <-> 255XXXXXXXXX
  if (digitsOnly.length === 9) {
    variants.add("0" + digitsOnly);
    variants.add("255" + digitsOnly);
    variants.add("+255" + digitsOnly);
  }

  if (digitsOnly.startsWith("0") && digitsOnly.length === 10) {
    const t = "255" + digitsOnly.slice(1);
    variants.add(t);
    variants.add("+" + t);
  }

  if (digitsOnly.startsWith("255") && digitsOnly.length === 12) {
    variants.add(digitsOnly);
    variants.add("+" + digitsOnly);
    variants.add("0" + digitsOnly.slice(3));
  }

  return Array.from(variants).filter(Boolean);
}

async function getUserContact(userId: number) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, phone: true, email: true },
  });
  return { id: userId, phone: user?.phone ?? null, email: user?.email ?? null };
}

function getTail9Digits(phoneRaw: string | null | undefined): string | null {
  const raw = String(phoneRaw ?? "").trim();
  if (!raw) return null;
  const digits = raw.replace(/\D+/g, "");
  if (digits.length < 9) return null;
  return digits.slice(-9);
}

async function findLegacyBookingIdsByPhoneTail(tail9: string): Promise<number[]> {
  try {
    const rows = await prisma.$queryRaw<Array<{ id: number }>>`
      SELECT id
      FROM \`booking\`
      WHERE \`userId\` IS NULL
        AND \`guestPhone\` IS NOT NULL
        AND RIGHT(REGEXP_REPLACE(\`guestPhone\`, '[^0-9]', ''), 9) = ${tail9}
    `;

    return rows.map((r: { id: number }) => r.id);
  } catch (error) {
    // If the DB doesn't support REGEXP_REPLACE (older MySQL), try a best-effort fallback
    // that strips the most common separators.
    try {
      const rows = await prisma.$queryRaw<Array<{ id: number }>>`
        SELECT id
        FROM \`booking\`
        WHERE \`userId\` IS NULL
          AND \`guestPhone\` IS NOT NULL
          AND RIGHT(
            REPLACE(REPLACE(REPLACE(REPLACE(\`guestPhone\`, ' ', ''), '-', ''), '+', ''), '\\t', ''),
            9
          ) = ${tail9}
      `;

      return rows.map((r: { id: number }) => r.id);
    } catch (fallbackError) {
      console.warn(
        "Legacy phone match query failed; falling back to userId-only.",
        error,
        fallbackError
      );
      return [];
    }
  }
}

function buildCustomerBookingWhere(user: { id: number }, legacyBookingIds: number[]) {
  const or: any[] = [{ userId: user.id }];
  if (legacyBookingIds.length) {
    or.push({ id: { in: legacyBookingIds } });
  }
  return { OR: or };
}

async function resolveCustomerBookingId(
  value: string,
  userId: number,
  legacyBookingIds: number[],
): Promise<number | null> {
  const normalized = String(value || "").trim();
  const numericId = Number(normalized);
  if (/^\d+$/.test(normalized) && Number.isInteger(numericId) && numericId > 0) {
    return numericId;
  }
  if (!isCustomerBookingReference(normalized)) return null;

  const candidates = await prisma.booking.findMany({
    where: buildCustomerBookingWhere({ id: userId }, legacyBookingIds),
    select: { id: true },
  });
  return candidates.find(({ id }) => matchesCustomerBookingReference(normalized, id))?.id ?? null;
}

/**
 * GET /api/customer/bookings
 * Get all bookings for the authenticated customer
 * Query params: status, page, pageSize, paidOnly, activeDraftsOnly
 */
router.get("/", (async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id;
    const { status, page = "1", pageSize = "20", paidOnly, activeDraftsOnly } = req.query as any;
    // paidOnly=1 → exclude unpaid drafts (used by dashboards that count confirmed stays only).
    const excludeDrafts = String(paidOnly ?? "") === "1" || String(paidOnly ?? "").toLowerCase() === "true";
    // activeDraftsOnly=1 keeps payable drafts in summary counts but removes them as
    // soon as their 12 hour payment window closes. The full Bookings page retains
    // expired unpaid attempts for seven days so customers can re-book. Payment
    // evidence and in-flight payments remain visible for reconciliation.
    const excludeExpiredDrafts =
      String(activeDraftsOnly ?? "") === "1" ||
      String(activeDraftsOnly ?? "").toLowerCase() === "true";
    const activeDraftCutoff = new Date(
      Date.now() - BOOKING_DRAFT_WINDOW_HOURS * 60 * 60 * 1000
    );
    const retainedDraftCutoff = new Date(
      Date.now() - BOOKING_DRAFT_RETENTION_DAYS * 24 * 60 * 60 * 1000
    );
    const visibleDraftCutoff = excludeExpiredDrafts ? activeDraftCutoff : retainedDraftCutoff;

    const userContact = await getUserContact(userId);

    const tail9 = getTail9Digits(userContact.phone);
    const legacyBookingIds = tail9 ? await findLegacyBookingIdsByPhoneTail(tail9) : [];

    // Two kinds of rows are shown:
    //  - Paid/active stays: CONFIRMED/CHECKED_IN/CHECKED_OUT with a check-in code.
    //  - Payment attempts: NEW bookings that reached checkout. They remain
    //    separate from stays even when a provider has reported payment.
    const where: any = {
      AND: [
        buildCustomerBookingWhere({ id: userId }, legacyBookingIds),
        {
          OR: [
            { paymentReconciliationCase: { isNot: null } },
            {
              status: { in: ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"] },
              code: { isNot: null },
            },
            {
              status: "NEW",
              invoices: { some: {} },
              OR: [
                { createdAt: { gte: visibleDraftCutoff } },
                { invoices: { some: { status: "PAID" } } },
                { invoices: { some: { paymentEvents: { some: { status: "SUCCESS" } } } } },
                // A still-PROCESSING invoice stays visible past retention only
                // while the provider has not answered. Once it reported a failure
                // the attempt is just expired and is swept like any other.
                ...(!excludeExpiredDrafts ? [{ invoices: { some: { status: "PROCESSING", paymentEvents: { none: { status: { in: PROVIDER_FAILED_STATUSES } } } } } }] : []),
                { invoices: { some: { status: "CUSTOMER_PAID" } } },
              ],
            },
          ],
        },
      ],
    };

    if (status) {
      // Explicit status filter (e.g. admin/legacy callers): keep the strict
      // paid-stay semantics and skip the draft branch.
      where.AND = where.AND.filter((clause: any) => !clause.OR);
      where.AND.push({ status: String(status) }, { code: { isNot: null } });
    } else if (excludeDrafts) {
      // Confirmed stays only — drop the draft branch from the OR.
      where.AND = where.AND.filter((clause: any) => !clause.OR);
      where.AND.push(
        { status: { in: ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"] } },
        { code: { isNot: null } }
      );
    }

    const pageNum = Math.max(1, Number(page) || 1);
    const pageSizeNum = Math.min(50, Math.max(1, Number(pageSize) || 20));
    const skip = (pageNum - 1) * pageSizeNum;

    const [bookings, total] = await Promise.all([
      prisma.booking.findMany({
        where,
        include: {
          property: {
            select: {
              id: true,
              nrmsBookingKey: true,
              title: true,
              type: true,
              regionName: true,
              district: true,
              city: true,
              status: true,
              roomsSpec: true,
              totalBedrooms: true,
              photos: true,
              images: { where: { status: "READY" }, take: 4, select: { url: true, thumbnailUrl: true, status: true } },
            },
          },
          code: {
            select: {
              id: true,
              code: true,
              status: true,
              generatedAt: true,
              issuedAt: true,
            },
          },
          paymentReconciliationCase: { select: { status: true, resolution: true, createdAt: true, updatedAt: true } },
          invoices: {
            select: {
              id: true,
              invoiceNumber: true,
              receiptNumber: true,
              status: true,
              total: true,
              netPayable: true,
              paidAt: true,
              updatedAt: true,
              paymentMethod: true,
              paymentEvents: { orderBy: { createdAt: "desc" }, take: 10, select: { status: true, createdAt: true } },
            },
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: pageSizeNum,
      }),
      prisma.booking.count({ where }),
    ]);

    // Calculate if bookings are valid (not expired)
    const now = new Date();
    // Properties this guest has already reviewed, for the "Rate your stay" prompt.
    const reviewedPropertyIds = new Set<number>(
      (
        await prisma.propertyReview.findMany({
          where: { userId, propertyId: { in: [...new Set(bookings.map((b) => b.propertyId))] } },
          select: { propertyId: true },
        })
      ).map((row) => row.propertyId),
    );
    const moves = await movedFrom(bookings.map((b) => b.id));
    // Stays being moved right now, so the list can point at the one that needs an answer.
    const moving = new Set((await prisma.bookingRelocation.findMany({ where: { bookingId: { in: bookings.map((b) => b.id) }, active: true }, select: { bookingId: true } })).map((row) => row.bookingId));
    const events = await eventsOf(bookings.map((b) => b.id));
    type BookingRow = (typeof bookings)[number];
    const bookingsWithValidity = await Promise.all(bookings.map(async (booking: BookingRow) => {
      const checkOut = new Date(booking.checkOut);
      const isValid = checkOut >= now && booking.status !== "CANCELED";
      const invoices = booking.invoices ?? [];
      const customerInvoices = invoices.filter((item) => item.invoiceNumber?.startsWith("INV-"));
      const paidInvoice = customerInvoices.find((item) => item.status === "PAID" || (item.status === "CUSTOMER_PAID" && Boolean(item.receiptNumber)));
      const invoice = paidInvoice || customerInvoices[0] || null;
      const isPaid = Boolean(paidInvoice);

      // A NEW booking is still an attempt even if the provider has sent a paid
      // signal. It must not enter the confirmed-stay bucket until finalized.
      const isDraft = booking.status === "NEW";
      // "Processing" lasts only while a live attempt is inside its limit
      // (5 min mobile money, 15 min card). After that it reads as failed or
      // no result, and the traveller may pay again.
      const latestInvoice = customerInvoices[0] || null;
      const paymentOutcome = isDraft && !isPaid ? bookingPaymentOutcome(latestInvoice as any, now) : { state: null, since: null };
      const paymentProcessing = paymentOutcome.state === "PROCESSING" || paymentOutcome.state === "SLOW";
      const paymentNeedsReview = isDraft && (isPaid || customerInvoices.some((item) => item.status === "CUSTOMER_PAID" || item.paymentEvents.some((event) => event.status === "SUCCESS")));
      const dashboardBucket = isDraft ? "DRAFT" : "PAID";

      let draftExpiresAt: string | null = null;
      let draftExpiryStatus: "ACTIVE" | "EXPIRED" | null = null;
      let invoiceId: number | null = null;
      let invoiceAccessToken: string | null = null;

      if (isDraft) {
        const createdAtMs = new Date(booking.createdAt).getTime();
        const expiresAtMs = createdAtMs + BOOKING_DRAFT_WINDOW_HOURS * 60 * 60 * 1000;
        draftExpiresAt = new Date(expiresAtMs).toISOString();
        draftExpiryStatus = paymentProcessing || paymentNeedsReview ? null : now.getTime() < expiresAtMs ? "ACTIVE" : "EXPIRED";

        // Only mint a payment-resume token while the draft is still payable.
        if (draftExpiryStatus === "ACTIVE" && invoice?.id) {
          invoiceId = invoice.id;
          try {
            invoiceAccessToken = signPublicInvoiceAccessToken(invoice.id, booking.id);
          } catch {
            invoiceAccessToken = null;
          }
        }
      }

      const draftAvailability = isDraft && !paymentProcessing && !paymentNeedsReview
        ? await computeDraftBookingAvailability(booking, { excludeBookingId: booking.id })
        : null;

      const property = booking.property
        ? {
            id: booking.property.id,
            title: booking.property.title,
            type: booking.property.type,
            regionName: booking.property.regionName,
            district: booking.property.district,
            city: booking.property.city,
            slug: buildPropertySlug(String(booking.property.title || ""), booking.property.nrmsBookingKey),
            photo: pickImages({ images: booking.property.images as any, photos: booking.property.photos, limit: 1 })[0] ?? null,
          }
        : null;

      return {
        id: booking.id,
        bookingReference: customerBookingReference(booking.id),
        property,
        movedFrom: moves.get(booking.id) ?? null,
        moving: moving.has(booking.id),
        event: events.get(booking.id) ?? null,
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        status: booking.status,
        totalAmount: booking.totalAmount,
        roomType: (booking as any).roomType || booking.roomCode || null,
        // The stored count is roomsQty; `rooms` was never a Booking column, so this read 1 for every stay.
        rooms: Number((booking as any).roomsQty ?? (booking as any).rooms ?? 1) || 1,
        // Rooms, whole units, or the entire place: lets apps word the count the way it was sold.
        bookingStyle: stayBookingStyle((booking.property as any)?.roomsSpec),
        services: (booking as any).services || null,
        isValid,
        isPaid,
        paymentProcessing,
        paymentNeedsReview,
        paymentOutcome: paymentOutcome.state,
        paymentOutcomeSince: paymentOutcome.since,
        bookingCode: booking.code?.code || null,
        paymentCase: booking.paymentReconciliationCase || null,
        paymentReportEligibility: paymentReportEligibility(booking, now),
        codeStatus: booking.code?.status || null,
        reviewState: stayReviewState(booking, reviewedPropertyIds.has(booking.propertyId), now),
        invoice: invoice,
        dashboardBucket,
        draftExpiresAt,
        draftExpiryStatus,
        invoiceId,
        invoiceAccessToken,
        draftAvailability,
        lifecycle: mapPropertyLifecycle({
          bookingStatus: booking.status,
          invoiceStatus: invoice?.status,
          hasInvoice: Boolean(invoice),
          receiptNumber: invoice?.receiptNumber,
          checkInCodeStatus: booking.code?.status,
          draftExpired: draftExpiryStatus === "EXPIRED",
          cancellationLoaded: false,
        }),
        createdAt: booking.createdAt,
        updatedAt: booking.updatedAt,
      };
    }));

    return res.json({
      items: bookingsWithValidity,
      total,
      page: pageNum,
      pageSize: pageSizeNum,
    });
  } catch (error: any) {
    console.error("GET /customer/bookings error:", error);
    return res.status(500).json({ error: "Failed to fetch bookings" });
  }
}) as RequestHandler);

/**
 * GET /api/customer/bookings/property-slugs
 * Returns the derived slugs of all properties the user has a confirmed/paid booking for.
 * Used by the public listing to show a "Booked" badge on previously-booked properties.
 */
router.get("/property-slugs", (async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id;
    const userContact = await getUserContact(userId);
    const tail9 = getTail9Digits(userContact.phone);
    const legacyBookingIds = tail9 ? await findLegacyBookingIdsByPhoneTail(tail9) : [];

    const bookings = await prisma.booking.findMany({
      where: {
        AND: [
          buildCustomerBookingWhere({ id: userId }, legacyBookingIds),
          { status: { in: ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"] } },
          { code: { isNot: null } },
        ],
      },
      select: {
        property: { select: { nrmsBookingKey: true, title: true } },
      },
    });

    const slugs = Array.from(
      new Set(bookings.map((b) => buildPropertySlug(b.property.title, b.property.nrmsBookingKey)))
    );

    res.json({ slugs });
  } catch (err) {
    console.error("GET /api/customer/bookings/property-slugs error:", err);
    res.status(500).json({ error: "Failed to load booked properties" });
  }
}) as RequestHandler);

/**
 * GET /api/customer/bookings/:reference
 * Get detailed booking information including full details
 */
router.get("/:id", (async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id;
    const userContact = await getUserContact(userId);

    const tail9 = getTail9Digits(userContact.phone);
    const legacyBookingIds = tail9 ? await findLegacyBookingIdsByPhoneTail(tail9) : [];
    const bookingId = await resolveCustomerBookingId(req.params.id, userId, legacyBookingIds);

    if (!bookingId) {
      return res.status(404).json({ error: "Booking not found" });
    }

    const booking = await prisma.booking.findFirst({
      where: {
        id: bookingId,
        ...buildCustomerBookingWhere({ id: userId }, legacyBookingIds),
        // A check-in code only exists after payment, so `code` already gates this to
        // paid bookings. Don't restrict to a narrow status set — a paid booking whose
        // status wasn't flipped to CONFIRMED (e.g. a missed webhook) must still resolve.
        status: { notIn: ["CANCELED"] },
        code: { isNot: null },
      },
      include: {
        property: {
          include: {
            images: { where: { status: "READY" }, take: 4, select: { url: true, thumbnailUrl: true, status: true } },
            owner: {
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
              },
            },
          },
        },
        code: true,
        invoices: {
          take: 1,
          orderBy: { createdAt: "desc" },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          },
        },
      },
    });

    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }

    // Calculate validity
    const now = new Date();
    const checkOut = new Date(booking.checkOut);
    const isValid = checkOut >= now && booking.status !== "CANCELED";
    const invoice = (booking as any).invoices?.[0] || null;
    const isPaid =
      invoice?.status === "PAID" ||
      (invoice?.status === "CUSTOMER_PAID" && Boolean((invoice as any)?.receiptNumber));

    const myReview = await prisma.propertyReview.findFirst({
      where: { userId, propertyId: booking.propertyId },
      select: guestReviewSelect,
      orderBy: { createdAt: "desc" },
    });

    return res.json({
      ...booking,
      bookingReference: customerBookingReference(booking.id),
      movedFrom: (await movedFrom([booking.id])).get(booking.id) ?? null,
      event: (await eventsOf([booking.id])).get(booking.id) ?? null,
      photo: pickImages({ images: (booking.property as any)?.images, photos: (booking.property as any)?.photos, limit: 1 })[0] ?? null,
      propertySlug: buildPropertySlug(String(booking.property?.title || ""), (booking.property as any)?.nrmsBookingKey),
      // Same shape as the list: the stored count plus how the stay is sold.
      rooms: Number((booking as any).roomsQty ?? 1) || 1,
      bookingStyle: stayBookingStyle((booking.property as any)?.roomsSpec),
      isValid,
      isPaid,
      review: {
        state: stayReviewState(booking, Boolean(myReview), now),
        mine: guestReviewView(myReview),
      },
    });
  } catch (error: any) {
    console.error("GET /customer/bookings/:id error:", error);
    return res.status(500).json({ error: "Failed to fetch booking" });
  }
}) as RequestHandler);

/**
 * POST /api/customer/bookings/:reference/review
 * Rate a finished stay. The review is tied to this booking, so it shows as a verified stay.
 */
router.post("/:id/review", blockImpersonated as RequestHandler, (async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id;
    const parsed = stayReviewSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Choose a star rating from 1 to 5" });

    const userContact = await getUserContact(userId);
    const tail9 = getTail9Digits(userContact.phone);
    const legacyBookingIds = tail9 ? await findLegacyBookingIdsByPhoneTail(tail9) : [];
    const bookingId = await resolveCustomerBookingId(req.params.id, userId, legacyBookingIds);
    if (!bookingId) return res.status(404).json({ error: "Booking not found" });

    const booking = await prisma.booking.findFirst({
      where: { id: bookingId, ...buildCustomerBookingWhere({ id: userId }, legacyBookingIds), status: { notIn: ["CANCELED"] } },
      select: { id: true, propertyId: true, status: true, checkOut: true, code: { select: { id: true } } },
    });
    if (!booking) return res.status(404).json({ error: "Booking not found" });

    const created = await createStayReview({ userId, booking, review: parsed.data });
    return res.status(201).json({ review: guestReviewView(created) });
  } catch (error: any) {
    if (error instanceof StayReviewError) return res.status(error.status).json({ error: error.message });
    console.error("POST /customer/bookings/:id/review error:", error);
    return res.status(500).json({ error: "Your review was not saved. Please try again." });
  }
}) as RequestHandler);

/* The guest's own move: where it stands, the places left, and each step they take. */
const moveLimit = (limit: number) => rateLimit({
  windowMs: 60_000, limit, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req: any) => String(req.user?.id ?? "none"),
  message: { error: "Please wait a minute, then try again." },
});
const moveRoute = (work: (req: AuthedRequest, bookingId: number) => Promise<unknown>): RequestHandler => (async (req: AuthedRequest, res) => {
  try {
    const bookingId = await ownBooking(req.user!.id, String(req.params.id || ""));
    if (!bookingId) return res.status(404).json({ error: "Booking not found" });
    return res.json(await work(req, bookingId));
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: "Check what you entered and try again." });
    const no = refusalOf(error);
    if (no) return res.status(no.status).json({ error: no.error });
    console.error("customer booking move error:", error?.message || error);
    return res.status(500).json({ error: "This did not work. Please try again." });
  }
}) as RequestHandler;
router.get("/:id/move", moveLimit(40), moveRoute((_req, bookingId) => moveView(bookingId)));
// A search checks many rooms, so it has the tighter limit.
router.get("/:id/move/places", moveLimit(12), moveRoute(async (req, bookingId) => ({ places: await movePlaces(bookingId, placesFor.parse(req.query)) })));
router.post("/:id/move", blockImpersonated as RequestHandler, moveLimit(10), moveRoute((req, bookingId) => guestMove(req as any, bookingId, guestAct.parse(req.body))));

/**
 * GET /api/customer/bookings/:reference/pdf
 * Generate and download PDF reservation form for a booking
 */
router.get("/:id/pdf", (async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id;
    const userContact = await getUserContact(userId);

    const tail9 = getTail9Digits(userContact.phone);
    const legacyBookingIds = tail9 ? await findLegacyBookingIdsByPhoneTail(tail9) : [];
    const bookingId = await resolveCustomerBookingId(req.params.id, userId, legacyBookingIds);

    if (!bookingId) {
      return res.status(404).json({ error: "Booking not found" });
    }

    const booking = await prisma.booking.findFirst({
      where: {
        id: bookingId,
        ...buildCustomerBookingWhere({ id: userId }, legacyBookingIds),
        // A check-in code only exists after payment, so `code` already gates this to
        // paid bookings. Don't restrict to a narrow status set — a paid booking whose
        // status wasn't flipped to CONFIRMED (e.g. a missed webhook) must still resolve.
        status: { notIn: ["CANCELED"] },
        code: { isNot: null },
      },
      include: {
        property: true,
        code: true,
        user: {
          select: {
            name: true,
            phone: true,
          },
        },
        invoices: {
          select: {
            invoiceNumber: true,
            receiptNumber: true,
            paidAt: true,
            receiptQrPng: true,
          },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }

    // Allow generating PDF for both valid and expired bookings as long as a booking code exists.
    // (Expired means after checkout; code may have been USED.)
    if (!booking.code?.codeVisible) {
      return res.status(400).json({ error: "Booking code not available" });
    }

    const codeVisible = booking.code!.codeVisible;
    const propertySlug = (booking.property?.title ?? "booking").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase();
    const filename = `Receipt-${codeVisible}-${propertySlug}.pdf`;
    const invoice = booking.invoices[0] ?? null;
    const generatedQr = invoice?.receiptQrPng
      ? Buffer.from(invoice.receiptQrPng)
      : (await makeQR(JSON.stringify({
          type: "NOLSAF_BOOKING_RECEIPT",
          bookingCode: codeVisible,
          receiptNumber: invoice?.receiptNumber || codeVisible,
          invoiceNumber: invoice?.invoiceNumber || null,
        }))).png;

    const pdfBuffer = await generateCustomerBookingReceiptPdf({
      receiptNumber: invoice?.receiptNumber || codeVisible,
      invoiceNumber: invoice?.invoiceNumber || null,
      bookingCode: codeVisible,
      paidAt: invoice?.paidAt || (booking as any).confirmedAt || null,
      guestName: booking.guestName || booking.user?.name || "Guest",
      guestPhone: booking.guestPhone || booking.user?.phone || null,
      propertyName: booking.property?.title || "Property",
      propertyLocation: [booking.property?.city, booking.property?.district, booking.property?.regionName]
        .filter(Boolean).join(", ") || null,
      roomDescription: [
        (booking as any).roomType || (booking.property as any)?.type,
        (() => {
          const style = stayBookingStyle((booking.property as any)?.roomsSpec);
          if (style === "ENTIRE") return "Entire place";
          if (!booking.roomsQty) return null;
          const word = style === "UNITS" ? "whole unit" : "room";
          return `${booking.roomsQty} ${word}${booking.roomsQty === 1 ? "" : "s"}`;
        })(),
      ].filter(Boolean).join(" | ") || null,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      totalAmount: Number(booking.totalAmount || 0),
      currency: "TZS",
      qrPng: generatedQr,
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Length", String(pdfBuffer.length));
    return res.send(pdfBuffer);
  } catch (error: any) {
    console.error("GET /customer/bookings/:id/pdf error:", error);
    return res.status(500).json({ error: "Failed to generate PDF" });
  }
}) as RequestHandler);

/**
 * GET /api/customer/bookings/:reference/receipt.html
 * Returns the same HTML receipt the admin sees — rendered client-side to PDF via html2pdf.js.
 */
router.get("/:id/receipt.html", (async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id;
    const userContact = await getUserContact(userId);
    const tail9 = getTail9Digits(userContact.phone);
    const legacyBookingIds = tail9 ? await findLegacyBookingIdsByPhoneTail(tail9) : [];
    const bookingId = await resolveCustomerBookingId(req.params.id, userId, legacyBookingIds);

    if (!bookingId) {
      return res.status(404).json({ error: "Booking not found" });
    }

    const booking = await prisma.booking.findFirst({
      where: {
        id: bookingId,
        ...buildCustomerBookingWhere({ id: userId }, legacyBookingIds),
        // A check-in code only exists after payment, so `code` already gates this to
        // paid bookings. Don't restrict to a narrow status set — a paid booking whose
        // status wasn't flipped to CONFIRMED (e.g. a missed webhook) must still resolve.
        status: { notIn: ["CANCELED"] },
        code: { isNot: null },
      },
      include: {
        property: true,
        code: true,
        user: { select: { name: true, phone: true } },
        invoices: {
          select: { invoiceNumber: true, receiptNumber: true, paidAt: true },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    if (!booking) return res.status(404).json({ error: "Booking not found" });
    if (!booking.code?.codeVisible) return res.status(400).json({ error: "Booking code not available" });

    const inv: any = (booking as any).invoices?.[0] ?? null;
    const nights = Math.max(1, Math.ceil(
      (new Date(booking.checkOut).getTime() - new Date(booking.checkIn).getTime()) / 86400000
    ));

    const bookingDetails: any = {
      bookingId: booking.id,
      bookingCode: booking.code.codeVisible,
      guestName: booking.guestName || booking.user?.name || "Guest",
      guestPhone: booking.guestPhone || booking.user?.phone || undefined,
      property: {
        title: booking.property?.title || "Property",
        type: (booking.property as any)?.type || "Property",
        regionName: booking.property?.regionName || undefined,
        district: booking.property?.district || undefined,
        city: booking.property?.city || undefined,
        country: booking.property?.country || "Tanzania",
      },
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      roomType: (booking as any).roomType || (booking as any).roomCode || undefined,
      rooms: (booking as any).roomsQty || undefined,
      bookingStyle: stayBookingStyle((booking.property as any)?.roomsSpec),
      nights,
      totalAmount: Number(booking.totalAmount || 0),
      invoice: inv ? {
        invoiceNumber: inv.invoiceNumber || undefined,
        receiptNumber: inv.receiptNumber || undefined,
        paidAt: inv.paidAt || undefined,
      } : undefined,
    };

    const { html } = await generateBookingPDF(bookingDetails);
    if (!html) return res.status(500).json({ error: "Failed to generate receipt" });

    const codeVisible = booking.code.codeVisible;
    const safeFilename = `Booking Receipt - ${codeVisible}.pdf`.replace(/"/g, '\\"');
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Disposition", `inline; filename="${safeFilename}"`);
    res.setHeader("X-NoLSAF-Filename", safeFilename);
    return res.send(html);
  } catch (error: any) {
    console.error("GET /customer/bookings/:id/receipt.html error:", error);
    return res.status(500).json({ error: "Failed to generate receipt" });
  }
}) as RequestHandler);

// Get authenticated user's booking count for a specific property
router.get("/property/:propertyId/my-count", (async (req, res) => {
  try {
    const user = (req as AuthedRequest).user;
    if (!user?.id) return res.status(401).json({ error: "unauthorized" });

    const propertyId = parseInt(req.params.propertyId, 10);
    if (isNaN(propertyId)) return res.status(400).json({ error: "invalid_property_id" });

    const { phone, email } = await getUserContact(user.id);
    const phoneVariants = buildPhoneVariants(phone);

    const count = await prisma.booking.count({
      where: {
        propertyId,
        status: { in: ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"] },
        code: { isNot: null },
        OR: [
          { userId: user.id },
          ...(email ? [{ guestEmail: email }] : []),
          ...(phoneVariants.length > 0 ? [{ guestPhone: { in: phoneVariants } }] : []),
        ],
      },
    });

    return res.json({ count });
  } catch (error: any) {
    console.error("GET /customer/bookings/property/:propertyId/my-count error:", error);
    return res.status(500).json({ error: "server_error" });
  }
}) as RequestHandler);

export default router;
