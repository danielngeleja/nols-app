import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../middleware/errorHandler.js";
import { requireAuth } from "../middleware/auth.js";
import { partnerIdFor, requireActivePartnerContract, requireWorkspaceAccess, type SalesAuthedRequest } from "../middleware/salesWorkspace.js";
import { rateLimitWithRedis } from "../lib/redisRateLimitStore.js";
import { CONTRACT_EARNING_STATUSES } from "../lib/salesPartner.js";
import { nightlyPriceOptions, toPublicCard } from "../lib/publicPropertyDto.js";
import { currentLongStayRates, publicLongStayPrice, publicLongStayView } from "../lib/longStay/listing.js";
import { extractPublicKeyFromSlug } from "../lib/publicPropertyKey.js";
import { bookingOutcome, newPortfolioToken, PORTFOLIO_SOURCES, PORTFOLIO_TOKEN } from "../lib/salesDistribution.js";
import { propertyRef } from "../lib/salesReference.js";
import { cardToken, cardVerifyUrl } from "../lib/salesPartnerCard.js";

const db = prisma as any;
const publicRouter = Router();
const partnerRouter = Router();
const codePattern = /^[a-f0-9]{20}$/;
const rangeSchema = z.coerce.number().int().refine((n) => [7, 30, 90].includes(n)).default(30);
const sourceSchema = z.enum(PORTFOLIO_SOURCES).optional();
const publicLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 90, standardHeaders: "draft-7", legacyHeaders: false });
const writeLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 35, standardHeaders: "draft-7", legacyHeaders: false });

function publicOrigin(): string {
  return String(process.env.WEB_ORIGIN || process.env.FRONTEND_URL || process.env.APP_ORIGIN || (process.env.NODE_ENV === "production" ? "https://www.nolsaf.com" : "http://localhost:3000")).replace(/\/+$/, "");
}

async function livePartner(code: string) {
  if (!codePattern.test(code)) return null;
  const now = new Date();
  return db.salesPartnerProfile.findFirst({
    where: {
      distributionCode: code,
      status: "ACTIVE",
      user: { suspendedAt: null, isDisabled: { not: true } },
      contracts: { some: { status: { in: [...CONTRACT_EARNING_STATUSES] }, startsAt: { lte: now }, expiresAt: { gt: now } } },
    },
    select: { id: true, region: true, user: { select: { id: true, name: true, fullName: true, avatarUrl: true } } },
  });
}

const activeProperty = (partnerId: number) => ({
  status: "APPROVED",
  salesAttributions: { some: { salesPartnerId: partnerId, status: { in: ["VERIFIED", "ACTIVE"] } } },
});

/** Public profile shows only live, approved properties. No owner or guest data. */
publicRouter.get("/:code", publicLimit, asyncHandler(async (req, res) => {
  const partner = await livePartner(String(req.params.code || ""));
  if (!partner) return res.status(404).json({ error: "Partner portfolio unavailable" });
  const page = Math.max(1, Math.min(1000, Number(req.query.page) || 1));
  const pageSize = 24;
  const where = activeProperty(partner.id);
  const [total, properties, settings, longStayRates, activeCard] = await Promise.all([
    db.property.count({ where }),
    db.property.findMany({
      where, orderBy: { id: "desc" }, skip: (page - 1) * pageSize, take: pageSize,
      select: {
        id: true, nrmsBookingKey: true, rentalMode: true, title: true, type: true,
        regionName: true, district: true, ward: true, city: true, country: true,
        parkPlacement: true, services: true, basePrice: true, currency: true,
        roomsSpec: true, maxGuests: true, totalBedrooms: true, totalBathrooms: true,
        photos: true,
        images: { select: { url: true, thumbnailUrl: true, status: true }, orderBy: { createdAt: "asc" } },
        longStayListing: true,
      },
    }),
    db.systemSetting.findUnique({ where: { id: 1 }, select: { commissionPercent: true } }),
    currentLongStayRates(db),
    db.salesPartnerCard.findFirst({ where: { salesPartnerId: partner.id, status: "ACTIVE" }, orderBy: { issuedAt: "desc" }, select: { id: true, salt: true } }),
  ]);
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
    const card = { ...toPublicCard(property), rating: ratings.get(Number(property.id)) ?? null };
    if (card.rentalMode === "LONG_STAY") {
      const terms = property.longStayListing ? publicLongStayView(property.longStayListing, []) : null;
      const quote = terms ? publicLongStayPrice(terms, longStayRates) : null;
      return { ...card, cardPrice: quote && terms ? {
        kind: "FIRST_PAYMENT", currency: terms.currency, amount: quote.bookingAmount,
        deposit: terms.depositAmount,
      } : null };
    }
    const options = nightlyPriceOptions(property);
    const ownerRate = options.length ? Math.min(...options) : null;
    const configuredCommission = Number(property.services?.commissionPercent);
    const commission = Number.isFinite(configuredCommission) && configuredCommission >= 0 && configuredCommission <= 100
      ? configuredCommission : systemCommission;
    const safeCommission = Number.isFinite(commission) ? Math.max(0, Math.min(100, commission)) : 0;
    return { ...card, cardPrice: ownerRate && card.currency ? { kind: "NIGHT", currency: card.currency, amount: Math.round(ownerRate * (1 + safeCommission / 100) * 100) / 100 } : null };
  });
  return res.json({ partner: { name: partner.user?.fullName || partner.user?.name || "NoLSAF partner", region: partner.region, verifyUrl: activeCard ? cardVerifyUrl(cardToken(activeCard)) : null }, properties: cards, total, page, pageSize });
}));

