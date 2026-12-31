/**
 * CoralCommerce Hosted Card Checkout Routes
 *
 * UCF is a hosted checkout flow. We submit a Base64 JSON message as `json64`,
 * receive a hosted RedirectUrl, and rely on encrypted callback/postback
 * notifications to finalize the invoice.
 */

import { entriesToCharge, entryMoney } from "../lib/eventEntries.js";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { blockImpersonated, requireAuth } from "../middleware/auth.js";
import { decodePublicInvoiceAccessToken } from "../lib/publicInvoiceAccess.js";
import { checkTenancyPayable, isTenancyPaymentRef, newTenancyPaymentRef, settleTenancyPayment } from "../lib/longStay/payment.js";
import { isTenancyRef, loadOwnTenancy, TenancyError } from "../lib/longStay/tenancyService.js";
import { failRidePayment, payableRide, RideAddonError, RIDE_PAYMENT_REF, rideOfPayment, settleRidePayment, startRidePayment } from "../lib/rideAddon.js";
import { findOwnRide } from "../lib/rideOwner.js";
import { computeDraftBookingAvailability, unavailableDraftPaymentResponse } from "../lib/draftBookingAvailability.js";
import { getPaymentMethodAvailability } from "../lib/serviceAvailability.js";
import {
  idemGet,
  idemSet,
} from "../lib/azampay.helpers.js";
import {
  CORAL_UCF_API_URL,
  coralPostJson64,
  makeCoralRateLimiter,
  parseCoralEncryptedJson,
  parseCoralInitiateResponse,
} from "../lib/coralcommerce.helpers.js";
import { markInvoicePaid, markGroupBookingDepositPaid, markTourBookingPaid, recordPaymentVariance } from "./webhooks.payments.js";
import { markNrmsPaymentFailed, reconcileNrmsPaymentAndAccrue } from "../lib/nrmsBilling.js";
import { nrmsTokenFromCoralInitiationPayload } from "../lib/nrmsCoral.js";
import { releaseFailedBookingPayment } from "../lib/bookingPaymentAttempt.js";
import { notifyAdmins, notifyOwner, notifyUser } from "../lib/notifications.js";

const router = Router();
const coralFormParser = multer().none();

const coralUserLimiter = makeCoralRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  keyFn: (req: any) => String(req.user?.id || req.ip || "anon"),
});

const coralTargetLimiter = makeCoralRateLimiter({
  windowMs: 5 * 60 * 1000,
  limit: 3,
  keyFn: (req: any) => {
    const invoiceId = req.body?.invoiceId ?? "unknown";
    const user = req.user?.id || req.ip || "anon";
    return `coral-card:${user}:${invoiceId}`;
  },
});

export const coralCardInitiateSchema = z.object({
  invoiceId: z.number().int().positive(),
  idempotencyKey: z.string().min(8).max(128).optional(),
  accessToken: z.string().min(20).max(1024).optional(),
  // Set to "app" by the native mobile app so the post-payment browser redirect
  // returns to the app (nolsaf://card-return) instead of the web payment page.
  client: z.enum(["app"]).optional(),
});

function verifyPublicInvoiceAccessToken(
  token: string | undefined,
  invoiceId: number,
  bookingId: number
): boolean {
  const decoded = decodePublicInvoiceAccessToken(token || "");
  return (
    decoded?.typ === "PUBLIC_INVOICE_ACCESS" &&
    Number(decoded.invoiceId) === invoiceId &&
    Number(decoded.bookingId) === bookingId
  );
}

function requiredCoralConfig(): { username: string; password: string; alias: string; callbackUrl: string; successUrl: string; failureUrl: string } | null {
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
    console.error(`[CoralCommerce/Card] Missing env var(s): ${missing.join(", ")}`);
    return null;
  }

  return { username: username!, password: password!, alias: alias!, callbackUrl: callbackUrl!, successUrl: successUrl!, failureUrl: failureUrl! };
}

function truncate(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

function appendQueryParams(url: string, params: Record<string, string | undefined>): string {
  const cleanParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) cleanParams.set(key, value);
  }
  const query = cleanParams.toString();
  if (!query) return url;
  return `${url}${url.includes("?") ? "&" : "?"}${query}`;
}

function buildCoralOrder(params: {
  invoice: any;
  amount: number;
  currency: string;
  paymentRef: string;
  config: NonNullable<ReturnType<typeof requiredCoralConfig>>;
}) {
  const { invoice, amount, currency, paymentRef, config } = params;
  const booking = invoice.booking;
  const title = booking?.property?.title || `NoLSAF booking invoice ${invoice.id}`;
  const guestName = booking?.guestName || booking?.user?.name || "NoLSAF Guest";
  const guestEmail = booking?.guestEmail || booking?.user?.email || "";
  const guestPhone = booking?.guestPhone || booking?.user?.phone || "";

  return {
    Transaction: {
      Version: "3.16",
      Username: config.username,
      Password: config.password,
      Destination: "ucfurl",
      Submission: {
        Number: 1,
        Stamp: truncate(paymentRef, 40),
      },
      Identifier: paymentRef,
      Alias: config.alias,
      Currency: currency,
      Order: {
        Products: [
          {
            ID: 1,
            Code: "BOOKING",
            Description: truncate(title, 100),
            Price: Math.round(amount),
            Quantity: 1,
            VAT: 0,
            SubTotal: Math.round(amount),
          },
        ],
        Delivery: {
          Auto: true,
        },
        ProductTotal: Math.round(amount),
      },
      UCF: {
        CustomerFullName: truncate(String(guestName || ""), 100),
        CustomerEmail: truncate(String(guestEmail || ""), 255),
        CustomerMobile: truncate(String(guestPhone || ""), 40),
        CallbackUrl: config.callbackUrl,
        CallbackFormat: "json",
        CallbackMethod: "post",
        // Coral's sender must use TLS 1.2: our hosts refuse older protocols.
        CallbackProtocol: "tls12",
        CallbackVar: "UCFCallback",
        TransactionType: "03",
        PostBackSuccessUrl: config.successUrl,
        PostBackFailureUrl: config.failureUrl,
        DisplayOrderSummary: "true",
      },
    },
  };
}

function resolveCoralCurrency(invoiceCurrency?: string | null): "TZS" | "USD" {
  const currency = String(invoiceCurrency || "").trim().toUpperCase();
  if (currency === "TZS" || currency === "USD") return currency;

  const fallback = String(process.env.CORAL_UCF_CURRENCY || "").trim().toUpperCase();
  if (fallback === "TZS" || fallback === "USD") return fallback;

  return "TZS";
}

