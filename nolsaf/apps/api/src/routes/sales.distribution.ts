/**
 * Sales Partner distribution (docs/SALES_DISTRIBUTION.md).
 *
 * Public, no sign-in (a signed-in partner's own visits are not counted):
 *   GET  /api/public/sales-portfolios/:code             the live collection
 *   POST /api/public/sales-portfolios/:code/open        anonymous collection open
 *   POST /api/public/sales-portfolios/property-open     anonymous property open
 *
 * Partner (Sales workspace):
 *   GET  /api/sales/distribution?days=7|30|90           link, settings, report
 *   PATCH /api/sales/distribution/settings              { enabled?, nameStyle?, note? }
 *   POST /api/sales/distribution/rotate                 new link; the old one stops working
 *   PUT  /api/sales/distribution/items/:ref             { pinned?, hidden? } one property
 *   GET  /api/sales/distribution/tours/catalogue?q=     packages the partner may add (TOURS line)
 *   POST /api/sales/distribution/tours                  { key } add a package
 *   POST /api/sales/distribution/tours/remove           { key } remove it
 *
 * Public, tours:
 *   POST /api/public/sales-portfolios/tour-open         anonymous tour open
 *
 * Lines of business (lib/salesLines.ts) decide what a collection shows: nightly
 * stays need STAYS, long stays LONG_STAY, tours TOURS.
 *
 * Reporting only: nothing here changes price, payment or commission.
 */
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../middleware/errorHandler.js";
import { blockImpersonated, maybeAuth, requireAuth } from "../middleware/auth.js";
import { partnerIdFor, requireActivePartnerContract, requireWorkspaceAccess, type SalesAuthedRequest } from "../middleware/salesWorkspace.js";
import { rateLimitWithRedis } from "../lib/redisRateLimitStore.js";
import { CONTRACT_EARNING_STATUSES } from "../lib/salesPartner.js";
import { buildPropertySlug, nightlyPriceOptions, toPublicCard } from "../lib/publicPropertyDto.js";
import { currentLongStayRates, publicLongStayPrice, publicLongStayView } from "../lib/longStay/listing.js";
import { longStayOpen } from "../lib/longStay/fees.js";
import { addonLines, addonOnSale, termsForLine } from "../lib/longStay/leaseBlock.js";
import { extractPublicKeyFromSlug } from "../lib/publicPropertyKey.js";
import {
  bookingOutcome, checkCollectionNote, eatDayKeys, eatPeriodStart, isLikelyBot, MAX_PINNED, newDistributionCode, newPortfolioToken, publicNote,
  PORTFOLIO_SOURCES, PORTFOLIO_TOKEN, PORTFOLIO_WINDOW_DAYS, publicPartnerName, REPEAT_OPEN_WINDOW_MS,
} from "../lib/salesDistribution.js";
import { collectionState, tenancyOutcome } from "../lib/salesDistributionReport.js";
import { propertyRef, resolveAmong } from "../lib/salesReference.js";
import { cardToken, cardVerifyUrl } from "../lib/salesPartnerCard.js";
import { audit } from "../lib/audit.js";
import {
  blockedPickIds, DISTRIBUTION_LONG_STAY_TYPE, DISTRIBUTION_REFERRAL_TYPE, DISTRIBUTION_TOUR_TYPE, lineEarns, livePickIds, lowRatedAmong, MAX_PICKS, pickPropertyWhere, referralSettings,
} from "../lib/salesDistributionReferral.js";
import { recordEventStayOpen } from "../lib/salesEvents.js";
import { loadPartnerIdentity, partnerOwnsPropertyReason } from "../lib/salesSelfDealing.js";
import { SALES_LINE_LABELS, hasLine, lineForRentalMode, missingLineMessage, partnerLines, rentalModesFor, type SalesLine } from "../lib/salesLines.js";
import { MAX_TOURS, isTourBlocked, liveCollectionTours, resolveBookableTour, tourBlocks, tourCard, tourCards, tourCommissionPercent } from "../lib/salesDistributionTours.js";
import { approvedOperatorProfile, bookablePackages, parseTourKey, partnerIsOperatorReason, tourKey } from "../lib/salesAgencyTours.js";

const db = prisma as any;
const publicRouter = Router();
const partnerRouter = Router();
const codePattern = /^[a-f0-9]{20}$/;
const WINDOW_MS = PORTFOLIO_WINDOW_DAYS * 86_400_000;
const rangeSchema = z.coerce.number().int().refine((n) => [7, 30, 90].includes(n)).default(30);
const sourceSchema = z.enum(PORTFOLIO_SOURCES).optional();
const publicLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 90, standardHeaders: "draft-7", legacyHeaders: false });
const writeLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 35, standardHeaders: "draft-7", legacyHeaders: false });
const settingsLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false });

export function publicOrigin(): string {
  return String(process.env.WEB_ORIGIN || process.env.FRONTEND_URL || process.env.APP_ORIGIN || (process.env.NODE_ENV === "production" ? "https://www.nolsaf.com" : "http://localhost:3000")).replace(/\/+$/, "");
}

export async function livePartner(code: string) {
  if (!codePattern.test(code)) return null;
  const now = new Date();
  return db.salesPartnerProfile.findFirst({
    where: {
      distributionCode: code,
      distributionEnabled: true,
      distributionPausedAt: null,
      status: "ACTIVE",
      user: { suspendedAt: null, isDisabled: { not: true } },
      contracts: { some: { status: { in: [...CONTRACT_EARNING_STATUSES] }, startsAt: { lte: now }, expiresAt: { gt: now } } },
    },
    select: { id: true, region: true, distributionNameStyle: true, distributionNote: true, user: { select: { id: true, name: true, fullName: true } } },
  });
}

const activeProperty = (partnerId: number) => ({
  status: "APPROVED",
  salesAttributions: { some: { salesPartnerId: partnerId, status: { in: ["VERIFIED", "ACTIVE"] } } },
});

/**
 * The partner's signed properties plus their live NoLSAF picks (already checked
 * by livePickIds), limited to the rental modes of the partner's lines. A
 * partner who sells only tours shows no properties.
 */
const collectionProperty = (partnerId: number, pickIds: number[], lines: readonly SalesLine[]) => {
  const rentalMode = { in: rentalModesFor(lines) };
  return pickIds.length
    ? { status: "APPROVED", rentalMode, OR: [{ salesAttributions: activeProperty(partnerId).salesAttributions }, { id: { in: pickIds } }] }
    : { ...activeProperty(partnerId), rentalMode };
};

