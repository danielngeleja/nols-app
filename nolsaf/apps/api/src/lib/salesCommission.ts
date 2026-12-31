import {
  CONTRACT_EARNING_STATUSES,
  VALIDATION_WINDOW_DAYS,
  commissionSourceKey,
} from "./salesPartner.js";
import { loadPartnerIdentity, partnerBookedStayReason, partnerOwnsPropertyReason } from "./salesSelfDealing.js";
import { LONG_STAY_FIGURE_FIELDS, longStayRevenueFigures } from "./longStay/revenueFigures.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A marketplace commission is only earned once the stay has happened: the guest
 * has checked out and a short complaint window has passed. Paying earlier lets a
 * partner withdraw on a future booking and then cancel it for a refund.
 */
export const POST_STAY_BUFFER_DAYS = 3;
/** Booking states that mean the stay did not happen. */
export const CANCELLED_BOOKING_STATUSES = ["CANCELED", "CANCELLED", "REFUNDED"];
/** Cancellation requests that ended in a cancellation or refund. */
export const SETTLED_CANCELLATION_STATUSES = ["APPROVED", "REFUND_PENDING", "REFUNDED"];
/** Cancellation requests still being decided: the commission waits. */
export const OPEN_CANCELLATION_STATUSES = ["SUBMITTED", "REVIEWING", "NEED_INFO"];

type BookingFacts = {
  status?: string | null;
  checkOut?: Date | string | null;
  cancellationRequests?: Array<{ status: string }> | null;
};

/** The stay was cancelled or refunded, so no commission is owed on it. */
export function bookingWasCancelled(booking: BookingFacts | null | undefined): boolean {
  if (!booking) return false;
  if (CANCELLED_BOOKING_STATUSES.includes(String(booking.status || "").toUpperCase())) return true;
  return (booking.cancellationRequests ?? []).some((r) => SETTLED_CANCELLATION_STATUSES.includes(String(r.status).toUpperCase()));
}

/** A cancellation request is still open on this booking. */
export function bookingHasOpenCancellation(booking: BookingFacts | null | undefined): boolean {
  return (booking?.cancellationRequests ?? []).some((r) => OPEN_CANCELLATION_STATUSES.includes(String(r.status).toUpperCase()));
}

/** The earliest moment a marketplace commission may become eligible: the later of the payment window and the end of the stay plus the complaint window. */
export function marketplaceEligibleAt(paidAt: Date, checkOut: Date | string | null | undefined): Date {
  const byPayment = paidAt.getTime() + VALIDATION_WINDOW_DAYS.MARKETPLACE_BOOKING * DAY_MS;
  const out = checkOut ? new Date(checkOut).getTime() : NaN;
  const byStay = Number.isFinite(out) ? out + POST_STAY_BUFFER_DAYS * DAY_MS : 0;
  return new Date(Math.max(byPayment, byStay));
}

export type CommissionCalculation = {
  grossAmount: number;
  taxAmount: number;
  processingFeeAmount: number;
  refundAmount: number;
  discountAmount: number;
  eligibleNetRevenue: number;
  commissionRate: number;
  commissionAmount: number;
};

export type CommissionAccrualResult = {
  created: boolean;
  skippedReason?: string;
  commission?: any;
  partnerUserId?: number;
  propertyTitle?: string;
};

export function roundSalesMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function inclusiveTaxComponent(grossAmount: number, taxPercent: number): number {
  const gross = Math.max(0, Number(grossAmount) || 0);
  const rate = Math.max(0, Number(taxPercent) || 0);
  if (!gross || !rate) return 0;
  return roundSalesMoney(gross - gross / (1 + rate / 100));
}

export function exclusiveTaxAmount(grossAmount: number, taxPercent: number): number {
  const gross = Math.max(0, Number(grossAmount) || 0);
  const rate = Math.max(0, Number(taxPercent) || 0);
  return roundSalesMoney(gross * (rate / 100));
}

