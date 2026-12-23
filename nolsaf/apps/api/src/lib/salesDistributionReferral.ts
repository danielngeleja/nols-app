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
 *   One exception, set by NoLSAF per event: a partner who shared an event page
 *   may earn a small share on a stay another partner signed. It comes out of
 *   NoLSAF's part; the signing partner's commission does not change.
 * - An Agency Desk link or a driver referral on the booking wins; no referral.
 * - Never on the partner's own property or a stay they booked themself.
 * - Partner must be active with an earning contract when the guest paid, with
 *   no payout hold and the collection not paused by NoLSAF.
 * - Monthly soft cap: the part of a month's referral earnings above the cap is
 *   recorded but held for an admin decision.
 * - Switched on and off by an admin (SystemSetting.salesReferralsEnabled);
 *   SALES_DISTRIBUTION_REFERRALS_ENABLED=false on the API forces it off.
 *
 * The same rules, rate (distributionReferralRate), switch and monthly cap
 * cover the two other collection referrals: tours (salesDistributionTours.ts)
 * and long-stay picks (salesDistributionLongStay.ts). All three are written by
 * writeReferral below, so they can never drift apart.
 */
import { CONTRACT_EARNING_STATUSES, commissionSourceKey } from "./salesPartner.js";
import { eventSharerRate } from "./salesEventCredit.js";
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
/** A tour (operator package NoLSAF signed) booked from a partner's collection. */
export const DISTRIBUTION_TOUR_TYPE = "DISTRIBUTION_TOUR" as const;
/** A long-stay pick let from a partner's collection. */
export const DISTRIBUTION_LONG_STAY_TYPE = "DISTRIBUTION_LONG_STAY" as const;
/** Every collection referral: one switch, one rate, one monthly cap, one review queue. */
export const REFERRAL_TYPES = [DISTRIBUTION_REFERRAL_TYPE, DISTRIBUTION_TOUR_TYPE, DISTRIBUTION_LONG_STAY_TYPE] as const;
/** Held earnings an admin may release or reject, by source key. */
export const HELD_REFERRAL_KEY = /^DISTRIBUTION_(INVOICE|TOUR|TENANCY):\d+(:HELD)?$/;
/** NoLSAF picks a partner may add to one collection (their own signed properties do not count). */
export const MAX_PICKS = 30;
/** A pick with published reviews must average at least this. */
export const MIN_PICK_RATING = 3.5;
/** Wait after payment so the supply-side accrual is already on the ledger. */
export const REFERRAL_SETTLE_MS = 15 * 60 * 1000;
/** Attribution states that mean a partner signed, or is signing, the property. */
export const SIGNED_ATTRIBUTION_STATUSES = ["PENDING", "VERIFIED", "ACTIVE", "DISPUTED"];
const DEFAULT_MONTHLY_CAP = 300_000;
/** Approved 2026-12-17. Set on each new contract unless an admin chooses another rate. */
export const DISTRIBUTION_REFERRAL_DEFAULT_RATE = 15;
export const DISTRIBUTION_REFERRAL_RATE_MAX = 30;
const EAT_OFFSET_MS = 3 * 3_600_000;

/** Server-side hard off switch: SALES_DISTRIBUTION_REFERRALS_ENABLED=false wins over the admin setting. */
export function referralsForcedOff(): boolean {
  return String(process.env.SALES_DISTRIBUTION_REFERRALS_ENABLED || "").trim().toLowerCase() === "false";
}

/** The three service lines a collection referral can come from. */
export type ReferralLine = "STAYS" | "LONG_STAY" | "TOURS";
export const REFERRAL_LINE_OF_TYPE: Record<(typeof REFERRAL_TYPES)[number], ReferralLine> = {
  [DISTRIBUTION_REFERRAL_TYPE]: "STAYS",
  [DISTRIBUTION_LONG_STAY_TYPE]: "LONG_STAY",
  [DISTRIBUTION_TOUR_TYPE]: "TOURS",
};
export const REFERRAL_LINE_COLUMNS: Record<ReferralLine, string> = {
  STAYS: "salesReferralStaysOn",
  LONG_STAY: "salesReferralLongStayOn",
  TOURS: "salesReferralToursOn",
};