/** The partner's pins (oldest pin first) and hidden properties. */
async function curation(partnerId: number) {
  const items = await db.salesPortfolioItem.findMany({ where: { partnerId, OR: [{ pinned: true }, { hidden: true }] }, orderBy: { updatedAt: "asc" }, select: { propertyId: true, pinned: true, hidden: true } });
  return {
    pinned: items.filter((i: any) => i.pinned && !i.hidden).map((i: any) => i.propertyId as number),
    hidden: items.filter((i: any) => i.hidden).map((i: any) => i.propertyId as number),
  };
}

const viewerId = (req: any): number | null => (Number.isSafeInteger(req?.user?.id) ? req.user.id : null);

const propertySelect = {
  id: true, nrmsBookingKey: true, rentalMode: true, title: true, type: true,
  regionName: true, district: true, ward: true, city: true, country: true,
  parkPlacement: true, services: true, basePrice: true, currency: true,
  roomsSpec: true, maxGuests: true, totalBedrooms: true, totalBathrooms: true,
  photos: true,
  images: { select: { url: true, thumbnailUrl: true, status: true }, orderBy: { createdAt: "asc" } },
  longStayListing: true,
};

/** Public profile shows only live, approved properties. No owner or guest data. */
publicRouter.get("/:code", publicLimit, asyncHandler(async (req, res) => {
  const partner = await livePartner(String(req.params.code || ""));
  if (!partner) return res.status(404).json({ error: "Partner portfolio unavailable" });
  const page = Math.max(1, Math.min(1000, Number(req.query.page) || 1));
  const pageSize = 24;
  const [pickIds, lines] = await Promise.all([livePickIds(db, partner.id), partnerLines(db, partner.id)]);
  const where = collectionProperty(partner.id, pickIds, lines);
  const { pinned, hidden } = await curation(partner.id);
  // Pinned stays lead page one in pin order; the rest follow, newest first.
  const pinnedRows = pinned.length ? await db.property.findMany({ where: { ...where, id: { in: pinned } }, select: propertySelect }) : [];
  const pinnedOrdered = pinned.map((id) => pinnedRows.find((p: any) => p.id === id)).filter(Boolean);
  const restWhere = { ...where, id: { notIn: [...hidden, ...pinnedOrdered.map((p: any) => p.id)] } };
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  const restSkip = Math.max(0, start - pinnedOrdered.length);
  const restTake = Math.max(0, end - Math.max(start, pinnedOrdered.length));
  const [restTotal, restRows, settings, longStayRates, activeCard] = await Promise.all([
    db.property.count({ where: restWhere }),
    restTake ? db.property.findMany({ where: restWhere, orderBy: { id: "desc" }, skip: restSkip, take: restTake, select: propertySelect }) : [],
    db.systemSetting.findUnique({ where: { id: 1 }, select: { commissionPercent: true } }),
    currentLongStayRates(db),
    db.salesPartnerCard.findFirst({ where: { salesPartnerId: partner.id, status: "ACTIVE" }, orderBy: { issuedAt: "desc" }, select: { id: true, salt: true, tokenHash: true } }),
  ]);
  const properties = [...pinnedOrdered.slice(start, end), ...restRows];
  const pinnedSet = new Set(pinnedOrdered.map((p: any) => p.id));
  res.setHeader("Cache-Control", "no-store");
  const systemCommission = Number(settings?.commissionPercent ?? 0);
  const reviewRows = properties.length ? await db.propertyReview.groupBy({
    by: ["propertyId"],
    where: { propertyId: { in: properties.map((property: any) => property.id) }, isPublished: true, isHidden: false },
    _avg: { rating: true }, _count: { _all: true },
  }).catch(() => []) : [];
  const ratings = new Map<number, { average: number; count: number }>(reviewRows
    .filter((row: any) => row._count?._all > 0 && row._avg?.rating)
    .map((row: any) => [Number(row.propertyId), { average: Number(Number(row._avg.rating).toFixed(1)), count: Number(row._count._all) }]));
  const cards = properties.map((property: any) => {
    const card = { ...toPublicCard(property), rating: ratings.get(Number(property.id)) ?? null, pinned: pinnedSet.has(property.id) };
    if (card.rentalMode === "LONG_STAY") {
      const terms = property.longStayListing ? publicLongStayView(property.longStayListing, []) : null;
      const quote = terms ? publicLongStayPrice(terms, longStayRates) : null;
      // Rent at the minimum term (same basis as the deposit); the first payment lives on the property page.
      return { ...card, cardPrice: quote && terms ? {
        kind: "MONTHLY", currency: terms.currency, amount: quote.monthlyRent,
        deposit: terms.depositAmount,
      } : null };
    }
    const options = nightlyPriceOptions(property);
    const ownerRate = options.length ? Math.min(...options) : null;
    const configuredCommission = Number(property.services?.commissionPercent);
    const commission = Number.isFinite(configuredCommission) && configuredCommission >= 0 && configuredCommission <= 100
      ? configuredCommission : systemCommission;
    const safeCommission = Number.isFinite(commission) ? Math.max(0, Math.min(100, commission)) : 0;
    // A nightly place that also rents by the month says both prices.
    const addon = addonOnSale(property.longStayListing) && property.longStayListing.currency === "TZS" && longStayOpen() ? publicLongStayView(property.longStayListing, []) : null;
    const rents = addon ? (addonLines(property.longStayListing) ?? [null]).map((line) => publicLongStayPrice(termsForLine(addon, line), longStayRates)?.monthlyRent ?? 0).filter((rent) => rent > 0) : [];
    const monthly = rents.length ? { currency: "TZS", amount: Math.min(...rents) } : null;
    return { ...card, monthly, cardPrice: ownerRate && card.currency ? { kind: "NIGHT", currency: card.currency, amount: Math.round(ownerRate * (1 + safeCommission / 100) * 100) / 100 } : null };
  });
  return res.json({
    partner: {
      name: publicPartnerName(partner.user, partner.distributionNameStyle),
      note: publicNote(partner.distributionNote),
      region: partner.region,
      verifyUrl: activeCard ? cardVerifyUrl(cardToken(activeCard)) : null,
    },
    properties: cards.map(({ id: _id, ...card }: any) => card),
    total: pinnedOrdered.length + restTotal, page, pageSize,
    lines,
    // Tours ride on page one only: there are at most MAX_TOURS of them.
    tours: page === 1 ? await publicTours(partner.id, lines) : [],
  });
}));