router.post("/initiate", requireAuth, coralUserLimiter, coralTargetLimiter, async (req, res) => {
  try {
    const parsed = coralCardInitiateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: "validation_error",
        details: parsed.error.issues.map((i) => ({ path: i.path, message: i.message })),
      });
    }

    const { invoiceId, idempotencyKey, accessToken, client } = parsed.data;

    const cardGate = await getPaymentMethodAvailability("CARD");
    if (!cardGate.enabled) {
      return res.status(400).json({
        error: "payment_method_unavailable",
        message: cardGate.reason,
      });
    }

    const config = requiredCoralConfig();
    if (!config) {
      return res.status(503).json({ error: "payment_unavailable", message: "Card payments are not configured" });
    }

    // The cached entry holds a Coral checkout URL whose postback URLs were built
    // for one caller. Web and app need different return destinations, so keep
    // their caches separate or an app retry can reuse a web checkout (and land
    // the payer back on the web page).
    const idemKey = idempotencyKey ?? `coral-card-${invoiceId}${client === "app" ? "-app" : ""}`;
    const cachedCheckout = await idemGet(idemKey);

    const invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        booking: {
          include: {
            property: { select: { id: true, title: true, currency: true, status: true, roomsSpec: true, totalBedrooms: true } },
            user: { select: { id: true, name: true, email: true, phone: true } },
          },
        },
      },
    });
    if (!invoice) return res.status(404).json({ error: "not_found", message: "Invoice not found" });

    const authedUserId = Number((req as any).user?.id);
    const bookingId = Number(invoice.bookingId || invoice.booking?.id || 0);
    const bookingUserId = invoice.booking?.userId ? Number(invoice.booking.userId) : null;
    const hasPublicAccess = verifyPublicInvoiceAccessToken(accessToken, invoice.id, bookingId);

    if (bookingUserId && bookingUserId !== authedUserId) {
      return res.status(403).json({
        error: "booking_belongs_to_another_account",
        message: "This booking belongs to another account.",
      });
    }
    if (!bookingUserId && !hasPublicAccess) {
      return res.status(403).json({
        error: "invoice_access_required",
        message: "Please continue from your secure payment link.",
      });
    }
    if (!bookingUserId && bookingId) {
      await prisma.booking.update({
        where: { id: bookingId },
        data: { userId: authedUserId },
      });
    }

    if (String(invoice.invoiceNumber ?? "").startsWith("OINV-"))
      return res.status(400).json({ error: "invalid_invoice", message: "This invoice cannot be paid via this method" });
    if (invoice.status === "DRAFT" || invoice.status === "REJECTED")
      return res.status(400).json({ error: "invalid_status", message: "Invoice is not payable" });
    if (invoice.status === "PAID")
      return res.status(400).json({ error: "already_paid", message: "Invoice already paid" });

    if (invoice.booking?.status === "NEW") {
      const draftAvailability = await computeDraftBookingAvailability(invoice.booking, { excludeBookingId: invoice.booking.id });
      if (!draftAvailability.available) {
        return res.status(409).json(unavailableDraftPaymentResponse(draftAvailability));
      }
    }

    // Event entries bought with the stay are charged in the same payment, and must still be free.
    const entries = await entriesToCharge(invoice.bookingId);
    if (entries.refused) return res.status(409).json(entries.refused);
    const amount = Number(invoice.total ?? invoice.netPayable ?? 0) + entries.amount;
    const currency = resolveCoralCurrency(invoice.booking?.property?.currency);
    if (!Number.isFinite(amount) || amount <= 0)
      return res.status(400).json({ error: "invalid_amount", message: "Invoice has no payable amount" });

    if (cachedCheckout) {
      return res.json({ ok: true, cached: true, idempotencyKey: idemKey, ...cachedCheckout });
    }

    const paymentRef = invoice.paymentRef ?? `CORAL-${invoice.id}-${Date.now()}`;
    // Coral echoes the postback URL's query string back to us, so appending
    // client=app here is how the /postback handler knows to redirect the browser
    // back into the native app instead of the web payment page.
    const postbackExtra: Record<string, string | undefined> = {
      invoiceId: String(invoice.id),
      accessToken,
      ...(client === "app" ? { client: "app" } : {}),
    };
    const postbackConfig = {
      ...config,
      successUrl: appendQueryParams(config.successUrl, postbackExtra),
      failureUrl: appendQueryParams(config.failureUrl, postbackExtra),
    };
    const coralPayload = buildCoralOrder({ invoice, amount, currency, paymentRef, config: postbackConfig });

    let apiRes;
    try {
      apiRes = await coralPostJson64(coralPayload);
    } catch (err: any) {
      console.error("[CoralCommerce/Card] request failed:", err?.message ?? "unknown");
      return res.status(503).json({ error: "payment_unavailable", message: "Payment service temporarily unavailable" });
    }

    if (!apiRes.ok) {
      console.error("[CoralCommerce/Card] non-2xx response", JSON.stringify({
        invoiceId: invoice.id,
        paymentRef,
        httpStatus: apiRes.status,
        bodyPreview: apiRes.body.slice(0, 300),
        apiUrl: CORAL_UCF_API_URL,
      }));
      return res.status(502).json({ error: "payment_failed", message: "Card payment could not be initiated" });
    }

    let coralResult;
    try {
      coralResult = parseCoralInitiateResponse(apiRes.body);
    } catch {
      console.error("[CoralCommerce/Card] non-JSON initiation response", JSON.stringify({
        invoiceId: invoice.id,
        paymentRef,
        bodyPreview: apiRes.body.slice(0, 300),
      }));
      return res.status(502).json({ error: "payment_failed", message: "Unexpected response from payment provider" });
    }

    if (coralResult.code !== "000" || !coralResult.redirectUrl) {
      console.error("[CoralCommerce/Card] initiation rejected", JSON.stringify({
        invoiceId: invoice.id,
        paymentRef,
        code: coralResult.code,
        message: coralResult.message,
        zone: coralResult.zone,
      }));
      return res.status(502).json({
        error: "payment_failed",
        message: coralResult.message || "Card payment could not be initiated",
      });
    }

    await prisma.invoice.updateMany({
      where: { id: invoice.id, status: { not: "PAID" } },
      data: {
        paymentRef: invoice.paymentRef ?? paymentRef,
        paymentMethod: "CARD",
        status: "PROCESSING",
        checkoutSessionId: truncate(paymentRef, 120),
      },
    });

    try {
      await prisma.paymentEvent.upsert({
        where: { eventId: `${paymentRef}-INIT` },
        update: {
          status: "PENDING",
          checkoutUrl: coralResult.redirectUrl.slice(0, 2048),
          rawStatus: coralResult.code,
          payload: {
            paymentRef,
            code: coralResult.code,
            message: coralResult.message,
            apiUrl: CORAL_UCF_API_URL,
            // Read back by /postback to send app payers into the app even if
            // Coral drops the query string we put on the postback URL.
            client: client === "app" ? "app" : "web",
          },
        },
        create: {
          provider: "CORALCOMMERCE",
          eventId: `${paymentRef}-INIT`,
          invoiceId: invoice.id,
          amount,
          currency,
          status: "PENDING",
          paymentChannel: "CARD",
          checkoutUrl: coralResult.redirectUrl.slice(0, 2048),
          rawStatus: coralResult.code,
          payload: {
            paymentRef,
            code: coralResult.code,
            message: coralResult.message,
            apiUrl: CORAL_UCF_API_URL,
            // Read back by /postback to send app payers into the app even if
            // Coral drops the query string we put on the postback URL.
            client: client === "app" ? "app" : "web",
          },
        },
      });
    } catch (dbErr: any) {
      console.warn("[CoralCommerce/Card] Failed to create PaymentEvent:", dbErr?.message ?? dbErr);
    }

    const result = {
      transactionId: paymentRef,
      paymentRef,
      checkoutUrl: coralResult.redirectUrl,
      status: "PENDING",
    };
    await idemSet(idemKey, result);
    return res.json({ ok: true, idempotencyKey: idemKey, ...result });
  } catch (err: any) {
    if (process.env.NODE_ENV !== "production") {
      console.error("[CoralCommerce/Card] /initiate unhandled error:", err);
    } else {
      console.error("[CoralCommerce/Card] /initiate unhandled error:", err?.message ?? "unknown");
    }
    return res.status(500).json({ error: "internal_error", message: "An unexpected error occurred" });
  }
});

