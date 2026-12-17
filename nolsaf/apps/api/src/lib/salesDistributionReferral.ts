/**
 * Collection referral earnings (docs/SALES_DISTRIBUTION.md, Collection referrals).
 *
 * A partner may add "NoLSAF picks" to their public collection: approved
 * nightly properties that no partner signed. When a guest opens one of them
 * from the collection and books within 30 days, the partner earns the
 * contract's distributionReferralRate (15% by default) of NoLSAF's eligible
 * net revenue on that stay, after checkout.
 *
 * Safety rules, all enforced here at accrual time:
 * - Only one partner is ever paid per booking. A property any partner signed
 *   (or is signing) earns that partner's normal commission, never a referral.
 * - An Agency Desk link or a driver referral on the booking wins; no referral.
 * - Never on the partner's own property or a stay they booked themself.
 * - Partner must be active with an earning contract when the guest paid, with
 *   no payout hold and the collection not paused by NoLSAF.
 * - Monthly soft cap: the part of a month's referral earnings above the cap is
 *   recorded but held for an admin decision.
 * - Server kill switch, off unless SALES_DISTRIBUTION_REFERRALS_ENABLED=true.
 */
import { CONTRACT_EARNING_STATUSES, commissionSourceKey } from "./salesPartner.js";
import { loadPartnerIdentity, partnerBookedStayReason, partnerOwnsPropertyReason } from "./salesSelfDealing.js";
import {
  bookingWasCancelled,
  calculateSalesCommission,
  createIdempotently,
  exclusiveTaxAmount,
  marketplaceEligibleAt,
  recordAccrualAudit,
  roundSalesMoney,
  type CommissionAccrualResult,
  type CommissionCalculation,
} from "./salesCommission.js";

export const DISTRIBUTION_REFERRAL_TYPE = "DISTRIBUTION_REFERRAL" as const;
/** NoLSAF picks a partner may add to one collection (their own signed properties do not count). */
export const MAX_PICKS = 30;
/** A pick with published reviews must average at least this. */
export const MIN_PICK_RATING = 3.5;
/** Wait after payment so the supply-side accrual is already on the ledger. */
export const REFERRAL_SETTLE_MS = 15 * 60 * 1000;
/** Attribution states that mean a partner signed, or is signing, the property. */
export const SIGNED_ATTRIBUTION_STATUSES = ["PENDING", "VERIFIED", "ACTIVE", "DISPUTED"];
const DEFAULT_MONTHLY_CAP = 300_000;
const EAT_OFFSET_MS = 3 * 3_600_000;

export function isDistributionReferralEnabled(): boolean {
  return String(process.env.SALES_DISTRIBUTION_REFERRALS_ENABLED || "").trim().toLowerCase() === "true";
}

/** Referral earnings per partner per EAT month that are released without review. */
export function distributionReferralMonthlyCap(): number {
  const raw = Number(process.env.SALES_DISTRIBUTION_REFERRAL_MONTHLY_CAP);
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_MONTHLY_CAP;
}

export function referralSourceKey(invoiceId: number): string {
  return commissionSourceKey("DISTRIBUTION_INVOICE", invoiceId);
}

export function heldReferralSourceKey(invoiceId: number): string {
  return `${referralSourceKey(invoiceId)}:HELD`;
}

/** Properties that may be added as NoLSAF picks: approved, nightly, and signed by no partner. */
export const pickPropertyWhere = {
  status: "APPROVED",
  rentalMode: "NIGHTLY",
  salesAttributions: { none: { status: { in: SIGNED_ATTRIBUTION_STATUSES } } },
};

/** Among these properties, the ones whose published reviews average below MIN_PICK_RATING. */
export async function lowRatedAmong(db: any, propertyIds: number[]): Promise<Set<number>> {
  if (!propertyIds.length) return new Set();
  const rows = await db.propertyReview.groupBy({
    by: ["propertyId"],
    where: { propertyId: { in: propertyIds }, isPublished: true, isHidden: false },
    _avg: { rating: true },
    _count: { _all: true },
  }).catch(() => []);
  return new Set(rows
    .filter((row: any) => row._count?._all > 0 && Number(row._avg?.rating) < MIN_PICK_RATING)
    .map((row: any) => Number(row.propertyId)));
}