const openSchema = z.object({ token: z.string().regex(PORTFOLIO_TOKEN).nullish(), source: sourceSchema }).strict();
/** One anonymous session token; reopening the portfolio increments its open count. */
publicRouter.post("/:code/open", writeLimit, asyncHandler(async (req, res) => {
  const parsed = openSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid portfolio visit" });
  const partner = await livePartner(String(req.params.code || ""));
  if (!partner) return res.status(404).json({ error: "Partner portfolio unavailable" });
  if ((req as any).user?.id === partner.user?.id) return res.json({ token: null, self: true });
  const old = parsed.data.token ? await db.salesPortfolioVisit.findUnique({ where: { token: parsed.data.token } }) : null;
  if (old && old.partnerId === partner.id && Date.now() - new Date(old.firstOpenedAt).getTime() <= 30 * 86_400_000) {
    await db.$transaction([
      db.salesPortfolioVisit.update({ where: { id: old.id }, data: { openCount: { increment: 1 }, lastOpenedAt: new Date() } }),
      db.salesPortfolioOpen.create({ data: { visitId: old.id, partnerId: partner.id, source: parsed.data.source || old.source || null } }),
    ]);
    return res.json({ token: old.token });
  }
  const created = await db.$transaction(async (tx: any) => {
    const visit = await tx.salesPortfolioVisit.create({ data: { token: newPortfolioToken(), partnerId: partner.id, source: parsed.data.source || null } });
    await tx.salesPortfolioOpen.create({ data: { visitId: visit.id, partnerId: partner.id, source: parsed.data.source || null } });
    return visit;
  });
  return res.status(201).json({ token: created.token });
}));

const propertyOpenSchema = z.object({ token: z.string().regex(PORTFOLIO_TOKEN), slug: z.string().trim().max(220) }).strict();
publicRouter.post("/property-open", writeLimit, asyncHandler(async (req, res) => {
  const parsed = propertyOpenSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ counted: false });
  const key = extractPublicKeyFromSlug(parsed.data.slug);
  if (!key) return res.json({ counted: false });
  const visit = await db.salesPortfolioVisit.findUnique({ where: { token: parsed.data.token } });
  if (!visit || Date.now() - new Date(visit.firstOpenedAt).getTime() > 30 * 86_400_000) return res.json({ counted: false });
  if ((req as any).user?.id) {
    const partner = await db.salesPartnerProfile.findUnique({ where: { id: visit.partnerId }, select: { userId: true } });
    if (partner?.userId === (req as any).user.id) return res.json({ counted: false });
  }
  const property = await db.property.findFirst({ where: { nrmsBookingKey: key, ...activeProperty(visit.partnerId) }, select: { id: true } });
  if (!property) return res.json({ counted: false });
  await db.salesPortfolioPropertyOpen.create({ data: { visitId: visit.id, partnerId: visit.partnerId, propertyId: property.id } });
  return res.json({ counted: true });
}));

