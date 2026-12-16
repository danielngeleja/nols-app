// apps/api/src/routes/admin.revenue.ts
import { Router } from "express";
import { prisma } from "@nolsaf/prisma";
import { Prisma } from "@prisma/client";
import express from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { makeQR } from "../lib/qr.js";
import { toCsv } from "../lib/csv.js";
import { invalidateOwnerReports } from "../lib/cache.js";
import { generateBookingPDF } from "../lib/pdfGenerator.js";
import { decrypt } from "../lib/crypto.js";
import { sendMail } from "../lib/mailer.js";
import { sendSms } from "../lib/sms.js";
import { generateOwnerDisbursementPdf } from "../lib/pdfDocuments.js";
import { getOwnerDisbursementEmail } from "../lib/bookingEmailTemplates.js";
import { proButton, proDivider, proEmail, proNoteCard } from "../lib/emailBase.js";
import { AMBER, gap, mailLink, mutedPara, para, signOff } from "../lib/proEmailParts.js";
import { accrueMarketplaceSalesCommission } from "../lib/salesCommission.js";
import { BASE_CURRENCY, getFxRates } from "../lib/fx.js";
import { moneyStageOf } from "../lib/invoiceMoneyStage.js";
import { GUEST_MONEY_IN, loadOwnerInvoiceDisbursements } from "../lib/invoiceMoneyStageIndex.js";
import { recognizeInvoiceRevenue, REVENUE_TX_OPTIONS } from "../lib/revenueRecognition.js";
import {
  customerBookingReference,
  isOwnerInvoiceReference,
  matchesOwnerInvoiceReference,
  ownerInvoiceReference,
} from "../lib/customerBookingReference.js";

export const router = Router();
router.use(requireAuth as express.RequestHandler, requireRole("ADMIN") as express.RequestHandler);

function revenueVisibilityClause() {
  return {
    OR: [
      { invoiceNumber: { startsWith: "OINV-" } },
      {
        AND: [
          { invoiceNumber: { startsWith: "INV-" } },
          { status: "PAID" },
        ],
      },
    ],
  };
}

function applyRevenueVisibility(where: any) {
  const currentAnd = Array.isArray(where?.AND) ? where.AND : [];
  where.AND = [...currentAnd, revenueVisibilityClause()];
  return where;
}

async function resolveAdminRevenueInvoiceId(identifier: unknown): Promise<number | null> {
  const raw = String(identifier ?? "").trim();
  const numericId = Number(raw);
  if (/^\d+$/.test(raw) && Number.isSafeInteger(numericId) && numericId > 0) return numericId;
  if (!isOwnerInvoiceReference(raw)) return null;

  const candidates = await prisma.invoice.findMany({
    where: revenueVisibilityClause(),
    select: { id: true },
  });
  return candidates.find((candidate) => matchesOwnerInvoiceReference(raw, candidate.id))?.id ?? null;
}

async function createAdminAuditSafe(data: { adminId: number; targetUserId?: number | null; action: string; details?: any }) {
  try {
    await prisma.adminAudit.create({
      data: {
        adminId: data.adminId,
        targetUserId: data.targetUserId ?? null,
        action: data.action,
        details: data.details ?? null,
      },
    });
  } catch (e) {
    console.warn("adminAudit.create failed:", String(e));
  }
}

// Drift-safe selects: avoid selecting columns that may not exist in older DBs
// (e.g. Property.tourismSiteId).
const adminInvoiceOwnerSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
} as const;

const adminInvoicePropertySelect = {
  id: true,
  title: true,
  type: true,
  regionName: true,
  district: true,
  city: true,
  country: true,
} as const;

const adminInvoicePropertyWithOwnerSelect = {
  ...adminInvoicePropertySelect,
  services: true,
  owner: { select: adminInvoiceOwnerSelect },
} as const;

/** Utility: compute commission/tax/net
 * Conventions used across booking + invoice flows:
 * - `booking.totalAmount` is accommodation base + transport (NO commission).
 * - Commission is calculated as a % of the accommodation base (excluding transport).
 * - `invoice.total` represents what the guest pays (no commission add-on).
 * - Owner net payable is derived by extracting commission from the accommodation portion (transport excluded).
 * - Tax (if any) applies to the commission amount (platform revenue).
 */
function compute(invoice: any, cfg?: { commissionPercent?: number; taxPercent?: number }) {
  const commissionPercentRaw = Number(cfg?.commissionPercent ?? invoice.commissionPercent ?? 0);
  const taxPercentRaw = Number(cfg?.taxPercent ?? invoice.taxPercent ?? 0);

  const commissionPercent = Number.isFinite(commissionPercentRaw)
    ? Math.max(0, Math.min(100, commissionPercentRaw))
    : 0;
  const taxPercent = Number.isFinite(taxPercentRaw) ? Math.max(0, Math.min(100, taxPercentRaw)) : 0;

  const bookingTotalAmountRaw = Number((invoice as any)?.booking?.totalAmount);
  const transportFareRaw = Number((invoice as any)?.booking?.transportFare ?? 0);
  const bookingTotalAmount = Number.isFinite(bookingTotalAmountRaw) ? Math.max(0, bookingTotalAmountRaw) : NaN;
  const transportFare = Number.isFinite(transportFareRaw) ? Math.max(0, transportFareRaw) : 0;

  const baseFromBooking = Number.isFinite(bookingTotalAmount)
    ? Math.max(0, bookingTotalAmount - transportFare)
    : NaN;
  const baseFallback = Number(invoice.netPayable ?? 0);
  const baseAmount = Number.isFinite(baseFromBooking)
    ? baseFromBooking
    : (Number.isFinite(baseFallback) && baseFallback > 0 ? Math.max(0, baseFallback) : Math.max(0, Number(invoice.total ?? 0)));

  // baseAmount already includes commission markup (admin baked it into basePrice).
  // Extract owner net and platform fee from the accommodation amount collected.
  const ownerNet = commissionPercent > 0
    ? +(baseAmount / (1 + commissionPercent / 100)).toFixed(2)
    : baseAmount;
  const commissionAmount = +(baseAmount - ownerNet).toFixed(2);
  const taxOnCommission = +Math.max(0, (commissionAmount * taxPercent) / 100).toFixed(2);
  // grossTotal = accommodation amount collected (equals basePrice × nights, transport excluded)
  const grossTotal = +baseAmount.toFixed(2);

  return {
    grossTotal,
    baseAmount: +baseAmount.toFixed(2),
    commissionPercent,
    commissionAmount,
    taxPercent,
    taxOnCommission,
    netPayable: +ownerNet.toFixed(2),
  };
}

function nextInvoiceNumber(prefix = "INV", seq: number) {
  const y = new Date().getFullYear();
  return `${prefix}/${y}/${String(seq).padStart(5, "0")}`;
}
// Receipt numbers come from lib/documentSequence. The count()-based helper that
// used to live here had no call sites and was the third copy of the same bug.

function formatPremiumDocNumber(prefix: "INV" | "RCPT", issuedAt: Date, uniqueId: number) {
  const d = issuedAt && Number.isFinite(+issuedAt) ? issuedAt : new Date();
  const ym = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;
  // 7 digits reads well and scales; does not truncate larger ids.
  return `${prefix}-${ym}-${String(uniqueId).padStart(7, "0")}`;
}

async function getEffectiveCommissionPercent(propertyServices: unknown): Promise<number> {
  const fromProperty = (() => {
    const services = propertyServices as any;
    const v = services?.commissionPercent;
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    if (n < 0) return 0;
    if (n > 100) return 100;
    return n;
  })();

  if (fromProperty != null) return fromProperty;

  // Global default (SystemSetting singleton)
  try {
    const s =
      (await prisma.systemSetting.findUnique({ where: { id: 1 }, select: { commissionPercent: true } as any })) ??
      (await prisma.systemSetting.create({ data: { id: 1 } } as any));
    const n = Number((s as any)?.commissionPercent ?? 0);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(100, n));
  } catch {
    return 0;
  }
}

