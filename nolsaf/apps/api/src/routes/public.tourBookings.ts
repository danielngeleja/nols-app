import { Router } from "express";
import { z } from "zod";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { publicLinkSigningSecret, verifyWithAnyPublicLinkSecret } from "../lib/publicLinkSecrets.js";
import { prisma } from "@nolsaf/prisma";
import { TOUR_CANCELLATION_POLICY_VERSION } from "../lib/tourCancellationPolicy.js";
import { REFUND_CHANNEL_POLICY } from "../lib/refundChannelCharges.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { sanitizeText } from "../lib/sanitize.js";
import { limitPublicTourBookingCreate } from "../middleware/rateLimit.js";
import { getAzamPayToken, invalidateAzamPayToken } from "../lib/azampay.auth.js";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import {
  AZAMPAY_API_URL,
  FETCH_TIMEOUT_MS,
  TZ_PHONE_RE,
  normalizePhone as normalizePhoneHelper,
  maskAzamPayPhone,
  describeAzamPayResponseBody,
  azampayPost,
} from "../lib/azampay.helpers.js";
import {
  CORAL_UCF_API_URL,
  coralPostJson64,
  parseCoralInitiateResponse,
} from "../lib/coralcommerce.helpers.js";
import { isReviewOnlyUrl } from "../lib/operatorPublicProfile.js";
import { getPaymentMethodAvailability } from "../lib/serviceAvailability.js";
import { verifyTourDocumentToken, type TourDocumentKind } from "../lib/tourDocumentToken.js";
import { loadTourReceiptDocument, loadTourVoucherDocument } from "../lib/tourDocuments.js";
import { generateBookingPDF } from "../lib/pdfGenerator.js";
import { verifyMnoWalletForCheckout } from "../services/azampay/mnoPreflight.js";
import { recordAgencyTourAttribution } from "../lib/salesAgencyTours.js";
import { recordPortfolioTourBooking } from "../lib/salesDistributionTours.js";
import { recordAcquisitionSource } from "../lib/acquisitionSource.js";
import { publicOperatorProfile } from "../lib/operatorPackages.js";
import { tourGuestExtras } from "../lib/tourGuestExtras.js";
import { lastRefusal, notPaid, providerRefused } from "../lib/payRefusal.js";

const router = Router();

// ── Constants ─────────────────────────────────────────────────────────────────
// AZAMPAY_API_URL, FETCH_TIMEOUT_MS, TZ_PHONE_RE imported from azampay.helpers
const PAYMENT_ACCESS_TOKEN_HOURS = 12;

// ── Rate limiters ─────────────────────────────────────────────────────────────
const tourPaymentLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 4,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: any) => `tour-pay:${req.ip || "anon"}`,
  message: { ok: false, error: "rate_limited", message: "Too many payment attempts. Please try again later." },
});

const tourDocumentLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "rate_limited", message: "Too many document requests. Please try again later." },
});

// Canonical Tour documents opened by the mobile app. Access is granted only by
// a short-lived token issued to the authenticated owner of this booking.
router.get(
  "/:id/documents/:kind",
  tourDocumentLimiter,
  asyncHandler(async (req: any, res, next) => {
    const bookingId = Number(req.params.id);
    const rawKind = String(req.params.kind || "").toLowerCase();
    if (rawKind === "receipt.html") return next();
    const kind = rawKind as TourDocumentKind;
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ ok: false, error: "invalid_id" });
    }
    if (kind !== "voucher" && kind !== "receipt") {
      return res.status(400).json({ ok: false, error: "invalid_document_type" });
    }

    const token = String(req.query.token || "");
    const access = verifyTourDocumentToken(token);
    if (!access || access.bookingId !== bookingId || access.kind !== kind) {
      return res.status(401).json({ ok: false, error: "invalid_document_token" });
    }

    const document = kind === "voucher"
      ? await loadTourVoucherDocument(bookingId, access.userId)
      : await loadTourReceiptDocument(bookingId, access.userId);
    if (!document.ok) {
      return res.status(document.status).json({
        ok: false,
        error: document.error,
        ...(kind === "receipt" && "message" in document && document.message ? { message: document.message } : {}),
      });
    }

    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
    return res.json(document.data);
  }),
);

