/**
 * Tours in a partner's collection (docs/SALES_DISTRIBUTION.md, Tours).
 *
 * NoLSAF signs tour operators and approves their packages. Partners with the
 * TOURS line sell them: they add packages to their public collection, the
 * guest books and pays NoLSAF at the operator's listed price, and the operator
 * delivers and is paid exactly as for any booking. The operator is never told
 * which partner sent the guest.
 *
 * The partner earns a collection referral (DISTRIBUTION_TOUR): the contract's
 * distributionReferralRate of NoLSAF's own net commission on the tour, the
 * same rate as a stay pick, because no partner signed the operator. Earned
 * only when the tour is COMPLETED, withdrawable 3 days later, reversed if the
 * tour is refunded. Same switch and monthly cap as every collection referral.
 *
 * Only one partner is ever paid per tour: an Agency Desk link on the booking
 * wins, and nothing is paid when the partner is the operator or the traveller.
 */
import { CONTRACT_EARNING_STATUSES, commissionSourceKey } from "./salesPartner.js";
import { loadPartnerIdentity } from "./salesSelfDealing.js";
import { POST_STAY_BUFFER_DAYS, calculateSalesCommission, exclusiveTaxAmount, roundSalesMoney } from "./salesCommission.js";
import {
  approvedOperatorProfile, bookablePackages, parseTourKey, partnerIsOperatorReason, partnerIsTravellerReason, tourKey, TOUR_REFUNDED_STATUSES,
} from "./salesAgencyTours.js";
import { isOperatorDocumentUrl } from "./operatorPublicProfile.js";
import { PORTFOLIO_TOKEN, PORTFOLIO_WINDOW_DAYS } from "./salesDistribution.js";
import {
  DISTRIBUTION_TOUR_TYPE, REFERRAL_SETTLE_MS, writeReferral, writeRefusedReferral, type ReferralAccrualResult,
} from "./salesDistributionReferral.js";

const DAY_MS = 86_400_000;
/** Photos one tour card runs through. */
export const CARD_PHOTOS = 4;
/** Tours a partner may have in one collection. */
export const MAX_TOURS = 30;

export function distributionTourSourceKey(tourBookingId: number): string {
  return commissionSourceKey("DISTRIBUTION_TOUR", tourBookingId);
}