/** The partner's added picks that still meet the pick rules, oldest first. */
export async function livePickIds(db: any, partnerId: number): Promise<number[]> {
  const items = await db.salesPortfolioItem.findMany({
    where: { partnerId, added: true },
    orderBy: { addedAt: "asc" },
    select: { propertyId: true },
    take: MAX_PICKS * 2,
  });
  const ids: number[] = items.map((i: any) => i.propertyId);
  if (!ids.length) return [];
  const still = await db.property.findMany({ where: { ...pickPropertyWhere, id: { in: ids } }, select: { id: true } });
  const ok = new Set<number>(still.map((p: any) => p.id));
  const low = await lowRatedAmong(db, [...ok]);
  return ids.filter((id) => ok.has(id) && !low.has(id));
}

/** Start and end (UTC instants) of the EAT calendar month containing `at`. */
export function eatMonthRange(at: Date): { start: Date; end: Date } {
  const eat = new Date(at.getTime() + EAT_OFFSET_MS);
  const start = Date.UTC(eat.getUTCFullYear(), eat.getUTCMonth(), 1) - EAT_OFFSET_MS;
  const end = Date.UTC(eat.getUTCFullYear(), eat.getUTCMonth() + 1, 1) - EAT_OFFSET_MS;
  return { start: new Date(start), end: new Date(end) };
}

/** Split an amount at the cap: what is released, and what is held for review. */
export function splitAtCap(amount: number, usedThisMonth: number, cap: number): { released: number; held: number } {
  const room = Math.max(0, roundSalesMoney(cap - usedThisMonth));
  const released = roundSalesMoney(Math.min(Math.max(0, amount), room));
  return { released, held: roundSalesMoney(Math.max(0, amount) - released) };
}

function scaleCalculation(calc: CommissionCalculation, commissionAmount: number): CommissionCalculation {
  const factor = calc.commissionAmount > 0 ? commissionAmount / calc.commissionAmount : 0;
  const scale = (value: number) => roundSalesMoney(value * factor);
  return {
    grossAmount: scale(calc.grossAmount),
    taxAmount: scale(calc.taxAmount),
    processingFeeAmount: scale(calc.processingFeeAmount),
    refundAmount: scale(calc.refundAmount),
    discountAmount: scale(calc.discountAmount),
    eligibleNetRevenue: scale(calc.eligibleNetRevenue),
    commissionRate: calc.commissionRate,
    commissionAmount: roundSalesMoney(commissionAmount),
  };
}

function signedAt(attribution: any, at: Date): boolean {
  if (!attribution) return false;
  if (SIGNED_ATTRIBUTION_STATUSES.includes(String(attribution.status))) return true;
  const starts = attribution.commissionStartsAt ? new Date(attribution.commissionStartsAt).getTime() : NaN;
  const ends = attribution.commissionEndsAt ? new Date(attribution.commissionEndsAt).getTime() : Infinity;
  return Number.isFinite(starts) && starts <= at.getTime() && ends > at.getTime();
}

/**
 * Accrue the collection referral for a paid invoice. Idempotent on
 * DISTRIBUTION_INVOICE:<id> (plus :HELD for the part above the cap). Every
 * definitive refusal is recorded as a REVERSED row with its reason, so the
 * source is settled once and the partner and admins can see why.
 */