/** The partner's bookable tours as public cards, when they sell tours. */
async function publicTours(partnerId: number, lines: readonly SalesLine[]) {
  if (!hasLine(lines, "TOURS")) return [];
  const [live, pct] = await Promise.all([liveCollectionTours(db, partnerId), tourCommissionPercent(db)]);
  return tourCards(live, pct);
}

const openSchema = z.object({ token: z.string().regex(PORTFOLIO_TOKEN).nullish(), source: sourceSchema }).strict();
/**
 * One anonymous browser token per collection. A reopen inside 30 minutes is
 * the same look and is not counted again. Crawlers and the partner's own
 * signed-in visits are never counted.
 */
publicRouter.post("/:code/open", maybeAuth as RequestHandler, writeLimit, asyncHandler(async (req, res) => {
  const parsed = openSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid portfolio visit" });
  const partner = await livePartner(String(req.params.code || ""));
  if (!partner) return res.status(404).json({ error: "Partner portfolio unavailable" });
  if (viewerId(req) && viewerId(req) === partner.user?.id) return res.json({ token: null, self: true });
  if (isLikelyBot(req.headers["user-agent"])) return res.json({ token: null });
  const now = Date.now();
  const old = parsed.data.token ? await db.salesPortfolioVisit.findUnique({ where: { token: parsed.data.token } }) : null;
  if (old && old.partnerId === partner.id && now - new Date(old.firstOpenedAt).getTime() <= WINDOW_MS) {
    // openCount 0: the visit began on an event page, so this is its first look at the collection.
    if (old.openCount !== 0 && now - new Date(old.lastOpenedAt).getTime() < REPEAT_OPEN_WINDOW_MS) {
      await db.salesPortfolioVisit.update({ where: { id: old.id }, data: { lastOpenedAt: new Date(now) } });
      return res.json({ token: old.token, counted: false });
    }
    await db.$transaction([
      db.salesPortfolioVisit.update({ where: { id: old.id }, data: { openCount: { increment: 1 }, lastOpenedAt: new Date(now) } }),
      db.salesPortfolioOpen.create({ data: { visitId: old.id, partnerId: partner.id, source: parsed.data.source || old.source || null } }),
    ]);
    return res.json({ token: old.token, counted: true });
  }
  const created = await db.$transaction(async (tx: any) => {
    const visit = await tx.salesPortfolioVisit.create({ data: { token: newPortfolioToken(), partnerId: partner.id, source: parsed.data.source || null } });
    await tx.salesPortfolioOpen.create({ data: { visitId: visit.id, partnerId: partner.id, source: parsed.data.source || null } });
    return visit;
  });
  return res.status(201).json({ token: created.token, counted: true });
}));

const propertyOpenSchema = z.object({ token: z.string().regex(PORTFOLIO_TOKEN), slug: z.string().trim().max(220) }).strict();
publicRouter.post("/property-open", maybeAuth as RequestHandler, writeLimit, asyncHandler(async (req, res) => {
  const parsed = propertyOpenSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ counted: false });
  if (isLikelyBot(req.headers["user-agent"])) return res.json({ counted: false });
  const key = extractPublicKeyFromSlug(parsed.data.slug);
  if (!key) return res.json({ counted: false });
  const visit = await db.salesPortfolioVisit.findUnique({ where: { token: parsed.data.token } });
  if (!(visit?.partnerId > 0) || Date.now() - new Date(visit.firstOpenedAt).getTime() > WINDOW_MS) return res.json({ counted: false });
  if (viewerId(req)) {
    const partner = await db.salesPartnerProfile.findUnique({ where: { id: visit.partnerId }, select: { userId: true } });
    if (partner?.userId === viewerId(req)) return res.json({ counted: false });
  }
  const listed = await db.property.findFirst({ where: { nrmsBookingKey: key, ...collectionProperty(visit.partnerId, await livePickIds(db, visit.partnerId), await partnerLines(db, visit.partnerId)) }, select: { id: true } });
  // Not in the collection, but it may be on an event page this visit came through.
  const property = listed ?? await db.property.findFirst({ where: { nrmsBookingKey: key, status: "APPROVED", rentalMode: "NIGHTLY" }, select: { id: true } });
  const fromEvent = property ? await recordEventStayOpen(db, visit, property.id) : false;
  if (!property || (!listed && !fromEvent)) return res.json({ counted: false });
  const recent = await db.salesPortfolioPropertyOpen.findFirst({
    where: { visitId: visit.id, propertyId: property.id, openedAt: { gte: new Date(Date.now() - REPEAT_OPEN_WINDOW_MS) } }, select: { id: true },
  });
  if (recent) return res.json({ counted: false });
  await db.salesPortfolioPropertyOpen.create({ data: { visitId: visit.id, partnerId: visit.partnerId, propertyId: property.id } });
  return res.json({ counted: true });
}));

const tourOpenSchema = z.object({ token: z.string().regex(PORTFOLIO_TOKEN), key: z.string().trim().max(170) }).strict();
/** A tour opened from a collection (the operator's page, or its checkout). Counted once per 30 minutes per visit. */
publicRouter.post("/tour-open", maybeAuth as RequestHandler, writeLimit, asyncHandler(async (req, res) => {
  const parsed = tourOpenSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ counted: false });
  if (isLikelyBot(req.headers["user-agent"])) return res.json({ counted: false });
  const tourRef = parseTourKey(parsed.data.key);
  if (!tourRef) return res.json({ counted: false });
  const visit = await db.salesPortfolioVisit.findUnique({ where: { token: parsed.data.token } });
  if (!(visit?.partnerId > 0) || Date.now() - new Date(visit.firstOpenedAt).getTime() > WINDOW_MS) return res.json({ counted: false });
  if (viewerId(req)) {
    const partner = await db.salesPartnerProfile.findUnique({ where: { id: visit.partnerId }, select: { userId: true } });
    if (partner?.userId === viewerId(req)) return res.json({ counted: false });
  }
  if (!hasLine(await partnerLines(db, visit.partnerId), "TOURS")) return res.json({ counted: false });
  const live = await liveCollectionTours(db, visit.partnerId);
  const tour = live.find((t) => t.agent.publicKey === tourRef.operatorPublicKey && t.packageId === tourRef.packageId);
  if (!tour) return res.json({ counted: false });
  const recent = await db.salesPortfolioTourOpen.findFirst({
    where: { visitId: visit.id, operatorAgentId: tour.agent.id, packageId: tour.packageId, openedAt: { gte: new Date(Date.now() - REPEAT_OPEN_WINDOW_MS) } }, select: { id: true },
  });
  if (recent) return res.json({ counted: false });
  await db.salesPortfolioTourOpen.create({ data: { visitId: visit.id, partnerId: visit.partnerId, operatorAgentId: tour.agent.id, packageId: tour.packageId } });
  return res.json({ counted: true });
}));