export function tourIdFromDistributionKey(sourceKey: string): number | null {
  const m = /^DISTRIBUTION_TOUR:(\d+)$/.exec(String(sourceKey || ""));
  return m ? Number(m[1]) : null;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const firstString = (...lists: unknown[]): string | null => {
  for (const list of lists) {
    if (typeof list === "string" && list.trim()) return list.trim();
    if (Array.isArray(list)) {
      const found = list.find((v) => typeof v === "string" && v.trim());
      if (found) return String(found).trim();
    }
  }
  return null;
};

/** NoLSAF's tour commission percent, as the checkout charges it. */
export async function tourCommissionPercent(db: any): Promise<number> {
  const s = await db.systemSetting.findUnique({ where: { id: 1 }, select: { agentCommissionPercent: true } }).catch(() => null);
  const pct = Number(s?.agentCommissionPercent ?? 15);
  return Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 15;
}

/** What the guest pays per person: the operator's price plus NoLSAF's commission, as at checkout. */
export function clientPricePerPerson(operatorPrice: number, commissionPercent: number): number {
  return Math.round(operatorPrice * (1 + commissionPercent / 100) * 100) / 100;
}

export type TourCard = {
  key: string;
  title: string;
  operator: string;
  destination: string | null;
  category: string | null;
  duration: string | null;
  photo: string | null;
  /** What the card runs through: `photo` first, then the tour's own, then the operator's trip photos when it has only one. */
  photos: string[];
  pricePerPerson: number;
  currency: string;
  minPax: number;
  maxPax: number;
  /** The operator's public page with this tour already selected. Booking starts there. */
  href: string;
};

/** The operator's public page with one tour selected, so a guest can review both before booking. */
export function tourPagePath(operatorPublicKey: string, companyName: unknown, packageId: string): string {
  const slug = String(companyName || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "tour-operator";
  return `/public/tour-packages/operators/${encodeURIComponent(operatorPublicKey)}/${slug}?${new URLSearchParams({ tour: packageId }).toString()}`;
}

const photoList = (value: unknown): string[] =>
  (Array.isArray(value) ? value : []).filter((v): v is string => typeof v === "string" && Boolean(v.trim())).map((v) => v.trim());

const ownPhoto = (pkg: any): string | null => firstString(pkg?.images, pkg?.photos, pkg?.coverImage, pkg?.image);

/**
 * Photos a tour without its own photo may use: the operator's trip photos,
 * then vehicles. The gallery also holds logos and staff, so it comes last,
 * and office, proof and document files are never used.
 */
function operatorTripPhotos(profile: Record<string, any>): string[] {
  const classified = (profile.classifiedPhotos && typeof profile.classifiedPhotos === "object") ? profile.classifiedPhotos : {};
  const kept = new Set([...photoList(classified.office), ...photoList(classified.proof)]);
  for (const group of [classified.attractions, classified.vehicles, profile.gallery]) {
    const usable = [...new Set(photoList(group))].filter((url) => !kept.has(url) && !isOperatorDocumentUrl(url));
    if (usable.length) return usable;
  }
  return [];
}

/** The tour's own photos; joined by the operator's trip photos only when there are fewer than two. */
function cardPhotos(pkg: any, shared: readonly string[], photoTurn: number): string[] {
  const own = [...new Set([ownPhoto(pkg), ...photoList(pkg?.images), ...photoList(pkg?.photos)])].filter((url): url is string => Boolean(url) && !isOperatorDocumentUrl(url!));
  const from = shared.length ? photoTurn % shared.length : 0;
  const all = own.length > 1 ? own : [...own, ...shared.slice(from), ...shared.slice(0, from)];
  return [...new Set(all)].slice(0, CARD_PHOTOS);
}

/**
 * Cards for a list of tours. Tours of one operator that have no photo of their
 * own take that operator's trip photos in turn, so two cards only match when
 * the photos run out.
 */
export function tourCards(tours: ReadonlyArray<{ agent: { publicKey: string }; profile: Record<string, any>; packageId: string; pkg: any }>, commissionPercent: number): TourCard[] {
  const used = new Map<string, number>();
  return tours.map((t) => {
    const turn = used.get(t.agent.publicKey) ?? 0;
    if (!ownPhoto(t.pkg)) used.set(t.agent.publicKey, turn + 1);
    return tourCard(t.agent, t.profile, t.packageId, t.pkg, commissionPercent, turn);
  });
}

/** A public card for one package. Public facts only: no operator contact or ids. */
export function tourCard(agent: { publicKey: string }, profile: Record<string, any>, packageId: string, pkg: any, commissionPercent: number, photoTurn = 0): TourCard {
  const photos = cardPhotos(pkg, operatorTripPhotos(profile), photoTurn);
  const minPax = Math.max(1, num(pkg?.minPax) || 1);
  return {
    key: tourKey(agent.publicKey, packageId),
    title: String(pkg?.name || pkg?.title || "Tour package"),
    operator: String(profile.companyName || "Tour operator"),
    destination: pkg?.destination ? String(pkg.destination) : null,
    category: pkg?.category ? String(pkg.category) : null,
    duration: pkg?.duration ? String(pkg.duration) : null,
    photo: photos[0] ?? null,
    photos,
    pricePerPerson: clientPricePerPerson(num(pkg?.pricePerPerson || pkg?.price), commissionPercent),
    currency: String(pkg?.currency || "TZS").slice(0, 3).toUpperCase(),
    minPax,
    maxPax: Math.max(minPax, num(pkg?.maxPax) || minPax),
    href: tourPagePath(agent.publicKey, profile.companyName, packageId),
  };
}

/** The operator and package behind a tour key, or null when it is not bookable now. */
export async function resolveBookableTour(db: any, key: unknown) {
  const parsed = parseTourKey(key);
  if (!parsed) return null;
  const agent = await db.agent.findFirst({
    where: { publicKey: parsed.operatorPublicKey, status: "ACTIVE", operatorProfile: { not: null } },
    select: { id: true, publicKey: true, operatorProfile: true },
  });
  if (!agent) return null;
  const profile = approvedOperatorProfile(agent.operatorProfile);
  const found = bookablePackages(profile).find((p) => p.id === parsed.packageId);
  if (!profile || !found) return null;
  return { agent, profile, packageId: found.id, pkg: found.pkg };
}

/** Tours NoLSAF keeps out of collections: whole operators, and single packages. */
export type TourBlocks = { operators: Set<number>; packages: Set<string> };

/** packageId "" on a block row means the whole operator. */
export const WHOLE_OPERATOR = "";

/** The admin's tour blocks. Empty before the migration runs, so nothing is hidden by accident. */
export async function tourBlocks(db: any): Promise<TourBlocks> {
  const out: TourBlocks = { operators: new Set(), packages: new Set() };
  try {
    const rows = await db.salesTourBlock.findMany({ select: { operatorAgentId: true, packageId: true }, take: 5_000 });
    for (const row of rows) {
      if (String(row.packageId || "") === WHOLE_OPERATOR) out.operators.add(Number(row.operatorAgentId));
      else out.packages.add(`${row.operatorAgentId}:${row.packageId}`);
    }
  } catch {
    // Table not there yet: no blocks.
  }
  return out;
}

export function isTourBlocked(blocks: TourBlocks, operatorAgentId: number, packageId: string): boolean {
  return blocks.operators.has(operatorAgentId) || blocks.packages.has(`${operatorAgentId}:${packageId}`);
}

/**
 * The partner's tours that are still bookable, oldest first. A package the
 * operator withdrew, or an operator NoLSAF paused or blocked, leaves the
 * collection by itself; the row stays so it returns if the package does.
 */
export async function liveCollectionTours(db: any, partnerId: number) {
  const rows = await db.salesPortfolioTour.findMany({ where: { partnerId }, orderBy: { addedAt: "asc" }, take: MAX_TOURS * 2 });
  if (!rows.length) return [];
  const blocks = await tourBlocks(db);
  const agents = await db.agent.findMany({
    where: { id: { in: [...new Set(rows.map((r: any) => r.operatorAgentId))] }, status: "ACTIVE", operatorProfile: { not: null } },
    select: { id: true, publicKey: true, operatorProfile: true },
  });
  const byId = new Map<number, any>(agents.map((a: any) => [a.id, a]));
  const out: Array<{ row: any; agent: any; profile: Record<string, any>; packageId: string; pkg: any }> = [];
  for (const row of rows) {
    if (isTourBlocked(blocks, row.operatorAgentId, String(row.packageId))) continue;
    const agent = byId.get(row.operatorAgentId);
    const profile = agent ? approvedOperatorProfile(agent.operatorProfile) : null;
    const found = bookablePackages(profile).find((p) => p.id === String(row.packageId));
    if (agent && profile && found) out.push({ row, agent, profile, packageId: found.id, pkg: found.pkg });
  }
  return out;
}

/**
 * Report a tour booked after opening it from a collection. Reporting only:
 * it never changes the booking. Not recorded when an Agency Desk link already
 * credited the tour, when the visit is older than 30 days, when this visit
 * never opened the tour, when the tour is no longer in the collection, or
 * when the partner is the traveller.
 */
export async function recordPortfolioTourBooking(db: any, token: unknown, tourBookingId: number): Promise<boolean> {
  if (typeof token !== "string" || !PORTFOLIO_TOKEN.test(token) || !Number.isSafeInteger(tourBookingId)) return false;
  try {
    const visit = await db.salesPortfolioVisit.findUnique({ where: { token } });
    if (!(visit?.partnerId > 0) || Date.now() - new Date(visit.firstOpenedAt).getTime() > PORTFOLIO_WINDOW_DAYS * DAY_MS) return false;
    const tour = await db.tourBooking.findUnique({
      where: { id: tourBookingId },
      select: { id: true, operatorAgentId: true, packageId: true, customerId: true, guestPhone: true, guestEmail: true, payerPhone: true },
    });
    if (!tour) return false;
    if (await db.tourBookingAttribution.findUnique({ where: { tourBookingId }, select: { id: true } })) return false;
    const inCollection = await db.salesPortfolioTour.findFirst({
      where: { partnerId: visit.partnerId, operatorAgentId: tour.operatorAgentId, packageId: String(tour.packageId) }, select: { id: true },
    });
    if (!inCollection) return false;
    const opened = await db.salesPortfolioTourOpen.findFirst({
      where: { visitId: visit.id, operatorAgentId: tour.operatorAgentId, packageId: String(tour.packageId) }, select: { id: true },
    });
    if (!opened) return false;
    const identity = await loadPartnerIdentity(db, visit.partnerId);
    if (identity && partnerIsTravellerReason(identity, tour)) return false;
    await db.salesPortfolioTourBooking.create({
      data: { tourBookingId, visitId: visit.id, partnerId: visit.partnerId, operatorAgentId: tour.operatorAgentId, packageId: String(tour.packageId) },
    });
    return true;
  } catch (error: any) {
    if (error?.code !== "P2002") console.warn("[sales-distribution] tour report unavailable:", error?.message || String(error));
    return false;
  }
}

/**
 * The tour referral on a completed, paid tour booked from a collection.
 * Idempotent on DISTRIBUTION_TOUR:<id> (plus :HELD above the monthly cap).
 * Basis: NoLSAF's own commission on the tour in TZS at the rate frozen on the
 * booking, less VAT. Never the tour value. Every definitive refusal is
 * recorded as a REVERSED row with its reason.
 */
export async function accrueDistributionTour(tx: any, tourBookingId: number, now: Date = new Date()): Promise<ReferralAccrualResult> {
  const sourceKey = distributionTourSourceKey(tourBookingId);
  const replay = await tx.salesCommission.findUnique({ where: { sourceKey } });
  if (replay) return { created: false, commission: replay };

  const link = await tx.salesPortfolioTourBooking.findUnique({ where: { tourBookingId } });
  if (!link) return { created: false, skippedReason: "NO_COLLECTION_TOUR" };
  const tour = await tx.tourBooking.findUnique({
    where: { id: tourBookingId },
    select: {
      id: true, bookingCode: true, title: true, status: true, paymentStatus: true, paidAt: true, completedAt: true, currency: true,
      commissionAmount: true, fxTzsPerUnit: true, operatorAgentId: true, customerId: true, guestPhone: true, guestEmail: true, payerPhone: true,
    },
  });
  if (!tour || String(tour.paymentStatus).toUpperCase() !== "PAID" || !tour.paidAt) return { created: false, skippedReason: "SOURCE_NOT_PAID" };
  if (String(tour.status).toUpperCase() !== "COMPLETED" || !tour.completedAt) return { created: false, skippedReason: "NOT_COMPLETED" };
  if (now.getTime() - new Date(tour.paidAt).getTime() < REFERRAL_SETTLE_MS) return { created: false, skippedReason: "SETTLING" };

  const currency = String(tour.currency || "TZS").toUpperCase();
  const fx = currency === "TZS" ? 1 : Number(tour.fxTzsPerUnit || 0);
  if (!(fx > 0)) return { created: false, skippedReason: "NO_FX_RATE" };
  const grossTzs = roundSalesMoney(Number(tour.commissionAmount || 0) * fx);
  if (grossTzs <= 0) return { created: false, skippedReason: "COMMISSION_BASIS_MISSING" };

  const partnerId: number = link.partnerId;
  const paidAt = new Date(tour.paidAt);
  const earning = await tx.salesPartnerContract.findFirst({
    where: { salesPartnerId: partnerId, status: { in: [...CONTRACT_EARNING_STATUSES] }, startsAt: { lte: paidAt }, expiresAt: { gt: paidAt } },
    orderBy: { startsAt: "desc" },
  });
  const contract = earning ?? await tx.salesPartnerContract.findFirst({ where: { salesPartnerId: partnerId }, orderBy: { startsAt: "desc" } });
  if (!contract) return { created: false, skippedReason: "NO_CONTRACT" };

  const settings = await tx.systemSetting.findUnique({ where: { id: 1 }, select: { taxPercent: true } }).catch(() => null);
  const calculation = calculateSalesCommission({
    grossAmount: grossTzs,
    taxAmount: exclusiveTaxAmount(grossTzs, Number(settings?.taxPercent || 0)),
    processingFeeAmount: 0,
    commissionRate: Number(contract.distributionReferralRate ?? 0),
  });

  const [partner, agencyCredit, identity] = await Promise.all([
    tx.salesPartnerProfile.findUnique({
      where: { id: partnerId },
      select: { status: true, suspendedAt: true, terminatedAt: true, payoutHoldAt: true, distributionPausedAt: true, userId: true },
    }),
    tx.tourBookingAttribution.findUnique({ where: { tourBookingId }, select: { id: true } }),
    loadPartnerIdentity(tx, partnerId),
  ]);
  const refunded = TOUR_REFUNDED_STATUSES.includes(String(tour.status).toUpperCase()) || String(tour.paymentStatus).toUpperCase() === "REFUNDED";
  const blockedReason =
    (!earning ? "The partner had no active contract when the guest paid." : null) ??
    (!partner || partner.status !== "ACTIVE" || partner.suspendedAt || partner.terminatedAt ? "The partner was not active when the guest paid." : null) ??
    (partner?.payoutHoldAt ? "Earnings are on hold for this partner." : null) ??
    (partner?.distributionPausedAt ? "NoLSAF paused this partner's collection." : null) ??
    (agencyCredit ? "This tour came through an Agency Desk link." : null) ??
    (identity ? partnerIsTravellerReason(identity, tour) : null) ??
    (identity ? await partnerIsOperatorReason(tx, identity, tour.operatorAgentId) : null) ??
    (refunded ? "The tour was cancelled or refunded." : null) ??
    (calculation.commissionAmount <= 0 ? "No eligible NoLSAF revenue on this tour." : null);

  const completedAt = new Date(tour.completedAt);
  const base = {
    salesPartnerId: partnerId,
    propertyId: null,
    attributionId: null,
    contractId: contract.id,
    type: DISTRIBUTION_TOUR_TYPE,
    currency: "TZS",
    earnedAt: completedAt,
    eligibleAt: new Date(completedAt.getTime() + POST_STAY_BUFFER_DAYS * DAY_MS),
  };
  const description = `Collection tour ${tour.bookingCode}: ${String(tour.title || "").slice(0, 120)}`;
  const audit = { tourBookingId, fx };
  const result = blockedReason
    ? await writeRefusedReferral(tx, { base, calculation, sourceKey, description, partnerId, reason: blockedReason, now, audit })
    : await writeReferral(tx, { base, calculation, sourceKey, heldKey: `${sourceKey}:HELD`, description, partnerId, capAt: completedAt, now, audit });
  return { ...result, partnerUserId: partner?.userId, propertyTitle: String(tour.title || "Tour") };
}