export async function accrueDistributionReferral(tx: any, invoiceId: number, now: Date = new Date()): Promise<CommissionAccrualResult> {
  const sourceKey = referralSourceKey(invoiceId);
  const replay = await tx.salesCommission.findUnique({ where: { sourceKey } });
  if (replay) return { created: false, commission: replay };

  const invoice = await tx.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true, status: true, commissionPercent: true, commissionAmount: true, taxPercent: true, paidAt: true, bookingId: true,
      booking: {
        select: {
          propertyId: true, status: true, checkOut: true, createdAt: true, userId: true, guestPhone: true,
          user: { select: { email: true, phone: true } },
          cancellationRequests: { select: { status: true } },
          property: { select: { title: true, currency: true } },
        },
      },
    },
  });
  if (!invoice || invoice.status !== "PAID" || !invoice.paidAt || !invoice.booking) return { created: false, skippedReason: "SOURCE_NOT_PAID" };
  const paidAt = new Date(invoice.paidAt);
  if (now.getTime() - paidAt.getTime() < REFERRAL_SETTLE_MS) return { created: false, skippedReason: "SETTLING" };

  const link = await tx.salesPortfolioBooking.findUnique({ where: { bookingId: invoice.bookingId } });
  if (!link) return { created: false, skippedReason: "NO_COLLECTION_BOOKING" };
  const grossCommission = Number(invoice.commissionAmount || 0);
  if (grossCommission <= 0 || Number(invoice.commissionPercent || 0) <= 0) return { created: false, skippedReason: "COMMISSION_BASIS_MISSING" };

  const partnerId: number = link.partnerId;
  const earning = await tx.salesPartnerContract.findFirst({
    where: { salesPartnerId: partnerId, status: { in: [...CONTRACT_EARNING_STATUSES] }, startsAt: { lte: paidAt }, expiresAt: { gt: paidAt } },
    orderBy: { startsAt: "desc" },
  });
  // A refused row still needs a contract to point at; use the latest one.
  const contract = earning ?? await tx.salesPartnerContract.findFirst({ where: { salesPartnerId: partnerId }, orderBy: { startsAt: "desc" } });
  if (!contract) return { created: false, skippedReason: "NO_CONTRACT" };

  const calculation = calculateSalesCommission({
    grossAmount: grossCommission,
    taxAmount: exclusiveTaxAmount(grossCommission, Number(invoice.taxPercent || 0)),
    processingFeeAmount: 0,
    commissionRate: Number(contract.distributionReferralRate ?? 0),
  });

  const booking = invoice.booking;
  const propertyId: number = booking.propertyId;
  const bookedAt = booking.createdAt ? new Date(booking.createdAt) : paidAt;
  const [partner, attribution, supply, channel, driverReferral, identity] = await Promise.all([
    tx.salesPartnerProfile.findUnique({
      where: { id: partnerId },
      select: { status: true, suspendedAt: true, terminatedAt: true, payoutHoldAt: true, distributionPausedAt: true, userId: true },
    }),
    tx.propertySalesAttribution.findUnique({ where: { propertyId_productType: { propertyId, productType: "MARKETPLACE" } } }),
    tx.salesCommission.findUnique({ where: { sourceKey: commissionSourceKey("INVOICE", invoiceId) } }),
    tx.bookingChannelAttribution.findUnique({ where: { bookingId: invoice.bookingId } }),
    tx.referralEarning.findFirst({ where: { OR: [{ bookingId: invoice.bookingId }, { invoiceId: invoice.id }] }, select: { id: true } }),
    loadPartnerIdentity(tx, partnerId),
  ]);
  const supplyStands = supply && !["REVERSED", "CANCELLED"].includes(String(supply.status));
  const signed = supplyStands || signedAt(attribution, bookedAt) || signedAt(attribution, paidAt);
  const signedByThisPartner = signed && (attribution?.salesPartnerId === partnerId || supply?.salesPartnerId === partnerId);

  const blockedReason =
    (!earning ? "The partner had no active contract when the guest paid." : null) ??
    (!partner || partner.status !== "ACTIVE" || partner.suspendedAt || partner.terminatedAt ? "The partner was not active when the guest paid." : null) ??
    (partner?.payoutHoldAt ? "Earnings are on hold for this partner." : null) ??
    (partner?.distributionPausedAt ?"NoLSAF paused this partner's collection." : null) ??
    (signedByThisPartner ? "You signed this property, so it earns your normal commission instead." : null) ??
    (signed ? "A partner signed this property, so it earns their commission, not a referral." : null) ??
    (channel ? "This booking came through an Agency Desk link." : null) ??
    (driverReferral ? "This booking already earns a driver referral." : null) ??
    (identity ? await partnerOwnsPropertyReason(tx, identity, propertyId) : null) ??
    (identity ? partnerBookedStayReason(identity, booking) : null) ??
    (bookingWasCancelled(booking) ? "The booking was cancelled or refunded." : null) ??
    (calculation.commissionAmount <= 0 ? "No eligible NoLSAF revenue on this booking." : null);

  const base = {
    salesPartnerId: partnerId,
    propertyId,
    attributionId: null,
    contractId: contract.id,
    type: DISTRIBUTION_REFERRAL_TYPE,
    sourceInvoiceId: invoice.id,
    sourceBookingId: invoice.bookingId,
    currency: booking.property?.currency || "TZS",
    earnedAt: paidAt,
    eligibleAt: marketplaceEligibleAt(paidAt, booking.checkOut),
  };
  const description = `Collection referral, paid invoice #${invoice.id}`;

  if (blockedReason) {
    const result = await createIdempotently(tx, {
      ...base, ...calculation, sourceKey, description,
      status: "REVERSED", reversedAt: now, reversalReason: blockedReason,
    });
    if (result.created) await recordAccrualAudit(tx, result.commission, { sourceKey, type: DISTRIBUTION_REFERRAL_TYPE, salesPartnerId: partnerId, propertyId, calculation, blockedReason });
    return { ...result, partnerUserId: partner?.userId, propertyTitle: booking.property?.title };
  }

  // Monthly soft cap, per EAT month of payment. Held rows do not use up the cap.
  const cap = distributionReferralMonthlyCap();
  const { start, end } = eatMonthRange(paidAt);
  const used = await tx.salesCommission.aggregate({
    where: {
      salesPartnerId: partnerId, type: DISTRIBUTION_REFERRAL_TYPE, heldForReviewAt: null,
      status: { notIn: ["REVERSED", "CANCELLED"] }, earnedAt: { gte: start, lt: end },
    },
    _sum: { commissionAmount: true },
  });
  const usedAmount = Number(used?._sum?.commissionAmount || 0);
  const { released, held } = splitAtCap(calculation.commissionAmount, usedAmount, cap);
  const heldReason = `Above the monthly referral cap of ${cap.toLocaleString("en-US")}. Waiting for NoLSAF review.`;

  let main: { created: boolean; commission: any };
  if (released > 0) {
    main = await createIdempotently(tx, { ...base, ...scaleCalculation(calculation, released), sourceKey, description, status: "VALIDATING" });
  } else {
    // Fully over the cap: the main row itself is the held one.
    main = await createIdempotently(tx, { ...base, ...calculation, sourceKey, description, status: "VALIDATING", heldForReviewAt: now, heldReason });
  }
  if (main.created) {
    await recordAccrualAudit(tx, main.commission, {
      sourceKey, type: DISTRIBUTION_REFERRAL_TYPE, salesPartnerId: partnerId, propertyId, calculation,
      cap: { monthlyCap: cap, usedBefore: usedAmount, released, held },
    });
  }
  if (released > 0 && held > 0) {
    const overflowKey = heldReferralSourceKey(invoice.id);
    const overflow = await createIdempotently(tx, {
      ...base, ...scaleCalculation(calculation, held), sourceKey: overflowKey,
      description: `${description} (above monthly cap)`, status: "VALIDATING", heldForReviewAt: now, heldReason,
    });
    if (overflow.created) await recordAccrualAudit(tx, overflow.commission, { sourceKey: overflowKey, type: DISTRIBUTION_REFERRAL_TYPE, salesPartnerId: partnerId, propertyId, held });
  }
  return { ...main, partnerUserId: partner?.userId, propertyTitle: booking.property?.title };
}