partnerRouter.use("/distribution", requireAuth as RequestHandler, requireWorkspaceAccess("SALES"), requireActivePartnerContract);

export async function ensureCode(partnerId: number) {
  let partner = await db.salesPartnerProfile.findUnique({ where: { id: partnerId }, select: { distributionCode: true, distributionEnabled: true, distributionNameStyle: true, distributionNote: true, distributionPausedAt: true, distributionPauseReason: true, user: { select: { name: true, fullName: true } } } });
  if (partner && !partner.distributionCode) {
    await db.salesPartnerProfile.updateMany({ where: { id: partnerId, distributionCode: null }, data: { distributionCode: newDistributionCode() } });
    partner = await db.salesPartnerProfile.findUnique({ where: { id: partnerId }, select: { distributionCode: true, distributionEnabled: true, distributionNameStyle: true, distributionNote: true, distributionPausedAt: true, distributionPauseReason: true, user: { select: { name: true, fullName: true } } } });
  }
  return partner;
}

partnerRouter.get("/distribution", asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const parsed = rangeSchema.safeParse(req.query.days);
  if (!parsed.success) return res.status(400).json({ error: "Choose 7, 30 or 90 days" });
  const days = parsed.data;
  const now = new Date();
  const since = eatPeriodStart(days, now);
  const partner = await ensureCode(partnerId);
  const [pickIds, lines] = await Promise.all([livePickIds(db, partnerId), partnerLines(db, partnerId)]);
  const pickSet = new Set(pickIds);
  const [properties, { pinned, hidden }, contract, referral] = await Promise.all([
    db.property.findMany({
      where: collectionProperty(partnerId, pickIds, lines), orderBy: { id: "desc" },
      select: { id: true, title: true, rentalMode: true, nrmsBookingKey: true, city: true, regionName: true, longStayListing: { select: { kind: true, addonStatus: true } },
        salesAttributions: { where: { salesPartnerId: partnerId, status: { in: ["VERIFIED", "ACTIVE"] } }, select: { status: true } },
      },
    }),
    curation(partnerId),
    db.salesPartnerContract.findFirst({
      where: { salesPartnerId: partnerId, status: { in: [...CONTRACT_EARNING_STATUSES] }, startsAt: { lte: now }, expiresAt: { gt: now } },
      orderBy: { startsAt: "desc" }, select: { distributionReferralRate: true },
    }),
    referralSettings(db),
  ]);
  const ids: number[] = properties.map((p: any) => p.id);
  const idList = Prisma.join(ids.length ? ids : [-1]);
  const day = (column: string) => Prisma.raw(`DATE_FORMAT(DATE_ADD(${column}, INTERVAL 3 HOUR), '%Y-%m-%d')`);
  const [dailyPortfolio, dailyProperty, dailyBooking, dailyTenancy] = await Promise.all([
    db.$queryRaw`SELECT ${day("openedAt")} AS day, COUNT(*) AS total FROM sales_portfolio_open WHERE partnerId = ${partnerId} AND openedAt >= ${since} GROUP BY 1`,
    db.$queryRaw`SELECT ${day("openedAt")} AS day, COUNT(*) AS total FROM sales_portfolio_property_open WHERE partnerId = ${partnerId} AND propertyId IN (${idList}) AND openedAt >= ${since} GROUP BY 1`,
    db.$queryRaw`SELECT ${day("createdAt")} AS day, COUNT(*) AS total FROM sales_portfolio_booking WHERE partnerId = ${partnerId} AND propertyId IN (${idList}) AND createdAt >= ${since} GROUP BY 1`,
    db.$queryRaw`SELECT ${day("createdAt")} AS day, COUNT(*) AS total FROM sales_portfolio_tenancy WHERE partnerId = ${partnerId} AND propertyId IN (${idList}) AND createdAt >= ${since} GROUP BY 1`,
  ]);
  const dailyMap = (rows: any[]) => new Map<string, number>(rows.map((row: any) => [String(row.day), Number(row.total)]));
  const collectionDays = dailyMap(dailyPortfolio);
  const propertyDays = dailyMap(dailyProperty);
  const bookingDays = dailyMap(dailyBooking);
  const tenancyDays = dailyMap(dailyTenancy);
  const trend = eatDayKeys(days, now).map((key) => ({ day: key, collectionOpens: collectionDays.get(key) || 0, propertyOpens: propertyDays.get(key) || 0, bookings: bookingDays.get(key) || 0, reservations: tenancyDays.get(key) || 0 }));
  const [visits, portfolioOpens, opens, referred, allBookings, referredTenancies, allTenancies] = await Promise.all([
    db.salesPortfolioVisit.count({ where: { partnerId, openCount: { gt: 0 }, firstOpenedAt: { gte: since } } }),
    db.salesPortfolioOpen.count({ where: { partnerId, openedAt: { gte: since } } }),
    db.salesPortfolioPropertyOpen.groupBy({ by: ["propertyId"], where: { partnerId, propertyId: { in: ids }, openedAt: { gte: since } }, _count: { id: true } }),
    db.salesPortfolioBooking.findMany({ where: { partnerId, propertyId: { in: ids }, createdAt: { gte: since } }, select: { bookingId: true, propertyId: true } }),
    ids.length ? db.booking.groupBy({ by: ["propertyId", "status"], where: { propertyId: { in: ids }, createdAt: { gte: since } }, _count: { id: true } }) : [],
    db.salesPortfolioTenancy.findMany({ where: { partnerId, propertyId: { in: ids }, createdAt: { gte: since } }, select: { tenancyId: true, propertyId: true } }),
    ids.length ? db.tenancy.groupBy({ by: ["propertyId"], where: { propertyId: { in: ids }, createdAt: { gte: since } }, _count: { id: true } }) : [],
  ]);
  // First-touch source is fixed when the anonymous visit begins. Subsequent
  // opens from another channel do not rewrite the source of a booking.
  const [sourceOpens, sourceProperties, sourceBookings, sourceReservations] = await Promise.all([
    db.$queryRaw`SELECT COALESCE(v.source, 'direct') AS source, COUNT(*) AS total FROM sales_portfolio_open o JOIN sales_portfolio_visit v ON v.id = o.visitId WHERE o.partnerId = ${partnerId} AND o.openedAt >= ${since} GROUP BY 1`,
    db.$queryRaw`SELECT COALESCE(v.source, 'direct') AS source, COUNT(*) AS total FROM sales_portfolio_property_open p JOIN sales_portfolio_visit v ON v.id = p.visitId WHERE p.partnerId = ${partnerId} AND p.propertyId IN (${idList}) AND p.openedAt >= ${since} GROUP BY 1`,
    db.$queryRaw`SELECT COALESCE(v.source, 'direct') AS source, COUNT(*) AS total FROM sales_portfolio_booking b JOIN sales_portfolio_visit v ON v.id = b.visitId WHERE b.partnerId = ${partnerId} AND b.propertyId IN (${idList}) AND b.createdAt >= ${since} GROUP BY 1`,
    db.$queryRaw`SELECT COALESCE(v.source, 'direct') AS source, COUNT(*) AS total FROM sales_portfolio_tenancy t JOIN sales_portfolio_visit v ON v.id = t.visitId WHERE t.partnerId = ${partnerId} AND t.propertyId IN (${idList}) AND t.createdAt >= ${since} GROUP BY 1`,
  ]);
  const bySource = new Map<string, { source: string; opens: number; propertyOpens: number; bookings: number; reservations: number }>();
  for (const [rows, key] of [[sourceOpens, "opens"], [sourceProperties, "propertyOpens"], [sourceBookings, "bookings"], [sourceReservations, "reservations"]] as const) {
    for (const row of rows as any[]) {
      const source = String(row.source || "direct");
      const record = bySource.get(source) || { source, opens: 0, propertyOpens: 0, bookings: 0, reservations: 0 };
      record[key] = Number(row.total);
      bySource.set(source, record);
    }
  }
  const bookingRows = referred.length ? await db.booking.findMany({ where: { id: { in: referred.map((r: any) => r.bookingId) } }, select: { id: true, status: true } }) : [];
  const statusByBooking = new Map<number, string>(bookingRows.map((b: any) => [b.id, b.status]));
  const opensByProperty = new Map<number, any>(opens.map((row: any) => [row.propertyId, row]));
  const referredByProperty = new Map<number, Record<string, number>>();
  const totals = { completed: 0, confirmed: 0, unfinished: 0, cancelled: 0 };
  for (const row of referred) {
    const status = statusByBooking.get(row.bookingId);
    if (!status) continue;
    const outcome = bookingOutcome(status);
    totals[outcome]++;
    const perProperty = referredByProperty.get(row.propertyId) || { completed: 0, confirmed: 0, unfinished: 0, cancelled: 0 };
    perProperty[outcome]++;
    referredByProperty.set(row.propertyId, perProperty);
  }
  const allByProperty = new Map<number, number>();
  for (const row of allBookings) allByProperty.set(row.propertyId, (allByProperty.get(row.propertyId) || 0) + row._count.id);
  const allTenanciesByProperty = new Map<number, number>(allTenancies.map((row: any) => [row.propertyId, row._count.id]));
  const linkedTenancies = referredTenancies.length ? await db.tenancy.findMany({ where: { id: { in: referredTenancies.map((r: any) => r.tenancyId) } }, select: { id: true, status: true } }) : [];
  const statusByTenancy = new Map<number, string>(linkedTenancies.map((t: any) => [t.id, t.status]));
  const tenancyByProperty = new Map<number, { requested: number; active: number; closed: number; cancelled: number }>();
  const tenancyTotals = { requested: 0, active: 0, closed: 0, cancelled: 0 };
  for (const row of referredTenancies) {
    const status = statusByTenancy.get(row.tenancyId);
    if (!status) continue;
    const outcome = tenancyOutcome(status);
    tenancyTotals[outcome]++;
    const perProperty = tenancyByProperty.get(row.propertyId) || { requested: 0, active: 0, closed: 0, cancelled: 0 };
    perProperty[outcome]++;
    tenancyByProperty.set(row.propertyId, perProperty);
  }
  const pinnedSet = new Set(pinned);
  const hiddenSet = new Set(hidden);
  const [tours, picksEarned] = await Promise.all([
    partnerTourReport(partnerId, lines, since),
    // NoLSAF picks earned in the period (stays after checkout, homes at move-in); reversed ones are left out.
    db.salesCommission.aggregate({
      where: { salesPartnerId: partnerId, type: { in: [DISTRIBUTION_REFERRAL_TYPE, DISTRIBUTION_LONG_STAY_TYPE] }, status: { not: "REVERSED" }, earnedAt: { gte: since } },
      _sum: { commissionAmount: true },
    }),
  ]);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    lines: lines.map((line) => ({ line, label: SALES_LINE_LABELS[line] })),
    tours,
    url: `${publicOrigin()}/public/sales-partner/${encodeURIComponent(partner?.distributionCode || "")}`,
    collection: {
      state: partner ? collectionState(partner) : "NOT_SHARED",
      pauseReason: partner?.distributionPausedAt ? partner.distributionPauseReason || null : null,
      enabled: partner?.distributionEnabled !== false,
      nameStyle: partner?.distributionNameStyle === "FIRST" ? "FIRST" : "FULL",
      note: partner?.distributionNote || "",
      names: { FULL: publicPartnerName(partner?.user, "FULL"), FIRST: publicPartnerName(partner?.user, "FIRST") },
      maxPinned: MAX_PINNED,
      picks: pickIds.length,
      maxPicks: MAX_PICKS,
      picksEarnedTzs: Number(picksEarned?._sum?.commissionAmount || 0),
      referral: {
        enabled: referral.enabled,
        // Which lines earn right now (main switch and the line's own switch).
        lines: { STAYS: lineEarns(referral, "STAYS"), LONG_STAY: lineEarns(referral, "LONG_STAY"), TOURS: lineEarns(referral, "TOURS") },
        rate: contract ? Number(contract.distributionReferralRate) : null,
        monthlyCap: referral.monthlyCap,
      },
    },
    days,
    summary: { tourBookings: tours.items.reduce((n: number, t: any) => n + t.bookings.total, 0), tourOpens: tours.items.reduce((n: number, t: any) => n + t.opens, 0), properties: properties.length, shown: properties.filter((p: any) => !hiddenSet.has(p.id)).length, portfolioOpens, visitorSessions: visits, propertyOpens: opens.reduce((n: number, row: any) => n + Number(row._count.id || 0), 0), referredBookings: referred.length, referredReservations: referredTenancies.length, ...totals, tenancy: tenancyTotals },
    sources: [...bySource.values()].sort((a, b) => b.opens - a.opens || a.source.localeCompare(b.source)),
    trend,
    properties: properties.map((p: any) => ({
      ref: propertyRef(p.id), title: p.title, place: p.city || p.regionName || null,
      slug: buildPropertySlug(String(p.title || ""), String(p.nrmsBookingKey || "")),
      pinned: pinnedSet.has(p.id) && !hiddenSet.has(p.id), hidden: hiddenSet.has(p.id),
      rentalMode: p.rentalMode === "LONG_STAY" ? "LONG_STAY" : "NIGHTLY",
      // Also let by the month, now or in this period: its reservations count beside its bookings.
      monthly: p.rentalMode !== "LONG_STAY" && (addonOnSale(p.longStayListing) || allTenanciesByProperty.has(p.id) || tenancyByProperty.has(p.id)),
      pick: pickSet.has(p.id) && !p.salesAttributions.length,
      earningStatus: p.salesAttributions.some((a: any) => a.status === "ACTIVE") ? "ACTIVE" : p.salesAttributions.length ? "VERIFIED" : "PICK",
      opens: Number(opensByProperty.get(p.id)?._count.id || 0),
      referredBookings: referredByProperty.get(p.id) || { completed: 0, confirmed: 0, unfinished: 0, cancelled: 0 },
      allBookings: allByProperty.get(p.id) || 0,
      referredReservations: tenancyByProperty.get(p.id) || { requested: 0, active: 0, closed: 0, cancelled: 0 },
      allReservations: allTenanciesByProperty.get(p.id) || 0,
    })),
  });
}));