export type ReferralSettings = {
  /** Earning actually runs: switched on by an admin and not forced off by the server. */
  enabled: boolean;
  switchedOn: boolean;
  forcedOff: boolean;
  /**
   * Per-line switches under the main one. A line earns only when `enabled` and
   * its own switch are both on. All on before the migration that adds them.
   */
  lines: Record<ReferralLine, boolean>;
  /** Referral earnings per partner per EAT month released without review. */
  monthlyCap: number;
  changedAt: Date | null;
  reason: string | null;
};

/** Whether this line earns right now: the main switch and the line's own switch. */
export function lineEarns(settings: ReferralSettings, line: ReferralLine): boolean {
  return settings.enabled && settings.lines[line] !== false;
}

/** The per-line switches. Read on their own so a missing column never turns every line off. */
async function referralLineSwitches(db: any): Promise<Record<ReferralLine, boolean>> {
  try {
    const row = await db.systemSetting.findUnique({
      where: { id: 1 },
      select: { salesReferralStaysOn: true, salesReferralLongStayOn: true, salesReferralToursOn: true },
    });
    return {
      STAYS: row?.salesReferralStaysOn !== false,
      LONG_STAY: row?.salesReferralLongStayOn !== false,
      TOURS: row?.salesReferralToursOn !== false,
    };
  } catch {
    return { STAYS: true, LONG_STAY: true, TOURS: true };
  }
}

/** The admin settings (SystemSetting id 1). Before the migration runs, earning is off. */
export async function referralSettings(db: any): Promise<ReferralSettings> {
  let row: any = null;
  try {
    row = await db.systemSetting.findUnique({
      where: { id: 1 },
      select: { salesReferralsEnabled: true, salesReferralMonthlyCap: true, salesReferralsChangedAt: true, salesReferralsReason: true },
    });
  } catch {
    row = null;
  }
  const forcedOff = referralsForcedOff();
  const switchedOn = row?.salesReferralsEnabled === true;
  const cap = Number(row?.salesReferralMonthlyCap);
  return {
    enabled: switchedOn && !forcedOff,
    switchedOn,
    forcedOff,
    lines: await referralLineSwitches(db),
    monthlyCap: Number.isFinite(cap) && cap >= 0 ? cap : DEFAULT_MONTHLY_CAP,
    changedAt: row?.salesReferralsChangedAt ?? null,
    reason: row?.salesReferralsReason ?? null,
  };
}

/** Properties an admin blocked from being picks. Empty before the migration runs. */
export async function blockedPickIds(db: any, among?: number[]): Promise<Set<number>> {
  if (among && !among.length) return new Set();
  let rows: any[] = [];
  try {
    rows = await db.salesPickBlock.findMany({
      where: among ? { propertyId: { in: among } } : {},
      select: { propertyId: true },
      take: among ? undefined : 5_000,
    });
  } catch {
    rows = [];
  }
  return new Set(rows.map((r: any) => Number(r.propertyId)));
}

export function referralSourceKey(invoiceId: number): string {
  return commissionSourceKey("DISTRIBUTION_INVOICE", invoiceId);
}

export function heldReferralSourceKey(invoiceId: number): string {
  return `${referralSourceKey(invoiceId)}:HELD`;
}

/**
 * Properties that may be added as NoLSAF picks: approved, signed by no partner.
 * Nightly picks need the STAYS line, long-stay picks the LONG_STAY line
 * (checked where they are added and shown, lib/salesLines.ts).
 */