// The signed mobile link uses the same printable receipt HTML as the
// authenticated web viewer, without exposing the customer's session token.
router.get(
  "/:id/documents/receipt.html",
  tourDocumentLimiter,
  asyncHandler(async (req: any, res) => {
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ ok: false, error: "invalid_id" });
    }

    const access = verifyTourDocumentToken(String(req.query.token || ""));
    if (!access || access.bookingId !== bookingId || access.kind !== "receipt") {
      return res.status(401).json({ ok: false, error: "invalid_document_token" });
    }

    const booking = await prisma.tourBooking.findFirst({
      where: { id: bookingId, customerId: access.userId },
      select: {
        id: true,
        bookingCode: true,
        title: true,
        destination: true,
        startDate: true,
        endDate: true,
        currency: true,
        grossAmount: true,
        paymentStatus: true,
        paidAt: true,
        travelerCount: true,
        guestName: true,
        guestPhone: true,
        operatorSnapshot: true,
      },
    });
    if (!booking) return res.status(404).json({ error: "Tour booking not found" });

    const paymentStatus = String(booking.paymentStatus || "").toUpperCase();
    if (!["PAID", "APPROVED", "DISBURSED", "SETTLED"].includes(paymentStatus)) {
      return res.status(409).json({ error: "receipt_not_available", message: "Receipt is available after successful payment." });
    }

    const operatorName = String(safeObject(booking.operatorSnapshot).companyName || "").trim();
    const formatDate = (date: Date) => date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    const start = booking.startDate ? new Date(booking.startDate) : null;
    const end = booking.endDate ? new Date(booking.endDate) : null;
    const dayOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const days = start && end ? Math.round((dayOf(end) - dayOf(start)) / 86_400_000) + 1 : null;
    const sameDay = !start || !end || dayOf(start) === dayOf(end);
    const travellers = Math.max(1, Number(booking.travelerCount || 1));
    const code = String(booking.bookingCode || "");
    const receiptNumber = code.replace(/^TOUR-/i, "TPR-") || code;
    const { html } = await generateBookingPDF({
      bookingId: booking.id,
      bookingCode: code,
      guestName: booking.guestName || "Traveller",
      guestPhone: booking.guestPhone || undefined,
      property: { title: booking.title || "Tour package", type: "Tour package", country: "Tanzania" },
      checkIn: booking.startDate ?? new Date(),
      checkOut: booking.endDate ?? booking.startDate ?? new Date(),
      totalAmount: Number(booking.grossAmount || 0),
      invoice: { receiptNumber, paidAt: booking.paidAt || undefined },
      document: {
        title: "TOUR RECEIPT",
        reservationKicker: "Tour",
        reservationSub: [booking.destination ? `${booking.destination}, Tanzania` : null, operatorName ? `with ${operatorName}` : null].filter(Boolean).join(" | "),
        periodColumn: "Travel",
        periodTitle: start ? (!sameDay && end ? `${formatDate(start)} to ${formatDate(end)}` : formatDate(start)) : "Dates to be confirmed",
        periodSub: [days && days > 1 ? `${days} days` : null, `${travellers} traveller${travellers === 1 ? "" : "s"}`].filter(Boolean).join(" | "),
        lineTitle: booking.title || "Tour package",
        lineSub: operatorName ? `Operated by ${operatorName}` : undefined,
        currency: booking.currency || "TZS",
        confirmationCopy: "Your tour is confirmed and paid. Show your voucher at the meetup. This document is not a fiscal tax receipt.",
        verifyUrl: null,
      },
    });
    if (!html) return res.status(500).json({ error: "Failed to generate receipt" });

    const filename = `Tour Receipt - ${receiptNumber}.pdf`.replace(/"/g, "");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
    res.setHeader("X-NoLSAF-Filename", filename);
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
    return res.send(html);
  }),
);

// ── JWT helpers ───────────────────────────────────────────────────────────────
export function signTourBookingAccessToken(tourBookingId: number): string {
  return jwt.sign(
    { typ: "TOUR_BOOKING_ACCESS", tourBookingId },
    publicLinkSigningSecret("tour_booking_secret_missing"),
    { expiresIn: `${PAYMENT_ACCESS_TOKEN_HOURS}h`, issuer: "nolsaf-public", subject: String(tourBookingId) }
  );
}

function verifyTourBookingAccessToken(token: string | undefined, tourBookingId: number): boolean {
  if (!token) return false;
  const decoded = verifyWithAnyPublicLinkSecret<any>(token, { issuer: "nolsaf-public", algorithms: ["HS256"] });
  return decoded?.typ === "TOUR_BOOKING_ACCESS" && Number(decoded.tourBookingId) === tourBookingId;
}

// ── Phone normalisation ───────
function isDraftPaymentAccessActive(createdAt: Date): boolean {
  const createdAtMs = createdAt instanceof Date && Number.isFinite(createdAt.getTime()) ? createdAt.getTime() : 0;
  return createdAtMs > 0 && createdAtMs + PAYMENT_ACCESS_TOKEN_HOURS * 60 * 60 * 1000 > Date.now();
}

// normalizePhone and azampayPost imported from azampay.helpers as normalizePhoneHelper / azampayPost
const normalizePhone = normalizePhoneHelper;

type OperatorProfile = {
  companyName?: string;
  contactEmail?: string;
  contactPhone?: string;
  operatingRegions?: unknown;
  packageItems?: unknown;
};

const createTourBookingSchema = z
  .object({
    operatorAgentId: z.number().int().positive(),
    packageId: z.string().min(1).max(120),
    travelerCount: z.number().int().positive().max(200).default(1),
    startDate: z.string().datetime().optional().nullable(),
    endDate: z.string().datetime().optional().nullable(),
    guestName: z.string().max(160).optional().default(""),
    guestEmail: z.string().email().max(160).optional().or(z.literal("")).default(""),
    guestPhone: z.string().max(40).optional().default(""),
    nationality: z.string().max(80).optional().default(""),
    notes: z.string().max(2000).optional().default(""),
    cancellationPolicyAccepted: z.literal(true),
    metadata: z.record(z.string(), z.unknown()).optional(),
    // Agency Desk link token. Only ever credits the booking to a sales partner
    // after it exists; it never changes price, operator or who pays.
    agencyRef: z.string().max(64).optional().nullable(),
    salesPortfolioToken: z.string().max(32).optional().nullable(),
  })
  .strict();

function asProfile(value: unknown): OperatorProfile {
  return value && typeof value === "object" ? (value as OperatorProfile) : {};
}

/** What travellers can book: the shared public rule (lib/operatorPackages.ts). */
function approvedProfile(value: unknown): OperatorProfile | null {
  const approved = publicOperatorProfile(value);
  return approved ? asProfile(approved) : null;
}

function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** The tour's own first photo, never an operator's document. */
function tourPhoto(snapshot: unknown): string | null {
  const pkg = safeObject(snapshot);
  const all = [pkg.images, pkg.photos, pkg.coverImage, pkg.image].flat();
  return all.find((url): url is string => typeof url === "string" && /^(https:\/\/|\/(?!\/))/.test(url) && !isReviewOnlyUrl(url)) ?? null;
}