/**
 * POST /api/payments/coralcommerce/card/tenancy/initiate { ref, client? }
 * Long-stay first month + tenant fee (lib/longStay/payment.ts). Only the
 * tenant of the tenancy, never during a support session, only while the
 * 48-hour window is open, and only for the frozen booking amount.
 */
const tenancyInitiateSchema = z.object({ ref: z.string().min(10).max(40), client: z.literal("app").optional() }).strict();
const TENANCY_CHECKOUT_START_MS = 2 * 60 * 1000;

type TenancyCheckoutTarget = { id: number; publicRef: string; paymentRef: string | null; checkoutSessionId: string | null };
type TenancyCharge = { amount: number; currency: "TZS" | "USD" };
type CheckoutClient = "app" | "web";

/** Keep a published session reusable. Only replace a declined or never-published attempt. */
async function claimTenancyCheckout(tenancy: TenancyCheckoutTarget, charge: TenancyCharge, client: CheckoutClient) {
  return prisma.$transaction(async (tx) => {
    const current = tenancy.checkoutSessionId;
    if (current) {
      const event = await tx.paymentEvent.findUnique({ where: { eventId: `${current}-INIT` } });
      if (event?.provider !== "CORALCOMMERCE" || (event.payload as any)?.nolsafTenancyRef !== tenancy.publicRef) {
        throw new TenancyError("The current card payment could not be checked. Refresh the booking or contact NoLSAF.", 409);
      }
      if (event.status === "PENDING" && event.checkoutUrl) {
        const active = await tx.tenancy.findFirst({
          where: { id: tenancy.id, status: "AWAITING_PAYMENT", paidAt: null, checkoutSessionId: current },
          select: { id: true },
        });
        if (!active) throw new TenancyError("This lease changed. Refresh the booking.", 409);
        return { paymentRef: current, checkoutUrl: event.checkoutUrl, returnClient: (event.payload as any)?.client === "app" ? "app" as const : "web" as const };
      }
      if (event.status === "PENDING") {
        if (Date.now() - event.updatedAt.getTime() < TENANCY_CHECKOUT_START_MS) {
          throw new TenancyError("Card checkout is starting. Try again in a moment.", 409);
        }
        const recovered = await tx.paymentEvent.updateMany({
          where: { eventId: event.eventId, status: "PENDING", checkoutUrl: null, updatedAt: event.updatedAt },
          data: { status: "FAILED" },
        });
        if (recovered.count !== 1) throw new TenancyError("Card checkout changed. Try again.", 409);
      } else if (event.status !== "FAILED") {
        throw new TenancyError("Card payment is being confirmed. Refresh the booking.", 409);
      }
    }

    const paymentRef = newTenancyPaymentRef();
    const bound = await tx.tenancy.updateMany({
      where: { id: tenancy.id, status: "AWAITING_PAYMENT", paidAt: null, checkoutSessionId: current, paymentRef: tenancy.paymentRef },
      data: { paymentRef: tenancy.paymentRef ?? paymentRef, checkoutSessionId: paymentRef },
    });
    if (bound.count !== 1) throw new TenancyError("This lease changed. Refresh and try again.", 409);
    await tx.paymentEvent.create({
      data: {
        provider: "CORALCOMMERCE",
        eventId: `${paymentRef}-INIT`,
        amount: charge.amount,
        currency: charge.currency,
        status: "PENDING",
        paymentChannel: "CARD",
        payload: { paymentRef, nolsafTenancyRef: tenancy.publicRef, client },
      },
    });
    return { paymentRef, checkoutUrl: null, returnClient: client };
  });
}

// Resolved per request so modules that mock the auth middleware without it still load.
const noSupportSession = (req: any, res: any, next: any) => (blockImpersonated as any)(req, res, next);