export function calculateSalesCommission(input: {
  grossAmount: number;
  taxAmount?: number;
  processingFeeAmount?: number;
  refundAmount?: number;
  discountAmount?: number;
  commissionRate: number;
}): CommissionCalculation {
  const grossAmount = roundSalesMoney(Math.max(0, input.grossAmount));
  const taxAmount = roundSalesMoney(Math.max(0, input.taxAmount || 0));
  const processingFeeAmount = roundSalesMoney(Math.max(0, input.processingFeeAmount || 0));
  const refundAmount = roundSalesMoney(Math.max(0, input.refundAmount || 0));
  const discountAmount = roundSalesMoney(Math.max(0, input.discountAmount || 0));
  const commissionRate = roundSalesMoney(Math.max(0, Math.min(100, input.commissionRate)));
  const eligibleNetRevenue = roundSalesMoney(Math.max(
    0,
    grossAmount - taxAmount - processingFeeAmount - refundAmount - discountAmount,
  ));
  return {
    grossAmount,
    taxAmount,
    processingFeeAmount,
    refundAmount,
    discountAmount,
    eligibleNetRevenue,
    commissionRate,
    commissionAmount: roundSalesMoney(eligibleNetRevenue * (commissionRate / 100)),
  };
}

function validationEndsAt(earnedAt: Date, type: "NRMS_USAGE" | "MARKETPLACE_BOOKING") {
  return new Date(earnedAt.getTime() + VALIDATION_WINDOW_DAYS[type] * DAY_MS);
}

export function attributionOpen(attribution: any, earnedAt: Date): boolean {
  if (!attribution || attribution.status !== "ACTIVE") return false;
  if (!attribution.commissionStartsAt || attribution.commissionStartsAt > earnedAt) return false;
  if (attribution.commissionEndsAt && attribution.commissionEndsAt <= earnedAt) return false;
  const contract = attribution.contract;
  if (!contract || !CONTRACT_EARNING_STATUSES.includes(contract.status)) return false;
  if (contract.startsAt > earnedAt || contract.expiresAt <= earnedAt) return false;
  return contract.salesPartnerId === attribution.salesPartnerId;
}

async function existingCommission(tx: any, sourceKey: string) {
  return tx.salesCommission.findUnique({ where: { sourceKey } });
}

export async function createIdempotently(tx: any, data: any): Promise<{ created: boolean; commission: any }> {
  try {
    return { created: true, commission: await tx.salesCommission.create({ data }) };
  } catch (error: any) {
    if (error?.code !== "P2002" && !String(error?.message || "").includes("Unique constraint")) throw error;
    const existing = await existingCommission(tx, data.sourceKey);
    if (!existing) throw error;
    return { created: false, commission: existing };
  }
}

export async function recordAccrualAudit(tx: any, commission: any, afterJson: any) {
  await tx.auditLog.create({
    data: {
      actorId: null,
      actorRole: "SYSTEM",
      action: "SALES_COMMISSION_ACCRUE",
      entity: "SALES_COMMISSION",
      entityId: commission.id,
      beforeJson: null,
      afterJson,
    },
  });
}

export async function accrueNrmsSalesCommission(tx: any, statementId: number): Promise<CommissionAccrualResult> {
  const sourceKey = commissionSourceKey("NRMS_STATEMENT", statementId);
  const replay = await existingCommission(tx, sourceKey);
  if (replay) return { created: false, commission: replay };
  const statement = await tx.nrmsBillingStatement.findUnique({
    where: { id: statementId },
    select: {
      id: true,
      status: true,
      amount: true,
      currency: true,
      paidAt: true,
      account: { select: { propertyId: true, property: { select: { title: true } } } },
      items: { select: { usageEvent: { select: { classification: true, amount: true } } } },
    },
  });
  if (!statement || statement.status !== "PAID" || !statement.paidAt) {
    return { created: false, skippedReason: "SOURCE_NOT_PAID" };
  }
  const eligibleUsage = statement.items.some(
    (item: any) => item.usageEvent.classification !== "TRIAL_FREE" && Number(item.usageEvent.amount) > 0,
  );
  if (!eligibleUsage) return { created: false, skippedReason: "NO_ELIGIBLE_USAGE" };
  const attribution = await tx.propertySalesAttribution.findUnique({
    where: { propertyId_productType: { propertyId: statement.account.propertyId, productType: "NRMS" } },
    include: { contract: true, salesPartner: { select: { userId: true } } },
  });
  if (!attributionOpen(attribution, statement.paidAt)) {
    return { created: false, skippedReason: "NO_ACTIVE_ATTRIBUTION" };
  }
  const settings = await tx.systemSetting.findUnique({ where: { id: 1 }, select: { taxPercent: true } });
  const grossAmount = Number(statement.amount);
  const calculation = calculateSalesCommission({
    grossAmount,
    taxAmount: inclusiveTaxComponent(grossAmount, Number(settings?.taxPercent || 0)),
    // Actual provider fees are not persisted on this source yet. Keep zero
    // visible in VALIDATING rather than inventing a deduction.
    processingFeeAmount: 0,
    commissionRate: Number(attribution.contract.nrmsCommissionRate),
  });
  if (calculation.commissionAmount <= 0) return { created: false, skippedReason: "NO_ELIGIBLE_REVENUE" };
  // A partner never earns on the subscription of a property they own. The row
  // is still recorded (reversed) so the source is settled and admins can see why.
  const identity = await loadPartnerIdentity(tx, attribution.salesPartnerId);
  const blockedReason = identity ? await partnerOwnsPropertyReason(tx, identity, statement.account.propertyId) : null;
  const blockedAt = new Date();
  const result = await createIdempotently(tx, {
    salesPartnerId: attribution.salesPartnerId,
    propertyId: statement.account.propertyId,
    attributionId: attribution.id,
    contractId: attribution.contractId,
    type: "NRMS_USAGE",
    status: blockedReason ? "REVERSED" : "VALIDATING",
    ...(blockedReason ? { reversedAt: blockedAt, reversalReason: blockedReason } : {}),
    sourceKey,
    sourceStatementId: statement.id,
    ...calculation,
    currency: statement.currency,
    description: `NRMS usage revenue from paid statement #${statement.id}`,
    earnedAt: statement.paidAt,
    eligibleAt: validationEndsAt(statement.paidAt, "NRMS_USAGE"),
  });
  if (result.created) {
    await recordAccrualAudit(tx, result.commission, {
      sourceKey,
      type: "NRMS_USAGE",
      salesPartnerId: attribution.salesPartnerId,
      propertyId: statement.account.propertyId,
      calculation,
      ...(blockedReason ? { blockedReason } : {}),
    });
  }
  return { ...result, partnerUserId: attribution.salesPartner.userId, propertyTitle: statement.account.property.title };
}