function safeObject(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, any>) : {};
}

function money(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function clean(value: unknown, max = 500): string | null {
  const s = sanitizeText(String(value || "").trim()).slice(0, max);
  return s || null;
}

function truncate(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

function resolveCoralTourCurrency(value?: string | null): "TZS" | "USD" {
  const currency = String(value || "").trim().toUpperCase();
  if (currency === "TZS" || currency === "USD") return currency;

  const fallback = String(process.env.CORAL_UCF_CURRENCY || "").trim().toUpperCase();
  if (fallback === "TZS" || fallback === "USD") return fallback;

  return "TZS";
}

function requiredCoralTourConfig(): { username: string; password: string; alias: string; callbackUrl: string; successUrl: string; failureUrl: string } | null {
  const username = process.env.CORAL_UCF_USERNAME;
  const password = process.env.CORAL_UCF_PASSWORD;
  const alias = process.env.CORAL_UCF_ALIAS;
  const callbackUrl = process.env.CORAL_UCF_CALLBACK_URL;
  const successUrl = process.env.CORAL_UCF_POSTBACK_SUCCESS_URL;
  const failureUrl = process.env.CORAL_UCF_POSTBACK_FAILURE_URL || successUrl;
  const missing = [
    !username && "CORAL_UCF_USERNAME",
    !password && "CORAL_UCF_PASSWORD",
    !alias && "CORAL_UCF_ALIAS",
    !callbackUrl && "CORAL_UCF_CALLBACK_URL",
    !successUrl && "CORAL_UCF_POSTBACK_SUCCESS_URL",
  ].filter(Boolean);

  if (missing.length) {
    console.error(`[TourPay/Card] CoralCommerce not configured; missing ${missing.join(", ")}`);
    return null;
  }

  return { username: username!, password: password!, alias: alias!, callbackUrl: callbackUrl!, successUrl: successUrl!, failureUrl: failureUrl! };
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function findPackage(profile: OperatorProfile, packageId: string) {
  return asArray<any>(profile.packageItems).find((pkg, index) => String(pkg?.id || index) === packageId) || null;
}

async function getTourCommissionPercent(): Promise<number> {
  try {
    const settings =
      (await prisma.systemSetting.findUnique({ where: { id: 1 }, select: { agentCommissionPercent: true } as any })) ??
      (await prisma.systemSetting.create({ data: { id: 1 } } as any));
    const pct = Number((settings as any)?.agentCommissionPercent ?? 15);
    return Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 15;
  } catch {
    return 15;
  }
}

async function makeBookingCode(): Promise<string> {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  for (let i = 0; i < 8; i += 1) {
    const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
    const bookingCode = `TOUR-${stamp}-${suffix}`;
    const existing = await prisma.tourBooking.findUnique({ where: { bookingCode }, select: { id: true } });
    if (!existing) return bookingCode;
  }
  return `TOUR-${stamp}-${Date.now().toString(36).toUpperCase()}`;
}

router.post(
  "/",
  limitPublicTourBookingCreate,
  asyncHandler(async (req: any, res) => {
    const parsed = createTourBookingSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "invalid_tour_booking", details: parsed.error.flatten() });
    }

    const data = parsed.data;
    const agent = await prisma.agent.findFirst({
      where: {
        id: data.operatorAgentId,
        status: "ACTIVE",
        operatorProfile: { not: null },
      },
      select: {
        id: true,
        operatorProfile: true,
        user: {
          select: {
            id: true,
            name: true,
            fullName: true,
            email: true,
            phone: true,
          },
        },
      },
    });

    if (!agent) return res.status(404).json({ ok: false, error: "operator_not_found" });

    const profile = approvedProfile(agent.operatorProfile);
    if (!profile) return res.status(403).json({ ok: false, error: "operator_not_approved" });

    const pkg = findPackage(profile, data.packageId);
    if (!pkg) return res.status(404).json({ ok: false, error: "package_not_found" });
    const packageStatus = String(pkg?.status || "APPROVED").toUpperCase();
    if (!["APPROVED", "LIVE", "PUBLISHED", "ACTIVE"].includes(packageStatus)) {
      return res.status(403).json({ ok: false, error: "package_not_approved" });
    }

    const minPax = Math.max(1, num(pkg?.minPax) || 1);
    const maxPax = Math.max(minPax, num(pkg?.maxPax) || minPax);
    if (data.travelerCount < minPax || data.travelerCount > maxPax) {
      return res.status(400).json({
        ok: false,
        error: "invalid_traveler_count",
        minPax,
        maxPax,
      });
    }

    const baseUnitPrice = money(num(pkg?.pricePerPerson || pkg?.price));
    if (baseUnitPrice <= 0) {
      return res.status(400).json({ ok: false, error: "package_price_missing" });
    }

    const currency = String(pkg?.currency || "TZS").slice(0, 3).toUpperCase();
    const commissionPercent = await getTourCommissionPercent();
    const baseSubtotal = money(baseUnitPrice * data.travelerCount);
    const commissionAmount = money((baseSubtotal * commissionPercent) / 100);
    const grossAmount = money(baseSubtotal + commissionAmount);
    const operatorPayoutAmount = money(Math.max(0, grossAmount - commissionAmount));
    const unitPrice = money(grossAmount / data.travelerCount);
    const startDate = parseDate(data.startDate);
    const endDate = parseDate(data.endDate);

    const paymentAccessIssuedAt = new Date();
    const paymentAccessExpiresAt = new Date(paymentAccessIssuedAt.getTime() + PAYMENT_ACCESS_TOKEN_HOURS * 60 * 60 * 1000);
    const initialMetadata = {
      ...tourGuestExtras(data.metadata),
      tourCancellationPolicy: {
        version: TOUR_CANCELLATION_POLICY_VERSION,
        graceHours: 24,
        graceMinimumHoursBeforeStart: 72,
        partialRefundMinimumHoursBeforeStart: 96,
        partialRefundPercent: 50,
        commencementTrigger: "FIRST_VERIFIED_PICKUP_OR_ACTIVITY",
        refundChannelCharges: {
          cardSurchargePercent: REFUND_CHANNEL_POLICY.cardSurchargePercent,
          bankAndMobileCharges: "ACTUAL_BANK_CHARGES",
          adminChargeFlat: REFUND_CHANNEL_POLICY.adminChargeFlat,
          coolingOffExempt: REFUND_CHANNEL_POLICY.fullGraceExempt,
          operatorCausedExempt: true,
        },
        supplierCommittedEvidenceAccepted: true,
        accepted: true,
        acceptedAt: paymentAccessIssuedAt.toISOString(),
        acceptedByUserId: req.user?.id ?? null,
      },
      paymentAccess: {
        issuedAt: paymentAccessIssuedAt.toISOString(),
        expiresAt: paymentAccessExpiresAt.toISOString(),
        tokenHours: PAYMENT_ACCESS_TOKEN_HOURS,
        source: "PUBLIC_BOOKING_CREATE",
      },
    };
    const booking = await prisma.tourBooking.create({
      data: {
        bookingCode: await makeBookingCode(),
        operatorAgentId: agent.id,
        customerId: req.user?.id ?? null,
        packageId: data.packageId,
        packageSnapshot: pkg,
        operatorSnapshot: {
          companyName: profile.companyName || agent.user?.fullName || agent.user?.name || null,
          contactEmail: profile.contactEmail || agent.user?.email || null,
          contactPhone: profile.contactPhone || agent.user?.phone || null,
          operatingRegions: asArray(profile.operatingRegions),
        },
        title: clean(pkg?.name || pkg?.title || "Tour package", 200) || "Tour package",
        destination: clean(pkg?.destination, 200),
        category: clean(pkg?.category, 80),
        startDate,
        endDate,
        guestName: clean(data.guestName, 160),
        guestEmail: clean(data.guestEmail, 160),
        guestPhone: clean(data.guestPhone, 40),
        nationality: clean(data.nationality, 80),
        travelerCount: data.travelerCount,
        status: "PENDING_PAYMENT",
        paymentStatus: "UNPAID",
        payoutStatus: "NOT_READY",
        currency,
        unitPrice: unitPrice as any,
        grossAmount: grossAmount as any,
        commissionPercent: commissionPercent as any,
        commissionAmount: commissionAmount as any,
        operatorPayoutAmount: operatorPayoutAmount as any,
        notes: clean(data.notes, 2000),
        metadata: initialMetadata,
      },
    });
    const bookingAccessToken = signTourBookingAccessToken(booking.id);

    // Agency Desk credit: validated entirely on the server and isolated, so any
    // failure leaves the booking untouched. The operator is never told.
    if (data.agencyRef) {
      await recordAgencyTourAttribution(prisma, { tourBookingId: booking.id, token: data.agencyRef }).catch((error: any) => {
        console.warn("[sales-agency] tour attribution skipped:", error?.message || String(error));
      });
    }

    // Sales Partner collection: after the Agency Desk, which wins when both
    // are present (one partner per tour). Reporting at booking; whether it
    // earns is decided when the tour is completed.
    if (data.salesPortfolioToken) {
      await recordPortfolioTourBooking(prisma, data.salesPortfolioToken, booking.id).catch(() => false);
    }

    // Marketing channel (reporting only, needs the visitor's consent cookie).
    await recordAcquisitionSource(prisma, { type: "TOUR_BOOKING", id: booking.id }, req.headers.cookie);

    return res.status(201).json({
      ok: true,
      booking: {
        id: booking.id,
        bookingCode: booking.bookingCode,
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        currency: booking.currency,
        grossAmount: Number(booking.grossAmount),
        commissionAmount: Number(booking.commissionAmount),
        operatorPayoutAmount: Number(booking.operatorPayoutAmount),
        title: booking.title,
        destination: booking.destination,
        travelerCount: booking.travelerCount,
        startDate: booking.startDate,
      },
      accessToken: bookingAccessToken,
      accessTokenExpiresAt: paymentAccessExpiresAt.toISOString(),
      nextStep: "checkout",
    });
  }),
);