router.post("/tenancy/initiate", requireAuth, noSupportSession, coralUserLimiter, async (req, res) => {
  let unpublishedRef: string | null = null;
  try {
    const parsed = tenancyInitiateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "validation_error" });
    const userId = Number((req as any).user?.id);

    const cardGate = await getPaymentMethodAvailability("CARD");
    if (!cardGate.enabled) return res.status(400).json({ error: "payment_method_unavailable", message: cardGate.reason });
    const config = requiredCoralConfig();
    if (!config) return res.status(503).json({ error: "payment_unavailable", message: "Card payments are not configured" });

    const tenancy = await loadOwnTenancy(prisma, parsed.data.ref, "TENANT", userId);
    const charge = await checkTenancyPayable(prisma, tenancy, userId);
    const client = parsed.data.client ?? "web";
    const attempt = await claimTenancyCheckout(tenancy, charge, client);
    if (attempt.checkoutUrl) return res.json({ ok: true, cached: true, ...attempt, status: "PENDING" });
    const { paymentRef } = attempt;
    unpublishedRef = paymentRef;

    const payer = await prisma.user.findUnique({ where: { id: userId }, select: { fullName: true, name: true, email: true, phone: true } });
    const property = await prisma.property.findUnique({ where: { id: tenancy.propertyId }, select: { title: true } });
    const postbackParams = { kind: "long_stay", client: client === "app" ? "app" : undefined };
    const coralBody = {
      Transaction: {
        Version: "3.16",
        Username: config.username,
        Password: config.password,
        Destination: "ucfurl",
        Submission: { Number: 1, Stamp: truncate(paymentRef, 40) },
        Identifier: paymentRef,
        Alias: config.alias,
        Currency: charge.currency,
        Order: {
          Products: [{
            ID: 1,
            Code: "LONGSTAY",
            Description: truncate(`NoLSAF long stay, first month: ${property?.title || "home"}`, 100),
            Price: charge.amount,
            Quantity: 1,
            VAT: 0,
            SubTotal: charge.amount,
          }],
          Delivery: { Auto: true },
          ProductTotal: charge.amount,
        },
        UCF: {
          CustomerFullName: truncate(String(payer?.fullName || payer?.name || "NoLSAF Tenant"), 100),
          CustomerEmail: truncate(String(payer?.email || ""), 255),
          CustomerMobile: truncate(String(payer?.phone || ""), 40),
          CallbackUrl: config.callbackUrl,
          CallbackFormat: "json",
          CallbackMethod: "post",
          // Coral's sender must use TLS 1.2: our hosts refuse older protocols.
          CallbackProtocol: "tls12",
          CallbackVar: "UCFCallback",
          TransactionType: "03",
          PostBackSuccessUrl: appendQueryParams(config.successUrl, postbackParams),
          PostBackFailureUrl: appendQueryParams(config.failureUrl, postbackParams),
          DisplayOrderSummary: "true",
        },
      },
    };

    let apiRes;
    try {
      apiRes = await coralPostJson64(coralBody);
    } catch (err: any) {
      console.error("[CoralCommerce/Card] long-stay request failed:", err?.message ?? "unknown");
      return res.status(503).json({ error: "payment_unavailable", message: "Payment service temporarily unavailable" });
    }
    if (!apiRes.ok) {
      console.error("[CoralCommerce/Card] long-stay non-2xx", JSON.stringify({ paymentRef, httpStatus: apiRes.status, bodyPreview: apiRes.body.slice(0, 300) }));
      return res.status(502).json({ error: "payment_failed", message: "Card payment could not be started" });
    }
    let coralResult;
    try {
      coralResult = parseCoralInitiateResponse(apiRes.body);
    } catch {
      return res.status(502).json({ error: "payment_failed", message: "Unexpected response from payment provider" });
    }
    if (coralResult.code !== "000" || !coralResult.redirectUrl) {
      console.error("[CoralCommerce/Card] long-stay initiation rejected", JSON.stringify({ paymentRef, code: coralResult.code, message: coralResult.message }));
      return res.status(502).json({ error: "payment_failed", message: coralResult.message || "Card payment could not be started" });
    }

    const published = await prisma.$transaction(async (tx) => {
      const active = await tx.tenancy.findFirst({
        where: { id: tenancy.id, status: "AWAITING_PAYMENT", paidAt: null, checkoutSessionId: paymentRef },
        select: { id: true },
      });
      if (!active) return false;
      const event = await tx.paymentEvent.updateMany({
        where: { eventId: `${paymentRef}-INIT`, status: "PENDING", checkoutUrl: null },
        data: { checkoutUrl: coralResult.redirectUrl, rawStatus: coralResult.code },
      });
      return event.count === 1;
    });
    if (!published) throw new TenancyError("Card checkout changed. Refresh the booking.", 409);
    unpublishedRef = null;
    return res.json({ ok: true, paymentRef, checkoutUrl: coralResult.redirectUrl, returnClient: client, status: "PENDING" });
  } catch (err: any) {
    if (err instanceof TenancyError) return res.status(err.status).json({ error: "not_payable", message: err.message });
    console.error("[CoralCommerce/Card] /tenancy/initiate unhandled error:", err?.message ?? "unknown");
    return res.status(500).json({ error: "internal_error", message: "An unexpected error occurred" });
  } finally {
    if (unpublishedRef) {
      await prisma.paymentEvent.updateMany({
        where: { eventId: `${unpublishedRef}-INIT`, status: "PENDING", checkoutUrl: null },
        data: { status: "FAILED" },
      }).catch(() => undefined);
    }
  }
});


/**
 * POST /api/payments/coralcommerce/card/ride/initiate { ride, client? }
 * A ride added to a booked stay (lib/rideAddon.ts): only its own guest, never
 * during a support session, and only for the frozen amount.
 */
const rideInitiateSchema = z.object({ ride: z.string().min(1).max(80), client: z.literal("app").optional() }).strict();

router.post("/ride/initiate", requireAuth, noSupportSession, coralUserLimiter, async (req, res) => {
  let open: string | null = null;
  try {
    const parsed = rideInitiateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "validation_error" });
    const userId = Number((req as any).user?.id);
    const cardGate = await getPaymentMethodAvailability("CARD");
    if (!cardGate.enabled) return res.status(400).json({ error: "payment_method_unavailable", message: cardGate.reason });
    const config = requiredCoralConfig();
    if (!config) return res.status(503).json({ error: "payment_unavailable", message: "Card payments are not configured" });
    const ride = await findOwnRide(parsed.data.ride, userId);
    if (!ride) return res.status(404).json({ error: "not_found", message: "Ride not found" });
    const amount = payableRide(ride);
    const payer = await prisma.user.findUnique({ where: { id: userId }, select: { fullName: true, name: true, email: true, phone: true } });

    const paymentRef = open = await startRidePayment(ride.id, amount, { provider: "CORALCOMMERCE", channel: "CARD", client: parsed.data.client });
    const order = buildCoralOrder({
      invoice: { id: paymentRef, booking: { property: { title: `NoLSAF ride to ${ride.property?.title || "your stay"}` }, user: { name: payer?.fullName || payer?.name, email: payer?.email, phone: payer?.phone } } },
      amount, currency: "TZS", paymentRef, config,
    });
    order.Transaction.Order.Products[0].Code = "RIDE";

    let answer;
    try {
      answer = await coralPostJson64(order);
    } catch (error: any) {
      console.error("[CoralCommerce/Card] ride request failed:", error?.message ?? "unknown");
      return res.status(503).json({ error: "payment_unavailable", message: "Payment service temporarily unavailable" });
    }
    let result: ReturnType<typeof parseCoralInitiateResponse> | null = null;
    try { result = answer.ok ? parseCoralInitiateResponse(answer.body) : null; } catch { /* Refused just below. */ }
    if (result?.code !== "000" || !result.redirectUrl) {
      console.error("[CoralCommerce/Card] ride initiation rejected", JSON.stringify({ paymentRef, httpStatus: answer.status, code: result?.code, message: result?.message }));
      return res.status(502).json({ error: "payment_failed", message: result?.message || "Card payment could not be started" });
    }
    open = null;
    return res.json({ ok: true, paymentRef, checkoutUrl: result.redirectUrl, status: "PENDING" });
  } catch (error: any) {
    if (error instanceof RideAddonError) return res.status(error.status).json({ error: error.code, message: error.message });
    console.error("[CoralCommerce/Card] /ride/initiate unhandled error:", error?.message ?? "unknown");
    return res.status(500).json({ error: "internal_error", message: "An unexpected error occurred" });
  } finally {
    if (open) await failRidePayment(open).catch(() => undefined);
  }
});

function getCallbackValue(req: any, name: string): string | null {
  const body = req.body || {};
  const query = req.query || {};
  const value = body[name] ?? query[name];
  if (Array.isArray(value)) return value[0] == null ? null : String(value[0]);
  return value == null ? null : String(value);
}

/**
 * Did the payer start this checkout from the native app?
 *
 * The echoed `client=app` query param is the fast path, but Coral is not
 * guaranteed to give our postback URL's query string back to us, so we also
 * read the intent we persisted at initiate time. `Identifier`/`Stamp`
 * (paymentRef) is the one correlation field Coral always returns, so it is the
 * only safe key for this lookup. Every Coral initiate path writes a PENDING
 * PaymentEvent under one of these ids.
 */
async function initiatedFromApp(paymentRef: string): Promise<boolean> {
  try {
    const event = await prisma.paymentEvent.findFirst({
      where: {
        eventId: { in: [`${paymentRef}-INIT`, `CORAL-TOUR-${paymentRef}`, `CORAL-GBDEP-${paymentRef}`] },
      },
      select: { payload: true },
    });
    return (event?.payload as any)?.client === "app";
  } catch {
    return false;
  }
}