function normalizeOwnerPayout(payoutRaw: unknown): {
  payoutPreferred: "BANK" | "MOBILE_MONEY" | null;
  bankAccountName: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountUnreadable: boolean;
  bankBranch: string | null;
  mobileMoneyProvider: string | null;
  mobileMoneyNumber: string | null;
  mobileMoneyUnreadable: boolean;
} {
  const payout = payoutRaw && typeof payoutRaw === "object" ? (payoutRaw as any) : {};

  const safeStr = (v: any) => {
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    return s ? s : null;
  };

  const readNumber = (v: unknown, kind: "bank" | "mobile") => {
    const s = safeStr(v);
    if (!s) return null;
    const validate = (value: string) => {
      const compact = /^[+\d\s()-]+$/.test(value) ? value.replace(/[\s()-]/g, "") : value;
      return (kind === "bank" ? /^[A-Za-z0-9]{4,40}$/ : /^\+?\d{9,15}$/).test(compact) ? compact : null;
    };
    if (/^[+\d\s()-]+$/.test(s)) return validate(s);
    try {
      return validate(decrypt(s, { log: false }).trim()) ?? validate(s);
    } catch {
      // Old records can contain a plain bank identifier. Ciphertext is longer
      // than the accepted account format or contains characters outside it.
      return validate(s);
    }
  };

  const pref = (() => {
    const v = safeStr(payout.payoutPreferred);
    if (!v) return null;
    const up = v.toUpperCase();
    if (up === "BANK" || up === "MOBILE_MONEY") return up as any;
    return null;
  })();

  const bankAccountNumber = readNumber(payout.bankAccountNumber, "bank");
  const mobileMoneyNumber = readNumber(payout.mobileMoneyNumber, "mobile");
  return {
    payoutPreferred: pref,
    bankAccountName: safeStr(payout.bankAccountName),
    bankName: safeStr(payout.bankName),
    bankAccountNumber,
    bankAccountUnreadable: Boolean(safeStr(payout.bankAccountNumber) && !bankAccountNumber),
    bankBranch: safeStr(payout.bankBranch),
    mobileMoneyProvider: safeStr(payout.mobileMoneyProvider),
    mobileMoneyNumber,
    mobileMoneyUnreadable: Boolean(safeStr(payout.mobileMoneyNumber) && !mobileMoneyNumber),
  };
}

function buildReceiptQrPayload(inv: any) {
  if (typeof inv?.receiptQrPayload === "string" && inv.receiptQrPayload.trim()) {
    return inv.receiptQrPayload;
  }
  if (!inv?.receiptNumber) return null;
  return JSON.stringify({
    receipt: inv.receiptNumber,
    invoice: inv.invoiceNumber,
    amount: inv.netPayable ?? inv.total,
    property: inv?.booking?.property?.title,
    bookingId: inv.bookingId,
    issuedAt: inv.issuedAt,
    ref: inv.paymentRef,
  });
}

/** GET /admin/invoices */
router.get("/invoices", async (req, res) => {
  try {
    // Explicitly set Content-Type to JSON
    res.setHeader('Content-Type', 'application/json');
    
    const { status, statuses, ownerId, propertyId, from, to, q, page = "1", pageSize = "50", sortBy, sortDir, amountMin, amountMax } = req.query as any;

    const where: any = applyRevenueVisibility({});
    const statusList = String(statuses || status || "")
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .slice(0, 8);
    if (statusList.length === 1 && statusList[0] === "PAYOUT_FAILED") {
      // Not an invoice status: a failed transfer returns the claim to APPROVED,
      // so these hid under "Approved". An unpaid owner claim whose latest
      // transfer (direct or amount withdrawal) failed, with none paid.
      const claims = await prisma.invoice.findMany({
        where: { invoiceNumber: { startsWith: "OINV-" }, status: { notIn: ["PAID", "REJECTED"] } },
        select: { id: true },
      });
      const transfers = await loadOwnerInvoiceDisbursements(claims.map((c) => c.id));
      const failedIds = claims.map((c) => c.id).filter((id) => {
        const list = transfers.get(id) ?? [];
        return String(list[0]?.status ?? "").toUpperCase() === "FAILED" && !list.some((d) => String(d.status).toUpperCase() === "PAID");
      });
      where.id = { in: failedIds };
    } else if (statusList.length === 1) where.status = statusList[0];
    else if (statusList.length > 1) where.status = { in: statusList };
    if (ownerId) where.ownerId = Number(ownerId);
    if (from || to) {
      where.issuedAt = {};
      if (from) where.issuedAt.gte = new Date(String(from));
      if (to) where.issuedAt.lte = new Date(String(to));
    }
    if (propertyId) {
      where.booking = { propertyId: Number(propertyId) };
    }
    if (amountMin || amountMax) {
      where.netPayable = {};
      if (amountMin) where.netPayable.gte = Number(amountMin);
      if (amountMax) where.netPayable.lte = Number(amountMax);
    }
    if (q) {
      // MySQL doesn't support `mode: "insensitive"`; rely on default CI collations.
      const search = String(q).trim().slice(0, 120);
      if (search) {
        where.OR = [
          { invoiceNumber: { contains: search } },
          { receiptNumber: { contains: search } },
          { booking: { is: { property: { is: { title: { contains: search } } } } } },
        ];
      }
    }
    const skip = (Number(page) - 1) * Number(pageSize);
    const take = Math.min(Number(pageSize), 100);

    // Build orderBy
    let orderBy: any = { id: "desc" };
    if (sortBy) {
      const dir = sortDir === "asc" ? "asc" : "desc";
      switch (sortBy) {
        case "invoiceNumber":
          orderBy = { invoiceNumber: dir };
          break;
        case "issuedAt":
          orderBy = { issuedAt: dir };
          break;
        case "total":
          orderBy = { total: dir };
          break;
        case "netPayable":
          orderBy = { netPayable: dir };
          break;
        default:
          orderBy = { id: "desc" };
      }
    }

    const shouldIncludeTotal = String((req.query as any).includeTotal ?? "true") !== "false";
    const [items, total] = await Promise.all([
      prisma.invoice.findMany({
        where,
        // IMPORTANT: avoid returning heavy/binary fields (e.g., receiptQrPng) in list responses.
        // The admin revenue UI only needs a small subset for the table.
        select: {
          id: true,
          invoiceNumber: true,
          receiptNumber: true,
          status: true,
          issuedAt: true,
          total: true,
          commissionPercent: true,
          commissionAmount: true,
          taxPercent: true,
          netPayable: true,
          ownerId: true,
          booking: {
            select: {
              id: true,
              totalAmount: true,
              transportFare: true,
              property: {
                select: {
                  id: true,
                  title: true,
                  services: true,
                },
              },
            },
          },
        },
        orderBy,
        skip, take,
      }),
      shouldIncludeTotal ? prisma.invoice.count({ where }) : Promise.resolve(null),
    ]);

    // Attach effective commission percent + computed preview breakdown so Admin list view can
    // show the correct default commission rate/amount even before an invoice is approved.
    let globalDefaultCommissionPercent = 0;
    try {
      globalDefaultCommissionPercent = await getEffectiveCommissionPercent(null);
    } catch {
      globalDefaultCommissionPercent = 0;
    }

    const withPreview = (items as any[]).map((inv) => {
      const propertyServices = inv?.booking?.property?.services;
      const fromProperty = (() => {
        const services = propertyServices as any;
        const v = services?.commissionPercent;
        const n = Number(v);
        if (!Number.isFinite(n)) return null;
        if (n < 0) return 0;
        if (n > 100) return 100;
        return n;
      })();

      const effectiveCommissionPercent = fromProperty != null ? fromProperty : globalDefaultCommissionPercent;
      const taxPercent = inv?.taxPercent ?? 0;
      const breakdown = compute(inv, { commissionPercent: effectiveCommissionPercent, taxPercent });

      return {
        ...inv,
        invoiceReference: ownerInvoiceReference(inv.id),
        effectiveCommissionPercent,
        financialPreview: {
          grossTotal: breakdown.grossTotal,
          baseAmount: breakdown.baseAmount,
          commissionPercent: breakdown.commissionPercent,
          commissionAmount: breakdown.commissionAmount,
          taxPercent: breakdown.taxPercent,
          taxAmount: breakdown.taxOnCommission,
          netPayable: breakdown.netPayable,
        },
      };
    });

    return res.json({ total: total ?? withPreview.length, page: Number(page), pageSize: take, items: withPreview });
  } catch (err: any) {
    // Ensure error responses are JSON
    res.setHeader('Content-Type', 'application/json');
    
    // If the DB schema is out-of-date (missing column), Prisma will throw P2022
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2022") {
      console.error("Prisma schema mismatch error in /admin/invoices:", err.message);
      return res.status(500).json({ error: "Database schema mismatch: missing column(s). Please run migrations.", detail: err.message });
    }
    console.error("Unhandled error in GET /admin/invoices:", err);
    return res.status(500).json({ error: "Internal server error", message: err?.message || "Unknown error" });
  }
});