// ── GET /:id/payment-status ───

router.get(
  "/:id/payment-status",
  asyncHandler(async (req: any, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ ok: false, error: "invalid_id" });
    }

    const accessToken = String(req.query.accessToken || "");
    if (!verifyTourBookingAccessToken(accessToken, id)) {
      return res.status(403).json({ ok: false, error: "invalid_access_token" });
    }

    const booking = await prisma.tourBooking.findUnique({
      where: { id },
      select: {
        id: true,
        bookingCode: true,
        title: true,
        destination: true,
        category: true,
        startDate: true,
        endDate: true,
        packageSnapshot: true,
        travelerCount: true,
        status: true,
        paymentStatus: true,
        currency: true,
        grossAmount: true,
        unitPrice: true,
        commissionPercent: true,
        commissionAmount: true,
        guestName: true,
        guestPhone: true,
        payerPhone: true,
        paidAt: true,
        operatorSnapshot: true,
        createdAt: true,
        customerId: true,
      },
    });

    if (!booking) return res.status(404).json({ ok: false, error: "not_found" });
    if (booking.paymentStatus !== "PAID" && !booking.paidAt && !isDraftPaymentAccessActive(booking.createdAt)) {
      return res.status(410).json({ ok: false, error: "payment_access_expired", message: "This draft payment link has expired." });
    }

    return res.json({
      ok: true,
      booking: {
        id: booking.id,
        bookingCode: booking.bookingCode,
        title: booking.title,
        destination: booking.destination,
        category: booking.category,
        startDate: booking.startDate,
        travelerCount: booking.travelerCount,
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        currency: booking.currency,
        grossAmount: Number(booking.grossAmount),
        unitPrice: Number(booking.unitPrice),
        commissionPercent: Number(booking.commissionPercent),
        commissionAmount: Number(booking.commissionAmount),
        guestName: booking.guestName,
        guestPhone: booking.guestPhone,
        payerPhone: booking.payerPhone,
        paidAt: booking.paidAt,
        endDate: booking.endDate,
        photo: tourPhoto(booking.packageSnapshot),
        // Only the name: the operator's phone and email open with the paid booking.
        operatorSnapshot: { companyName: safeObject(booking.operatorSnapshot).companyName ?? null },
        // Booked signed out: the page asks for the account, because the voucher opens only from one.
        needsAccount: booking.customerId === null,
      },
      refusal: booking.paymentStatus === "PAID" ? null : await lastRefusal({ tourBookingId: booking.id }),
    });
  }),
);