/** "verified" (default) lets a fully consistent postback settle; "off" makes it display-only. */
function coralPostbackMode(): "verified" | "off" {
  return String(process.env.CORAL_POSTBACK_SETTLE || "verified").trim().toLowerCase() === "off" ? "off" : "verified";
}

/**
 * Every approval field must agree. A one-block swap of the Code value keeps
 * the decline's ISO code, ISO message and message text, and a decline usually
 * has no TransactionID, so a spliced postback fails here.
 */
function postbackIsStrictApproval(notice: ReturnType<typeof normalizeCoralNotification>): boolean {
  return notice.code === "000" &&
    notice.isoCode === "00" &&
    /^\d{12,30}$/.test(notice.transactionId || "") &&
    /success/i.test(notice.message || "") &&
    (notice.isoMessage == null || /approved|success/i.test(notice.isoMessage));
}

const POSTBACK_SETTLE_POLL_MS = 500;
function postbackSettleWaitMs(): number {
  const configured = Number(process.env.CORAL_POSTBACK_SETTLE_WAIT_MS);
  return Number.isFinite(configured) && configured >= 0 ? Math.min(configured, 10_000) : 4_000;
}

/** Read-only: has our own record of this payment target already settled? */
async function coralTargetSettled(target: { invoice: any; tourBooking: any; groupBooking: any; nrmsPaymentToken: any; tenancy?: any; ride?: any }): Promise<boolean> {
  if (target.ride) {
    const row = await prisma.transportBooking.findUnique({ where: { id: target.ride.id }, select: { paymentStatus: true, paymentRef: true } });
    return row?.paymentStatus === "PAID" && row.paymentRef === target.ride.paymentRef;
  }
  if (target.tenancy) {
    const row = await prisma.tenancy.findUnique({ where: { id: target.tenancy.id }, select: { paidAt: true } });
    return Boolean(row?.paidAt);
  }
  try {
    if (target.invoice) {
      const row = await prisma.invoice.findUnique({ where: { id: target.invoice.id }, select: { status: true } });
      return row?.status === "PAID";
    }
    if (target.tourBooking) {
      const row = await prisma.tourBooking.findUnique({ where: { id: target.tourBooking.id }, select: { paymentStatus: true } });
      return row?.paymentStatus === "PAID";
    }
    if (target.groupBooking) {
      const row = await prisma.groupBooking.findUnique({ where: { id: target.groupBooking.id }, select: { depositPaid: true } });
      return Boolean(row?.depositPaid);
    }
    if (target.nrmsPaymentToken) {
      const row = await (prisma as any).nrmsServicePaymentToken.findUnique({ where: { token: target.nrmsPaymentToken.token }, select: { payment: { select: { id: true } } } });
      return Boolean(row?.payment);
    }
  } catch {
    // A read failure only means the page shows "pending" and keeps checking.
  }
  return false;
}

function normalizeCoralNotification(kind: "callback" | "postback", payload: any) {
  const result = kind === "postback" ? (payload?.Result ?? payload?.result ?? {}) : payload;
  return {
    code: String(result.Code ?? result.code ?? ""),
    message: String(result.Message ?? result.message ?? ""),
    transactionId: result.TransactionID == null ? null : String(result.TransactionID),
    stamp: result.Stamp == null ? null : String(result.Stamp),
    identifier: result.Identifier == null ? null : String(result.Identifier),
    status: result.Status == null ? null : String(result.Status),
    isoCode: result.ISOCode == null ? null : String(result.ISOCode),
    isoMessage: result.ISOMessage == null ? null : String(result.ISOMessage),
    gatewayId: result.GatewayID == null ? null : String(result.GatewayID),
    raw: payload,
  };
}