/** The partner's tours with opens and booking outcomes in the period. */
async function partnerTourReport(partnerId: number, lines: readonly SalesLine[], since: Date) {
  const sells = hasLine(lines, "TOURS");
  if (!sells) return { sells, max: MAX_TOURS, items: [] as any[], earnedTzs: 0 };
  const [live, pct] = await Promise.all([liveCollectionTours(db, partnerId), tourCommissionPercent(db)]);
  const [opens, booked, earned] = await Promise.all([
    db.salesPortfolioTourOpen.groupBy({ by: ["operatorAgentId", "packageId"], where: { partnerId, openedAt: { gte: since } }, _count: { id: true } }),
    db.salesPortfolioTourBooking.findMany({ where: { partnerId, createdAt: { gte: since } }, select: { tourBookingId: true, operatorAgentId: true, packageId: true } }),
    // Tour referrals earned in the period: written only once a tour is completed; reversed ones are left out.
    db.salesCommission.aggregate({ where: { salesPartnerId: partnerId, type: DISTRIBUTION_TOUR_TYPE, status: { not: "REVERSED" }, earnedAt: { gte: since } }, _sum: { commissionAmount: true } }),
  ]);
  const statuses = booked.length
    ? new Map<number, string>((await db.tourBooking.findMany({ where: { id: { in: booked.map((b: any) => b.tourBookingId) } }, select: { id: true, status: true } })).map((t: any) => [t.id, String(t.status).toUpperCase()]))
    : new Map<number, string>();
  const keyOf = (agentId: number, packageId: string) => `${agentId}:${packageId}`;
  const opensBy = new Map<string, number>(opens.map((o: any) => [keyOf(o.operatorAgentId, String(o.packageId)), Number(o._count.id || 0)]));
  const outcome = (status: string) => (status === "COMPLETED" ? "completed" : ["CANCELED", "CANCELLED", "REFUNDED"].includes(status) ? "cancelled" : status === "PENDING_PAYMENT" ? "unfinished" : "confirmed");
  const bookingsBy = new Map<string, { total: number; completed: number; confirmed: number; unfinished: number; cancelled: number }>();
  for (const b of booked) {
    const k = keyOf(b.operatorAgentId, String(b.packageId));
    const row = bookingsBy.get(k) || { total: 0, completed: 0, confirmed: 0, unfinished: 0, cancelled: 0 };
    row.total += 1;
    row[outcome(statuses.get(b.tourBookingId) || "")] += 1;
    bookingsBy.set(k, row);
  }
  return {
    sells,
    max: MAX_TOURS,
    earnedTzs: Number(earned?._sum?.commissionAmount || 0),
    items: tourCards(live, pct).map((card, i) => ({ card, t: live[i] })).map(({ card, t }) => ({
      ...card,
      opens: opensBy.get(keyOf(t.agent.id, t.packageId)) || 0,
      bookings: bookingsBy.get(keyOf(t.agent.id, t.packageId)) || { total: 0, completed: 0, confirmed: 0, unfinished: 0, cancelled: 0 },
    })),
  };
}