export async function accrueMarketplaceSalesCommission(tx: any, invoiceId: number): Promise<CommissionAccrualResult> {
  const sourceKey = commissionSourceKey("INVOICE", invoiceId);
  const replay = await existingCommission(tx, sourceKey);
  if (replay) return { created: false, commission: replay };
  const invoice = await tx.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      status: true,
      commissionPercent: true,
      commissionAmount: true,
      taxPercent: true,
      paidAt: true,
      bookingId: true,
      booking: {
        select: {
          propertyId: true,
          status: true,
          checkOut: true,
          userId: true,
          guestPhone: true,
          user: { select: { email: true, phone: true } },
          cancellationRequests: { select: { status: true } },
          property: { select: { title: true, currency: true } },
        },
      },
    },
  });
  if (!invoice || invoice.status !== "PAID" || !invoice.paidAt) {
    return { created: false, skippedReason: "SOURCE_NOT_PAID" };
  }
  const grossCommission = Number(invoice.commissionAmount || 0);
  if (grossCommission <= 0 || Number(invoice.commissionPercent || 0) <= 0) {
    return { created: false, skippedReason: "COMMISSION_BASIS_MISSING" };
  }
  const attribution = await tx.propertySalesAttribution.findUnique({
    where: { propertyId_productType: { propertyId: invoice.booking.propertyId, productType: "MARKETPLACE" } },
    include: { contract: true, salesPartner: { select: { userId: true } } },
  });
  if (!attributionOpen(attribution, invoice.paidAt)) {
    return { created: false, skippedReason: "NO_ACTIVE_ATTRIBUTION" };
  }
  const calculation = calculateSalesCommission({
    // Gross is NoLSAF commission, deliberately not booking value.
    grossAmount: grossCommission,
    taxAmount: exclusiveTaxAmount(grossCommission, Number(invoice.taxPercent || 0)),
    processingFeeAmount: 0,
    commissionRate: Number(attribution.contract.marketplaceRevenueRate),
  });
  if (calculation.commissionAmount <= 0) return { created: false, skippedReason: "NO_ELIGIBLE_REVENUE" };
  // No commission on the partner's own property, on stays they book themselves,
  // or on a booking already cancelled. The row is recorded reversed so the
  // source is settled once and admins can see the reason.
  const identity = await loadPartnerIdentity(tx, attribution.salesPartnerId);
  const blockedReason =
    (identity ? await partnerOwnsPropertyReason(tx, identity, invoice.booking.propertyId) : null) ??
    (identity ? partnerBookedStayReason(identity, invoice.booking) : null) ??
    (bookingWasCancelled(invoice.booking) ? "The booking was cancelled or refunded." : null);
  const blockedAt = new Date();
  const result = await createIdempotently(tx, {
    salesPartnerId: attribution.salesPartnerId,
    propertyId: invoice.booking.propertyId,
    attributionId: attribution.id,
    contractId: attribution.contractId,
    type: "MARKETPLACE_BOOKING",
    status: blockedReason ? "REVERSED" : "VALIDATING",
    ...(blockedReason ? { reversedAt: blockedAt, reversalReason: blockedReason } : {}),
    sourceKey,
    sourceInvoiceId: invoice.id,
    sourceBookingId: invoice.bookingId,
    ...calculation,
    currency: invoice.booking.property.currency || "TZS",
    description: `Marketplace revenue share from paid invoice #${invoice.id}`,
    earnedAt: invoice.paidAt,
    eligibleAt: marketplaceEligibleAt(invoice.paidAt, invoice.booking.checkOut),
  });
  if (result.created) {
    await recordAccrualAudit(tx, result.commission, {
      sourceKey,
      type: "MARKETPLACE_BOOKING",
      salesPartnerId: attribution.salesPartnerId,
      propertyId: invoice.booking.propertyId,
      calculation,
      ...(blockedReason ? { blockedReason } : {}),
    });
  }
  return { ...result, partnerUserId: attribution.salesPartner.userId, propertyTitle: invoice.booking.property.title };
}