/** GET an admin revenue invoice by its opaque iv_ reference (numeric IDs remain legacy-compatible). */
async function getAdminRevenueInvoice(req: express.Request, res: express.Response) {
  try {
    const reference = String(req.params.reference || "").trim();
    const id = await resolveAdminRevenueInvoiceId(reference);
    if (!id) {
      res.setHeader('Content-Type', 'application/json');
      return res.status(404).json({ error: "Invoice not found" });
    }
    const inv = await prisma.invoice.findFirst({
      where: applyRevenueVisibility({ id }),
      include: {
        booking: {
          include: {
            property: {
              select: adminInvoicePropertyWithOwnerSelect,
            },
            code: {
              select: {
                id: true,
                status: true,
                usedByOwner: true,
                usedAt: true,
              },
            },
          },
        },
        verifiedByUser: { select: { id: true, name: true } },
        approvedByUser: { select: { id: true, name: true } },
        paidByUser: { select: { id: true, name: true } },
        paymentEvents: {
          where: { status: "SUCCESS" },
          orderBy: { id: "desc" },
          take: 1,
          select: {
            id: true,
            provider: true,
            eventId: true,
            payload: true,
          },
        },
      },
    });
    if (!inv) return res.status(404).json({ error: "Invoice not found" });
    
    // Extract account number from payment event payload
    const paymentEvent = (inv as any).paymentEvents?.[0] || null;
    let accountNumber: string | null = null;
    
    if (paymentEvent?.payload) {
      try {
        const payload = typeof paymentEvent.payload === 'string' ? JSON.parse(paymentEvent.payload) : paymentEvent.payload;
        const accountFields = ['phoneNumber', 'phone', 'accountNumber', 'account', 'msisdn', 'sourcePhone', 'destinationPhone'];
        for (const field of accountFields) {
          if (payload[field]) {
            accountNumber = String(payload[field]);
            break;
          }
        }
      } catch (parseErr: any) {
        // Continue without account number if payload parsing fails
      }
    }
    
    // Fallback to paymentRef if it looks like a phone number
    if (!accountNumber && (inv as any).paymentRef) {
      const ref = String((inv as any).paymentRef);
      if (/^(0|255|\+255|254|\+254)\d{6,}/.test(ref)) {
        accountNumber = ref;
      }
    }
    
    // Add accountNumber to response
    const response: any = { ...inv };
    response.invoiceReference = ownerInvoiceReference(inv.id);
    response.accountNumber = accountNumber;
    response.ownerValidation = {
      required: true,
      validated: !!((inv as any)?.booking?.code?.usedByOwner),
      validatedAt: (inv as any)?.booking?.code?.usedAt ?? null,
      code: (inv as any)?.booking?.code ?? null,
    };

    // Mirror invoices: for the same booking we may have both a public payment invoice (INV-...)
    // and an owner-claim invoice (OINV-...). Expose them so Admin can navigate without losing records.
    try {
      const relatedInvoices = await prisma.invoice.findMany({
        where: { bookingId: (inv as any).bookingId, id: { not: (inv as any).id } },
        select: { id: true, invoiceNumber: true, status: true, receiptNumber: true, paymentRef: true, paidAt: true },
        orderBy: { id: "asc" },
      });
      response.relatedInvoices = relatedInvoices.map((relatedInvoice) => ({
        ...relatedInvoice,
        invoiceReference: ownerInvoiceReference(relatedInvoice.id),
        revenueVisible:
          String(relatedInvoice.invoiceNumber || "").toUpperCase().startsWith("OINV-") ||
          (String(relatedInvoice.invoiceNumber || "").toUpperCase().startsWith("INV-") &&
            String(relatedInvoice.status || "").toUpperCase() === "PAID"),
      }));
    } catch {
      response.relatedInvoices = [];
    }

    // Compute a preview breakdown using the effective property commission (even before approval).
    // This keeps Admin UI consistent and prevents showing 0% / 0.00 while an invoice is still REQUESTED/VERIFIED.
    try {
      const propertyServices = (inv as any)?.booking?.property?.services;
      const effectiveCommissionPercent = await getEffectiveCommissionPercent(propertyServices);
      const taxPercent = (inv as any)?.taxPercent ?? 0;
      const breakdown = compute(inv, { commissionPercent: effectiveCommissionPercent, taxPercent });

      response.effectiveCommissionPercent = effectiveCommissionPercent;
      response.financialPreview = {
        grossTotal: breakdown.grossTotal,
        baseAmount: breakdown.baseAmount,
        commissionPercent: breakdown.commissionPercent,
        commissionAmount: breakdown.commissionAmount,
        taxPercent: breakdown.taxPercent,
        taxAmount: breakdown.taxOnCommission,
        netPayable: breakdown.netPayable,
      };
    } catch {
      // Non-fatal; UI will fall back to stored fields.
    }

    // The invoice view needs a recognizable suffix. The payout workflows read
    // the validated destination independently on the server.
    try {
      const owner = await prisma.user.findUnique({ where: { id: (inv as any).ownerId }, select: { payout: true } });
      const payout = normalizeOwnerPayout(owner?.payout);
      const masked = (value: string | null) => value ? `****${value.slice(-Math.min(4, value.length - 1))}` : null;
      response.ownerPayout = { ...payout, bankAccountNumber: masked(payout.bankAccountNumber), mobileMoneyNumber: masked(payout.mobileMoneyNumber) };
    } catch {
      response.ownerPayout = null;
    }

    // Attach receipt QR as a data URL and regenerate it from the text payload.
    // We do not trust stored receiptQrPng bytes here because some environments
    // return corrupted blob data for older admin receipts.
    try {
      const qrPayload = buildReceiptQrPayload(inv);
      if (qrPayload) {
        const { png } = await makeQR(qrPayload);
        response.receiptQrDataUrl = `data:image/png;base64,${png.toString("base64")}`;
      } else {
        response.receiptQrDataUrl = null;
      }
    } catch {
      response.receiptQrDataUrl = null;
    }
    
    // Explicitly set Content-Type to JSON
    res.setHeader('Content-Type', 'application/json');
    res.json(response);
  } catch (err: any) {
    console.error("Error in GET /admin/invoices/:reference", err);
    res.setHeader('Content-Type', 'application/json');
    res.status(500).json({ error: "Internal server error", message: err?.message || "Unknown error" });
  }
}

function ownerPayoutReady(payout: ReturnType<typeof normalizeOwnerPayout>): boolean {
  if (payout.payoutPreferred === "BANK") return Boolean(payout.bankName && payout.bankAccountNumber);
  if (payout.payoutPreferred === "MOBILE_MONEY") return Boolean(payout.mobileMoneyProvider && payout.mobileMoneyNumber);
  return false;
}

router.get("/invoices/by-reference/:reference", getAdminRevenueInvoice);
router.get("/invoices/:reference(\\d+)", getAdminRevenueInvoice);

/**
 * Builds a booking invoice's printable document on the shared customer
 * template (lib/pdfGenerator.ts), the same one tour, group-stay and booking
 * receipts use. `kind` decides the wording: a receipt confirms payment, an
 * invoice shows what was billed and whether it is still owed.
 */