const settingsSchema = z.object({
  enabled: z.boolean().optional(),
  nameStyle: z.enum(["FULL", "FIRST"]).optional(),
  note: z.string().max(400).nullable().optional(),
}).strict();

partnerRouter.patch("/distribution/settings", blockImpersonated as RequestHandler, settingsLimit, asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const parsed = settingsSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid collection settings" });
  const data: Record<string, unknown> = {};
  if (parsed.data.enabled !== undefined) data.distributionEnabled = parsed.data.enabled;
  if (parsed.data.nameStyle) data.distributionNameStyle = parsed.data.nameStyle;
  if (parsed.data.note !== undefined) {
    const note = checkCollectionNote(parsed.data.note);
    if (!note.ok) return res.status(400).json({ error: note.error });
    data.distributionNote = note.note;
  }
  if (!Object.keys(data).length) return res.status(400).json({ error: "Nothing to change" });
  const before = await db.salesPartnerProfile.findUnique({ where: { id: partnerId }, select: { distributionEnabled: true, distributionNameStyle: true, distributionNote: true } });
  await db.salesPartnerProfile.update({ where: { id: partnerId }, data });
  await audit(req as any, "SALES_DISTRIBUTION_SETTINGS", "SALES_PARTNER", before, data, partnerId);
  return res.json({ ok: true });
}));

