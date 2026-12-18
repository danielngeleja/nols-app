/**
 * Long-stay picks (docs/SALES_DISTRIBUTION.md, Long stays in the collection).
 *
 * A partner with the LONG_STAY line may add long-stay homes no partner signed
 * to their collection, exactly like nightly NoLSAF picks. When a tenant opens
 * one from the collection, reserves within 30 days and moves in, the partner
 * earns a collection referral (DISTRIBUTION_LONG_STAY): the contract's
 * distributionReferralRate of NoLSAF's long-stay fees on that tenancy (tenant
 * fee plus landlord commission, charged once with the first month), net of
 * tax. Same figures the revenue ledger uses (longStay/revenueFigures.ts).
 *
 * Earned at confirmed move-in, withdrawable after LONG_STAY_SHARE_HOLD_DAYS,
 * reversed if the first month is refunded. Same switch and monthly cap as
 * every collection referral.
 *
 * Only one partner is ever paid per tenancy: a home a partner signed earns
 * that partner's long-stay share (LONG_STAY_TENANCY), never a referral.
 */
import { CONTRACT_EARNING_STATUSES, commissionSourceKey } from "./salesPartner.js";
import { loadPartnerIdentity, partnerBookedStayReason, partnerOwnsPropertyReason } from "./salesSelfDealing.js";
import { LONG_STAY_SHARE_HOLD_DAYS, TENANCY_SHARE_SELECT, calculateSalesCommission, inclusiveTaxComponent } from "./salesCommission.js";
import { longStayRevenueFigures } from "./longStay/revenueFigures.js";
import {
  DISTRIBUTION_LONG_STAY_TYPE, SIGNED_ATTRIBUTION_STATUSES, signedAt, writeReferral, writeRefusedReferral, type ReferralAccrualResult,
} from "./salesDistributionReferral.js";

const DAY_MS = 86_400_000;

export function distributionTenancySourceKey(tenancyId: number): string {
  return commissionSourceKey("DISTRIBUTION_TENANCY", tenancyId);
}

export function tenancyIdFromDistributionKey(sourceKey: string): number | null {
  const m = /^DISTRIBUTION_TENANCY:(\d+)$/.exec(String(sourceKey || ""));
  return m ? Number(m[1]) : null;
}

/**
 * The long-stay referral on a moved-in tenancy reserved from a collection.
 * Idempotent on DISTRIBUTION_TENANCY:<id> (plus :HELD above the monthly cap).
 */
export async function accrueDistributionLongStay(tx: any, tenancyId: number, now: Date = new Date()): Promise<ReferralAccrualResult> {
  const sourceKey = distributionTenancySourceKey(tenancyId);
  const replay = await tx.salesCommission.findUnique({ where: { sourceKey } });
  if (replay) return { created: false, commission: replay };

  const link = await tx.salesPortfolioTenancy.findUnique({ where: { tenancyId } });
  if (!link) return { created: false, skippedReason: "NO_COLLECTION_TENANCY" };
  const tenancy = await tx.tenancy.findUnique({ where: { id: tenancyId }, select: TENANCY_SHARE_SELECT });
  if (!tenancy) return { created: false, skippedReason: "SOURCE_NOT_FOUND" };
  const figures = longStayRevenueFigures(tenancy);
  // Only a confirmed move-in earns: a cancellation or a refunded first month never does.
  if (!figures || figures.kind !== "MOVE_IN") return { created: false, skippedReason: "NOT_MOVED_IN" };

  const partnerId: number = link.partnerId;
  const movedInAt = figures.at;
  const paidAt = tenancy.paidAt ? new Date(tenancy.paidAt) : movedInAt;
  const earning = await tx.salesPartnerContract.findFirst({
    where: { salesPartnerId: partnerId, status: { in: [...CONTRACT_EARNING_STATUSES] }, startsAt: { lte: paidAt }, expiresAt: { gt: paidAt } },
    orderBy: { startsAt: "desc" },
  });
  const contract = earning ?? await tx.salesPartnerContract.findFirst({ where: { salesPartnerId: partnerId }, orderBy: { startsAt: "desc" } });
  if (!contract) return { created: false, skippedReason: "NO_CONTRACT" };

  // Long-stay fees carry no separate VAT line: treat them as tax-inclusive, as the bringing partner's share does.
  const settings = await tx.systemSetting.findUnique({ where: { id: 1 }, select: { taxPercent: true } }).catch(() => null);
  const calculation = calculateSalesCommission({
    grossAmount: figures.commission,
    taxAmount: inclusiveTaxComponent(figures.commission, Number(settings?.taxPercent || 0)),
    processingFeeAmount: 0,
    commissionRate: Number(contract.distributionReferralRate ?? 0),
  });

  const [partner, attribution, identity, tenant] = await Promise.all([
    tx.salesPartnerProfile.findUnique({
      where: { id: partnerId },
      select: { status: true, suspendedAt: true, terminatedAt: true, payoutHoldAt: true, distributionPausedAt: true, userId: true },
    }),
    tx.propertySalesAttribution.findUnique({ where: { propertyId_productType: { propertyId: tenancy.propertyId, productType: "MARKETPLACE" } } }),
    loadPartnerIdentity(tx, partnerId),
    tx.user.findUnique({ where: { id: tenancy.tenantId }, select: { email: true, phone: true } }),
  ]);
  const signed = Boolean(attribution) && (SIGNED_ATTRIBUTION_STATUSES.includes(String(attribution.status)) || signedAt(attribution, paidAt) || signedAt(attribution, movedInAt));
  const blockedReason =
    (!earning ? "The partner had no active contract when the tenant paid." : null) ??
    (!partner || partner.status !== "ACTIVE" || partner.suspendedAt || partner.terminatedAt ? "The partner was not active when the tenant paid." : null) ??
    (partner?.payoutHoldAt ? "Earnings are on hold for this partner." : null) ??
    (partner?.distributionPausedAt ? "NoLSAF paused this partner's collection." : null) ??
    (signed && attribution?.salesPartnerId === partnerId ? "You signed this home, so it earns your long-stay share instead." : null) ??
    (signed ? "A partner signed this home, so it earns their long-stay share, not a referral." : null) ??
    (identity ? await partnerOwnsPropertyReason(tx, identity, tenancy.propertyId) : null) ??
    (identity && partnerBookedStayReason(identity, { userId: tenancy.tenantId, user: tenant }) ? "The partner is the tenant on this lease." : null) ??
    (calculation.commissionAmount <= 0 ? "No eligible NoLSAF revenue on this tenancy." : null);

  const base = {
    salesPartnerId: partnerId,
    propertyId: tenancy.propertyId,
    attributionId: null,
    contractId: contract.id,
    type: DISTRIBUTION_LONG_STAY_TYPE,
    currency: figures.currency || "TZS",
    earnedAt: movedInAt,
    eligibleAt: new Date(movedInAt.getTime() + LONG_STAY_SHARE_HOLD_DAYS * DAY_MS),
  };
  const description = `Collection long stay, tenancy ${tenancy.publicRef}`;
  const audit = { propertyId: tenancy.propertyId, tenancyId };
  const result = blockedReason
    ? await writeRefusedReferral(tx, { base, calculation, sourceKey, description, partnerId, reason: blockedReason, now, audit })
    : await writeReferral(tx, { base, calculation, sourceKey, heldKey: `${sourceKey}:HELD`, description, partnerId, capAt: movedInAt, now, audit });
  return { ...result, partnerUserId: partner?.userId };
}