export const pickPropertyWhere = {
  status: "APPROVED",
  rentalMode: { in: ["NIGHTLY", "LONG_STAY"] },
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
  const [low, blocked] = await Promise.all([lowRatedAmong(db, [...ok]), blockedPickIds(db, [...ok])]);
  return ids.filter((id) => ok.has(id) && !low.has(id) && !blocked.has(id));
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

export function scaleCalculation(calc: CommissionCalculation, commissionAmount: number): CommissionCalculation {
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

export function signedAt(attribution: any, at: Date): boolean {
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
export type ReferralAccrualResult = CommissionAccrualResult & { heldAmount?: number; currency?: string };

export async function accrueDistributionReferral(tx: any, invoiceId: number, now: Date = new Date()): Promise<ReferralAccrualResult> {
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
  const sharerRate = signed && !signedByThisPartner ? await eventSharerRate(tx, invoice.bookingId, partnerId) : 0;
  const calculation = calculateSalesCommission({
    grossAmount: grossCommission,
    taxAmount: exclusiveTaxAmount(grossCommission, Number(invoice.taxPercent || 0)),
    processingFeeAmount: 0,
    commissionRate: sharerRate || Number(contract.distributionReferralRate ?? 0),
  });

  const blockedReason =
    (!earning ? "The partner had no active contract when the guest paid." : null) ??
    (!partner || partner.status !== "ACTIVE" || partner.suspendedAt || partner.terminatedAt ? "The partner was not active when the guest paid." : null) ??
    (partner?.payoutHoldAt ? "Earnings are on hold for this partner." : null) ??
    (partner?.distributionPausedAt ?"NoLSAF paused this partner's collection." : null) ??
    (signedByThisPartner ? "You signed this property, so it earns your normal commission instead." : null) ??
    (signed && !sharerRate ? "A partner signed this property, so it earns their commission, not a referral." : null) ??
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
  const description = `${sharerRate ? "Event stay shared" : "Collection referral"}, paid invoice #${invoice.id}`;

  if (blockedReason) {
    const result = await writeRefusedReferral(tx, { base, calculation, sourceKey, description, partnerId, reason: blockedReason, now, audit: { propertyId } });
    return { ...result, partnerUserId: partner?.userId, propertyTitle: booking.property?.title };
  }

  const written = await writeReferral(tx, { base, calculation, sourceKey, heldKey: heldReferralSourceKey(invoice.id), description, partnerId, capAt: paidAt, now, audit: { propertyId } });
  return { ...written, partnerUserId: partner?.userId, propertyTitle: booking.property?.title };
}

/**
 * Write one referral earning under the shared monthly soft cap (per EAT month
 * of `capAt`, across every referral type; held rows do not use up the cap).
 * The part above the cap is recorded but held for an admin decision under
 * `heldKey`. Idempotent on both keys.
 */
export async function writeReferral(tx: any, input: {
  base: Record<string, unknown>;
  calculation: CommissionCalculation;
  sourceKey: string;
  heldKey: string;
  description: string;
  partnerId: number;
  capAt: Date;
  now: Date;
  audit: Record<string, unknown>;
}): Promise<ReferralAccrualResult> {
  const { base, calculation, sourceKey, heldKey, description, partnerId, now } = input;
  const type = String(base.type);
  const cap = (await referralSettings(tx)).monthlyCap;
  const { start, end } = eatMonthRange(input.capAt);
  const used = await tx.salesCommission.aggregate({
    where: {
      salesPartnerId: partnerId, type: { in: [...REFERRAL_TYPES] }, heldForReviewAt: null,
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
      sourceKey, type, salesPartnerId: partnerId, ...input.audit, calculation,
      cap: { monthlyCap: cap, usedBefore: usedAmount, released, held },
    });
  }
  if (released > 0 && held > 0) {
    const overflow = await createIdempotently(tx, {
      ...base, ...scaleCalculation(calculation, held), sourceKey: heldKey,
      description: `${description} (above monthly cap)`, status: "VALIDATING", heldForReviewAt: now, heldReason,
    });
    if (overflow.created) await recordAccrualAudit(tx, overflow.commission, { sourceKey: heldKey, type, salesPartnerId: partnerId, ...input.audit, held });
  }
  return { ...main, heldAmount: main.created ? held : 0, currency: String(base.currency || "TZS") };
}

/** Record a definitive refusal once, as a REVERSED row with its reason, so the source is settled and visible. */
export async function writeRefusedReferral(tx: any, input: {
  base: Record<string, unknown>;
  calculation: CommissionCalculation;
  sourceKey: string;
  description: string;
  partnerId: number;
  reason: string;
  now: Date;
  audit: Record<string, unknown>;
}): Promise<ReferralAccrualResult> {
  const result = await createIdempotently(tx, {
    ...input.base, ...input.calculation, sourceKey: input.sourceKey, description: input.description,
    status: "REVERSED", reversedAt: input.now, reversalReason: input.reason,
  });
  if (result.created) {
    await recordAccrualAudit(tx, result.commission, {
      sourceKey: input.sourceKey, type: String(input.base.type), salesPartnerId: input.partnerId, ...input.audit,
      calculation: input.calculation, blockedReason: input.reason,
    });
  }
  return result;
}