/** A tour booked signed out goes to the account that pays for it, like a stay. One that already has an owner is never moved. */
async function giveTourToPayer(id: number, userId: unknown) {
  if (typeof userId !== "number") return;
  await prisma.tourBooking.updateMany({ where: { id, customerId: null, paidAt: null, paymentStatus: { not: "PAID" } }, data: { customerId: userId } });
}

// ── POST /:id/initiate-payment ────────────────────────────────────────────────

const tourMnoProviderSchema = z
  .enum(["Airtel", "Tigo", "Mixx", "Mpesa", "MPESA", "Halopesa", "Azampesa"])
  .transform((value): "Airtel" | "Tigo" | "Mpesa" | "Halopesa" | "Azampesa" => {
    if (value === "Mixx") return "Tigo";
    if (value === "MPESA") return "Mpesa";
    return value;
  });

const initiatePaymentSchema = z.object({
  phoneNumber: z.string().min(9).max(15),
  provider: tourMnoProviderSchema.default("Airtel"),
  accessToken: z.string().min(20).max(1024),
});

router.post(
  "/:id/initiate-payment",
  tourPaymentLimiter,
  asyncHandler(async (req: any, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ ok: false, error: "invalid_id" });
    }

    const parsed = initiatePaymentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "validation_error", details: parsed.error.flatten() });
    }

    const { phoneNumber, provider, accessToken } = parsed.data;

    if (!verifyTourBookingAccessToken(accessToken, id)) {
      return res.status(403).json({ ok: false, error: "invalid_access_token" });
    }

    const providerGate = await getPaymentMethodAvailability(provider);
    if (!providerGate.enabled) {
      return res.status(400).json({ ok: false, error: "payment_method_unavailable", message: providerGate.reason });
    }

    const normalizedPhone = normalizePhone(phoneNumber);
    if (!normalizedPhone) {
      return res.status(400).json({
        ok: false,
        error: "invalid_phone",
        message: "Please enter a valid Tanzanian phone number (e.g. +255712345678 or 0712345678).",
      });
    }

    const booking = await prisma.tourBooking.findUnique({
      where: { id },
      select: {
        id: true,
        bookingCode: true,
        status: true,
        paymentStatus: true,
        currency: true,
        grossAmount: true,
        paymentRef: true,
        title: true,
        operatorAgentId: true,
        paidAt: true,
        createdAt: true,
      },
    });

    if (!booking) return res.status(404).json({ ok: false, error: "not_found" });
    await giveTourToPayer(id, req.user?.id);

    if (booking.paymentStatus === "PAID" || booking.paidAt) {
      return res.status(400).json({ ok: false, error: "already_paid", message: "This booking is already paid." });
    }
    if (!isDraftPaymentAccessActive(booking.createdAt)) {
      return res.status(410).json({ ok: false, error: "payment_access_expired", message: "This draft payment link has expired." });
    }

    const amount = Math.round(Number(booking.grossAmount));
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ ok: false, error: "invalid_amount", message: "Booking has no payable amount." });
    }

    const currency = booking.currency || "TZS";
    if (currency !== "TZS") {
      return res.status(400).json({
        ok: false,
        error: "currency_not_supported",
        message: "Mobile money payments are only available for TZS bookings. Please use card payment.",
      });
    }

    const walletPreflight = await verifyMnoWalletForCheckout({ phoneNumber: normalizedPhone, provider });
    if (!walletPreflight.ok) {
      return res.status(walletPreflight.status).json({
        ok: false,
        error: walletPreflight.code,
        message: walletPreflight.message,
      });
    }

    const paymentRef = booking.paymentRef ?? `TOUR-${booking.id}-${Date.now()}`;

    const azampayBody = {
      accountNumber: normalizedPhone,
      amount: Math.round(amount).toString(),
      currency,
      externalId: paymentRef,
      language: "SW",
      provider,
      additionalProperties: {
        tourBookingId: booking.id.toString(),
        bookingCode: booking.bookingCode,
      },
    };

    let token: string;
    try {
      token = await getAzamPayToken();
    } catch {
      return res.status(503).json({ ok: false, error: "payment_unavailable", ...notPaid("SERVICE_DOWN") });
    }

    let apiRes = await azampayPost("/api/v1/Partner/PostCheckout", azampayBody, token);
    if (apiRes.status === 401) {
      await invalidateAzamPayToken();
      try { token = await getAzamPayToken(); } catch { /* handled below */ }
      apiRes = await azampayPost("/api/v1/Partner/PostCheckout", azampayBody, token!);
    }

    if (!apiRes.ok) {
      console.error(`[TourPay/MNO] Checkout HTTP ${apiRes.status} — body: ${apiRes.body.slice(0, 500)}`);
      return res.status(502).json({ ok: false, error: "payment_failed", ...notPaid("OTHER") });
    }

    // MNO PostCheckout is a USSD push to the phone — the real payment surface is the
    // handset, not a browser checkout page. Discard any checkoutUrl the sandbox returns
    // so the frontend stays on the "check your phone" prompt and polls /status.
    const responseSummary = describeAzamPayResponseBody(apiRes.body);
    let azampayData: any = { transactionId: responseSummary.transactionId };
    {
      const trimmed = apiRes.body.trim();
      if (!trimmed || trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
        // Empty 200 (push ack) OR sandbox debug URL — both mean "push sent"
      } else {
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed.success === false) {
            console.error("[TourPay/MNO] push refused by AzamPay", { tourBookingId: booking.id, paymentRef, message: parsed.message, messageCode: parsed.messageCode });
            return res.status(502).json({ ok: false, error: "payment_failed", ...providerRefused(parsed.message) });
          }
          azampayData = { transactionId: parsed.transactionId ?? null };
        } catch {
          console.error(`[TourPay/MNO] Non-JSON response HTTP ${apiRes.status} — body: ${trimmed.slice(0, 500)}`);
          return res.status(502).json({ ok: false, error: "payment_failed", ...notPaid("OTHER") });
        }
      }
    }

    // Update booking — store paymentRef and mark as PENDING
    console.info("[TourPay/MNO] checkout accepted", {
      tourBookingId: booking.id,
      paymentRef,
      provider,
      amount,
      currency,
      accountNumber: maskAzamPayPhone(normalizedPhone),
      apiHost: AZAMPAY_API_URL,
      httpStatus: apiRes.status,
      response: responseSummary,
    });

    await prisma.tourBooking.update({
      where: { id: booking.id },
      data: {
        paymentRef: booking.paymentRef ?? paymentRef,
        customerPaymentRef: booking.paymentRef ?? paymentRef,
        payerPhone: normalizedPhone,
        paymentStatus: "PENDING",
        checkoutSessionId: azampayData.transactionId ?? null,
      },
    });

    // Record payment event (non-fatal)
    try {
      await prisma.paymentEvent.create({
        data: {
          provider: "AZAMPAY",
          eventId: azampayData.transactionId ?? `${paymentRef}-${Date.now()}`,
          tourBookingId: booking.id,
          amount,
          currency,
          status: "PENDING",
          paymentChannel: "MNO",
          phone: normalizedPhone,
          payload: {
            transactionId: azampayData.transactionId ?? null,
            paymentRef,
            phoneNumber: normalizedPhone,
            provider,
            azampayResponse: responseSummary,
            apiHost: AZAMPAY_API_URL,
          },
        },
      });
    } catch (dbErr: any) {
      console.warn("[TourPay] Failed to create PaymentEvent:", dbErr?.message ?? dbErr);
    }

    return res.json({
      ok: true,
      transactionId: azampayData.transactionId ?? paymentRef,
      paymentRef,
      status: "PENDING",
    });
  }),
);