partnerRouter.post("/distribution/rotate", blockImpersonated as RequestHandler, settingsLimit, asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const code = newDistributionCode();
  await db.salesPartnerProfile.update({ where: { id: partnerId }, data: { distributionCode: code } });
  await audit(req as any, "SALES_DISTRIBUTION_ROTATE", "SALES_PARTNER", null, { rotated: true }, partnerId);
  return res.json({ url: `${publicOrigin()}/public/sales-partner/${code}` });
}));

const itemSchema = z.object({ pinned: z.boolean().optional(), hidden: z.boolean().optional() }).strict()
  .refine((v) => v.pinned !== undefined || v.hidden !== undefined, "Nothing to change");

partnerRouter.put("/distribution/items/:ref", blockImpersonated as RequestHandler, settingsLimit, asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const parsed = itemSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid change" });
  const eligible = await db.property.findMany({ where: collectionProperty(partnerId, await livePickIds(db, partnerId), await partnerLines(db, partnerId)), select: { id: true } });
  const propertyId = resolveAmong("property", req.params.ref, eligible.map((p: any) => p.id));
  if (!propertyId) return res.status(404).json({ error: "Property not in your collection" });
  const current = await db.salesPortfolioItem.findUnique({ where: { partnerId_propertyId: { partnerId, propertyId } } });
  // Pinning shows a stay; hiding removes its pin.
  let pinned = parsed.data.pinned ?? current?.pinned ?? false;
  let hidden = parsed.data.hidden ?? current?.hidden ?? false;
  if (parsed.data.pinned === true) hidden = false;
  if (parsed.data.hidden === true) pinned = false;
  if (pinned && !current?.pinned) {
    const pins = await db.salesPortfolioItem.count({ where: { partnerId, pinned: true, hidden: false, propertyId: { in: eligible.map((p: any) => p.id) } } });
    if (pins >= MAX_PINNED) return res.status(409).json({ error: `You can pin up to ${MAX_PINNED} stays. Unpin one first.` });
  }
  await db.salesPortfolioItem.upsert({
    where: { partnerId_propertyId: { partnerId, propertyId } },
    create: { partnerId, propertyId, pinned, hidden },
    update: { pinned, hidden },
  });
  return res.json({ pinned, hidden });
}));

// ---------------------------------------------------------------------------
// NoLSAF picks (docs/SALES_DISTRIBUTION.md, Collection referrals): approved nightly
// properties no partner signed, added to the partner's collection.
// ---------------------------------------------------------------------------

const pickSearchSchema = z.object({ q: z.string().trim().max(80).optional().default("") });

/** Up to 20 properties the partner may add, matched on name or place. Public facts only. */
partnerRouter.get("/distribution/picks", settingsLimit, asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const parsed = pickSearchSchema.safeParse(req.query ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid search" });
  const q = parsed.data.q;
  const modes = rentalModesFor(await partnerLines(db, partnerId));
  if (!modes.length) return res.json({ added: 0, maxPicks: MAX_PICKS, results: [] });
  const added = await db.salesPortfolioItem.findMany({ where: { partnerId, added: true }, select: { propertyId: true } });
  const rows = await db.property.findMany({
    where: {
      ...pickPropertyWhere,
      rentalMode: { in: modes },
      ownerId: { not: req.user?.id ?? -1 },
      ...(added.length ? { id: { notIn: added.map((a: any) => a.propertyId) } } : {}),
      ...(q ? { OR: [{ title: { contains: q } }, { city: { contains: q } }, { regionName: { contains: q } }, { district: { contains: q } }] } : {}),
    },
    orderBy: { id: "desc" },
    take: 40,
    select: { id: true, title: true, type: true, rentalMode: true, city: true, regionName: true, district: true, nrmsBookingKey: true, photos: true, longStayListing: { select: { kind: true, addonStatus: true } } },
  });
  const [low, blocked] = await Promise.all([lowRatedAmong(db, rows.map((r: any) => r.id)), blockedPickIds(db, rows.map((r: any) => r.id))]);
  const photo = (p: any) => (Array.isArray(p.photos) && typeof p.photos[0] === "string" ? p.photos[0] : null);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    added: added.length,
    maxPicks: MAX_PICKS,
    results: rows.filter((r: any) => !low.has(r.id) && !blocked.has(r.id)).slice(0, 20).map((r: any) => ({
      slug: buildPropertySlug(String(r.title || ""), String(r.nrmsBookingKey || "")),
      title: r.title, type: r.type, rentalMode: r.rentalMode === "LONG_STAY" ? "LONG_STAY" : "NIGHTLY", monthly: r.rentalMode !== "LONG_STAY" && addonOnSale(r.longStayListing), place: [r.district, r.city || r.regionName].filter(Boolean).join(", ") || null, photo: photo(r),
    })),
  });
}));

const addPickSchema = z.object({ slug: z.string().trim().min(1).max(220) }).strict();

partnerRouter.post("/distribution/picks", blockImpersonated as RequestHandler, settingsLimit, asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const parsed = addPickSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Choose a stay to add" });
  const key = extractPublicKeyFromSlug(parsed.data.slug);
  const property = key ? await db.property.findFirst({ where: { ...pickPropertyWhere, nrmsBookingKey: key }, select: { id: true, rentalMode: true } }) : null;
  if (!property) return res.status(404).json({ error: "This stay cannot be added. It may be signed by a partner or not open for booking." });
  const line = lineForRentalMode(property.rentalMode);
  if (!hasLine(await partnerLines(db, partnerId), line)) return res.status(403).json({ error: missingLineMessage(line) });
  if ((await blockedPickIds(db, [property.id])).has(property.id)) return res.status(409).json({ error: "NoLSAF does not offer this stay as a pick." });
  if ((await lowRatedAmong(db, [property.id])).has(property.id)) return res.status(409).json({ error: "This stay's guest reviews are below the level for NoLSAF picks." });
  const identity = await loadPartnerIdentity(db, partnerId);
  if (identity && await partnerOwnsPropertyReason(db, identity, property.id)) return res.status(409).json({ error: "You cannot add a property you own." });
  const current = await db.salesPortfolioItem.findUnique({ where: { partnerId_propertyId: { partnerId, propertyId: property.id } } });
  if (current?.added) return res.json({ added: true });
  const count = await db.salesPortfolioItem.count({ where: { partnerId, added: true } });
  if (count >= MAX_PICKS) return res.status(409).json({ error: `You can add up to ${MAX_PICKS} NoLSAF picks. Remove one first.` });
  await db.salesPortfolioItem.upsert({
    where: { partnerId_propertyId: { partnerId, propertyId: property.id } },
    create: { partnerId, propertyId: property.id, added: true, addedAt: new Date() },
    update: { added: true, addedAt: new Date(), hidden: false },
  });
  await audit(req as any, "SALES_DISTRIBUTION_PICK_ADD", "SALES_PARTNER", null, { propertyRef: propertyRef(property.id) }, partnerId);
  return res.status(201).json({ added: true });
}));