/** Days after move-in before a long-stay share can be withdrawn (docs/LONG_STAY_RENTALS.md section 14). */
export const LONG_STAY_SHARE_HOLD_DAYS = 14;

export function longStayShareSourceKey(tenancyId: number): string {
  return commissionSourceKey("TENANCY", tenancyId);
}

export const TENANCY_SHARE_SELECT = { ...LONG_STAY_FIGURE_FIELDS, propertyId: true, tenantId: true } as const;

/**
 * The bringing partner's share of NoLSAF's long-stay fees on one tenancy
 * (docs/LONG_STAY_RENTALS.md section 14). Earned at confirmed move-in, from
 * the same figures the revenue ledger recognizes, at the contract's
 * marketplace rate, on the fees net of tax. Withdrawable after
 * LONG_STAY_SHARE_HOLD_DAYS. Idempotent on TENANCY:<id>.
 */
export async function accrueLongStaySalesCommission(tx: any, tenancyId: number): Promise<CommissionAccrualResult> {
  const sourceKey = longStayShareSourceKey(tenancyId);
  const replay = await existingCommission(tx, sourceKey);
  if (replay) return { created: false, commission: replay };
  const tenancy = await tx.tenancy.findUnique({ where: { id: tenancyId }, select: TENANCY_SHARE_SELECT });
  if (!tenancy) return { created: false, skippedReason: "SOURCE_NOT_FOUND" };
  const figures = longStayRevenueFigures(tenancy);
  // Only a confirmed move-in earns: a cancellation or a refunded first month never does.
  if (!figures || figures.kind !== "MOVE_IN") return { created: false, skippedReason: "NOT_MOVED_IN" };
  if (!(figures.commission > 0)) return { created: false, skippedReason: "NO_ELIGIBLE_REVENUE" };

  const attribution = await tx.propertySalesAttribution.findUnique({
    where: { propertyId_productType: { propertyId: tenancy.propertyId, productType: "MARKETPLACE" } },
    include: { contract: true, salesPartner: { select: { userId: true } } },
  });
  if (!attributionOpen(attribution, figures.at)) return { created: false, skippedReason: "NO_ACTIVE_ATTRIBUTION" };

  // Long-stay fees carry no separate VAT line, so treat them as tax-inclusive:
  // the partner's share is of NoLSAF's net, never of the tax.
  const settings = await tx.systemSetting.findUnique({ where: { id: 1 }, select: { taxPercent: true } });
  const calculation = calculateSalesCommission({
    grossAmount: figures.commission,
    taxAmount: inclusiveTaxComponent(figures.commission, Number(settings?.taxPercent || 0)),
    processingFeeAmount: 0,
    commissionRate: Number(attribution.contract.marketplaceRevenueRate),
  });
  if (calculation.commissionAmount <= 0) return { created: false, skippedReason: "NO_ELIGIBLE_REVENUE" };

  // Never on the partner's own home, and never when the partner is the tenant
  // (matched by account, email or phone, like a stay they booked themselves).
  const identity = await loadPartnerIdentity(tx, attribution.salesPartnerId);
  const tenant = await tx.user.findUnique({ where: { id: tenancy.tenantId }, select: { email: true, phone: true } });
  const blockedReason =
    (identity ? await partnerOwnsPropertyReason(tx, identity, tenancy.propertyId) : null) ??
    (identity && partnerBookedStayReason(identity, { userId: tenancy.tenantId, user: tenant })
      ? "The partner is the tenant on this lease."
      : null);
  const blockedAt = new Date();
  const result = await createIdempotently(tx, {
    salesPartnerId: attribution.salesPartnerId,
    propertyId: tenancy.propertyId,
    attributionId: attribution.id,
    contractId: attribution.contractId,
    type: "LONG_STAY_TENANCY",
    status: blockedReason ? "REVERSED" : "VALIDATING",
    ...(blockedReason ? { reversedAt: blockedAt, reversalReason: blockedReason } : {}),
    sourceKey,
    ...calculation,
    currency: figures.currency || "TZS",
    description: `Long-stay revenue share from tenancy ${tenancy.publicRef}`,
    earnedAt: figures.at,
    eligibleAt: new Date(figures.at.getTime() + LONG_STAY_SHARE_HOLD_DAYS * DAY_MS),
  });
  if (result.created) {
    await recordAccrualAudit(tx, result.commission, {
      sourceKey,
      type: "LONG_STAY_TENANCY",
      salesPartnerId: attribution.salesPartnerId,
      propertyId: tenancy.propertyId,
      calculation,
      ...(blockedReason ? { blockedReason } : {}),
    });
  }
  return { ...result, partnerUserId: attribution.salesPartner.userId };
}