// ── POST /:id/initiate-bank-payment ──────────────────────────────────────────

const initiateBankPaymentSchema = z.object({
  bankCode:      z.enum(["CRDB","NMB"] as const),
  accountNumber: z.string().min(1).max(30).regex(/^[\w\-]+$/),
  merchantMobileNumber: z.string().min(9).max(15).regex(/^[\d+]+$/),
  otp:           z.string().min(1).max(50),
  accessToken:   z.string().min(20).max(1024),
});

router.post(
  "/:id/initiate-bank-payment",
  tourPaymentLimiter,
  asyncHandler(async (req: any, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0)
      return res.status(400).json({ ok: false, error: "invalid_id" });

    const parsed = initiateBankPaymentSchema.safeParse(req.body ?? {});
    if (!parsed.success)
      return res.status(400).json({ ok: false, error: "validation_error", details: parsed.error.flatten() });

    const { bankCode, accountNumber, merchantMobileNumber, otp, accessToken } = parsed.data;
    const normalizedBankMobile = normalizePhone(merchantMobileNumber);
    if (!normalizedBankMobile) {
      return res.status(400).json({
        ok: false,
        error: "invalid_phone",
        message: "Please enter a valid mobile number registered with your bank account.",
      });
    }
    const azamBankMobileNumber = normalizedBankMobile.replace(/^\+/, "");

    if (!verifyTourBookingAccessToken(accessToken, id))
      return res.status(403).json({ ok: false, error: "invalid_access_token" });

    const bankGate = await getPaymentMethodAvailability(`BANK_${bankCode}`);
    if (!bankGate.enabled)
      return res.status(400).json({ ok: false, error: "payment_method_unavailable", message: bankGate.reason });

    const booking = await prisma.tourBooking.findUnique({
      where:  { id },
      select: { id: true, bookingCode: true, status: true, paymentStatus: true,
                currency: true, grossAmount: true, paymentRef: true, createdAt: true, paidAt: true },
    });

    if (!booking) return res.status(404).json({ ok: false, error: "not_found" });
    await giveTourToPayer(id, req.user?.id);
    if (booking.paymentStatus === "PAID" || booking.paidAt)
      return res.status(400).json({ ok: false, error: "already_paid", message: "This booking is already paid." });
    if (!isDraftPaymentAccessActive(booking.createdAt))
      return res.status(410).json({ ok: false, error: "payment_access_expired", message: "This draft payment link has expired." });

    const amount   = Math.round(Number(booking.grossAmount));
    const currency = booking.currency || "TZS";
    if (!Number.isFinite(amount) || amount <= 0)
      return res.status(400).json({ ok: false, error: "invalid_amount" });
    if (currency !== "TZS") {
      return res.status(400).json({
        ok: false,
        error: "currency_not_supported",
        message: "Bank transfer payments are only available for TZS bookings. Please use card payment.",
      });
    }

    const paymentRef  = booking.paymentRef ?? `TOUR-BANK-${booking.id}-${Date.now()}`;
    const azampayBody = {
      amount:                Math.round(amount).toString(),
      currencyCode:          currency,
      merchantAccountNumber: accountNumber,
      merchantMobileNumber:  azamBankMobileNumber,
      merchantName:          process.env.AZAMPAY_APP_NAME || "NoLSAF",
      otp,
      provider:              bankCode,
      referenceId:           paymentRef,
      additionalProperties:  { tourBookingId: booking.id.toString(), bookingCode: booking.bookingCode },
    };

    let token: string;
    try { token = await getAzamPayToken(); }
    catch { return res.status(503).json({ ok: false, error: "payment_unavailable" }); }

    let apiRes = await azampayPost("/api/v1/Partner/BankCheckout", azampayBody, token);
    if (apiRes.status === 401) {
      await invalidateAzamPayToken();
      try { token = await getAzamPayToken(); } catch { /* handled below */ }
      apiRes = await azampayPost("/api/v1/Partner/BankCheckout", azampayBody, token!);
    }
    if (!apiRes.ok) {
      console.error(`[TourPay/Bank] Checkout HTTP ${apiRes.status} — body: ${apiRes.body.slice(0, 500)}`);
      return res.status(502).json({ ok: false, error: "payment_failed", ...notPaid("OTHER") });
    }

    let azampayData: any;
    try { azampayData = JSON.parse(apiRes.body); }
    catch {
      console.error(`[TourPay/Bank] Non-JSON response HTTP ${apiRes.status} — body: ${apiRes.body.slice(0, 500) || "(empty)"}`);
      return res.status(502).json({ ok: false, error: "payment_failed", ...notPaid("OTHER") });
    }
    if (azampayData?.success === false) {
      console.error("[TourPay/Bank] refused by AzamPay", { tourBookingId: booking.id, paymentRef, message: azampayData.message, messageCode: azampayData.messageCode });
      return res.status(502).json({ ok: false, error: "payment_failed", ...providerRefused(azampayData.message) });
    }

    await prisma.tourBooking.update({
      where: { id: booking.id },
      data:  { paymentRef: booking.paymentRef ?? paymentRef, customerPaymentRef: booking.paymentRef ?? paymentRef, paymentStatus: "PENDING", checkoutSessionId: azampayData.transactionId ?? null },
    });

    try {
      await prisma.paymentEvent.create({
        data: {
          provider:       "AZAMPAY",
          eventId:        azampayData.transactionId ?? `${paymentRef}-${Date.now()}`,
          tourBookingId:  booking.id,
          amount,
          currency,
          status:         "PENDING",
          paymentChannel: "BANK",
          rawStatus:      null,
          payload:        { transactionId: azampayData.transactionId ?? null, paymentRef, bankCode, merchantMobileNumber: normalizedBankMobile },
        },
      });
    } catch (dbErr: any) {
      console.warn("[TourPay/Bank] Failed to create PaymentEvent:", dbErr?.message ?? dbErr);
    }

    return res.json({ ok: true, transactionId: azampayData.transactionId ?? paymentRef, paymentRef, status: "PENDING" });
  }),
);