partnerRouter.delete("/distribution/picks/:ref", blockImpersonated as RequestHandler, settingsLimit, asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const items = await db.salesPortfolioItem.findMany({ where: { partnerId, added: true }, select: { propertyId: true } });
  const propertyId = resolveAmong("property", req.params.ref, items.map((i: any) => i.propertyId));
  if (!propertyId) return res.status(404).json({ error: "Not one of your NoLSAF picks" });
  await db.salesPortfolioItem.update({
    where: { partnerId_propertyId: { partnerId, propertyId } },
    data: { added: false, addedAt: null, pinned: false },
  });
  await audit(req as any, "SALES_DISTRIBUTION_PICK_REMOVE", "SALES_PARTNER", { propertyRef: propertyRef(propertyId) }, null, partnerId);
  return res.json({ added: false });
}));

export { publicRouter as publicSalesDistributionRouter, partnerRouter as salesDistributionRouter };

// ---------------------------------------------------------------------------
// Tours (docs/SALES_DISTRIBUTION.md, Tours): NoLSAF signs operators; a partner
// with the TOURS line adds their approved packages to the collection.
// ---------------------------------------------------------------------------

async function requireTours(partnerId: number, res: any): Promise<boolean> {
  if (hasLine(await partnerLines(db, partnerId), "TOURS")) return true;
  res.status(403).json({ error: missingLineMessage("TOURS") });
  return false;
}

/** Up to 40 bookable packages the partner may add, matched on name, operator or destination. */
partnerRouter.get("/distribution/tours/catalogue", settingsLimit, asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  if (!(await requireTours(partnerId, res))) return;
  const parsed = pickSearchSchema.safeParse(req.query ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Invalid search" });
  const q = parsed.data.q.toLowerCase();
  const [agents, added, identity, pct, blocks] = await Promise.all([
    db.agent.findMany({ where: { status: "ACTIVE", operatorProfile: { not: null } }, select: { id: true, publicKey: true, operatorProfile: true }, take: 300 }),
    db.salesPortfolioTour.findMany({ where: { partnerId }, select: { operatorAgentId: true, packageId: true } }),
    loadPartnerIdentity(db, partnerId),
    tourCommissionPercent(db),
    tourBlocks(db),
  ]);
  const have = new Set(added.map((a: any) => `${a.operatorAgentId}:${a.packageId}`));
  const results: any[] = [];
  for (const agent of agents) {
    const profile = approvedOperatorProfile(agent.operatorProfile);
    if (!profile || blocks.operators.has(agent.id)) continue;
    // A partner never sells their own operator business.
    if (identity && (await partnerIsOperatorReason(db, identity, agent.id))) continue;
    for (const [turn, { id, pkg }] of bookablePackages(profile).entries()) {
      if (have.has(`${agent.id}:${id}`) || isTourBlocked(blocks, agent.id, id)) continue;
      const card = tourCard(agent, profile, id, pkg, pct, turn);
      if (q && !`${card.title} ${card.operator} ${card.destination || ""} ${card.category || ""}`.toLowerCase().includes(q)) continue;
      results.push(card);
      if (results.length >= 40) break;
    }
    if (results.length >= 40) break;
  }
  res.setHeader("Cache-Control", "no-store");
  return res.json({ added: added.length, maxTours: MAX_TOURS, results });
}));

const tourKeySchema = z.object({ key: z.string().trim().min(3).max(170) }).strict();

partnerRouter.post("/distribution/tours", blockImpersonated as RequestHandler, settingsLimit, asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  if (!(await requireTours(partnerId, res))) return;
  const parsed = tourKeySchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Choose a tour to add" });
  const tour = await resolveBookableTour(db, parsed.data.key);
  if (!tour) return res.status(404).json({ error: "This tour is not open for booking." });
  if (isTourBlocked(await tourBlocks(db), tour.agent.id, tour.packageId)) return res.status(409).json({ error: "NoLSAF does not offer this tour in collections." });
  const identity = await loadPartnerIdentity(db, partnerId);
  if (identity && (await partnerIsOperatorReason(db, identity, tour.agent.id))) return res.status(409).json({ error: "You cannot sell your own tour business." });
  const current = await db.salesPortfolioTour.findUnique({ where: { partnerId_operatorAgentId_packageId: { partnerId, operatorAgentId: tour.agent.id, packageId: tour.packageId } } });
  if (current) return res.json({ added: true });
  if ((await db.salesPortfolioTour.count({ where: { partnerId } })) >= MAX_TOURS) return res.status(409).json({ error: `You can have up to ${MAX_TOURS} tours. Remove one first.` });
  await db.salesPortfolioTour.create({ data: { partnerId, operatorAgentId: tour.agent.id, packageId: tour.packageId } });
  await audit(req as any, "SALES_DISTRIBUTION_TOUR_ADD", "SALES_PARTNER", null, { tour: tourKey(tour.agent.publicKey, tour.packageId) }, partnerId);
  return res.status(201).json({ added: true });
}));

partnerRouter.post("/distribution/tours/remove", blockImpersonated as RequestHandler, settingsLimit, asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const parsed = tourKeySchema.safeParse(req.body ?? {});
  const ref = parsed.success ? parseTourKey(parsed.data.key) : null;
  if (!ref) return res.status(400).json({ error: "Choose a tour to remove" });
  // Removing works without the TOURS line, so a partner can always tidy up.
  const agent = await db.agent.findFirst({ where: { publicKey: ref.operatorPublicKey }, select: { id: true } });
  const removed = agent ? await db.salesPortfolioTour.deleteMany({ where: { partnerId, operatorAgentId: agent.id, packageId: ref.packageId } }) : { count: 0 };
  if (!removed.count) return res.status(404).json({ error: "Not one of your tours" });
  await audit(req as any, "SALES_DISTRIBUTION_TOUR_REMOVE", "SALES_PARTNER", { tour: parsed.success ? parsed.data.key : null }, null, partnerId);
  return res.json({ added: false });
}));