async function renderAdminInvoiceDocument(invoiceId: number, kind: "receipt" | "invoice") {
  const inv = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      booking: {
        include: {
          property: {
            select: adminInvoicePropertySelect,
          },
          code: true,
          user: true,
        } as any,
      } as any,
    } as any,
  });
  if (!inv) return { status: 404 as const, error: "Invoice not found" };
  const booking: any = (inv as any).booking;
  if (!booking) return { status: 404 as const, error: "Booking not found" };

  const bookingCode = booking?.code?.codeVisible || booking?.code?.code || booking?.code?.codeHash || "BOOKING";
  const invoiceStatus = String((inv as any).status || "").toUpperCase();
  const paid = invoiceStatus === "PAID" || invoiceStatus === "CUSTOMER_PAID" || Boolean((inv as any).paidAt);
  const total = Number((inv as any).total || booking.totalAmount || 0);
  const invoiceNumber = (inv as any).invoiceNumber || `#${(inv as any).id}`;
  const issuedAt = (inv as any).issuedAt ? new Date((inv as any).issuedAt) : null;
  const issuedLabel = issuedAt && Number.isFinite(+issuedAt)
    ? issuedAt.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }) + " EAT"
    : null;

  const bookingDetails: any = {
    bookingId: booking.id,
    bookingCode: String(bookingCode),
    guestName: booking.guestName || booking.user?.name || "Guest",
    guestPhone: booking.guestPhone || booking.user?.phone || undefined,
    nationality: booking.nationality || undefined,
    property: {
      title: booking.property?.title || "Property",
      type: booking.property?.type || "Property",
      regionName: booking.property?.regionName || undefined,
      district: booking.property?.district || undefined,
      city: booking.property?.city || undefined,
      country: booking.property?.country || "Tanzania",
    },
    checkIn: booking.checkIn,
    checkOut: booking.checkOut,
    roomType: (booking as any).roomType || booking.roomCode || undefined,
    rooms: (booking as any).rooms || undefined,
    totalAmount: total,
    services: (booking as any).services || undefined,
    invoice: {
      invoiceNumber: (inv as any).invoiceNumber || undefined,
      receiptNumber: (inv as any).receiptNumber || undefined,
      paidAt: (inv as any).paidAt || undefined,
    },
    nights: undefined,
  };

  // Compute nights if dates are valid; otherwise let the HTML generator fall back safely.
  try {
    const ci = booking?.checkIn ? new Date(booking.checkIn) : null;
    const co = booking?.checkOut ? new Date(booking.checkOut) : null;
    if (ci && co && !Number.isNaN(ci.getTime()) && !Number.isNaN(co.getTime())) {
      const diffDays = Math.ceil((co.getTime() - ci.getTime()) / (1000 * 60 * 60 * 24));
      bookingDetails.nights = Number.isFinite(diffDays) && diffDays > 0 ? diffDays : 1;
    }
  } catch {
    // Ignore date parsing issues; downstream HTML generation handles placeholders.
  }

  if (kind === "invoice") {
    bookingDetails.document = {
      title: "INVOICE",
      documentNumber: invoiceNumber,
      dateLine: issuedLabel ? `Issued ${issuedLabel}` : "Issued",
      amountLabel: paid ? "Amount paid" : "Amount due",
      balanceDue: paid ? 0 : total,
      confirmationTitle: paid ? "Paid in full" : "Payment due",
      confirmationCopy: paid
        ? `This invoice was settled${(inv as any).receiptNumber ? ` under receipt ${(inv as any).receiptNumber}` : ""}. This document is not a fiscal tax receipt.`
        : "Pay this invoice to confirm the reservation. The check-in code is issued once payment clears. This document is not a fiscal tax receipt.",
    };
  }

  const { html } = await generateBookingPDF(bookingDetails);
  if (!html || typeof html !== "string") {
    throw new Error("Failed to generate HTML: invalid response from generateBookingPDF");
  }
  const filename = kind === "invoice"
    ? `Invoice - ${invoiceNumber}.pdf`
    : `Booking Receipt - ${(inv as any).receiptNumber || String(bookingCode)}.pdf`;
  return { status: 200 as const, html, filename };
}

function sendAdminInvoiceDocument(kind: "receipt" | "invoice") {
  return async (req: any, res: any) => {
    try {
      const invoiceId = Number(req.params.id);
      if (!invoiceId || Number.isNaN(invoiceId)) return res.status(400).json({ error: "Invalid invoice ID" });
      const out = await renderAdminInvoiceDocument(invoiceId, kind);
      if (out.status !== 200) return res.status(out.status).json({ error: out.error });
      const safeFilename = out.filename.replace(/"/g, '\\"');
      res.status(200);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Content-Disposition", `inline; filename="${safeFilename}"`);
      res.setHeader("X-NoLSAF-Filename", safeFilename);
      res.setHeader("Cache-Control", "private, no-store");
      if (res.headersSent) return;
      return res.send(out.html);
    } catch (err: any) {
      console.error(`Error in GET /admin/revenue/invoices/:id/${kind}.html`, err);
      res.setHeader("Content-Type", "application/json");
      return res.status(500).json({ error: `Failed to generate ${kind} template`, message: err?.message || "Unknown error" });
    }
  };
}

/**
 * GET /admin/revenue/invoices/:id/receipt.html
 * GET /admin/revenue/invoices/:id/invoice.html
 * Admin copies of a booking's receipt and invoice, on the same template every
 * customer document uses. Returned as HTML for printing or client-side PDF.
 */
router.get("/invoices/:id(\\d+)/receipt.html", sendAdminInvoiceDocument("receipt"));
router.get("/invoices/:id(\\d+)/invoice.html", sendAdminInvoiceDocument("invoice"));

/** POST /admin/invoices/:id/verify { notes? } */
router.post("/invoices/:id/verify", async (req, res) => {
  try {
    const id = Number(req.params.id);
  const adminId = (req.user as any)!.id;
    const notes = String(req.body?.notes ?? "");

    const before = await prisma.invoice.findUnique({ where: { id }, select: { status: true, ownerId: true, invoiceNumber: true } });

    const claimed = await prisma.invoice.updateMany({
      where: { id, status: { not: "PAID" } },
      data: { status: "VERIFIED", verifiedBy: adminId, verifiedAt: new Date(), notes },
    });
    if (claimed.count !== 1) return res.status(409).json({ error: "A paid invoice cannot be verified again" });
    const updated = await prisma.invoice.findUniqueOrThrow({ where: { id }, include: { booking: true } });
    await createAdminAuditSafe({
      adminId,
      targetUserId: before?.ownerId ?? updated.ownerId,
      action: "INVOICE_VERIFY",
      details: {
        invoiceId: updated.id,
        invoiceNumber: before?.invoiceNumber ?? null,
        fromStatus: before?.status ?? null,
        toStatus: updated.status,
        notes,
      },
    });

    await invalidateOwnerReports(updated.ownerId);
    res.json({ ok: true, invoice: updated });
  } catch (err: any) {
    console.error("Error in POST /admin/invoices/:id/verify", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/** POST /admin/revenue/invoices/:id/remind-payout { channel: "EMAIL" | "SMS" } */
router.post("/invoices/:id/remind-payout", async (req, res) => {
  const id = Number(req.params.id);
  const channel = String(req.body?.channel ?? "").toUpperCase();
  const adminId = Number((req.user as any)?.id);
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: "Invalid invoice ID" });
  if (channel !== "EMAIL" && channel !== "SMS") return res.status(400).json({ error: "Choose EMAIL or SMS" });
  if (!Number.isSafeInteger(adminId) || adminId <= 0) return res.status(401).json({ error: "Unauthorized" });

  try {
    const invoice = await prisma.invoice.findUnique({
      where: { id },
      select: { id: true, ownerId: true, invoiceNumber: true, status: true },
    });
    if (!invoice) return res.status(404).json({ error: "Invoice not found" });
    if (!String(invoice.invoiceNumber ?? "").toUpperCase().startsWith("OINV-") || ["PAID", "DISBURSED"].includes(invoice.status)) {
      return res.status(409).json({ error: "This invoice is not awaiting owner payout setup" });
    }

    const owner = await prisma.user.findUnique({
      where: { id: invoice.ownerId },
      select: { id: true, email: true, phone: true, payout: true },
    });
    if (!owner) return res.status(404).json({ error: "Owner not found" });
    if (ownerPayoutReady(normalizeOwnerPayout(owner.payout))) {
      return res.status(409).json({ error: "Owner payout details are already complete. Refresh this invoice." });
    }

    const destination = channel === "EMAIL" ? owner.email?.trim() : owner.phone?.trim();
    if (!destination) return res.status(422).json({ error: `Owner has no ${channel === "EMAIL" ? "email address" : "phone number"} on file` });

    const recentlySent = await prisma.adminAudit.findFirst({
      where: {
        targetUserId: owner.id,
        action: "OWNER_PAYOUT_REMINDER",
        createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) },
      },
      select: { id: true },
    });
    if (recentlySent) return res.status(429).json({ error: "A payout reminder was sent to this owner recently. Try again in 15 minutes." });

    const configuredOrigin = String(process.env.WEB_ORIGIN || process.env.APP_ORIGIN || "").trim();
    let profileUrl: string | null = null;
    try {
      const url = new URL("/owner/profile", configuredOrigin);
      if (url.protocol === "https:" || (process.env.NODE_ENV !== "production" && url.protocol === "http:")) profileUrl = url.href;
    } catch { /* The reminder still tells the owner where to go when no web origin is configured. */ }

    const instruction = "Sign in to NoLSAF, open Owner Profile, and set your preferred payout method (bank or mobile money) with complete payout details.";
    let delivery: { success: boolean; provider?: string; messageId?: string; error?: string };
    try {
      if (channel === "EMAIL") {
        delivery = await sendMail(
          destination,
          "Action needed: complete your NoLSAF payout details",
          proEmail("Add your payout details", `
            ${para("A payout is waiting for you, but we cannot send it until your payout details are complete.")}
            ${proNoteCard(AMBER, "What to do", "Sign in to NoLSAF, open your owner profile, and add your payout method (bank or mobile money) with the full account details.", "#fffaf3")}
            ${profileUrl ? `${gap(22)}${proButton(profileUrl, "Open owner profile")}` : ""}
            ${proDivider()}
            ${mutedPara(`Once your details are saved, NoLSAF continues processing your payout. Questions? Write to ${mailLink("support@nolsaf.com")}.`)}
            ${signOff()}
          `),
        );
      } else {
        delivery = await sendSms(destination, `Your owner payout claim is waiting. ${instruction}${profileUrl ? ` ${profileUrl}` : ""}`);
      }
    } catch (error) {
      console.error("Owner payout reminder delivery failed", { invoiceId: id, channel, error });
      return res.status(502).json({ error: `Could not send ${channel === "EMAIL" ? "email" : "SMS"} reminder. Try again later.` });
    }
    if (!delivery.success || delivery.provider === "suppressed" || delivery.provider === "console") {
      return res.status(502).json({ error: `The ${channel === "EMAIL" ? "email" : "SMS"} reminder was not delivered. Check the owner's notification eligibility or provider configuration.` });
    }

    await createAdminAuditSafe({
      adminId,
      targetUserId: owner.id,
      action: "OWNER_PAYOUT_REMINDER",
      details: { invoiceId: id, channel, provider: delivery.provider, messageId: delivery.messageId ?? null },
    });
    return res.json({ ok: true, channel, message: `${channel === "EMAIL" ? "Email" : "SMS"} reminder sent to the owner.` });
  } catch (error) {
    console.error("Error in POST /admin/revenue/invoices/:id/remind-payout", error);
    return res.status(500).json({ error: "Could not send payout reminder" });
  }
});

/**
 * POST /admin/invoices/:id/approve
 * Optionally override commissionPercent/taxPercent for this invoice.
 * body: { commissionPercent?, taxPercent? }
 * - Ensures a stable paymentRef (used by your payment gateway + webhook)
 */
router.post("/invoices/:id/approve", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id || isNaN(id)) {
      return res.status(400).json({ error: "Invalid invoice ID" });
    }
    
    const adminId = (req.user as any)?.id;
    if (!adminId) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    
    const { taxPercent } = req.body || {};

    const inv = await prisma.invoice.findUnique({
      where: { id },
      include: {
        booking: {
          include: {
            property: {
              select: {
                id: true,
                services: true,
              },
            },
            code: {
              select: {
                id: true,
                status: true,
                usedByOwner: true,
                usedAt: true,
              },
            },
          },
        },
      },
    });
    if (!inv) {
      return res.status(404).json({ error: "Invoice not found" });
    }

    if (!(inv as any)?.booking?.code?.usedByOwner) {
      return res.status(403).json({
        error: "Owner validation required",
        detail: "Owner must validate the booking code before admin can approve/process payout actions for this invoice.",
        bookingId: (inv as any).bookingId,
        code: (inv as any)?.booking?.code ?? null,
      });
    }
    if (inv.status === "PAID") {
      return res.status(400).json({ error: "Already PAID" });
    }

    // Commission is derived from property commission policy (set during property approval).
    // Admin can only override taxPercent here.
    const propertyServices = (inv as any)?.booking?.property?.services;
    const effectiveCommissionPercent = await getEffectiveCommissionPercent(propertyServices);
    const calc = compute(inv, { commissionPercent: effectiveCommissionPercent, taxPercent });

    // Enforce payout preference/details before approving (required for CSV payout processing)
    const owner = await prisma.user.findUnique({ where: { id: (inv as any).ownerId }, select: { payout: true } });
    const payout = normalizeOwnerPayout(owner?.payout);
    if (!payout.payoutPreferred) {
      return res.status(400).json({
        error: "Owner payout method not set",
        detail: "Owner must set payout details and preferred payout method (BANK or MOBILE_MONEY) before invoice can be approved.",
      });
    }
    if (payout.payoutPreferred === "BANK") {
      if (!payout.bankName || !payout.bankAccountNumber) {
        return res.status(400).json({
          error: "Owner bank payout details missing",
          detail: "Bank name and account number are required for BANK payouts.",
        });
      }
    }
    if (payout.payoutPreferred === "MOBILE_MONEY") {
      if (!payout.mobileMoneyProvider || !payout.mobileMoneyNumber) {
        return res.status(400).json({
          error: "Owner mobile money payout details missing",
          detail: "Mobile money provider and number are required for MOBILE_MONEY payouts.",
        });
      }
    }

    // Premium numbering (collision-safe): derive from immutable unique invoice id.
    // Keep existing invoiceNumber if already assigned by public/owner flows.
    const invoiceNumber = inv.invoiceNumber ?? formatPremiumDocNumber("INV", inv.issuedAt ?? new Date(), inv.id);

    // ensure stable paymentRef for gateway + webhook reconciliation
    const paymentRef = inv.paymentRef ?? `INVREF-${inv.id}-${Date.now()}`;

    const claimed = await prisma.invoice.updateMany({
      where: { id, status: { not: "PAID" } },
      data: {
        status: "APPROVED",
        approvedBy: adminId,
        approvedAt: new Date(),
        invoiceNumber,
        // NOTE: do not overwrite `invoice.total` here. It may represent the customer-paid amount
        // (which can include transport). Admin revenue breakdown excludes transport.
        commissionPercent: calc.commissionPercent,
        commissionAmount: calc.commissionAmount,
        taxPercent: calc.taxPercent,
        netPayable: calc.netPayable,
        paymentRef, // <<—— critical
      },
    });
    if (claimed.count !== 1) return res.status(409).json({ error: "A paid invoice cannot return to approved" });
    const updated = await prisma.invoice.findUniqueOrThrow({ where: { id }, include: { booking: true } });

    await createAdminAuditSafe({
      adminId,
      targetUserId: inv.ownerId,
      action: "INVOICE_APPROVE",
      details: {
        invoiceId: updated.id,
        invoiceNumber: updated.invoiceNumber ?? null,
        fromStatus: inv.status,
        toStatus: updated.status,
        commissionPercent: calc.commissionPercent,
        taxPercent: calc.taxPercent,
      },
    });

    await invalidateOwnerReports(updated.ownerId);
    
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
          const io = req.app?.get?.('io');
          if (io) {
            // Only emit for CUSTOMER/USER roles (they earn credits)
            if (user.role === 'CUSTOMER' || user.role === 'USER') {
              const bookingAmount = Number(updated.total || updated.netPayable || 0);
              const creditsEarned = Math.round(bookingAmount * 0.0035); // 0.35% of booking
              
              // Emit credit notification to referring driver
              io.to(`driver:${user.referredBy}`).emit('referral-notification', {
                type: 'credits_earned',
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
      }
    } catch (e) {
      console.warn('Failed to emit referral credit update', e);
    }
    
    return res.json({
      ok: true,
      invoice: updated,
      paymentRef: updated.paymentRef, // UI can use this to initiate pay-link / STK push
    });
  } catch (err: any) {
    console.error("Error in POST /admin/invoices/:id/approve", err);
    return res.status(500).json({ error: "Internal server error", detail: err.message });
  }
});