partnerRouter.use(requireAuth as RequestHandler, requireWorkspaceAccess("SALES"), requireActivePartnerContract);
partnerRouter.get("/distribution", asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const parsed = rangeSchema.safeParse(req.query.days);
  if (!parsed.success) return res.status(400).json({ error: "Choose 7, 30 or 90 days" });
  const days = parsed.data;
  const now = new Date();
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days + 1));
  let partner = await db.salesPartnerProfile.findUnique({ where: { id: partnerId }, select: { distributionCode: true } });
  if (partner && !partner.distributionCode) {
    await db.salesPartnerProfile.updateMany({ where: { id: partnerId, distributionCode: null }, data: { distributionCode: newPortfolioToken().slice(0, 20) } });
    partner = await db.salesPartnerProfile.findUnique({ where: { id: partnerId }, select: { distributionCode: true } });
  }
  const properties = await db.property.findMany({
    where: activeProperty(partnerId), orderBy: { id: "desc" },
    select: { id: true, title: true, rentalMode: true, nrmsBookingKey: true, city: true, regionName: true,
      salesAttributions: { where: { salesPartnerId: partnerId, status: { in: ["VERIFIED", "ACTIVE"] } }, select: { status: true } },
    },
  });
  const ids = properties.map((p: any) => p.id);
  const dailyPortfolio = await db.$queryRaw`
    SELECT DATE_FORMAT(openedAt, '%Y-%m-%d') AS day, COUNT(*) AS total
    FROM sales_portfolio_open WHERE partnerId = ${partnerId} AND openedAt >= ${since}
    GROUP BY DATE_FORMAT(openedAt, '%Y-%m-%d')`;
  const [dailyProperty, dailyBooking, dailyTenancy] = ids.length ? await Promise.all([
    db.$queryRaw`SELECT DATE_FORMAT(openedAt, '%Y-%m-%d') AS day, COUNT(*) AS total FROM sales_portfolio_property_open WHERE partnerId = ${partnerId} AND propertyId IN (${Prisma.join(ids)}) AND openedAt >= ${since} GROUP BY DATE_FORMAT(openedAt, '%Y-%m-%d')`,
    db.$queryRaw`SELECT DATE_FORMAT(createdAt, '%Y-%m-%d') AS day, COUNT(*) AS total FROM sales_portfolio_booking WHERE partnerId = ${partnerId} AND propertyId IN (${Prisma.join(ids)}) AND createdAt >= ${since} GROUP BY DATE_FORMAT(createdAt, '%Y-%m-%d')`,
    db.$queryRaw`SELECT DATE_FORMAT(createdAt, '%Y-%m-%d') AS day, COUNT(*) AS total FROM sales_portfolio_tenancy WHERE partnerId = ${partnerId} AND propertyId IN (${Prisma.join(ids)}) AND createdAt >= ${since} GROUP BY DATE_FORMAT(createdAt, '%Y-%m-%d')`,
  ]) : [[], [], []];
  const dailyMap = (rows: any[]) => new Map<string, number>(rows.map((row: any) => [String(row.day), Number(row.total)]));
  const collectionDays = dailyMap(dailyPortfolio);
  const propertyDays = dailyMap(dailyProperty);
  const bookingDays = dailyMap(dailyBooking);
  const tenancyDays = dailyMap(dailyTenancy);
  const trend = Array.from({ length: days }, (_, index) => {
    const day = new Date(since.getTime() + index * 86_400_000).toISOString().slice(0, 10);
    return { day, collectionOpens: collectionDays.get(day) || 0, propertyOpens: propertyDays.get(day) || 0, bookings: bookingDays.get(day) || 0, reservations: tenancyDays.get(day) || 0 };
  });
  const [visits, portfolioOpens, opens, referred, allBookings, referredTenancies, allTenancies] = await Promise.all([
    db.salesPortfolioVisit.count({ where: { partnerId, firstOpenedAt: { gte: since } } }),
    db.salesPortfolioOpen.count({ where: { partnerId, openedAt: { gte: since } } }),
    db.salesPortfolioPropertyOpen.groupBy({ by: ["propertyId"], where: { partnerId, propertyId: { in: ids }, openedAt: { gte: since } }, _count: { id: true } }),
    db.salesPortfolioBooking.findMany({ where: { partnerId, propertyId: { in: ids }, createdAt: { gte: since } }, select: { bookingId: true, propertyId: true } }),
    ids.length ? db.booking.groupBy({ by: ["propertyId", "status"], where: { propertyId: { in: ids }, createdAt: { gte: since } }, _count: { id: true } }) : [],
    db.salesPortfolioTenancy.findMany({ where: { partnerId, propertyId: { in: ids }, createdAt: { gte: since } }, select: { tenancyId: true, propertyId: true } }),
    ids.length ? db.tenancy.groupBy({ by: ["propertyId"], where: { propertyId: { in: ids }, createdAt: { gte: since } }, _count: { id: true } }) : [],
  ]);
  // First-touch source is fixed when the anonymous visit begins. Subsequent
  // opens from another channel do not rewrite the source of a booking.
  const sourceOpens = await db.$queryRaw`SELECT COALESCE(v.source, 'direct') AS source, COUNT(*) AS total FROM sales_portfolio_open o JOIN sales_portfolio_visit v ON v.id = o.visitId WHERE o.partnerId = ${partnerId} AND o.openedAt >= ${since} GROUP BY COALESCE(v.source, 'direct')`;
  const [sourceProperties, sourceBookings, sourceReservations] = ids.length ? await Promise.all([
    db.$queryRaw`SELECT COALESCE(v.source, 'direct') AS source, COUNT(*) AS total FROM sales_portfolio_property_open p JOIN sales_portfolio_visit v ON v.id = p.visitId WHERE p.partnerId = ${partnerId} AND p.propertyId IN (${Prisma.join(ids)}) AND p.openedAt >= ${since} GROUP BY COALESCE(v.source, 'direct')`,
    db.$queryRaw`SELECT COALESCE(v.source, 'direct') AS source, COUNT(*) AS total FROM sales_portfolio_booking b JOIN sales_portfolio_visit v ON v.id = b.visitId WHERE b.partnerId = ${partnerId} AND b.propertyId IN (${Prisma.join(ids)}) AND b.createdAt >= ${since} GROUP BY COALESCE(v.source, 'direct')`,
    db.$queryRaw`SELECT COALESCE(v.source, 'direct') AS source, COUNT(*) AS total FROM sales_portfolio_tenancy t JOIN sales_portfolio_visit v ON v.id = t.visitId WHERE t.partnerId = ${partnerId} AND t.propertyId IN (${Prisma.join(ids)}) AND t.createdAt >= ${since} GROUP BY COALESCE(v.source, 'direct')`,
  ]) : [[], [], []];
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
    const outcome = ["ACTIVE", "ENDING"].includes(status) ? "active" : ["CLOSED", "COMPLETED"].includes(status) ? "closed" : ["CANCELLED", "CANCELED", "EXPIRED", "DECLINED"].includes(status) ? "cancelled" : "requested";
    tenancyTotals[outcome]++;
    const perProperty = tenancyByProperty.get(row.propertyId) || { requested: 0, active: 0, closed: 0, cancelled: 0 };
    perProperty[outcome]++;
    tenancyByProperty.set(row.propertyId, perProperty);
  }
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    url: `${publicOrigin()}/public/sales-partner/${encodeURIComponent(partner?.distributionCode || "")}`,
    days,
    summary: { properties: properties.length, portfolioOpens, visitorSessions: visits, propertyOpens: opens.reduce((n: number, row: any) => n + Number(row._count.id || 0), 0), referredBookings: referred.length, referredReservations: referredTenancies.length, ...totals, tenancy: tenancyTotals },
    sources: [...bySource.values()].sort((a, b) => b.opens - a.opens || a.source.localeCompare(b.source)),
    trend,
    properties: properties.map((p: any) => ({
      id: p.id, ref: propertyRef(p.id), title: p.title, place: p.city || p.regionName || null,
      rentalMode: p.rentalMode === "LONG_STAY" ? "LONG_STAY" : "NIGHTLY",
      earningStatus: p.salesAttributions.some((a: any) => a.status === "ACTIVE") ? "ACTIVE" : "VERIFIED",
      opens: Number(opensByProperty.get(p.id)?._count.id || 0),
      referredBookings: referredByProperty.get(p.id) || { completed: 0, confirmed: 0, unfinished: 0, cancelled: 0 },
      allBookings: allByProperty.get(p.id) || 0,
      referredReservations: tenancyByProperty.get(p.id) || { requested: 0, active: 0, closed: 0, cancelled: 0 },
      allReservations: allTenanciesByProperty.get(p.id) || 0,
    })),
  });
}));

export { publicRouter as publicSalesDistributionRouter, partnerRouter as salesDistributionRouter };