// ── POST /:id/initiate-card-payment ──────────────────────────────────────────

const initiateCardPaymentSchema = z.object({
  accessToken: z.string().min(20).max(1024),
  // "app" makes the post-payment browser redirect return to the native app
  // (nolsaf://tour-card-return) instead of the web tour-payment page.
  client: z.enum(["app"]).optional(),
});

router.post(
  "/:id/initiate-card-payment",
  tourPaymentLimiter,
  asyncHandler(async (req: any, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0)
      return res.status(400).json({ ok: false, error: "invalid_id" });

    const parsed = initiateCardPaymentSchema.safeParse(req.body ?? {});
    if (!parsed.success)
      return res.status(400).json({ ok: false, error: "validation_error", details: parsed.error.flatten() });

    const { accessToken, client } = parsed.data;

    if (!verifyTourBookingAccessToken(accessToken, id))
      return res.status(403).json({ ok: false, error: "invalid_access_token" });

    const cardGate = await getPaymentMethodAvailability("CARD");
    if (!cardGate.enabled)
      return res.status(400).json({ ok: false, error: "payment_method_unavailable", message: cardGate.reason });

    const coralConfig = requiredCoralTourConfig();
    if (!coralConfig) {
      return res.status(503).json({ ok: false, error: "payment_unavailable", ...notPaid("WAY_CLOSED") });
    }

    const booking = await prisma.tourBooking.findUnique({
      where:  { id },
      select: { id: true, bookingCode: true, status: true, paymentStatus: true,
                currency: true, grossAmount: true, paymentRef: true, createdAt: true, paidAt: true },
    });

    if (!booking) return res.status(404).json({ ok: false, error: "not_found" });
    await giveTourToPayer(id, req.user?.id);
    if (booking.paymentStatus === "PAID" || booking.paidAt)
      return res.status(400).json({ ok: false, error: "already_paid", message: "This booking is already paid." });
    if (!isDraftPaymentAccessActive(booking.createdAt))
      return res.status(410).json({ ok: false, error: "payment_access_expired", message: "This draft payment link has expired." });

    const amount   = Math.round(Number(booking.grossAmount));
    const currency = resolveCoralTourCurrency(booking.currency);
    if (!Number.isFinite(amount) || amount <= 0)
      return res.status(400).json({ ok: false, error: "invalid_amount" });

    const paymentRef = booking.paymentRef ?? `TOUR-CARD-${booking.id}-${Date.now()}`;
    const postbackParams = new URLSearchParams({ tourBookingId: String(booking.id), accessToken });
    if (client === "app") postbackParams.set("client", "app");
    const successUrl = `${coralConfig.successUrl}${coralConfig.successUrl.includes("?") ? "&" : "?"}${postbackParams.toString()}`;
    const failureUrl = `${coralConfig.failureUrl}${coralConfig.failureUrl.includes("?") ? "&" : "?"}${postbackParams.toString()}`;

    const coralBody = {
      Transaction: {
        Version: "3.16",
        Username: coralConfig.username,
        Password: coralConfig.password,
        Destination: "ucfurl",
        Submission: { Number: 1, Stamp: truncate(paymentRef, 40) },
        Identifier: paymentRef,
        Alias: coralConfig.alias,
        Currency: currency,
        Order: {
          Products: [
            {
              ID: 1,
              Code: "TOUR",
              Description: truncate(`NoLSAF tour booking ${booking.bookingCode}`, 100),
              Price: amount,
              Quantity: 1,
              VAT: 0,
              SubTotal: amount,
            },
          ],
          Delivery: { Auto: true },
          ProductTotal: amount,
        },
        UCF: {
          CustomerFullName: "NoLSAF Guest",
          CustomerEmail: "",
          CustomerMobile: "",
          CallbackUrl: coralConfig.callbackUrl,
          CallbackFormat: "json",
          CallbackMethod: "post",
          // Coral's sender must use TLS 1.2: our hosts refuse older protocols.
          CallbackProtocol: "tls12",
          CallbackVar: "UCFCallback",
          TransactionType: "03",
          PostBackSuccessUrl: successUrl,
          PostBackFailureUrl: failureUrl,
          DisplayOrderSummary: "true",
        },
      },
    };

    let apiRes;
    try {
      apiRes = await coralPostJson64(coralBody);
    } catch (err: any) {
      console.error("[TourPay/Card] CoralCommerce request failed:", err?.message ?? "unknown");
      return res.status(503).json({ ok: false, error: "payment_unavailable", ...notPaid("SERVICE_DOWN") });
    }
    if (!apiRes.ok) {
      console.error(`[TourPay/Card] CoralCommerce HTTP ${apiRes.status} via ${CORAL_UCF_API_URL} - body: ${apiRes.body.slice(0, 500)}`);
      return res.status(502).json({ ok: false, error: "payment_failed", ...notPaid("OTHER") });
    }

    let coralResult;
    try { coralResult = parseCoralInitiateResponse(apiRes.body); }
    catch {
      console.error(`[TourPay/Card] CoralCommerce non-JSON response HTTP ${apiRes.status} - body: ${apiRes.body.slice(0, 500) || "(empty)"}`);
      return res.status(502).json({ ok: false, error: "payment_failed", ...notPaid("OTHER") });
    }

    const checkoutUrl = coralResult.redirectUrl;
    if (coralResult.code !== "000" || !checkoutUrl) {
      console.error("[TourPay/Card] CoralCommerce initiation rejected", JSON.stringify({
        tourBookingId: booking.id,
        paymentRef,
        code: coralResult.code,
        message: coralResult.message,
        zone: coralResult.zone,
      }));
      return res.status(502).json({ ok: false, error: "payment_failed", ...providerRefused(coralResult.message) });
    }

    await prisma.tourBooking.update({
      where: { id: booking.id },
      data:  { paymentRef: booking.paymentRef ?? paymentRef, customerPaymentRef: booking.paymentRef ?? paymentRef, paymentStatus: "PENDING", paymentProvider: "CORALCOMMERCE", checkoutSessionId: truncate(paymentRef, 120) },
    });

    try {
      await prisma.paymentEvent.upsert({
        where: { eventId: `CORAL-TOUR-${paymentRef}` },
        update: {
          status:         "PENDING",
          checkoutUrl:    checkoutUrl.slice(0, 2048),
          rawStatus:      null,
          // `client` is read back by the Coral /postback handler so app payers
          // return to the app even if Coral drops our postback query string.
          payload:        { paymentRef, apiUrl: CORAL_UCF_API_URL, client: client === "app" ? "app" : "web" },
        },
        create: {
          provider:       "CORALCOMMERCE",
          eventId:        `CORAL-TOUR-${paymentRef}`,
          tourBookingId:  booking.id,
          amount,
          currency,
          status:         "PENDING",
          paymentChannel: "CARD",
          checkoutUrl:    checkoutUrl.slice(0, 2048),
          rawStatus:      null,
          // `client` is read back by the Coral /postback handler so app payers
          // return to the app even if Coral drops our postback query string.
          payload:        { paymentRef, apiUrl: CORAL_UCF_API_URL, client: client === "app" ? "app" : "web" },
        },
      });
    } catch (dbErr: any) {
      console.warn("[TourPay/Card] Failed to create PaymentEvent:", dbErr?.message ?? dbErr);
    }

    return res.json({ ok: true, transactionId: paymentRef, paymentRef, checkoutUrl, status: "PENDING" });
  }),
);

export default router;