/**
 * POST /admin/invoices/:id/mark-paid
 * body: { method, ref }
 * - stamps PAID, generates receiptNumber, QR payload & PNG
 * - emits socket "admin:invoice:paid" so Admin UI auto-refreshes
 */
router.post("/invoices/:id/mark-paid", async (req, res) => {
  return res.status(410).json({
    error: "Legacy settlement endpoint retired",
    detail: "Use POST /api/admin/invoices/:id/mark-paid.",
  });

  try {
    const id = Number(req.params.id);
    const adminId = (req.user as any)!.id;
    const method = String(req.body?.method ?? "BANK");
    const ref = String(req.body?.ref ?? "");

    const inv = await prisma.invoice.findUnique({
      where: { id },
      include: {
        booking: {
          include: {
            property: {
              select: adminInvoicePropertySelect,
            },
            code: {
              select: {
                id: true,
                status: true,
                usedByOwner: true,
                usedAt: true,
              },
            },
          },
        },
      },
    });
    if (!inv) return res.status(404).json({ error: "Invoice not found" });

    if (!(inv as any)?.booking?.code?.usedByOwner) {
      return res.status(403).json({
        error: "Owner validation required",
        detail: "Owner must validate the booking code before admin can mark this invoice as paid.",
        bookingId: (inv as any).bookingId,
        code: (inv as any)?.booking?.code ?? null,
      });
    }
    if (inv.status === "PAID") return res.status(400).json({ error: "Already PAID" });

    // paymentRef is UNIQUE and primarily used as a gateway/merchant reference.
    // Do not blindly overwrite it with admin-entered refs.
    let nextPaymentRef: string | null = inv.paymentRef ?? null;
    const trimmedRef = ref.trim();
    if (!nextPaymentRef) {
      nextPaymentRef = trimmedRef || `INVREF-${inv.id}-${Date.now()}`;

      // Pre-check for a friendlier error than Prisma P2002
      const existing = await prisma.invoice.findFirst({
        where: {
          paymentRef: nextPaymentRef,
          NOT: { id: inv.id },
        },
        select: { id: true },
      });
      if (existing) {
        return res.status(409).json({
          error: "Payment reference already used",
          detail: `paymentRef is already set on invoice #${existing.id}`,
        });
      }
    }

    const receiptNumber = inv.receiptNumber ?? formatPremiumDocNumber("RCPT", new Date(), inv.id);

    const payload = JSON.stringify({
      receipt: receiptNumber,
      invoice: inv.invoiceNumber,
      amount: inv.netPayable,
      property: inv.booking?.property?.title,
      bookingId: inv.bookingId,
      issuedAt: inv.issuedAt,
      ref,
    });
    const { png, payload: qrPayload } = await makeQR(payload);

    // The PAID write and the revenue record commit together (lib/revenueRecognition).
    // priorStatus keeps an owner-claim settlement from counting as new revenue.
    const updated = await prisma.$transaction(async (tx: any) => {
      const paid = await tx.invoice.update({
        where: { id },
        data: {
          status: "PAID",
          paidBy: adminId,
          paidAt: new Date(),
          paymentMethod: method,
          paymentRef: nextPaymentRef,
          receiptNumber,
          receiptQrPayload: qrPayload,
          receiptQrPng: png,
        },
        include: { booking: true },
      });
      await recognizeInvoiceRevenue(tx, id, { priorStatus: inv.status });
      return paid;
    }, REVENUE_TX_OPTIONS);
    await prisma.$transaction((tx: any) => accrueMarketplaceSalesCommission(tx, updated.id)).catch((error: any) => {
      console.warn("[sales commission] Admin revenue accrual deferred:", error?.message || String(error));
    });

    await createAdminAuditSafe({
      adminId,
      targetUserId: inv.ownerId,
      action: "INVOICE_MARK_PAID",
      details: {
        invoiceId: updated.id,
        invoiceNumber: inv.invoiceNumber ?? null,
        fromStatus: inv.status,
        toStatus: updated.status,
        method,
        ref,
        receiptNumber: updated.receiptNumber ?? null,
      },
    });

    await invalidateOwnerReports(updated.ownerId);

    // 🔔 Notify Admin dashboards (and/or Owner if you also listen there)
    const io = req.app.get("io");
    try {
      io?.emit?.("admin:invoice:paid", {
        invoiceId: updated.id,
        ownerId: updated.ownerId,
      });

      // Owner notification + realtime refresh (no sensitive payload over socket)
      try {
        const propertyTitle = (inv as any).booking?.property?.title ?? null;
        const title = "New paid booking";
        const bookingReference = customerBookingReference(updated.bookingId);
        const body =
          `Booking ${bookingReference} has been paid` +
          (propertyTitle ? ` for ${propertyTitle}` : "") +
          (updated.receiptNumber ? `. Receipt: ${updated.receiptNumber}` : ".");

        let createdId: number | null = null;
        try {
          const existing = await prisma.notification.findFirst({
            where: {
              ownerId: updated.ownerId,
              type: "invoice",
              meta: { path: "$.invoiceId", equals: updated.id } as any,
            } as any,
            select: { id: true },
          });
          if (!existing) {
            const n = await prisma.notification.create({
              data: {
                ownerId: updated.ownerId,
                userId: updated.ownerId,
                title,
                body,
                type: "invoice",
                meta: { kind: "invoice_paid", invoiceId: updated.id, bookingId: updated.bookingId, bookingReference, actionUrl: `/owner/bookings/checked-in/${bookingReference}` },
              },
              select: { id: true },
            });
            createdId = Number(n.id);
          }
        } catch {}

        io?.to?.(`owner:${updated.ownerId}`)?.emit?.("owner:bookings:updated", { bookingId: updated.bookingId, invoiceId: updated.id });
        io?.to?.(`owner:${updated.ownerId}`)?.emit?.("notification:new", { id: createdId, title, type: "invoice" });
        io?.emit?.("owner:bookings:updated", { bookingId: updated.bookingId, invoiceId: updated.id });

      } catch {}
      
      // Emit referral credit update if booking belongs to a referred user
      try {
        const booking = updated.booking;
        if (booking?.userId) {
          // Check if this user was referred by a driver
          const user = await prisma.user.findUnique({
            where: { id: booking.userId },
            select: { referredBy: true, role: true }
          });
          
          if (user?.referredBy && io) {
            // Only emit for CUSTOMER/USER roles (they earn credits)
            if (user.role === 'CUSTOMER' || user.role === 'USER') {
              const bookingAmount = Number(updated.total || updated.netPayable || 0);
              const creditsEarned = Math.round(bookingAmount * 0.0035); // 0.35% of booking
              
              // Emit credit notification to referring driver
              io.to(`driver:${user.referredBy}`).emit('referral-notification', {
                type: 'credits_earned',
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
    } catch {}

    // ─── Send PDFs via email (best-effort, never blocks response) ───
    try {
      const propertyTitle = (inv as any).booking?.property?.title ?? "your property";
      const bk = (updated as any).booking;

      // Owner disbursement notice (guest payment receipt is sent at booking payment time, not here)
      try {
        const owner = await prisma.user.findUnique({
          where: { id: updated.ownerId },
          select: { email: true, name: true },
        });
        if (owner?.email) {
          const disburseePdf = await generateOwnerDisbursementPdf({
            ownerName: owner.name || `Owner #${updated.ownerId}`,
            ownerEmail: owner.email,
            receiptNumber: updated.receiptNumber ?? `RCPT-${updated.id}`,
            invoiceNumber: updated.invoiceNumber ?? `INV-${updated.id}`,
            bookingId: updated.bookingId,
            bookingCode: (updated as any).booking?.codeVisible ?? null,
            propertyName: propertyTitle,
            checkIn: bk?.checkIn ?? new Date(),
            checkOut: bk?.checkOut ?? new Date(),
            totalRevenue: Number(inv.total ?? updated.total ?? 0),
            commissionPercent: Number(inv.commissionPercent ?? 0),
            commissionAmount: Number(inv.commissionAmount ?? 0),
            netPayable: Number(inv.netPayable ?? updated.netPayable ?? 0),
            paymentMethod: updated.paymentMethod,
            paymentRef: updated.paymentRef,
            paidAt: updated.paidAt,
            qrPng: updated.receiptQrPng ? Buffer.from(updated.receiptQrPng as any) : null,
          });
          const { subject: disbSubject, html: disbHtml } = getOwnerDisbursementEmail({
            ownerName:     owner.name || "Property Owner",
            propertyName:  propertyTitle,
            bookingId:     updated.bookingId,
            invoiceNumber: updated.invoiceNumber ?? `INV-${updated.id}`,
            receiptNumber: updated.receiptNumber ?? `RCPT-${updated.id}`,
            checkIn:       bk?.checkIn ?? new Date(),
            checkOut:      bk?.checkOut ?? new Date(),
            netPayable:    Number(inv.netPayable ?? updated.netPayable ?? 0),
            paymentMethod: updated.paymentMethod,
            paidAt:        updated.paidAt,
          });
          await sendMail(
            owner.email,
            disbSubject,
            disbHtml,
            [{ filename: `Disbursement-${updated.receiptNumber ?? updated.id}.pdf`, content: disburseePdf }],
          );
        }
      } catch (e) {
        console.warn("[INVOICE_PAID] Owner disbursement email failed:", e);
      }
    } catch (emailErr) {
      console.warn("[INVOICE_PAID] PDF email block failed:", emailErr);
    }

    res.json({ ok: true, invoice: updated });
  } catch (err: any) {
    // Prisma unique constraint (e.g. Invoice_paymentRef_key)
    if (err?.code === "P2002" && (err?.meta?.modelName === "Invoice" || String(err?.message || "").includes("Invoice_paymentRef_key"))) {
      return res.status(409).json({ error: "Payment reference must be unique" });
    }

    console.error("Error in POST /admin/invoices/:id/mark-paid", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/** GET /admin/invoices/:id/receipt.png — serve QR PNG */
router.get("/invoices/:id(\\d+)/receipt.png", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const inv = await prisma.invoice.findUnique({
      where: { id },
      select: {
        receiptQrPng: true,
        receiptQrPayload: true,
        receiptNumber: true,
        invoiceNumber: true,
        netPayable: true,
        total: true,
        bookingId: true,
        issuedAt: true,
        paymentRef: true,
        booking: { select: { property: { select: { title: true } } } },
      },
    });
    if (!inv) return res.status(404).send("No receipt QR");
    const qrPayload = buildReceiptQrPayload(inv);
    if (!qrPayload) return res.status(404).send("No receipt QR");
    const { png } = await makeQR(qrPayload);

    res.setHeader("Content-Type", "image/png");
    res.send(png);
  } catch (err: any) {
    console.error("Error in GET /admin/invoices/:id/receipt.png", err);
    res.status(500).send("Internal server error");
  }
});

/** GET /admin/invoices/export.csv?status=...&from=...&to=...&q=...
 * Exports invoices to CSV for payout processing.
 * For APPROVED invoices, includes owner details for third-party payout gateway.
 */
router.get("/invoices/export.csv", async (req, res) => {
  try {
    const { status, from, to, ownerId, q } = req.query as any;

    const where: any = applyRevenueVisibility({});
    if (status) where.status = status;
    if (ownerId) where.ownerId = Number(ownerId);
    if (from || to) {
      where.issuedAt = {};
      if (from) where.issuedAt.gte = new Date(String(from));
      if (to) where.issuedAt.lte = new Date(String(to));
    }
    if (q) {
      // MySQL doesn't support `mode: "insensitive"`; rely on default CI collations.
      const search = String(q).trim().slice(0, 120);
      if (search) {
        where.OR = [
          { invoiceNumber: { contains: search } },
          { receiptNumber: { contains: search } },
          { paymentRef: { contains: search } },
          { booking: { is: { property: { is: { title: { contains: search } } } } } },
        ];
      }
    }

    let rows: any[];
    try {
      rows = await prisma.invoice.findMany({
        where,
        include: {
          booking: { include: { property: { select: adminInvoicePropertySelect } } },
          owner: { select: { id: true, name: true, email: true, phone: true, payout: true } },
        },
        orderBy: { id: "desc" },
        take: 5000,
      });
    } catch (dbErr: any) {
      console.error("Database error in CSV export:", dbErr);
      throw new Error(`Database query failed: ${dbErr.message}`);
    }

    if (!rows || rows.length === 0) {
      // Return empty CSV with headers
      const headers = [
        "id","invoiceNumber","receiptNumber","status","issuedAt","approvedAt",
        "property","propertyId","ownerId","ownerName","ownerEmail","ownerPhone",
        "total","commissionPercent","commissionAmount","taxPercent","taxAmount","netPayable",
        "paidAt","paymentMethod","paymentRef",
        "payoutPreferred","bankName","bankAccountName","bankAccountNumber","bankBranch","mobileMoneyProvider","mobileMoneyNumber"
      ];
      const csv = headers.join(",") + "\n";
      const filename = status === "APPROVED" 
        ? `approved_invoices_payout_${new Date().toISOString().split('T')[0]}.csv`
        : `invoices_export_${new Date().toISOString().split('T')[0]}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      return res.send(csv);
    }

    // Safely map rows with null checks
    const csvData = rows.map((r: any) => {
      try {
        // Safe date conversion helper
        const safeDate = (date: any): string => {
          if (!date) return "";
          try {
            const d = new Date(date);
            return isNaN(d.getTime()) ? "" : d.toISOString();
          } catch {
            return "";
          }
        };

        // Safe number conversion
        const safeNumber = (val: any): number => {
          const num = Number(val);
          return isNaN(num) ? 0 : num;
        };

        // Safe property access
        const booking = r.booking || null;
        const property = booking?.property || null;
        const propertyId = booking?.propertyId || null;
        const payout = normalizeOwnerPayout(r.owner?.payout);

        return {
          id: String(r.id || ""),
          invoiceNumber: String(r.invoiceNumber || ""),
          receiptNumber: String(r.receiptNumber || ""),
          status: String(r.status || ""),
          issuedAt: safeDate(r.issuedAt),
          approvedAt: safeDate(r.approvedAt),
          property: property?.title || (propertyId ? `#${propertyId}` : ""),
          propertyId: propertyId ? String(propertyId) : "",
          ownerId: r.ownerId ? String(r.ownerId) : "",
          ownerName: String(r.owner?.name || ""),
          ownerEmail: String(r.owner?.email || ""),
          ownerPhone: String(r.owner?.phone || ""),
          total: safeNumber(r.total),
          commissionPercent: safeNumber(r.commissionPercent),
          commissionAmount: safeNumber(r.commissionAmount),
          taxPercent: safeNumber(r.taxPercent),
          taxAmount: r.taxPercent ? safeNumber(r.total) * (safeNumber(r.taxPercent) / 100) : 0,
          netPayable: safeNumber(r.netPayable),
          paidAt: safeDate(r.paidAt),
          paymentMethod: String(r.paymentMethod || ""),
          paymentRef: String(r.paymentRef || ""),
          payoutPreferred: payout.payoutPreferred ? String(payout.payoutPreferred) : "",
          bankName: payout.bankName ? String(payout.bankName) : "",
          bankAccountName: payout.bankAccountName ? String(payout.bankAccountName) : "",
          bankAccountNumber: payout.bankAccountNumber ? String(payout.bankAccountNumber) : "",
          bankBranch: payout.bankBranch ? String(payout.bankBranch) : "",
          mobileMoneyProvider: payout.mobileMoneyProvider ? String(payout.mobileMoneyProvider) : "",
          mobileMoneyNumber: payout.mobileMoneyNumber ? String(payout.mobileMoneyNumber) : "",
        };
      } catch (rowErr: any) {
        console.error(`Error mapping invoice row ${r.id}:`, rowErr);
        // Return a safe default row
        return {
          id: String(r.id || ""),
          invoiceNumber: "",
          receiptNumber: "",
          status: "",
          issuedAt: "",
          approvedAt: "",
          property: "",
          propertyId: "",
          ownerId: "",
          ownerName: "",
          ownerEmail: "",
          ownerPhone: "",
          total: 0,
          commissionPercent: 0,
          commissionAmount: 0,
          taxPercent: 0,
          taxAmount: 0,
          netPayable: 0,
          paidAt: "",
          paymentMethod: "",
          paymentRef: "",
          payoutPreferred: "",
          bankName: "",
          bankAccountName: "",
          bankAccountNumber: "",
          bankBranch: "",
          mobileMoneyProvider: "",
          mobileMoneyNumber: "",
        };
      }
    });

    // Generate CSV
    let csv: string;
    try {
      csv = toCsv(
        csvData,
        [
          "id","invoiceNumber","receiptNumber","status","issuedAt","approvedAt",
          "property","propertyId","ownerId","ownerName","ownerEmail","ownerPhone",
          "total","commissionPercent","commissionAmount","taxPercent","taxAmount","netPayable",
          "paidAt","paymentMethod","paymentRef",
          "payoutPreferred","bankName","bankAccountName","bankAccountNumber","bankBranch","mobileMoneyProvider","mobileMoneyNumber"
        ]
      );
    } catch (csvErr: any) {
      console.error("Error generating CSV:", csvErr);
      throw new Error(`Failed to generate CSV: ${csvErr.message}`);
    }

    const filename = status === "APPROVED" 
      ? `approved_invoices_payout_${new Date().toISOString().split('T')[0]}.csv`
      : `invoices_export_${new Date().toISOString().split('T')[0]}.csv`;

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.send(csv);
  } catch (err: any) {
    console.error("Error in GET /admin/invoices/export.csv:", err);
    console.error("Error stack:", err.stack);
    
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2022") {
      console.error("Prisma schema mismatch error in /admin/invoices/export.csv:", err.message);
      return res.status(500).json({ error: "Database schema mismatch: missing column(s). Please run migrations.", detail: err.message });
    }
    
    return res.status(500).json({ 
      error: "Internal server error", 
      detail: err.message || "Unknown error",
      stack: process.env.NODE_ENV === "development" ? err.stack : undefined
    });
  }
});

export default router;
// apps/api/src/routes/admin.revenue.ts

// GET /admin/properties
// Returns aggregated revenue by property (top-N by total). Query: ?top=10
function revenueAmountInTzs(amount: unknown, currency: unknown, rates: Record<string, number>): number {
  const value = Number(amount ?? 0);
  const code = String(currency || BASE_CURRENCY).toUpperCase();
  if (code === BASE_CURRENCY) return value;
  const rate = rates[code];
  return Number.isFinite(rate) && rate > 0 ? value * rate : value;
}

/**
 * Accommodation commission NoLSAF has earned, one row per booking invoice, by
 * the same rule as lib/platformMargin.accommodationTake (Finance overview and
 * the admin dashboard): booking invoices only (an OINV- owner claim restates
 * one), counted once the guest has paid, dated by when they paid.
 *
 * Invoice status cannot stand in for this. A paid booking invoice moves on
 * through REQUESTED and VERIFIED as the owner claims it, and PAID also marks
 * owner payouts, so a status filter both drops earned commission and can
 * count a booking twice.
 */
async function earnedCommissionRows(range?: { gte: Date; lte: Date }) {
  const bookingInvoice = { OR: [{ invoiceNumber: null }, { NOT: { invoiceNumber: { startsWith: "OINV-" } } }] };
  const rows = await prisma.invoice.findMany({
    where: (range ? { AND: [bookingInvoice, { OR: [{ paidAt: range }, { paidAt: null, issuedAt: range }] }] } : bookingInvoice) as any,
    select: {
      id: true, status: true, invoiceNumber: true, commissionAmount: true, paidAt: true, issuedAt: true,
      booking: { select: { property: { select: { id: true, title: true } } } },
    },
  });
  const disbursements = await loadOwnerInvoiceDisbursements(range ? rows.map((r) => r.id) : undefined);
  return rows
    .filter((row) => GUEST_MONEY_IN.has(moneyStageOf(row as any, disbursements.get(row.id) ?? []).stage))
    .map((row) => ({
      commission: Number(row.commissionAmount ?? 0),
      earnedAt: (row.paidAt ?? row.issuedAt) as Date,
      propertyId: row.booking?.property?.id ?? null,
      propertyTitle: row.booking?.property?.title ?? "",
    }));
}

/** EAT bucket label matching the SQL DATE_FORMAT labels used for subscriptions. */
function eatBucketLabel(at: Date, interval: string): string {
  const iso = new Date(at.getTime() + 3 * 60 * 60 * 1000).toISOString();
  if (interval === "hour") return `${iso.slice(0, 10)} ${iso.slice(11, 13)}:00`;
  if (interval === "month") return iso.slice(0, 7);
  return iso.slice(0, 10);
}

router.get('/properties', async (req, res) => {
  try {
    const top = Math.max(1, Math.min(200, Number(req.query.top ?? 10)));
    const [earned, subscriptionRows, fx] = await Promise.all([earnedCommissionRows(), prisma.$queryRaw<Array<any>>`
      SELECT p.id AS id, p.title AS name, pay.currency AS currency,
        COALESCE(SUM(pay.amount), 0) AS subscription_total
      FROM nrms_service_payment pay
      JOIN nrms_service_payment_token token ON token.id = pay.tokenId
      JOIN nrms_billing_statement statement ON statement.id = token.statementId
      JOIN owner_payg_account account ON account.id = statement.accountId
      JOIN property p ON p.id = account.propertyId
      WHERE pay.status IN ('VERIFIED', 'MANUALLY_VERIFIED')
      GROUP BY p.id, p.title, pay.currency
    `, getFxRates()]);

    const byProperty = new Map<number, { id: number; name: string; total: number; commission: number; subscription: number }>();
    for (const row of earned) {
      if (row.propertyId == null) continue;
      const current = byProperty.get(row.propertyId) ?? { id: row.propertyId, name: row.propertyTitle, total: 0, commission: 0, subscription: 0 };
      current.commission += row.commission;
      current.total = current.commission + current.subscription;
      byProperty.set(row.propertyId, current);
    }
    for (const row of subscriptionRows) {
      const id = Number(row.id);
      const current = byProperty.get(id) ?? { id, name: String(row.name ?? ''), total: 0, commission: 0, subscription: 0 };
      current.subscription += revenueAmountInTzs(row.subscription_total, row.currency, fx.tzsPerUnit);
      current.total = current.commission + current.subscription;
      byProperty.set(id, current);
    }
    const result = [...byProperty.values()].sort((a, b) => b.total - a.total).slice(0, top);
    res.json(result);
  } catch (err: any) {
    console.error('Error in GET /admin/properties', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /admin/revenue/series?from=&to=&interval=hour|day|month
 * Returns rows with label, commission_total, subscription_total
 */
router.get('/series', async (req, res) => {
  try {
    const { from, to, interval = 'day' } = req.query as any;
    const toDate = to ? new Date(String(to)) : new Date();
    const fromDate = from ? new Date(String(from)) : new Date(Date.now() - 30 * 24 * 3600 * 1000);

    const sqlFromIso = fromDate.toISOString();
    const sqlToIso = toDate.toISOString();

    let fmt = '%Y-%m-%d';
    if (interval === 'hour') fmt = '%Y-%m-%d %H:00';
    if (interval === 'month') fmt = '%Y-%m';

    const [earned, subscriptionRows, fx] = await Promise.all([earnedCommissionRows({ gte: fromDate, lte: toDate }), prisma.$queryRaw<Array<any>>`
      SELECT DATE_FORMAT(CONVERT_TZ(pay.verifiedAt, '+00:00', '+03:00'), ${fmt}) AS label,
        pay.currency AS currency, COALESCE(SUM(pay.amount), 0) AS subscription_total
      FROM nrms_service_payment pay
      WHERE pay.status IN ('VERIFIED', 'MANUALLY_VERIFIED')
        AND pay.verifiedAt BETWEEN ${sqlFromIso} AND ${sqlToIso}
      GROUP BY label, pay.currency
    `, getFxRates()]);

    const byLabel = new Map<string, { label: string; commission: number; subscription: number }>();
    for (const row of earned) {
      const label = eatBucketLabel(row.earnedAt, String(interval));
      const current = byLabel.get(label) ?? { label, commission: 0, subscription: 0 };
      current.commission += row.commission;
      byLabel.set(label, current);
    }
    for (const row of subscriptionRows) {
      if (row.label == null) continue;
      const label = String(row.label);
      const current = byLabel.get(label) ?? { label, commission: 0, subscription: 0 };
      current.subscription += revenueAmountInTzs(row.subscription_total, row.currency, fx.tzsPerUnit);
      byLabel.set(label, current);
    }
    const result = [...byLabel.values()].sort((a, b) => a.label.localeCompare(b.label));
    res.json(result);
  } catch (err: any) {
    console.error('Error in GET /admin/revenue/series', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /admin/revenue/summary
 * Lightweight summary for card display: returns today's and yesterday's combined totals and a delta label
 */
router.get('/summary', async (req, res) => {
  try {
    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const yesterdayStart = new Date(todayStart);
    yesterdayStart.setDate(todayStart.getDate() - 1);
    const todayEnd = new Date(todayStart);
    todayEnd.setDate(todayStart.getDate() + 1);

    const fromIso = yesterdayStart.toISOString();
    const toIso = todayEnd.toISOString();

    const [commissionRows, subscriptionRows, fx] = await Promise.all([prisma.$queryRaw<Array<any>>`
      SELECT
        COALESCE(SUM(CASE WHEN DATE(CONVERT_TZ(i.issuedAt, '+00:00', '+03:00')) = DATE(CONVERT_TZ(${todayStart.toISOString()}, '+00:00', '+03:00')) THEN COALESCE(i.commissionAmount,0) ELSE 0 END),0) AS today_total,
        COALESCE(SUM(CASE WHEN DATE(CONVERT_TZ(i.issuedAt, '+00:00', '+03:00')) = DATE(CONVERT_TZ(${yesterdayStart.toISOString()}, '+00:00', '+03:00')) THEN COALESCE(i.commissionAmount,0) ELSE 0 END),0) AS yesterday_total
      FROM invoice i
      WHERE i.status IN ('APPROVED','PAID') AND i.issuedAt BETWEEN ${fromIso} AND ${toIso}
    `, prisma.$queryRaw<Array<any>>`
      SELECT pay.currency AS currency,
        COALESCE(SUM(CASE WHEN DATE(CONVERT_TZ(pay.verifiedAt, '+00:00', '+03:00')) = DATE(CONVERT_TZ(${todayStart.toISOString()}, '+00:00', '+03:00')) THEN pay.amount ELSE 0 END), 0) AS today_total,
        COALESCE(SUM(CASE WHEN DATE(CONVERT_TZ(pay.verifiedAt, '+00:00', '+03:00')) = DATE(CONVERT_TZ(${yesterdayStart.toISOString()}, '+00:00', '+03:00')) THEN pay.amount ELSE 0 END), 0) AS yesterday_total
      FROM nrms_service_payment pay
      WHERE pay.status IN ('VERIFIED', 'MANUALLY_VERIFIED')
        AND pay.verifiedAt BETWEEN ${fromIso} AND ${toIso}
      GROUP BY pay.currency
    `, getFxRates()]);

    const today = Number(commissionRows?.[0]?.today_total ?? 0) + subscriptionRows.reduce(
      (sum, row) => sum + revenueAmountInTzs(row.today_total, row.currency, fx.tzsPerUnit), 0,
    );
    const yesterday = Number(commissionRows?.[0]?.yesterday_total ?? 0) + subscriptionRows.reduce(
      (sum, row) => sum + revenueAmountInTzs(row.yesterday_total, row.currency, fx.tzsPerUnit), 0,
    );
    let deltaLabel = '0%';
    if (yesterday > 0) {
      const pct = Math.round(((today - yesterday) / yesterday) * 100);
      deltaLabel = `${pct >= 0 ? '+' : ''}${pct}%`;
    } else if (today > 0) {
      deltaLabel = `+${Math.round((today / 1) * 100)}%`;
    }

    res.json({ today, yesterday, delta: deltaLabel });
  } catch (err: any) {
    console.error('Error in GET /admin/revenue/summary', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});