async function handleCoralNotification(kind: "callback" | "postback", encryptedValue: string) {
  const secret = process.env.CORAL_UCF_SHARED_ENCRYPTION_KEY;
  if (!secret) {
    throw new Error("coral_encryption_key_missing");
  }

  const parsed = parseCoralEncryptedJson(secret, encryptedValue);
  const notice = normalizeCoralNotification(kind, parsed);
  const paymentRef = notice.identifier || notice.stamp;
  if (!paymentRef) {
    throw new Error("coral_missing_payment_ref");
  }
  const isNrmsReference = /^NRMS-/i.test(paymentRef);
  // Long-stay first-month payments (lib/longStay/payment.ts) use their own LST- reference.
  const tenancySelect = { id: true, publicRef: true, status: true, paidAt: true, paymentRef: true, bookingAmount: true, currency: true } as const;
  const isLongStayReference = isTenancyPaymentRef(paymentRef);
  let tenancy = isLongStayReference
    ? await prisma.tenancy.findFirst({ where: { paymentRef }, select: tenancySelect })
    : null;
  if (isLongStayReference && !tenancy) {
    // The first reference stays on the tenancy. Each later attempt is linked
    // before Coral is called so delayed notices can still find the same lease.
    const attempt = await prisma.paymentEvent.findUnique({
      where: { eventId: `${paymentRef}-INIT` },
      select: { provider: true, payload: true },
    });
    const publicRef = (attempt?.payload as any)?.nolsafTenancyRef;
    if (attempt?.provider === "CORALCOMMERCE" && isTenancyRef(publicRef)) {
      tenancy = await prisma.tenancy.findUnique({ where: { publicRef }, select: tenancySelect });
    }
  }

  // A ride added to a booked stay has its own RDE- reference (lib/rideAddon.ts).
  const ride = RIDE_PAYMENT_REF.test(paymentRef) ? await rideOfPayment(paymentRef) : null;

  const invoice = (isNrmsReference || tenancy || ride) ? null : await prisma.invoice.findFirst({
    where: { paymentRef },
    select: {
      id: true,
      status: true,
      total: true,
      netPayable: true,
      bookingId: true,
      booking: { select: { property: { select: { currency: true } } } },
    },
  });

  const tourBooking = (isNrmsReference || tenancy || ride || invoice) ? null : await prisma.tourBooking.findFirst({
    where: { paymentRef },
    select: {
      id: true,
      status: true,
      paymentStatus: true,
      grossAmount: true,
      currency: true,
    },
  });

  const groupBooking = (isNrmsReference || tenancy || ride || invoice || tourBooking) ? null : await prisma.groupBooking.findFirst({
    where: { paymentRef },
    select: {
      id: true,
      userId: true,
      depositAmount: true,
      depositPaid: true,
      currency: true,
      assignedOwnerId: true,
      confirmedPropertyId: true,
      checkIn: true,
      checkOut: true,
      roomsNeeded: true,
      toRegion: true,
      toDistrict: true,
    },
  });

  let nrmsPaymentToken: any = null;
  if (isNrmsReference) {
    const include = { statement: { include: { account: true } }, payment: true };

    // Exact token matching keeps callbacks from checkouts created before the
    // dedicated Coral attempt-reference format backward compatible.
    nrmsPaymentToken = await (prisma as any).nrmsServicePaymentToken.findUnique({
      where: { token: paymentRef },
      include,
    });

    // Normal path for new checkouts: the provider reference is saved as the
    // token's current checkout session as soon as Coral accepts initiation.
    if (!nrmsPaymentToken) {
      nrmsPaymentToken = await (prisma as any).nrmsServicePaymentToken.findUnique({
        where: { checkoutSessionId: paymentRef },
        include,
      });
    }

    // The initiation event is written before contacting Coral, so it also
    // covers a very fast callback and callbacks for earlier retry attempts.
    if (!nrmsPaymentToken) {
      const initiation = await prisma.paymentEvent.findUnique({
        where: { eventId: `${paymentRef}-INIT` },
        select: { provider: true, payload: true },
      });
      const mappedToken = initiation?.provider === "CORALCOMMERCE"
        ? nrmsTokenFromCoralInitiationPayload(initiation.payload, paymentRef)
        : null;
      if (mappedToken) {
        nrmsPaymentToken = await (prisma as any).nrmsServicePaymentToken.findUnique({
          where: { token: mappedToken },
          include,
        });
      }
    }
  }

  if (!invoice && !tourBooking && !groupBooking && !nrmsPaymentToken && !tenancy && !ride) {
    throw new Error("coral_payment_target_not_found");
  }

  // SECURITY: the browser postback is untrusted.
  //
  // Coral encrypts notices with Blowfish-ECB and no integrity check, and the
  // postback ciphertext passes through the payer's browser. The postback has no
  // Status field and Code is its first field, so one 8-byte block can be swapped
  // to turn a declined "Code 051" postback into "Code 000" without the key.
  //
  // CORAL_POSTBACK_SETTLE decides what a postback may do:
  //   "verified" (default while Coral's server callback is not yet proven):
  //     a postback settles only when EVERY approval field agrees (code 000,
  //     ISO 00, an approval message, a numeric Coral TransactionID never used
  //     for another target). A block swap leaves the decline's ISO code and
  //     message behind, so it fails. Every postback-only settlement alerts
  //     admins to check it against the Coral portal.
  //   "off" (once callbacks are confirmed arriving): display-only; only the
  //     server-to-server callback, which the payer never sees, settles.
  const target = { invoice, tourBooking, groupBooking, nrmsPaymentToken, tenancy, ride };
  const postbackApproval = kind === "postback" && postbackIsStrictApproval(notice);
  const postbackDecline = kind === "postback" && Boolean(notice.code) && notice.code !== "000";
  const settledBeforeNotice = kind === "postback" ? await coralTargetSettled(target) : false;
  const postbackMaySettle = kind === "postback" && coralPostbackMode() === "verified" && !settledBeforeNotice && (postbackApproval || postbackDecline);

  if (kind === "postback" && !postbackMaySettle) {
    const looksSuccessful = notice.code === "000";
    let settled = settledBeforeNotice;
    // The callback usually lands within seconds of the redirect; give it a
    // short moment so most payers see the confirmed state straight away.
    const waitLimit = postbackSettleWaitMs();
    for (let waited = 0; !settled && looksSuccessful && waited < waitLimit; waited += POSTBACK_SETTLE_POLL_MS) {
      await new Promise((resolve) => setTimeout(resolve, POSTBACK_SETTLE_POLL_MS));
      settled = await coralTargetSettled(target);
    }
    const looksFailed = Boolean(notice.code) && notice.code !== "000";
    // An "approval" we did not trust, and no callback confirmed it either.
    // Either a genuine payment with an unusual field (the payer has paid and
    // must not be left waiting or pay twice) or a tampering attempt. Both need
    // a human, so never let it pass silently.
    if (looksSuccessful && !settled) {
      await notifyAdmins("coral_postback_unverified", {
        kind: invoice ? "Room booking" : tourBooking ? "Tour booking" : groupBooking ? "Group stay deposit" : tenancy ? "Long-stay first month" : ride ? "Ride to a stay" : "NRMS billing",
        coralTransactionId: notice.transactionId || null,
        paymentRef,
        reason: coralPostbackMode() === "off" ? "postback settlement is off and no callback arrived" : "the approval fields did not all agree",
        href: "/admin/payments",
      }).catch(() => undefined);
    }
    return {
      ok: true,
      invoiceId: invoice?.id ?? null,
      tourBookingId: tourBooking?.id ?? null,
      groupBookingId: groupBooking?.id ?? null,
      nrmsToken: nrmsPaymentToken?.token ?? null,
      tenancyRef: tenancy?.publicRef ?? null,
      status: (settled ? "SUCCESS" : looksFailed ? "FAILED" : "PENDING") as "SUCCESS" | "FAILED" | "PENDING",
      paymentRef,
      message: notice.message || null,
    };
  }

  // From here on: a callback, or a postback that passed every strict check.
  // A callback success needs Coral's explicit final status, not just a
  // "request processed" code.
  const isSuccess = kind === "postback"
    ? postbackApproval
    : /^success$/i.test(notice.status || "") &&
      notice.code === "000" &&
      (notice.isoCode == null || notice.isoCode === "00");
  const isFailure = kind === "postback" ? postbackDecline : /^failure$/i.test(notice.status || "");
  const eventStatus: "SUCCESS" | "FAILED" | "PENDING" = isSuccess ? "SUCCESS" : isFailure ? "FAILED" : "PENDING";
  const eventId = notice.transactionId || notice.gatewayId || `${paymentRef}-${kind}-${eventStatus}`;
  const amount = invoice
    ? Number(invoice.total ?? invoice.netPayable ?? 0) + (await entryMoney(invoice.bookingId))
    : tourBooking
    ? Number(tourBooking?.grossAmount ?? 0)
    : groupBooking
    ? Math.round(Number(groupBooking?.depositAmount ?? 0))
    : tenancy
    ? Number(tenancy.bookingAmount ?? 0)
    : ride
    ? ride.expected
    : Math.round(Number(nrmsPaymentToken?.amount ?? 0));

  // For NRMS, a provider success is not yet a settled payment. Keep its event
  // pending until the statement and account update commit below.
  const statusBeforeSettlement = isSuccess && nrmsPaymentToken ? "PENDING" : eventStatus;
  let createdEvent = false;
  try {
    await prisma.paymentEvent.create({
      data: {
        provider: "CORALCOMMERCE",
        eventId,
        invoiceId: invoice?.id ?? null,
        tourBookingId: tourBooking?.id ?? null,
        groupBookingId: groupBooking?.id ?? null,
        amount,
        currency: invoice
          ? resolveCoralCurrency(invoice.booking?.property?.currency)
          : tourBooking
          ? resolveCoralCurrency(tourBooking?.currency)
          : groupBooking
          ? resolveCoralCurrency(groupBooking.currency)
          : tenancy
          ? resolveCoralCurrency(tenancy.currency)
          : ride
          ? "TZS"
          : resolveCoralCurrency(nrmsPaymentToken?.currency),
        status: statusBeforeSettlement,
        paymentChannel: "CARD",
        rawStatus: notice.status || notice.code || null,
        // PaymentEvent has no tenancy column: the target rides in the payload
        // and is compared below, so one Coral transaction can never settle two.
        payload: tenancy ? { ...(notice.raw as any), nolsafTenancyRef: tenancy.publicRef } : ride ? { ...(notice.raw as any), rideId: ride.id, paymentRef } : notice.raw,
      },
    });
    createdEvent = true;
  } catch (error: any) {
    if (error?.code !== "P2002") throw error;
    // Coral sends both callback and browser postback, often for the same event.
    // Only a duplicate Coral event FOR THE SAME TARGET may be treated as an
    // idempotent retry: one Coral transaction can never settle a second
    // booking, so a genuine approval cannot be replayed onto another one.
    const existing = await prisma.paymentEvent.findUnique({
      where: { eventId },
      select: { provider: true, invoiceId: true, tourBookingId: true, groupBookingId: true, payload: true },
    });
    if (existing?.provider !== "CORALCOMMERCE") throw error;
    const sameTarget =
      (existing.invoiceId ?? null) === (invoice?.id ?? null) &&
      (existing.tourBookingId ?? null) === (tourBooking?.id ?? null) &&
      (existing.groupBookingId ?? null) === (groupBooking?.id ?? null) &&
      (((existing.payload as any)?.nolsafTenancyRef ?? null) === (tenancy?.publicRef ?? null)) &&
      (((existing.payload as any)?.rideId ?? null) === (ride?.id ?? null));
    if (!sameTarget) {
      console.error("[CoralCommerce/Card] transaction already bound to another target; refusing", { eventId, kind });
      throw new Error("coral_transaction_bound_to_other_target");
    }
  }
  if (!createdEvent && statusBeforeSettlement !== "PENDING") {
    await prisma.paymentEvent.updateMany({
      where: {
        eventId,
        provider: "CORALCOMMERCE",
        status: { in: statusBeforeSettlement === "SUCCESS" ? ["PENDING", "FAILED"] : ["PENDING"] },
      },
      data: {
        status: statusBeforeSettlement,
        rawStatus: notice.status || notice.code || undefined,
        payload: tenancy ? { ...(notice.raw as any), nolsafTenancyRef: tenancy.publicRef } : ride ? { ...(notice.raw as any), rideId: ride.id, paymentRef } : notice.raw,
      },
    });
  }

  if (isSuccess && invoice && invoice.status !== "PAID") {
    await markInvoicePaid(
      invoice.id,
      "CARD",
      paymentRef,
      undefined,
      "CORALCOMMERCE",
      notice.transactionId || notice.gatewayId || paymentRef,
      amount
    );
  }

  if (isSuccess && nrmsPaymentToken) {
    await reconcileNrmsPaymentAndAccrue(prisma, {
      token: nrmsPaymentToken.token,
      provider: "CORALCOMMERCE",
      providerRef: eventId,
      idempotencyKey: `CORAL:${eventId}`.slice(0, 120),
      amount,
    }, "CoralCommerce NRMS");
    await prisma.paymentEvent.updateMany({
      where: { eventId, provider: "CORALCOMMERCE", status: { in: ["PENDING", "FAILED"] } },
      data: { status: "SUCCESS", rawStatus: notice.status || notice.code || undefined, payload: notice.raw },
    });
  }
  if (isFailure && invoice && invoice.status !== "PAID") {
    await releaseFailedBookingPayment(invoice.id, [eventId, paymentRef], "CORALCOMMERCE");
  }
  if (isFailure && nrmsPaymentToken) {
    await prisma.$transaction(
      (tx: any) => markNrmsPaymentFailed(tx, nrmsPaymentToken.token),
      { maxWait: 10_000, timeout: 20_000 },
    );
  }

  if (isSuccess && tourBooking && tourBooking.paymentStatus !== "PAID") {
    // Shared helper marks paid AND sends the guest SMS + confirmation email and
    // notifies the operator — same as the AzamPay webhook path.
    try {
      const result = await markTourBookingPaid(tourBooking.id, amount, "CORALCOMMERCE");
      if (!result.ok && result.reason === "amount_mismatch") {
        console.warn(
          `[CoralCommerce/Card] Amount mismatch on tour booking ${tourBooking.id}: received ${amount}.`
        );
      }
    } catch (err: any) {
      console.error(`[CoralCommerce/Card] Failed to confirm tour booking ${tourBooking.id}:`, err?.message ?? err);
    }
  } else if (isFailure && tourBooking && tourBooking.paymentStatus !== "PAID") {
    await prisma.tourBooking.update({
      where: { id: tourBooking.id },
      data: {
        paymentStatus: "FAILED",
        paymentProvider: "CORALCOMMERCE",
      },
    });
  }

  if (isSuccess && groupBooking && !groupBooking.depositPaid) {
    try {
      const result = await markGroupBookingDepositPaid(groupBooking, amount, "CORALCOMMERCE");
      if (!result.ok && result.reason === "amount_mismatch") {
        console.warn(
          `[CoralCommerce/Card] Amount mismatch on group booking deposit ${groupBooking.id}: ` +
          `expected ${Math.round(Number(groupBooking.depositAmount || 0))}, received ${amount}.`
        );
      }
    } catch (err: any) {
      console.error(`[CoralCommerce/Card] Failed to mark group booking ${groupBooking.id} deposit as paid:`, err?.message ?? err);
    }
  }

  let ridePaid = false;
  if (isFailure && ride) await failRidePayment(paymentRef);
  if (isSuccess && ride) {
    try {
      // Coral sends no amount: what was paid is what this checkout was opened for.
      const done = await settleRidePayment({ rideId: ride.id, paymentRef, amount, method: "CARD" });
      ridePaid = done.ok;
      if (!done.ok) {
        const event = await prisma.paymentEvent.findUnique({ where: { eventId }, select: { id: true } });
        if (event) await recordPaymentVariance(event.id, done.expected, amount, done.expected ? `Ride ${ride.id}` : `Ride ${ride.id}, already paid or closed`, "held");
      }
    } catch (err: any) {
      // The payment is written down, so the settling worker finishes it.
      console.error(`[CoralCommerce/Card] Failed to settle ride payment ${paymentRef}:`, err?.message ?? err);
    }
  }

  let tenancyPaid = Boolean(tenancy?.paidAt);
  if (isFailure && tenancy && !tenancy.paidAt) {
    await prisma.paymentEvent.updateMany({
      where: { eventId: `${paymentRef}-INIT`, provider: "CORALCOMMERCE", status: "PENDING" },
      data: { status: "FAILED", rawStatus: notice.code || notice.status || undefined },
    });
  }
  // A lease that is already paid is still checked: a second payment must be refunded, not kept.
  if (isSuccess && tenancy) {
    try {
      // Coral notices carry no amount: the price was set by us at checkout from
      // the frozen tenancy, so settlement checks that frozen amount again.
      const settled = await settleTenancyPayment(
        prisma,
        { paymentRef: tenancy.paymentRef ?? paymentRef, attemptRef: paymentRef, amount, currency: resolveCoralCurrency(tenancy.currency), providerRef: notice.transactionId || notice.gatewayId || paymentRef },
        (alertKind, data) => notifyAdmins(alertKind, { ...data, href: "/admin/payments" }),
      );
      tenancyPaid = tenancyPaid || settled.ok;
      if (settled.ok && settled.outcome === "RESERVED") {
        const row = await prisma.tenancy.findUnique({ where: { id: tenancy.id }, select: { publicRef: true, tenantId: true, landlordId: true, property: { select: { title: true } } } });
        if (row) {
          await notifyUser(row.tenantId, "long_stay_reserved", { propertyTitle: row.property?.title }).catch(() => undefined);
          await notifyOwner(row.landlordId, "long_stay_reserved_owner", { tenancyRef: row.publicRef, propertyTitle: row.property?.title }).catch(() => undefined);
        }
      }
    } catch (err: any) {
      console.error(`[CoralCommerce/Card] Failed to settle long-stay payment ${paymentRef}:`, err?.message ?? err);
    }
  }

  // Detective control: a payment confirmed by the browser postback alone is
  // flagged for a human to check against the Coral portal, so anything that
  // ever slips past the strict checks is caught within minutes.
  if (kind === "postback" && isSuccess) {
    await notifyAdmins("coral_postback_settlement", {
      kind: invoice ? "Room booking" : tourBooking ? "Tour booking" : groupBooking ? "Group stay deposit" : tenancy ? "Long-stay first month" : ride ? "Ride to a stay" : "NRMS billing",
      amount,
      currency: invoice
        ? resolveCoralCurrency(invoice.booking?.property?.currency)
        : tourBooking ? resolveCoralCurrency(tourBooking.currency)
        : groupBooking ? resolveCoralCurrency(groupBooking.currency)
        : tenancy ? resolveCoralCurrency(tenancy.currency)
        : ride ? "TZS"
        : resolveCoralCurrency(nrmsPaymentToken?.currency),
      coralTransactionId: notice.transactionId,
      paymentRef,
      href: "/admin/payments",
    }).catch(() => undefined);
  }

  return {
    ok: true,
    invoiceId: invoice?.id ?? null,
    tourBookingId: tourBooking?.id ?? null,
    groupBookingId: groupBooking?.id ?? null,
    nrmsToken: nrmsPaymentToken?.token ?? null,
    tenancyRef: tenancy?.publicRef ?? null,
    status: tenancyPaid || ridePaid ? "SUCCESS" as const : (tenancy || ride) && isSuccess ? "PENDING" as const : eventStatus,
    paymentRef,
    message: notice.message || null,
  };
}