export type AutoReverseOutcome = "REVERSED" | "OFFSET" | "LOCKED" | "UNCHANGED";

/**
 * Reverse a commission because its source no longer stands (for example the
 * booking was cancelled and refunded). Mirrors the admin reversal:
 * - not yet paid and not inside a payout request: marked REVERSED;
 * - already paid: marked REVERSED and a negative offset is added, so the amount
 *   comes out of the partner's next payout (same source key as the admin path,
 *   so the two can never both create an offset);
 * - inside a payout request that is still being processed: left alone and
 *   reported LOCKED, for finance to resolve when reviewing that payout.
 */
export async function autoReverseSalesCommission(tx: any, commissionId: number, reason: string, now = new Date()): Promise<AutoReverseOutcome> {
  const current = await tx.salesCommission.findUnique({
    where: { id: commissionId },
    include: { payoutItem: { include: { payout: { select: { status: true } } } } },
  });
  if (!current || current.status === "REVERSED" || current.status === "CANCELLED") return "UNCHANGED";
  const payoutStatus = current.payoutItem?.payout?.status ?? null;
  if (payoutStatus && payoutStatus !== "PAID") return "LOCKED";

  const changed = await tx.salesCommission.updateMany({
    where: { id: current.id, status: current.status, ...(current.status === "PAID" ? {} : { payoutItem: null }) },
    data: { status: "REVERSED", reversedAt: now, reversalReason: reason },
  });
  if (changed.count !== 1) return "UNCHANGED";

  let adjustmentId: number | null = null;
  if (current.status === "PAID") {
    const amount = Math.abs(Number(current.commissionAmount));
    const offset = await createIdempotently(tx, {
      salesPartnerId: current.salesPartnerId,
      propertyId: current.propertyId,
      attributionId: current.attributionId,
      contractId: current.contractId,
      type: "MANUAL_ADJUSTMENT",
      status: "AVAILABLE",
      sourceKey: `ADJUSTMENT:REVERSAL-${current.id}`,
      grossAmount: 0,
      taxAmount: 0,
      processingFeeAmount: 0,
      refundAmount: 0,
      discountAmount: 0,
      eligibleNetRevenue: -Math.abs(Number(current.eligibleNetRevenue)),
      commissionRate: current.commissionRate,
      commissionAmount: -amount,
      currency: current.currency,
      description: `Reversal offset for paid commission #${current.id}`,
      earnedAt: now,
      eligibleAt: now,
      approvedAt: now,
      availableAt: now,
      reversalOfId: current.id,
      adjustmentReason: reason,
    });
    adjustmentId = offset.commission?.id ?? null;
  }
  await tx.auditLog.create({
    data: {
      actorId: null,
      actorRole: "SYSTEM",
      action: "SALES_COMMISSION_AUTO_REVERSE",
      entity: "SALES_COMMISSION",
      entityId: current.id,
      beforeJson: { status: current.status, commissionAmount: current.commissionAmount },
      afterJson: { status: "REVERSED", reversedAt: now, adjustmentId, reason },
    },
  });
  return current.status === "PAID" ? "OFFSET" : "REVERSED";
}