router.post("/callback", coralFormParser, async (req, res) => {
  try {
    const encrypted = getCallbackValue(req, "UCFCallback");
    if (!encrypted) return res.status(400).json({ ok: false, error: "missing_ucf_callback" });
    const result = await handleCoralNotification("callback", encrypted);
    return res.json(result);
  } catch (err: any) {
    console.error("[CoralCommerce/Card] callback error:", err?.message ?? err);
    return res.status(400).json({ ok: false, error: "callback_failed" });
  }
});

router.all("/postback", coralFormParser, async (req, res) => {
  try {
    const encrypted = getCallbackValue(req, "UCFResponse");
    if (!encrypted) return res.status(400).json({ ok: false, error: "missing_ucf_response" });
    const result = await handleCoralNotification("postback", encrypted);
    const cardReturn = result.status === "SUCCESS" ? "success" : result.status === "FAILED" ? "failed" : "pending";

    const kind = getCallbackValue(req, "kind");
    const echoedClient = getCallbackValue(req, "client");
    // Native app payments are marked at initiate time and, when Coral echoes our
    // postback query string, also carry client=app. Either signal is enough.
    const fromApp = echoedClient === "app" || (await initiatedFromApp(result.paymentRef));

    // The echoed query string is the only part of this handler we cannot verify
    // from our own data, so log what actually arrived. If `echoed` is empty here
    // while `fromApp` is true, Coral is dropping our query params.
    console.info("[CoralCommerce/Card] postback routing", JSON.stringify({
      paymentRef: result.paymentRef,
      cardReturn,
      fromApp,
      echoed: {
        kind,
        client: echoedClient,
        groupBookingId: getCallbackValue(req, "groupBookingId"),
        tourBookingId: getCallbackValue(req, "tourBookingId"),
        invoiceId: getCallbackValue(req, "invoiceId"),
        accessToken: getCallbackValue(req, "accessToken") ? "present" : null,
      },
      resolved: {
        invoiceId: result.invoiceId,
        tourBookingId: result.tourBookingId,
        groupBookingId: result.groupBookingId,
      },
    }));

    // App payers go back through the custom scheme, which openAuthSession catches.
    // Route on the ids the decrypted postback resolved to, not on echoed params,
    // so this holds even when Coral drops the query string.
    if (fromApp) {
      const params = new URLSearchParams({ cardReturn, ref: result.paymentRef });
      if (result.message) params.set("message", truncate(result.message, 160));
      if (result.tenancyRef) {
        params.set("tenancyRef", result.tenancyRef);
        return res.redirect(`nolsaf://long-stay-card-return?${params.toString()}`);
      }
      if (result.groupBookingId) {
        params.set("groupBookingId", String(result.groupBookingId));
        return res.redirect(`nolsaf://group-stay-card-return?${params.toString()}`);
      }
      if (result.tourBookingId) {
        params.set("tourBookingId", String(result.tourBookingId));
        return res.redirect(`nolsaf://tour-card-return?${params.toString()}`);
      }
      if (result.invoiceId) params.set("invoiceId", String(result.invoiceId));
      return res.redirect(`nolsaf://card-return?${params.toString()}`);
    }

    const webOrigin = (process.env.WEB_ORIGIN || "").replace(/\/$/, "");
    if (webOrigin) {
      if (result.tenancyRef) {
        const params = new URLSearchParams({ cardReturn });
        return res.redirect(`${webOrigin}/account/long-stays/${encodeURIComponent(result.tenancyRef)}?${params.toString()}`);
      }
      if (result.nrmsToken) {
        const params = new URLSearchParams({ cardReturn, ref: result.paymentRef });
        if (result.message) params.set("message", truncate(result.message, 160));
        return res.redirect(`${webOrigin}/owner/nrms/billing?${params.toString()}`);
      }
      const accessToken = getCallbackValue(req, "accessToken");
      const params = new URLSearchParams({ cardReturn, ref: result.paymentRef });
      if (result.message) params.set("message", truncate(result.message, 160));
      if (result.groupBookingId) {
        params.set("groupBookingId", String(result.groupBookingId));
        return res.redirect(`${webOrigin}/account/group-stays/${result.groupBookingId}/deposit?${params.toString()}`);
      }
      if (result.tourBookingId) {
        params.set("tourBookingId", String(result.tourBookingId));
        if (accessToken) params.set("accessToken", accessToken);
        return res.redirect(`${webOrigin}/public/booking/tour-payment?${params.toString()}`);
      }
      if (result.invoiceId) params.set("invoiceId", String(result.invoiceId));
      if (accessToken) params.set("accessToken", accessToken);
      return res.redirect(`${webOrigin}/public/booking/payment?${params.toString()}`);
    }
    return res.json(result);
  } catch (err: any) {
    console.error("[CoralCommerce/Card] postback error:", err?.message ?? err);
    return res.status(400).json({ ok: false, error: "postback_failed" });
  }
});

export default router;
