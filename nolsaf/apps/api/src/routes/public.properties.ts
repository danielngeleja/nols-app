import { Router } from "express";
import { currentLongStayRates, depositForRent, rentForTerm, publicLongStayPrice, publicLongStayView, todayInEat } from "../lib/longStay/listing.js";
import { publicInspectionReport } from "../lib/longStay/inspection.js";
import { publicAddonOffer } from "../lib/longStay/addon.js";
import { toBrowseCard } from "../lib/publicPropertyDto.js";
import { furnishingCard } from "../lib/longStay/furnishing.js";
import { effectiveRoomSelectionCode, roomsSpecEntries } from "../lib/roomSelectionCode.js";
import { addonLines, addonLineFor, addonRoomLabel, termsForLine, addonOnSale, MONTHLY_ON_SALE_WHERE } from "../lib/longStay/leaseBlock.js";
import { isLongStayCurrency, LONG_STAY_MAX_TERM_MONTHS, LONG_STAY_TERM_MONTHS, longStayOpen } from "../lib/longStay/fees.js";
import { extractPublicKeyFromSlug } from "../lib/publicPropertyKey.js";
import type { RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { homePlaces } from "../lib/homePlaces.js";
import { nightlyPriceOptions, serviceTagSet, toPublicCard, toPublicDetail } from "../lib/publicPropertyDto.js";
import { publicEventHireView, publicEventMultiDayEstimates } from "../lib/eventHirePublic.js";
import { Prisma } from "@prisma/client";
import QRCode from "qrcode";
import { homeUnits, parseSize, sizeBucket } from "../lib/homeSizes.js";
import { withCache, cacheKeys, cacheTags, measureTime, publicCacheKey } from "../lib/performance.js";
import { REAL_BOOKING_STATUSES } from "../lib/bookingStatus.js";
import { calculateAvailability } from "../lib/availabilityCalculator.js";
import { freeRoomsOf, freeStays, parseStayDates, STAY_AVAILABILITY_SELECT, type StayAvailability } from "../lib/stayAvailability.js";
import { publicAvailabilityRoomFilter } from "../lib/publicAvailabilityFilter.js";
import { signPropertyVerificationToken, verifyPropertyVerificationToken } from "../lib/propertyVerificationToken.js";
import {
  certificateChecklist,
  certificateFingerprint,
  certificateLocation,
  certificateReference,
  reviewerCode,
} from "../lib/propertyCertificate.js";
import { buildMenuUrl } from "../lib/nrmsOrderPoints.js";
import { rateLimitWithRedis } from "../lib/redisRateLimitStore.js";
import { generateLongStayPaymentGuidePdf } from "../lib/pdfDocuments.js";
import { asyncHandler } from "../middleware/errorHandler.js";

/**
 * Certificate lookups are signature-gated, so this is about protecting the
 * database from a scripted replay rather than about guessing: an invalid token
 * is rejected before any query, a valid one hits a join every time.
 */
const limitPropertyCertificate = rateLimitWithRedis({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { ok: false, error: "Too many requests" },
});

const limitPaymentGuide = rateLimitWithRedis({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});

// A search with dates checks every matching stay's calendar, so it costs more than plain browsing.
const limitDatedSearch = rateLimitWithRedis({
  windowMs: 60_000,
  limit: process.env.NODE_ENV === "production" ? 120 : 10_000,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many searches. Please wait a moment." },
  skip: (req) => !req.query.checkIn,
});

const router = Router();
const DEFAULT_PROPERTY_VERIFICATION_METHOD = "Site visit and listing review";

const HOME_PROPERTY_TYPE_CARDS = [
  { key: "HOTEL" },
  { key: "LODGE" },
  { key: "APARTMENT" },
  { key: "VILLA" },
  { key: "GUEST_HOUSE" },
  { key: "BUNGALOW" },
  { key: "CABIN" },
  { key: "HOMESTAY" },
  { key: "CONDO" },
  { key: "HOUSE" },
] as const;

// The home page now reads `places`; these counts stay for pages opened before that change.
const HOME_FEATURED_DESTINATIONS = [
  { city: "Dar es Salaam", filterParam: "region" },
  { city: "Kilimanjaro", filterParam: "region" },
  { city: "Zanzibar", filterParam: "region" },
  { city: "Arusha", filterParam: "region" },
  { city: "Mwanza", filterParam: "region" },
  { city: "Dodoma", filterParam: "region" },
] as const;

function isMysqlSortMemoryError(err: any) {
  const code = err?.cause?.originalCode ?? err?.cause?.code ?? err?.code;
  const msg = err?.cause?.originalMessage ?? err?.message;
  return String(code) === "1038" || /Out of sort memory/i.test(String(msg || ""));
}

function parseIntOrUndefined(v: any) {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function parseFloatOrUndefined(v: any) {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function resolveWebOrigin(req?: any): string {
  const configured = [
    process.env.WEB_ORIGIN,
    process.env.FRONTEND_URL,
    process.env.APP_ORIGIN,
    process.env.APP_URL,
    process.env.NEXT_PUBLIC_APP_URL,
  ];
  for (const value of configured) {
    const raw = String(value || "").trim().replace(/\/+$/, "");
    if (raw) return raw;
  }
  const proto = String(req?.headers?.["x-forwarded-proto"] || req?.protocol || "http").split(",")[0].trim();
  const host = String(req?.headers?.["x-forwarded-host"] || req?.headers?.host || "localhost:3000").split(",")[0].trim();
  return `${proto}://${host}`.replace(/\/+$/, "");
}

function parseCsv(v: any): string[] {
  if (!v) return [];
  if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean);
  return String(v)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function expandPropertyTypeFilters(types: string[]): string[] {
  const aliases = new Set<string>();
  for (const raw of types) {
    const value = String(raw || "").trim();
    if (!value) continue;

    const spaced = value.replace(/_/g, " ").trim();
    const titled = spaced
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());

    aliases.add(value);
    aliases.add(value.toUpperCase());
    aliases.add(value.toLowerCase());
    aliases.add(spaced);
    aliases.add(spaced.toUpperCase());
    aliases.add(spaced.toLowerCase());
    aliases.add(titled);
  }
  return Array.from(aliases).filter(Boolean);
}

function toTitleLocation(value: string): string {
  return value
    .toLowerCase()
    .split(" ")
    .filter(Boolean)
    .map((part) => (part === "es" ? "es" : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(" ");
}

function expandLocationAliases(value: string): string[] {
  const raw = String(value || "").trim();
  if (!raw) return [];

  const spaced = raw.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  const dashed = spaced.replace(/\s+/g, "-");
  const compact = spaced.replace(/\s+/g, "");
  const title = toTitleLocation(spaced);
  const aliases = new Set<string>([
    raw,
    raw.toUpperCase(),
    raw.toLowerCase(),
    spaced,
    spaced.toUpperCase(),
    spaced.toLowerCase(),
    dashed,
    dashed.toUpperCase(),
    dashed.toLowerCase(),
    compact,
    compact.toUpperCase(),
    compact.toLowerCase(),
    title,
  ]);

  if (spaced.toLowerCase() === "dar es salaam") {
    aliases.add("Dar es Salaam");
    aliases.add("DAR-ES-SALAAM");
    aliases.add("Dar-es-Salaam");
    aliases.add("DSM");
  }

  return Array.from(aliases).filter(Boolean);
}

function locationContainsClauses(field: "regionName" | "city" | "district" | "ward" | "street", value: string) {
  return expandLocationAliases(value).map((alias) => ({ [field]: { contains: alias } }));
}

function parseAmenities(v: any): string[] {
  const out = parseCsv(v);
  // cap to avoid abuse
  return out.slice(0, 50);
}


function bboxFromKm(lat: number, lng: number, radiusKm: number) {
  // Very good approximation for small radii.
  const kmPerDegLat = 111.32;
  const dLat = radiusKm / kmPerDegLat;
  const cos = Math.cos((lat * Math.PI) / 180);
  const kmPerDegLng = kmPerDegLat * Math.max(0.15, cos);
  const dLng = radiusKm / kmPerDegLng;
  // The edges stand on a one-kilometre grid: with exact ones, moving the search
  // a few metres at a time shows precisely where a private home is.
  const down = (degrees: number) => Math.floor(degrees * 100) / 100, up = (degrees: number) => Math.ceil(degrees * 100) / 100;
  return {
    minLat: down(lat - dLat),
    maxLat: up(lat + dLat),
    minLng: down(lng - dLng),
    maxLng: up(lng + dLng),
  };
}

/**
 * Batch-resolve the primary image URL for a list of property IDs using
 * the same 3-tier COALESCE used in the raw-SQL browse paths:
 *   Tier 1 — thumbnailUrl from property_images WHERE status IN (READY, PROCESSING)
 *   Tier 2 — any url from property_images (catches PENDING / no-status rows)
 *   Tier 3 — JSON_EXTRACT(photos, '$[0]') legacy fallback
 *
 * This is the permanent fix for images disappearing when filters are active.
 * The filtered code path previously used a Prisma relation that only included
 * READY/PROCESSING images, so any property whose images were still PENDING
 * would silently fall back to the photos JSON field, which is often empty or
 * contains base64 data URIs that are rejected by isRenderablePublicImageUrl.
 */
async function batchResolvePrimaryImages(ids: number[]): Promise<Map<number, string | null>> {
  if (ids.length === 0) return new Map();
  try {
    const rows = (await prisma.$queryRaw(
      Prisma.sql`
        SELECT p.id,
          COALESCE(
            -- The owner's chosen cover: photos[0], when it is a real web URL
            CASE
              WHEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]')) LIKE 'http%'
              THEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]'))
              ELSE NULL
            END,
            (SELECT pi.thumbnailUrl FROM \`property_images\` pi
              WHERE pi.propertyId = p.id
                AND pi.status IN ('READY','PROCESSING')
                AND pi.thumbnailUrl IS NOT NULL
              ORDER BY pi.id ASC LIMIT 1),
            (SELECT pi.url FROM \`property_images\` pi
              WHERE pi.propertyId = p.id
                AND pi.url IS NOT NULL
              ORDER BY pi.id ASC LIMIT 1),
            (SELECT legacy.url
              FROM JSON_TABLE(
                p.photos,
                '$[*]' COLUMNS (
                  photoOrder FOR ORDINALITY,
                  url VARCHAR(2048) PATH '$'
                )
              ) legacy
              WHERE legacy.url IS NOT NULL
                AND legacy.url <> ''
                AND legacy.url NOT LIKE 'data:%'
                AND legacy.url NOT LIKE 'blob:%'
                AND legacy.url NOT LIKE 'file:%'
              ORDER BY legacy.photoOrder ASC
              LIMIT 1)
          ) AS primaryImage
        FROM \`property\` p
        WHERE p.id IN (${Prisma.join(ids)})
      `
    )) as Array<{ id: number; primaryImage: string | null }>;
    return new Map<number, string | null>(
      (rows || []).map((r) => [Number(r.id), r.primaryImage ?? null])
    );
  } catch {
    // If the batch query fails (e.g. property_images table not yet migrated),
    // return an empty map — toPublicCard will fall back to pickImages(photos).
    return new Map();
  }
}

/**
 * Guest rating for each card: average and count over reviews guests can see.
 * A property without reviews gets rating null, so the card shows nothing
 * rather than a misleading zero. Fail-soft: a failed lookup only drops ratings.
 */
async function attachReviewRatings<T extends { id: number }>(cards: T[]): Promise<Array<T & { rating: { average: number; count: number } | null }>> {
  const ids = cards.map((c) => Number(c.id)).filter((n) => Number.isFinite(n) && n > 0);
  let byId = new Map<number, { average: number; count: number }>();
  if (ids.length) {
    try {
      const rows = await prisma.propertyReview.groupBy({
        by: ["propertyId"],
        where: { propertyId: { in: ids }, isPublished: true, isHidden: false },
        _avg: { rating: true },
        _count: { _all: true },
      });
      byId = new Map(
        (rows as any[])
          .filter((r) => r._count?._all > 0 && r._avg?.rating)
          .map((r) => [Number(r.propertyId), { average: Number(Number(r._avg.rating).toFixed(1)), count: Number(r._count._all) }]),
      );
    } catch {
      byId = new Map();
    }
  }
  return cards.map((c) => ({ ...c, rating: byId.get(Number(c.id)) ?? null }));
}

/** Merge a primaryImage map into an items array (mutates each item in-place). */
function applyPrimaryImages(items: any[], imgMap: Map<number, string | null>): any[] {
  if (imgMap.size === 0) return items;
  return items.map((p: any) => ({ ...p, primaryImage: imgMap.get(Number(p.id)) ?? null }));
}

async function resolveLegacyPhotoUrls(propertyId: number, limit = 24): Promise<string[]> {
  try {
    const rows = (await prisma.$queryRaw(
      Prisma.sql`
        SELECT legacy.url
        FROM \`property\` p
        JOIN JSON_TABLE(
          p.photos,
          '$[*]' COLUMNS (
            photoOrder FOR ORDINALITY,
            url VARCHAR(2048) PATH '$'
          )
        ) legacy
        WHERE p.id = ${propertyId}
          AND legacy.url IS NOT NULL
          AND legacy.url <> ''
          AND legacy.url NOT LIKE 'data:%'
          AND legacy.url NOT LIKE 'blob:%'
          AND legacy.url NOT LIKE 'file:%'
        ORDER BY legacy.photoOrder ASC
        LIMIT ${Math.max(1, Math.min(48, limit))}
      `
    )) as Array<{ url: string | null }>;

    return (rows || [])
      .map((row) => (typeof row.url === "string" ? row.url.trim() : ""))
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * GET /api/public/properties
 * Public browse/search endpoint for APPROVED properties only.
 */
type MatchedUnits = Map<number, { bedrooms: number; price: number | null }>;

async function browseCards(rows: Array<any>, monthlySearch: boolean, matchedRents?: Map<number, number>, matchedUnits?: MatchedUnits) {
  const ids = rows.map((row) => Number(row.id));
  if (!ids.length) return attachReviewRatings(rows.map(toPublicCard));

  const [terms, inspections] = await Promise.all([
    prisma.longStayListing.findMany({
      where: { propertyId: { in: ids }, OR: [{ kind: "HOME" }, { kind: "ADDON", addonStatus: "APPROVED" }] },
      select: {
        propertyId: true, monthlyRent: true, currency: true, kind: true, addonStatus: true,
        furnished: true, roomCode: true, maxLeases: true, addonRooms: true, residencyRules: true,
      },
    }),
    prisma.longStayInspection.findMany({
      where: { propertyId: { in: ids }, status: "PASSED", validUntil: { gte: new Date(`${todayInEat()}T00:00:00Z`) } },
      select: { propertyId: true },
    }),
  ]);
  const byProperty = new Map<number, (typeof terms)[number]>(terms.map((row) => [row.propertyId, row] as const));
  const inspected = new Set(inspections.map((row) => row.propertyId));
  return attachReviewRatings(rows.flatMap(row => {
    const terms = byProperty.get(Number(row.id));
    const rent = matchedRents?.get(Number(row.id));
    const offer = terms && {
      ...terms, ...(rent ? { monthlyRent: new Prisma.Decimal(rent) } : {}),
      furnishing: terms.furnished
        ? furnishingCard(row.roomsSpec, terms.furnished, addonLines(terms)?.map(line => line.roomCode), (terms.residencyRules as any)?.monthlyAmenities)
        : null,
    };
    const card = toBrowseCard(row, offer, inspected.has(Number(row.id)), monthlySearch);
    const unit = matchedUnits?.get(Number(row.id));
    if (!card || !unit) return card ? [card] : [];
    // The size they asked for, at that size's price, not the cheapest thing at the address.
    return [{ ...card, matchedBedrooms: unit.bedrooms, basePrice: card.rentalMode === "NIGHTLY" ? unit.price ?? card.basePrice : card.basePrice }];
  }));
}

const listPublicProperties: RequestHandler = async (req, res) => {
  const q = String((req.query as any)?.q ?? "").trim();
  const region = String((req.query as any)?.region ?? "").trim();
  const district = String((req.query as any)?.district ?? "").trim();
  const ward = String((req.query as any)?.ward ?? "").trim();
  const street = String((req.query as any)?.street ?? "").trim();
  const city = String((req.query as any)?.city ?? "").trim();
  const types = parseCsv((req.query as any)?.types ?? (req.query as any)?.type);
  const typeFilters = expandPropertyTypeFilters(types);
  const amenities = parseAmenities((req.query as any)?.amenities ?? (req.query as any)?.services);
  const nearbyServices = parseCsv((req.query as any)?.nearbyServices);
  const paymentModes = parseCsv((req.query as any)?.paymentModes);
  const freeCancellation = String((req.query as any)?.freeCancellation ?? "").trim();
  const groupStay = String((req.query as any)?.groupStay ?? "").trim();

  const tourismSiteSlug = String((req.query as any)?.tourismSiteSlug ?? (req.query as any)?.tourismSite ?? "").trim();
  const parkPlacementRaw = String((req.query as any)?.parkPlacement ?? "").trim();
  const parkPlacement = parkPlacementRaw === "INSIDE" || parkPlacementRaw === "NEARBY" ? parkPlacementRaw : "";

  const minPrice = parseIntOrUndefined((req.query as any)?.minPrice);
  const maxPrice = parseIntOrUndefined((req.query as any)?.maxPrice);
  const guests = parseIntOrUndefined((req.query as any)?.guests);
  const nearLat = parseFloatOrUndefined((req.query as any)?.nearLat);
  const nearLng = parseFloatOrUndefined((req.query as any)?.nearLng);
  const radiusKm = Math.min(100, Math.max(1, parseFloatOrUndefined((req.query as any)?.radiusKm) ?? 15));

  const page = Math.max(1, parseIntOrUndefined((req.query as any)?.page) ?? 1);
  const pageSize = Math.min(50, Math.max(1, parseIntOrUndefined((req.query as any)?.pageSize) ?? 20));
  const skip = (page - 1) * pageSize;

  const sort = String((req.query as any)?.sort ?? "newest");
  const priceDirection = sort === "price_asc" ? "asc" : sort === "price_desc" ? "desc" : null;
  const hasPriceRange = minPrice !== undefined || maxPrice !== undefined;
  const rental = req.query.rental === "long-stay" ? "LONG_STAY"
    : req.query.rental === "all" && !hasPriceRange && !priceDirection ? null : "NIGHTLY";
  const rentalClause = rental ? Prisma.sql` AND rentalMode = ${rental}` : Prisma.empty;
  const qualifiedRentalClause = rental ? Prisma.sql` AND p.rentalMode = ${rental}` : Prisma.empty;
  const isLongStay = rental === "LONG_STAY";
  const currencyParam = String(req.query.rentCurrency ?? "").trim().toUpperCase();
  const rentCurrency = isLongStay && isLongStayCurrency(currencyParam) ? currencyParam : undefined;
  const furnishingParam = String(req.query.furnishing ?? "");
  const furnishing = isLongStay && ["FURNISHED", "SEMI", "UNFURNISHED"].includes(furnishingParam) ? furnishingParam : undefined;
  const bedroomsParam = Number(req.query.minBedrooms);
  const minBedrooms = isLongStay && Number.isInteger(bedroomsParam) && bedroomsParam > 0 ? bedroomsParam : undefined;
  const size = parseSize(req.query.bedrooms);
  const wantsSizes = req.query.sizes === "1";
  const monthsParam = Number(req.query.leaseMonths);
  const leaseMonths = isLongStay && Number.isInteger(monthsParam)
    && monthsParam >= LONG_STAY_TERM_MONTHS[0] && monthsParam <= LONG_STAY_MAX_TERM_MONTHS ? monthsParam : undefined;
  const noDeposit = isLongStay && req.query.noDeposit === "true";
  const inspectedOn = isLongStay && req.query.inspectedOnly === "true" ? todayInEat() : undefined;
  // Dates only mean something for stays sold by the night; monthly homes are asked for, not booked.
  const stayDates = isLongStay ? null : parseStayDates(req.query.checkIn, req.query.checkOut);
  if (stayDates === "invalid") return res.status(400).json({ error: "invalid_dates" });
  const hasLongStayFilters = Boolean(rentCurrency || furnishing || minBedrooms || leaseMonths || noDeposit || inspectedOn);

  const where: any = {
    status: "APPROVED",
    ...(isLongStay ? { AND: [MONTHLY_ON_SALE_WHERE] } : rental ? { rentalMode: rental } : {}),
  };

  // IMPORTANT: Do not filter via relation `tourismSite.slug` here.
  // Prisma will generate a JOIN which can trigger MariaDB/MySQL "Out of sort memory" errors
  // for otherwise simple list queries. Resolve the slug to an id first, then filter on the
  // indexed Property.tourismSiteId column.
  if (tourismSiteSlug) {
    try {
      const site = await prisma.tourismSite.findUnique({
        where: { slug: tourismSiteSlug },
        select: { id: true },
      });
      if (!site) return res.json({ items: [], total: 0, page, pageSize });
      where.tourismSiteId = site.id;
    } catch (e: any) {
      // If DB migrations haven't been applied yet (missing TourismSite table), fail soft.
      if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2021" || e.code === "P2022")) {
        return res.json({ items: [], total: 0, page, pageSize, warning: "db_not_migrated" });
      }
      throw e;
    }

    // When browsing a specific tourism site, only show properties that the owner explicitly
    // linked to that site AND marked as INSIDE/NEARBY.
    // If a specific parkPlacement is requested, honor it.
    where.parkPlacement = parkPlacement ? parkPlacement : { in: ["INSIDE", "NEARBY"] };
  }
  // Allow explicit placement filtering for general browse (no tourismSiteSlug)
  if (!tourismSiteSlug && parkPlacement) {
    where.parkPlacement = parkPlacement;
  }

  if (q) {
    where.OR = [
      { title: { contains: q } },
      { regionName: { contains: q } },
      { district: { contains: q } },
      { ward: { contains: q } },
      { city: { contains: q } },
      { street: { contains: q } },
    ];

    // A property may not mention a park by name (e.g. its title is "Riverside Lodge"),
    // but the owner may have linked it to a TourismSite (e.g. "Serengeti National Park")
    // and marked it as INSIDE/NEARBY. Resolve matching sites by name and surface those
    // properties too, so searching "Serengeti" or "Ngorongoro" finds them.
    try {
      const matchingSites = await prisma.tourismSite.findMany({
        where: { name: { contains: q } },
        select: { id: true },
      });
      if (matchingSites.length > 0) {
        where.OR.push({ tourismSiteId: { in: matchingSites.map((s) => s.id) } });
      }
    } catch (e: any) {
      // Fail soft if the TourismSite table isn't migrated yet.
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2021" || e.code === "P2022"))) {
        throw e;
      }
    }
  }

  if (region) {
    // Support regionId (e.g. "11") and regionName variants:
    // "Dar es Salaam", "DAR-ES-SALAAM", "dar-es-salaam", etc.
    where.AND = Array.isArray(where.AND) ? where.AND : [];
    where.AND.push({
      OR: [{ regionId: region }, ...locationContainsClauses("regionName", region)],
    });
  }
  if (district) {
    where.AND = Array.isArray(where.AND) ? where.AND : [];
    where.AND.push({ OR: locationContainsClauses("district", district) });
  }
  if (ward) {
    where.AND = Array.isArray(where.AND) ? where.AND : [];
    where.AND.push({ OR: locationContainsClauses("ward", ward) });
  }
  if (street) {
    where.AND = Array.isArray(where.AND) ? where.AND : [];
    where.AND.push({ OR: locationContainsClauses("street", street) });
  }
  if (city) {
    where.AND = Array.isArray(where.AND) ? where.AND : [];
    where.AND.push({ OR: locationContainsClauses("city", city) });
  }
  if (typeFilters.length > 0) where.type = { in: typeFilters };

  // Services filter: Property.services is Json (array of strings)
  // We implement "must include all selected tags" via JSON_CONTAINS (MySQL).
  // This avoids incorrect pagination that would happen with in-memory filtering.
  const serviceTags = [
    ...amenities,
    ...nearbyServices,
    ...paymentModes.map((m) => `Payment: ${m}`),
    ...(freeCancellation ? ["Free cancellation"] : []),
    ...(groupStay ? ["Group stay"] : []),
  ];
  if (serviceTags.length > 0) {
    try {
      // Matched in code, not with JSON_CONTAINS: current listings save services
      // as an object whose tags sit under `tags` (and older objects only carry
      // yes/no flags), which a top-level JSON_CONTAINS never sees. Every
      // selected tag must be present.
      const wanted = serviceTags.map((t) => t.trim().toLowerCase());
      const rows = await prisma.property.findMany({
        where: { status: "APPROVED", services: { not: Prisma.DbNull } } as any,
        select: { id: true, services: true },
      });
      const ids = rows
        .filter((p) => {
          const have = serviceTagSet(p.services);
          return wanted.every((t) => have.has(t));
        })
        .map((p) => p.id);
      // If no ids match, we can return early.
      if (ids.length === 0) return res.json({ items: [], total: 0, page, pageSize });
      where.id = { in: ids };
    } catch (e) {
      // If JSON filtering fails (e.g. DB not migrated yet), fail soft by returning no results
      console.error("[public.properties] services filter failed", e);
      return res.json({ items: [], total: 0, page, pageSize, warning: "services_filter_unavailable" });
    }
  }

  // Price filter: match the prices guests actually see and book. Many stays have
  // no basePrice and are priced per room in roomsSpec, so filtering the column
  // alone hid them even though their card showed a price inside the range.
  const matchedRents = new Map<number, number>();
  if (isLongStay) {
    if (rentCurrency || hasPriceRange || furnishing || leaseMonths || noDeposit) {
      where.longStayListing = { is: {
        ...(rentCurrency || hasPriceRange ? { currency: rentCurrency ?? "TZS" } : {}),
        ...(furnishing ? { furnished: furnishing } : {}),
        ...(leaseMonths ? {
          minTermMonths: { lte: leaseMonths },
          OR: [{ maxTermMonths: null }, { maxTermMonths: { gte: leaseMonths } }],
        } : {}),
        ...(noDeposit ? { securityDepositMonths: 0, securityDepositAmount: null } : {}),
      } };
    }
    if (minBedrooms || hasPriceRange) {
      // Bedrooms and rent must match the same rentable unit, before pagination.
      const candidates = await prisma.property.findMany({ where, select: {
        id: true, totalBedrooms: true, roomsSpec: true,
        longStayListing: { select: { roomCode: true, addonRooms: true, monthlyRent: true } },
      } });
      for (const p of candidates) {
        const listing = p.longStayListing;
        if (!listing) continue;
        const lines = addonLines(listing);
        const rooms = roomsSpecEntries(p.roomsSpec);
        for (const line of lines ?? [null]) {
          const rent = line?.monthlyRent ?? Number(listing.monthlyRent);
          if (rent < (minPrice ?? 0) || rent > (maxPrice ?? Infinity)) continue;
          const room: any = line && rooms.find((r: any) => effectiveRoomSelectionCode(r) === line.roomCode);
          const bedrooms = line ? room?.unitStyle === "UNIT" ? room.bedrooms?.length ?? 0 : 1 : p.totalBedrooms ?? 0;
          if (bedrooms < (minBedrooms ?? 0)) continue;
          matchedRents.set(p.id, Math.min(matchedRents.get(p.id) ?? Infinity, rent));
        }
      }
      if (!matchedRents.size) return res.json({ items: [], total: 0, page, pageSize });
      where.id = { in: [...matchedRents.keys()] };
    }
    if (inspectedOn) {
      where.longStayInspections = { some: { status: "PASSED", validUntil: { gte: new Date(`${inspectedOn}T00:00:00Z`) } } };
    }
  } else if (hasPriceRange) {
    const lo = minPrice ?? 0;
    const hi = maxPrice ?? Number.POSITIVE_INFINITY;
    const candidates = await prisma.property.findMany({
      where,
      select: { id: true, basePrice: true, roomsSpec: true },
    });
    const ids = candidates
      .filter((p) => nightlyPriceOptions(p).some((price) => price >= lo && price <= hi))
      .map((p) => p.id);
    if (ids.length === 0) return res.json({ items: [], total: 0, page, pageSize });
    where.id = { in: ids };
  }

  if (guests !== undefined) {
    // No limit written down is no limit, the same as at booking.
    where.AND = Array.isArray(where.AND) ? where.AND : [];
    where.AND.push({ OR: [{ maxGuests: { gte: guests } }, { maxGuests: null }, { maxGuests: 0 }] });
  }

  // Nearby filter (lat/lng required)
  if (typeof nearLat === "number" && typeof nearLng === "number") {
    const box = bboxFromKm(nearLat, nearLng, radiusKm);
    where.AND = Array.isArray(where.AND) ? where.AND : [];
    where.AND.push(
      { latitude: { not: null } },
      { longitude: { not: null } },
      { latitude: { gte: box.minLat, lte: box.maxLat } },
      { longitude: { gte: box.minLng, lte: box.maxLng } }
    );
  }

  // Dates: only stays with a room to sell for every night asked for.
  let free: Map<number, StayAvailability> | undefined;
  if (stayDates) {
    try {
      const candidates = await prisma.property.findMany({ where: { AND: [where, { rentalMode: "NIGHTLY" }] }, select: STAY_AVAILABILITY_SELECT });
      free = await freeStays(candidates, stayDates, guests);
    } catch (e) {
      console.error("[public.properties] dates filter failed", e);
      return res.status(500).json({ error: "availability_unavailable" });
    }
    if (!free.size) return res.json({ items: [], total: 0, page, pageSize, ...(wantsSizes ? { sizes: {} } : {}) });
    where.id = { in: [...free.keys()] };
  }

  // Bedrooms: match the unit itself, so size and price belong to the same home.
  // `sizes` says how many places have each size, for the choices on the page.
  const matchedUnits: MatchedUnits = new Map();
  let sizes: Record<string, number> | undefined;
  let idsByPrice: number[] | undefined;
  if (size !== undefined || wantsSizes) {
    const candidates = await prisma.property.findMany({ where, select: {
      id: true, rentalMode: true, basePrice: true, totalBedrooms: true, roomsSpec: true,
      longStayListing: { select: { roomCode: true, addonRooms: true, monthlyRent: true } },
    } });
    const lo = minPrice ?? 0, hi = maxPrice ?? Infinity;
    sizes = {};
    for (const p of candidates) {
      let units = homeUnits(p);
      if (isLongStay) {
        const listing = p.longStayListing;
        const lines = listing ? addonLines(listing) : null;
        const rooms = roomsSpecEntries(p.roomsSpec);
        units = lines
          ? lines.flatMap((line) => {
              const room = rooms.find((r: any) => effectiveRoomSelectionCode(r) === line.roomCode);
              return room ? homeUnits({ roomsSpec: [room], totalBedrooms: rooms.length === 1 ? p.totalBedrooms : null }).map((unit) => ({ ...unit, price: line.monthlyRent })) : [];
            })
          : units.slice(0, 1).map((unit) => ({ ...unit, price: Number(listing?.monthlyRent) || null }));
      }
      const answer = free?.get(p.id);
      if (answer) units = units.filter((unit) => freeRoomsOf(answer, unit.code, p.roomsSpec) !== 0);
      if (hasPriceRange) units = units.filter((unit) => unit.price != null && unit.price >= lo && unit.price <= hi);
      for (const bucket of new Set(units.map((unit) => sizeBucket(unit.bedrooms)))) sizes[bucket] = (sizes[bucket] ?? 0) + 1;
      if (size === undefined) continue;
      const best = units.filter((unit) => sizeBucket(unit.bedrooms) === size).sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity))[0];
      if (!best) continue;
      matchedUnits.set(p.id, best);
      if (isLongStay && best.price != null) matchedRents.set(p.id, best.price);
    }
    if (size !== undefined) {
      if (!matchedUnits.size) return res.json({ items: [], total: 0, page, pageSize, ...(wantsSizes ? { sizes } : {}) });
      where.id = { in: [...matchedUnits.keys()] };
      if (priceDirection && !isLongStay) {
        const turn = priceDirection === "asc" ? 1 : -1;
        idsByPrice = [...matchedUnits].sort(([idA, a], [idB, b]) => a.price == null || b.price == null
          ? Number(a.price == null) - Number(b.price == null) || idB - idA
          : (a.price - b.price) * turn || idB - idA).map(([id]) => id).slice(skip, skip + pageSize);
      }
    }
  }

  const orderBy: any[] = [];
  // NOTE: Avoid MySQL "Out of sort memory" errors on large tables by sorting on indexed PK.
  // "newest" is approximated by highest id (monotonic in our schema).
  if (priceDirection && rental === "LONG_STAY") orderBy.push({ longStayListing: { currency: "asc" } }, { longStayListing: { monthlyRent: priceDirection } }, { id: "desc" });
  else if (priceDirection) orderBy.push({ basePrice: priceDirection }, { id: "desc" });
  else orderBy.push({ id: "desc" });

  try {
    // Generate cache key from query parameters
    const cacheKey = cacheKeys.propertyList({
      q, region, district, ward, city, street,
      types, amenities, nearbyServices, paymentModes,
      freeCancellation, groupStay,
      tourismSiteSlug, parkPlacement,
      minPrice, maxPrice, guests,
      nearLat, nearLng, radiusKm,
      page, pageSize, sort, rental,
      ...(size !== undefined ? { size } : {}),
      // Keyed by what is free now, not by the dates, so a room that sells drops out at once.
      ...(free ? { free: [...free.keys()].sort((a, b) => a - b), dated: [req.query.checkIn, req.query.checkOut] } : {}),
      ...(hasLongStayFilters ? { rentCurrency, furnishing, minBedrooms, leaseMonths, noDeposit, inspectedOn } : {}),
    });

    const { result, duration } = await measureTime('public.properties.list', async () => {
      return await withCache(
        cacheKey,
        async () => {
          let items: any[] = [];
          let total = 0;

          try {
            const isParkBrowse =
              !isLongStay && !hasLongStayFilters && size === undefined && !stayDates &&
              !!tourismSiteSlug &&
              !q &&
              !region &&
              !district &&
              !ward &&
              !street &&
              !city &&
              !parkPlacement &&
              serviceTags.length === 0 &&
              minPrice === undefined &&
              maxPrice === undefined &&
              guests === undefined &&
              !(typeof nearLat === "number" && typeof nearLng === "number") &&
              sort !== "price_asc" &&
              sort !== "price_desc";

            const isSimpleBrowse =
              !isLongStay && !hasLongStayFilters && size === undefined && !stayDates &&
              !q &&
              !region &&
              !district &&
              !ward &&
              !street &&
              !city &&
              !tourismSiteSlug &&
              !parkPlacement &&
              serviceTags.length === 0 &&
              minPrice === undefined &&
              maxPrice === undefined &&
              guests === undefined &&
              !(typeof nearLat === "number" && typeof nearLng === "number") &&
              sort !== "price_asc" &&
              sort !== "price_desc";

            const isLatestApprovedTypeBrowse =
              !isLongStay && !hasLongStayFilters && size === undefined && !stayDates &&
              sort === "latest_approved" &&
              types.length > 0 &&
              !q &&
              !region &&
              !district &&
              !ward &&
              !street &&
              !city &&
              !tourismSiteSlug &&
              !parkPlacement &&
              serviceTags.length === 0 &&
              minPrice === undefined &&
              maxPrice === undefined &&
              guests === undefined &&
              !(typeof nearLat === "number" && typeof nearLng === "number");

            if (isLatestApprovedTypeBrowse) {
              const rows = (await prisma.$queryRaw(
                Prisma.sql`
                  SELECT
                    p.id, p.nrmsBookingKey, p.title, p.type, p.parkPlacement, p.regionName, p.rentalMode,
                    p.district, p.ward, p.street, p.city, p.country,
                    p.services, p.basePrice, p.currency, p.roomsSpec,
                    p.maxGuests, p.totalBedrooms, p.totalBathrooms,
                    COALESCE(
                      -- The owner's chosen cover: photos[0], when it is a real web URL
                      CASE
                        WHEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]')) LIKE 'http%'
                        THEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]'))
                        ELSE NULL
                      END,
                      (SELECT pi.thumbnailUrl FROM \`property_images\` pi
                        WHERE pi.propertyId = p.id
                          AND pi.status IN ('READY','PROCESSING')
                          AND pi.thumbnailUrl IS NOT NULL
                        ORDER BY pi.id ASC LIMIT 1),
                      (SELECT pi.url FROM \`property_images\` pi
                        WHERE pi.propertyId = p.id
                          AND pi.url IS NOT NULL
                        ORDER BY pi.id ASC LIMIT 1),
                      CASE
                        WHEN JSON_EXTRACT(p.photos, '$[0]') IS NOT NULL
                          AND JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]')) != ''
                        THEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]'))
                        ELSE NULL
                      END
                    ) AS primaryImage
                  FROM \`property\` p
                  LEFT JOIN (
                    SELECT entityId, MAX(createdAt) AS approvedAt
                    FROM \`auditlog\` FORCE INDEX (\`idx_AuditLog_entity_entityId_id\`)
                    WHERE entity = 'PROPERTY'
                      AND action IN ('PROPERTY_APPROVE', 'PROPERTY_UNSUSPEND')
                    GROUP BY entityId
                  ) latestApproval ON latestApproval.entityId = p.id
                  WHERE p.status = 'APPROVED'
                    ${qualifiedRentalClause}
                    AND p.type IN (${Prisma.join(typeFilters.map((t) => Prisma.sql`${t}`))})
                  ORDER BY COALESCE(latestApproval.approvedAt, p.updatedAt, p.createdAt) DESC, p.id DESC
                  LIMIT ${pageSize} OFFSET ${skip}
                `
              )) as any[];

              items = rows || [];
              total = await prisma.property.count({ where });
            } else if (isParkBrowse) {
              // Park/tourism-site browsing can still trigger MariaDB "Out of sort memory" even
              // with ORDER BY id when the optimizer chooses a non-PK index and then filesorts.
              // Use a PK-desc scan for ids and then hydrate rows.
              const tourismSiteId = Number(where.tourismSiteId);
              if (!Number.isFinite(tourismSiteId)) return { items: [], total: 0, page, pageSize };

              const typeClause = typeFilters.length
                ? Prisma.sql` AND type IN (${Prisma.join(typeFilters.map((t) => Prisma.sql`${t}`))})`
                : Prisma.empty;

              const placementClause = parkPlacement
                ? Prisma.sql` AND parkPlacement = ${parkPlacement}`
                : Prisma.sql` AND parkPlacement IN ('INSIDE','NEARBY')`;

              const idsRows = (await prisma.$queryRaw(
                Prisma.sql`
                  SELECT id
                  FROM \`property\`
                  FORCE INDEX (PRIMARY)
                  WHERE status = 'APPROVED'
                    ${rentalClause}
                    AND tourismSiteId = ${tourismSiteId}
                    ${placementClause}
                    ${typeClause}
                  ORDER BY id DESC
                  LIMIT ${pageSize} OFFSET ${skip}
                `
              )) as Array<{ id: number }>;
              const ids = (idsRows || []).map((r) => Number(r.id)).filter((n) => Number.isFinite(n));

              // Use a single raw query instead of findMany to avoid fetching the
              // large photos JSON blob. JSON_EXTRACT pulls only the first photo URL.
              // We only return a non-base64 fallback to keep card responses lightweight.
              const [rows, cnt] = await Promise.all([
                ids.length
                  ? (prisma.$queryRaw(
                      Prisma.sql`
                        SELECT
                          p.id, p.nrmsBookingKey, p.title, p.type, p.parkPlacement, p.regionName, p.rentalMode,
                          p.district, p.ward, p.street, p.city, p.country,
                          p.services, p.basePrice, p.currency, p.roomsSpec,
                          p.maxGuests, p.totalBedrooms, p.totalBathrooms,
                          COALESCE(
                            -- The owner's chosen cover: photos[0], when it is a real web URL
                            CASE
                              WHEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]')) LIKE 'http%'
                              THEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]'))
                              ELSE NULL
                            END,
                            (SELECT pi.thumbnailUrl FROM \`property_images\` pi
                              WHERE pi.propertyId = p.id
                                AND pi.status IN ('READY','PROCESSING')
                                AND pi.thumbnailUrl IS NOT NULL
                              ORDER BY pi.id ASC LIMIT 1),
                            (SELECT pi.url FROM \`property_images\` pi
                              WHERE pi.propertyId = p.id
                                AND pi.url IS NOT NULL
                              ORDER BY pi.id ASC LIMIT 1),
                            -- Fall back to photos[0] from legacy JSON field
                            CASE 
                              WHEN JSON_EXTRACT(p.photos, '$[0]') IS NOT NULL 
                                AND JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]')) != ''
                              THEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]'))
                              ELSE NULL
                            END
                          ) AS primaryImage
                        FROM \`property\` p
                        WHERE p.id IN (${Prisma.join(ids)})
                      `
                    ) as Promise<any[]>)
                  : Promise.resolve([] as any[]),
                prisma.property.count({ where }),
              ]);

              const byId = new Map<number, any>((rows as any[]).map((r) => [Number(r.id), r]));
              items = ids.map((id) => byId.get(id)).filter(Boolean);
              total = cnt as number;
            } else if (isSimpleBrowse) {
              // MariaDB can throw "Out of sort memory" when it picks a non-PK index for filters
              // and then needs a filesort for ORDER BY. Force a PK scan (descending) and apply
              // filters as it scans until it collects enough ids.
              const typeClause = typeFilters.length
                ? Prisma.sql` AND type IN (${Prisma.join(typeFilters.map((t) => Prisma.sql`${t}`))})`
                : Prisma.empty;

              const idsRows = (await prisma.$queryRaw(
                Prisma.sql`
                  SELECT id
                  FROM \`property\`
                  FORCE INDEX (PRIMARY)
                  WHERE status = 'APPROVED'
                  ${rentalClause}
                  ${typeClause}
                  ORDER BY id DESC
                  LIMIT ${pageSize} OFFSET ${skip}
                `
              )) as Array<{ id: number }>;
              const ids = (idsRows || []).map((r) => Number(r.id)).filter((n) => Number.isFinite(n));

              // Use raw SQL to avoid fetching the large photos blob — JSON_EXTRACT(photos, '$[0]')
              // returns only the first photo URL without transferring all base64 image data.
              // Only non-base64 fallbacks are used so card responses stay lightweight.
              const [rows, cnt] = await Promise.all([
                ids.length
                  ? (prisma.$queryRaw(
                      Prisma.sql`
                        SELECT
                          p.id, p.nrmsBookingKey, p.title, p.type, p.parkPlacement, p.regionName, p.rentalMode,
                          p.district, p.ward, p.street, p.city, p.country,
                          p.services, p.basePrice, p.currency, p.roomsSpec,
                          p.maxGuests, p.totalBedrooms, p.totalBathrooms,
                          COALESCE(
                            -- The owner's chosen cover: photos[0], when it is a real web URL
                            CASE
                              WHEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]')) LIKE 'http%'
                              THEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]'))
                              ELSE NULL
                            END,
                            (SELECT pi.thumbnailUrl FROM \`property_images\` pi
                              WHERE pi.propertyId = p.id
                                AND pi.status IN ('READY','PROCESSING')
                                AND pi.thumbnailUrl IS NOT NULL
                              ORDER BY pi.id ASC LIMIT 1),
                            (SELECT pi.url FROM \`property_images\` pi
                              WHERE pi.propertyId = p.id
                                AND pi.url IS NOT NULL
                              ORDER BY pi.id ASC LIMIT 1),
                            -- Fall back to photos[0] from legacy JSON field
                            CASE 
                              WHEN JSON_EXTRACT(p.photos, '$[0]') IS NOT NULL 
                                AND JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]')) != ''
                              THEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]'))
                              ELSE NULL
                            END
                          ) AS primaryImage
                        FROM \`property\` p
                        WHERE p.id IN (${Prisma.join(ids)})
                      `
                    ) as Promise<any[]>)
                  : Promise.resolve([] as any[]),
                prisma.property.count({ where }),
              ]);

              const byId = new Map<number, any>((rows as any[]).map((r) => [Number(r.id), r]));
              items = ids.map((id) => byId.get(id)).filter(Boolean);
              total = cnt as number;
            } else {
              const [dbItems, cnt] = await Promise.all([
                prisma.property.findMany({
                  ...(idsByPrice ? { where: { id: { in: idsByPrice } } } : { where, skip, take: pageSize, orderBy }),
                  select: {
                    id: true,
                    nrmsBookingKey: true,
                    rentalMode: true,
                    title: true,
                    type: true,
                    parkPlacement: true,
                    regionName: true,
                    district: true,
                    ward: true,
                    street: true,
                    city: true,
                    country: true,
                    services: true,
                    basePrice: true,
                    currency: true,
                    roomsSpec: true,
                    maxGuests: true,
                    totalBedrooms: true,
                    totalBathrooms: true,
                  },
                }),
                prisma.property.count({ where }),
              ]);
              items = dbItems as any[];
              if (idsByPrice) items.sort((a, b) => idsByPrice.indexOf(a.id) - idsByPrice.indexOf(b.id));
              total = cnt as number;
              // Resolve primary images for all filtered results in one query.
              const imgMap = await batchResolvePrimaryImages(
                items.map((p: any) => Number(p.id)).filter((n: number) => Number.isFinite(n))
              );
              items = applyPrimaryImages(items, imgMap);
            }
          } catch (e) {
            if ((sort === "price_asc" || sort === "price_desc") && isMysqlSortMemoryError(e)) {
              console.warn("public.properties.list price sort exceeded DB sort memory; falling back to newest", e);
              const fallbackOrderBy = [{ id: "desc" }];
              const [fbItems, fbCnt] = await Promise.all([
                prisma.property.findMany({
                  where,
                  skip,
                  take: pageSize,
                  orderBy: fallbackOrderBy,
                  select: {
                    id: true,
                    nrmsBookingKey: true,
                    rentalMode: true,
                    title: true,
                    type: true,
                    parkPlacement: true,
                    regionName: true,
                    district: true,
                    ward: true,
                    street: true,
                    city: true,
                    country: true,
                    services: true,
                    basePrice: true,
                    currency: true,
                    roomsSpec: true,
                    maxGuests: true,
                    totalBedrooms: true,
                    totalBathrooms: true,
                  },
                }),
                prisma.property.count({ where }),
              ]);
              const fbImgMap = await batchResolvePrimaryImages(
                (fbItems as any[]).map((p: any) => Number(p.id)).filter((n: number) => Number.isFinite(n))
              );
              const fbItemsWithImages = applyPrimaryImages(fbItems as any[], fbImgMap);
              const dto = await browseCards(fbItemsWithImages, isLongStay, matchedRents, matchedUnits);
              return {
                items: dto,
                total: fbCnt as number,
                page,
                pageSize,
                warning: "price_sort_fallback_newest",
              };
            }

            // Fail-soft for environments where DB migrations aren't fully applied yet
            // (missing columns like ward/street or missing relations like images).
            console.warn("public.properties.list falling back to minimal select", e);

            const [minItems, minCnt] = await Promise.all([
              prisma.property.findMany({
                where,
                skip,
                take: pageSize,
                orderBy,
                select: {
                  id: true,
                  nrmsBookingKey: true,
                  rentalMode: true,
                  title: true,
                  type: true,
                  parkPlacement: true,
                  regionName: true,
                  district: true,
                  city: true,
                  country: true,
                  services: true,
                  basePrice: true,
                  currency: true,
                  roomsSpec: true,
                  maxGuests: true,
                  totalBedrooms: true,
                  totalBathrooms: true,
                },
              }),
              prisma.property.count({ where }),
            ]);
            const minImgMap = await batchResolvePrimaryImages(
              (minItems as any[]).map((p: any) => Number(p.id)).filter((n: number) => Number.isFinite(n))
            );
            items = applyPrimaryImages(minItems as any[], minImgMap);
            total = minCnt as number;
          }

          const dto = await browseCards(items, isLongStay, matchedRents, matchedUnits);
          return { items: dto, total, page, pageSize };
        },
        {
          ttl: 300, // Cache for 5 minutes (property listings don't change frequently)
          tags: [cacheTags.propertyList],
        }
      );
    });

    // Add performance headers
    res.set('X-Response-Time', `${duration.toFixed(2)}ms`);
    // Avoid HTTP-level caching so newly approved/linked properties appear immediately.
    // Redis caching (withCache) still provides performance benefits.
    res.set('Cache-Control', 'no-store');
    
    return res.json(wantsSizes ? { ...(result as object), sizes } : result);
  } catch (err: any) {
    console.error("public.properties.list failed", err);
    if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2021" || err.code === "P2022")) {
      return res.json({ items: [], total: 0, page, pageSize, warning: "db_not_migrated" });
    }
    return res.status(500).json({ error: "failed", message: err?.message || String(err) });
  }
};

/**
 * GET /api/public/properties/:idOrSlug
 * Public details endpoint for an APPROVED property.
 */
const getPublicProperty: RequestHandler = async (req, res) => {
  const idOrSlug = String((req.params as any)?.idOrSlug ?? "");
  const publicKey = extractPublicKeyFromSlug(idOrSlug);
  if (!publicKey) return res.status(404).json({ error: "property_not_found" });

  try {
    const { result, duration } = await measureTime(`public.properties.get:${publicKey}`, async () => {
      return await withCache(
        publicCacheKey("property-detail", { publicKey }),
        async () => {
          const p = await prisma.property.findFirst({
            where: { nrmsBookingKey: publicKey, status: "APPROVED" },
            select: {
              id: true,
              nrmsBookingKey: true,
              title: true,
              type: true,
              status: true,
              description: true,
              buildingType: true,
              totalFloors: true,
              regionName: true,
              district: true,
              ward: true,
              city: true,
              street: true,
              country: true,
              latitude: true,
              longitude: true,
              basePrice: true,
              currency: true,
              maxGuests: true,
              totalBedrooms: true,
              totalBathrooms: true,
              services: true,
              roomsSpec: true,
              ownerId: true, // Include ownerId to check ownership on frontend
              nrmsActivatedAt: true,
              nrmsMenuPublic: true,
              rentalMode: true,
              longStayListing: true,
              photoAreas: true,
              eventHire: { select: { status: true, terms: true, termsFingerprint: true, approvedFingerprint: true, extraPhotos: true } },
              images: {
                where: {
                  // Show all uploaded images on public details as long as they're not rejected.
                  // Some uploads can remain PENDING/PROCESSING for a while, but should still count/display.
                  status: { in: ["READY", "PROCESSING", "PENDING"] },
                  url: { not: null }, // Ensure URL exists
                },
                select: { url: true, thumbnailUrl: true, status: true },
                orderBy: { createdAt: "asc" },
              },
            },
          });

          if (!p) return null;
          const id = p.id;

          const [legacyPhotos, physicalVerification] = await Promise.all([
            resolveLegacyPhotoUrls(id),
            prisma.$queryRaw(
              Prisma.sql`
                SELECT
                  pv.\`id\`,
                  pv.\`status\`,
                  pv.\`verifiedAt\`,
                  pv.\`method\`,
                  pv.\`note\`,
                  pv.\`checklist\`,
                  u.\`fullName\` AS \`verifierFullName\`,
                  u.\`name\` AS \`verifierName\`
                FROM \`property_verification\` pv
                LEFT JOIN \`user\` u ON u.\`id\` = pv.\`verifiedBy\`
                WHERE pv.\`propertyId\` = ${id}
                LIMIT 1
              `
            ).then((rows: any) => {
              const row = Array.isArray(rows) ? rows[0] : null;
              return row
                ? {
                    id: row.id,
                    status: row.status,
                    verifiedAt: row.verifiedAt,
                    method: row.method,
                    note: row.note,
                    checklist: row.checklist,
                    verifier: {
                      fullName: row.verifierFullName,
                      name: row.verifierName,
                    },
                  }
                : null;
            }).catch(() => null),
          ]);

          let verificationUrl: string | null = null;
          let qrCodeDataUrl: string | null = null;
          if (physicalVerification?.status === "VERIFIED" && Number.isFinite(Number(physicalVerification.id))) {
            const verificationToken = signPropertyVerificationToken(id, Number(physicalVerification.id));
            verificationUrl = `${resolveWebOrigin(req)}/verify/property?t=${encodeURIComponent(verificationToken)}`;
            qrCodeDataUrl = await QRCode.toDataURL(verificationUrl, {
              margin: 1,
              width: 260,
              errorCorrectionLevel: "M",
            });
          }

          // A guest browsing before booking never needs a room/table QR to
          // see the menu: the read-only PREVIEW order point stands in for one.
          let nrmsMenuUrl: string | null = null;
          if (p.nrmsActivatedAt && p.nrmsMenuPublic) {
            const previewPoint = await prisma.nrmsOrderPoint.findFirst({
              where: { propertyId: id, type: "PREVIEW", active: true },
              select: { token: true },
            });
            if (previewPoint) nrmsMenuUrl = buildMenuUrl(previewPoint.token);
          }

          const dto = toPublicDetail({
            ...p,
            nrmsMenuUrl,
            photos: legacyPhotos,
            physicalVerification: {
              status: "VERIFIED",
              verifiedAt: physicalVerification?.verifiedAt ?? null,
              method: physicalVerification?.method ?? (p.rentalMode === "LONG_STAY" ? "Listing review" : DEFAULT_PROPERTY_VERIFICATION_METHOD),
              note: physicalVerification?.note ?? "This stay is listed publicly after NoLSAF approval.",
              checklist: physicalVerification?.checklist ?? null,
              verifier: physicalVerification?.verifier ?? null,
              verificationUrl,
              qrCodeDataUrl,
            },
          });
          // Long stay (docs/LONG_STAY_RENTALS.md): monthly terms instead of nights.
          if (p.rentalMode === "LONG_STAY" && p.longStayListing?.roomCode) {
            (dto as any).rentalMode = "LONG_STAY";
            (dto as any).longStay = await publicAddonOffer(prisma, id, p.longStayListing, p.roomsSpec);
          } else if (p.rentalMode === "LONG_STAY") {
            const [tenancies, inspection, rates] = await Promise.all([
              prisma.tenancy.findMany({ where: { propertyId: id }, select: { status: true, endDate: true } }),
              publicInspectionReport(prisma, id, todayInEat()),
              currentLongStayRates(prisma),
            ]);
            const terms = publicLongStayView(p.longStayListing, tenancies);
            (dto as any).rentalMode = "LONG_STAY";
            (dto as any).longStay = {
              ...terms,
              minimumLeasePrice: terms ? publicLongStayPrice(terms, rates) : null,
              inspected: inspection.inspected,
              inspectionReport: inspection.report,
              open: longStayOpen() && Boolean(inspection.inspected),
            };
          } else {
            (dto as any).rentalMode = "NIGHTLY";
            // Event hire on this stay, if approved and still on the approved terms (docs/SALES_AGENCY_EVENT_HIRE_STRATEGY.md).
            (dto as any).eventHire = publicEventHireView(p.eventHire, { photos: legacyPhotos, photoAreas: p.photoAreas });
            // Monthly add-on (docs/LONG_STAY_RENTALS.md section 16): the same listing also lets a room by the month.
            if (addonOnSale(p.longStayListing)) {
              try {
                (dto as any).monthly = await publicAddonOffer(prisma, id, p.longStayListing, p.roomsSpec);
              } catch (error) {
                // Never advertise unchecked dates. Nightly reservations still check their own inventory.
                console.warn("Monthly calendar unavailable", { propertyId: id, error });
                (dto as any).monthly = null;
              }
            }
          }
          return { property: dto };
        },
        {
          skipCache: true,
          ttl: 600, // Cache for 10 minutes (property details change less frequently)
          tags: [cacheTags.propertyList],
        }
      );
    });

    if (!result || !result.property) {
      return res.status(404).json({ error: "not_found" });
    }

    // Add performance headers
    res.set('X-Response-Time', `${duration.toFixed(2)}ms`);
    // Avoid HTTP-level caching so updated property details appear immediately.
    // Redis caching (withCache) still provides performance benefits.
    res.set('Cache-Control', 'no-store');
    
    return res.json(result);
  } catch (err: any) {
    console.error("public.properties.get failed", err);
    return res.status(500).json({ error: "failed", message: err?.message || String(err) });
  }
};

router.get("/", limitDatedSearch as RequestHandler, listPublicProperties);

/**
 * GET /api/public/properties/home-summary
 * Batches public-home counters/samples so the landing page does not fan out
 * into many browser API calls on every load.
 */
const homeSummary: RequestHandler = async (_req, res) => {
  try {
    const { result, duration } = await measureTime("public.properties.homeSummary", async () => {
      return await withCache(
        publicCacheKey("properties-home-summary", { version: 4 }),
        async () => {
          const aliasesByKey = new Map<string, Set<string>>();
          const allTypeAliases = new Set<string>();
          for (const card of HOME_PROPERTY_TYPE_CARDS) {
            const aliases = new Set(expandPropertyTypeFilters([card.key]));
            aliasesByKey.set(card.key, aliases);
            for (const alias of aliases) allTypeAliases.add(alias);
          }

          const allTypeAliasList = Array.from(allTypeAliases);

          const trustPartnersPromise = prisma.trustPartner
            .findMany({
              where: { isActive: true },
              orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
              select: {
                id: true,
                name: true,
                logoUrl: true,
                href: true,
              },
            })
            .catch((err: any) => {
              if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2021" || err.code === "P2022")) {
                return [];
              }
              throw err;
            });

          // Listing totals for the home role cards: stays to book, and the
          // distinct owners behind them (one owner can list many stays).
          const listingPromise = Promise.all([
            prisma.property.count({ where: { status: "APPROVED" } }),
            prisma.property.groupBy({ by: ["ownerId"], where: { status: "APPROVED" } }),
          ]).then(([stays, owners]) => ({ stays, owners: owners.length }));

          const groupedTypesPromise = allTypeAliasList.length
            ? prisma.property.groupBy({
                by: ["type"],
                where: {
                  status: "APPROVED",
                  type: { in: allTypeAliasList },
                },
                _count: { type: true },
              })
            : Promise.resolve([]);

          const typeSampleRowsPromise = allTypeAliasList.length
            ? (prisma.$queryRaw(
                Prisma.sql`
                  SELECT
                    p.id, p.nrmsBookingKey, p.title, p.type, p.parkPlacement, p.regionName,
                    p.district, p.ward, p.street, p.city, p.country,
                    p.services, p.basePrice, p.currency, p.roomsSpec,
                    p.maxGuests, p.totalBedrooms, p.totalBathrooms,
                    COALESCE(
                      -- The owner's chosen cover: photos[0], when it is a real web URL
                      CASE
                        WHEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]')) LIKE 'http%'
                        THEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]'))
                        ELSE NULL
                      END,
                      (SELECT pi.thumbnailUrl FROM \`property_images\` pi
                        WHERE pi.propertyId = p.id
                          AND pi.status IN ('READY','PROCESSING','PENDING')
                          AND pi.thumbnailUrl IS NOT NULL
                          AND pi.thumbnailUrl NOT LIKE 'data:%'
                          AND pi.thumbnailUrl NOT LIKE 'blob:%'
                          AND pi.thumbnailUrl NOT LIKE 'file:%'
                        ORDER BY pi.updatedAt DESC, pi.createdAt DESC, pi.id DESC LIMIT 1),
                      (SELECT pi.url FROM \`property_images\` pi
                        WHERE pi.propertyId = p.id
                          AND pi.status IN ('READY','PROCESSING','PENDING')
                          AND pi.url IS NOT NULL
                          AND pi.url NOT LIKE 'data:%'
                          AND pi.url NOT LIKE 'blob:%'
                          AND pi.url NOT LIKE 'file:%'
                        ORDER BY pi.updatedAt DESC, pi.createdAt DESC, pi.id DESC LIMIT 1),
                      CASE
                        WHEN JSON_EXTRACT(p.photos, '$[0]') IS NOT NULL
                          AND JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]')) != ''
                        THEN JSON_UNQUOTE(JSON_EXTRACT(p.photos, '$[0]'))
                        ELSE NULL
                      END
                    ) AS primaryImage
                  FROM \`property\` p
                  LEFT JOIN (
                    SELECT entityId, MAX(createdAt) AS approvedAt
                    FROM \`auditlog\` FORCE INDEX (\`idx_AuditLog_entity_entityId_id\`)
                    WHERE entity = 'PROPERTY'
                      AND action IN ('PROPERTY_APPROVE', 'PROPERTY_UNSUSPEND')
                    GROUP BY entityId
                  ) latestApproval ON latestApproval.entityId = p.id
                  WHERE p.status = 'APPROVED'
                    AND p.type IN (${Prisma.join(allTypeAliasList.map((t) => Prisma.sql`${t}`))})
                  ORDER BY p.updatedAt DESC, COALESCE(latestApproval.approvedAt, p.createdAt) DESC, p.id DESC
                  LIMIT ${HOME_PROPERTY_TYPE_CARDS.length * 12}
                `
              ) as Promise<any[]>)
            : Promise.resolve([] as any[]);

          const destinationCountsPromise = Promise.all(
            HOME_FEATURED_DESTINATIONS.map(async (destination) => {
              const field = destination.filterParam === "region" ? "regionName" : "city";
              const total = await prisma.property.count({
                where: {
                  status: "APPROVED",
                  AND: [
                    {
                      OR: locationContainsClauses(field, destination.city),
                    },
                  ],
                },
              });
              return [destination.city, total] as const;
            })
          );

          const placesPromise = (async () => {
            const [groups, prices] = await Promise.all([
              prisma.property.groupBy({ by: ["regionName"], where: { status: "APPROVED" }, _count: { _all: true } }),
              prisma.property.groupBy({
                by: ["regionName"],
                where: { status: "APPROVED", rentalMode: "NIGHTLY", currency: "TZS", basePrice: { gt: 0 } },
                _min: { basePrice: true },
              }),
            ]);
            // The five the home page shows also get photos of real stays there.
            return Promise.all(homePlaces(groups, prices).map(async ({ rows, ...place }, index) => {
              if (index >= 5) return place;
              const newest = await prisma.property.findMany({
                where: { status: "APPROVED", regionName: { in: rows } },
                orderBy: { id: "desc" },
                take: 6,
                select: { id: true, title: true, nrmsBookingKey: true },
              });
              const covers = await batchResolvePrimaryImages(newest.map((stay) => stay.id));
              const picks = applyPrimaryImages(newest, covers)
                .map((stay) => toPublicCard(stay))
                .flatMap((card) => (card.primaryImage ? [{ title: card.title, slug: card.slug, image: card.primaryImage }] : []))
                .slice(0, 3);
              return { ...place, picks };
            }));
          })();

          const [trustPartners, groupedTypes, typeSampleRows, destinationCounts, listing, places] = await Promise.all([
            trustPartnersPromise,
            groupedTypesPromise,
            typeSampleRowsPromise,
            destinationCountsPromise,
            listingPromise,
            placesPromise,
          ]);

          const typeCounts: Record<string, number | null> = {};
          const typeSamples: Record<string, PublicHomeSample | null> = {};
          for (const card of HOME_PROPERTY_TYPE_CARDS) {
            const aliases = aliasesByKey.get(card.key) ?? new Set<string>();
            typeCounts[card.key] = (groupedTypes as any[]).reduce((sum, row: any) => {
              return aliases.has(String(row.type || "")) ? sum + Number(row._count?.type ?? 0) : sum;
            }, 0);
            typeSamples[card.key] = null;
          }

          for (const row of typeSampleRows || []) {
            const rowType = String(row?.type || "");
            for (const card of HOME_PROPERTY_TYPE_CARDS) {
              if (typeSamples[card.key]) continue;
              const aliases = aliasesByKey.get(card.key);
              if (!aliases?.has(rowType)) continue;
              const cardDto = toPublicCard(row);
              typeSamples[card.key] = {
                title: cardDto.title,
                location: cardDto.location,
                primaryImage: cardDto.primaryImage,
                basePrice: cardDto.basePrice,
                currency: cardDto.currency,
              };
            }
          }

          const featuredCityCounts: Record<string, number | null> = {};
          for (const [city, total] of destinationCounts) {
            featuredCityCounts[city] = Number.isFinite(total) ? total : null;
          }

          return {
            trustPartners: {
              items: trustPartners,
            },
            propertyTypes: {
              counts: typeCounts,
              samples: typeSamples,
            },
            featuredDestinations: {
              counts: featuredCityCounts,
            },
            listing,
            places,
          };
        },
        {
          ttl: 300,
          tags: [cacheTags.propertyList],
        }
      );
    });

    res.set("X-Response-Time", `${duration.toFixed(2)}ms`);
    res.set("Cache-Control", "no-store");
    return res.json(result);
  } catch (err: any) {
    console.error("public.properties.homeSummary failed", err);
    if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2021" || err.code === "P2022")) {
      return res.json({
        trustPartners: { items: [] },
        propertyTypes: { counts: {}, samples: {} },
        featuredDestinations: { counts: {} },
        warning: "db_not_migrated",
      });
    }
    return res.status(500).json({ error: "failed", message: err?.message || String(err) });
  }
};

type PublicHomeSample = {
  title: string;
  location: string;
  primaryImage: string | null;
  basePrice: number | null;
  currency: string | null;
};

router.get("/home-summary", homeSummary);

/**
 * GET /api/public/properties/top-cities?take=8
 * Returns the top cities by number of APPROVED listings, plus a representative listing card.
 */
const topCities: RequestHandler = async (req, res) => {
  const take = Math.min(12, Math.max(1, parseIntOrUndefined((req.query as any)?.take) ?? 8));
  try {
    const grouped = await prisma.property.groupBy({
      by: ["city"],
      where: {
        status: "APPROVED",
        city: { not: null },
      },
      _count: { city: true },
      orderBy: { _count: { city: "desc" } },
      take: take * 2, // overfetch then clean empty strings
    });

    const cleaned = grouped
      .map((g: any) => ({ city: String(g.city || "").trim(), count: Number(g._count?.city ?? 0) }))
      .filter((g: { city: string; count: number }) => Boolean(g.city) && Number.isFinite(g.count) && g.count > 0)
      .slice(0, take);

    const items = await Promise.all(
      cleaned.map(async (g: { city: string; count: number }) => {
        const sample = await prisma.property.findFirst({
          where: { status: "APPROVED", city: g.city },
          // Avoid MySQL sort memory on updatedAt; id is indexed and stable for "newest".
          orderBy: { id: "desc" },
          select: {
            id: true,
            nrmsBookingKey: true,
            title: true,
            type: true,
            regionName: true,
            district: true,
            ward: true,
            street: true,
            city: true,
            country: true,
            basePrice: true,
            currency: true,
            roomsSpec: true,
            maxGuests: true,
            totalBedrooms: true,
            totalBathrooms: true,
            // photos omitted — large base64 blobs; use images relation instead
            images: {
              select: { url: true, thumbnailUrl: true, status: true },
              orderBy: { createdAt: "asc" },
              take: 6,
            },
          },
        });
        return {
          city: g.city,
          count: g.count,
          sample: sample ? toPublicCard(sample) : null,
        };
      })
    );

    return res.json({ items });
  } catch (err: any) {
    console.error("public.properties.topCities failed", err);
    return res.status(500).json({ error: "failed", message: err?.message || String(err) });
  }
};

router.get("/top-cities", topCities);

/**
 * GET /api/public/properties/city-summary?cities=Dar es Salaam,Arusha,...
 * Listing count and the newest listing card for each named city, in one call,
 * so the mobile landing screen does not fire a request per city. The city
 * match is the same as the list endpoint's ?city= filter. Cached 5 minutes.
 */
const citySummary: RequestHandler = async (req, res) => {
  const cities = Array.from(new Set(parseCsv((req.query as any)?.cities).map((c) => c.trim()).filter(Boolean))).slice(0, 30);
  if (!cities.length) return res.json({ items: [] });
  try {
    const items = await withCache(
      publicCacheKey("properties-city-summary", { version: 1, cities: cities.join("|").toLowerCase() }),
      async () =>
        Promise.all(
          cities.map(async (city) => {
            const where = { status: "APPROVED", AND: [{ OR: locationContainsClauses("city", city) }] } as any;
            const [count, sample] = await Promise.all([
              prisma.property.count({ where }),
              prisma.property.findFirst({
                where,
                orderBy: { id: "desc" },
                select: {
                  id: true, title: true, type: true, regionName: true, district: true, ward: true, street: true, city: true, country: true,
                  basePrice: true, currency: true, roomsSpec: true, maxGuests: true, totalBedrooms: true, totalBathrooms: true,
                  images: { select: { url: true, thumbnailUrl: true, status: true }, orderBy: { createdAt: "asc" }, take: 6 },
                },
              }),
            ]);
            return { city, count, sample: sample ? toPublicCard(sample) : null };
          })
        ),
      { ttl: 300, tags: [cacheTags.propertyList] }
    );
    res.set("Cache-Control", "no-store");
    return res.json({ items });
  } catch (err: any) {
    console.error("public.properties.citySummary failed", err);
    return res.status(500).json({ error: "failed" });
  }
};

router.get("/city-summary", citySummary);

/**
 * GET /api/public/properties/park-summary?limit=8
 * Parks and tourism sites that have approved stays linked to them, busiest
 * first: the site, how many stays, and one real photo from the newest stay.
 * Sites with no stays are left out. Cached 5 minutes.
 */
const parkSummary: RequestHandler = async (req, res) => {
  const limit = Math.min(12, Math.max(1, Number((req.query as any)?.limit) || 8));
  try {
    const items = await withCache(
      publicCacheKey("properties-park-summary", { version: 1, limit }),
      async () => {
        const groups = await prisma.property.groupBy({
          by: ["tourismSiteId"],
          where: { status: "APPROVED", tourismSiteId: { not: null } },
          _count: { _all: true },
          orderBy: { _count: { tourismSiteId: "desc" } },
          take: limit,
        });
        const siteIds = groups.map((g) => Number(g.tourismSiteId)).filter(Number.isFinite);
        if (!siteIds.length) return [];
        const [sites, newest] = await Promise.all([
          prisma.tourismSite.findMany({ where: { id: { in: siteIds } }, select: { id: true, slug: true, name: true, country: true } }),
          Promise.all(
            siteIds.map((siteId) =>
              prisma.property.findFirst({ where: { status: "APPROVED", tourismSiteId: siteId }, orderBy: { id: "desc" }, select: { id: true, tourismSiteId: true } })
            )
          ),
        ]);
        const sampleIds = newest.filter(Boolean).map((p) => p!.id);
        const images = await batchResolvePrimaryImages(sampleIds);
        const siteById = new Map<number, (typeof sites)[number]>(sites.map((s) => [s.id, s]));
        return groups
          .map((g) => {
            const site = siteById.get(Number(g.tourismSiteId));
            if (!site) return null;
            const sample = newest.find((p) => p?.tourismSiteId === site.id);
            const image = sample ? images.get(sample.id) ?? null : null;
            return {
              slug: site.slug,
              name: site.name,
              country: site.country,
              stays: g._count._all,
              image: image && /^https?:\/\//i.test(image) ? image : null,
            };
          })
          .filter(Boolean);
      },
      { ttl: 300, tags: [cacheTags.propertyList] }
    );
    res.set("Cache-Control", "no-store");
    return res.json({ items });
  } catch (err: any) {
    console.error("public.properties.parkSummary failed", err);
    return res.status(500).json({ error: "failed" });
  }
};

router.get("/park-summary", parkSummary);

/**
 * GET /api/public/properties/verification?token=...
 * Public, no-login property verification certificate endpoint.
 */
router.get("/verification", limitPropertyCertificate as RequestHandler, (async (req, res) => {
  const token = String(req.query.token || req.query.t || "").trim();
  if (!token) return res.status(400).json({ ok: false, error: "missing_token" });

  const payload = verifyPropertyVerificationToken(token);
  if (!payload) return res.json({ ok: true, valid: false });

  try {
    const rows = (await prisma.$queryRaw(
      Prisma.sql`
        SELECT
          pv.\`id\`,
          pv.\`status\`,
          pv.\`verifiedAt\`,
          pv.\`method\`,
          pv.\`note\`,
          pv.\`checklist\`,
          pv.\`verifiedBy\` AS \`verifierId\`,
          p.\`id\` AS \`propertyId\`,
          p.\`title\`,
          p.\`type\`,
          p.\`regionName\`,
          p.\`district\`,
          p.\`ward\`,
          p.\`street\`,
          p.\`city\`,
          p.\`country\`,
          p.\`updatedAt\`
        FROM \`property_verification\` pv
        INNER JOIN \`property\` p ON p.\`id\` = pv.\`propertyId\`
        WHERE pv.\`id\` = ${payload.verificationId}
          AND pv.\`propertyId\` = ${payload.propertyId}
          AND pv.\`status\` = 'VERIFIED'
          AND p.\`status\` = 'APPROVED'
        LIMIT 1
      `
    )) as any[];
    const row = Array.isArray(rows) ? rows[0] : null;
    const record = row
      ? {
          id: row.id,
          status: row.status,
          verifiedAt: row.verifiedAt,
          method: row.method,
          note: row.note,
          checklist: row.checklist,
          verifierId: row.verifierId != null ? Number(row.verifierId) : null,
          property: {
            id: row.propertyId,
            title: row.title,
            type: row.type,
            regionName: row.regionName,
            district: row.district,
            ward: row.ward,
            street: row.street,
            city: row.city,
            country: row.country,
            updatedAt: row.updatedAt,
          },
        }
      : null;

    if (!record?.property) return res.json({ ok: true, valid: false });

    const property = record.property;
    const rawChecklist = Array.isArray(record.checklist)
      ? record.checklist.map((item: any) => String(item || "").trim()).filter(Boolean)
      : [];
    const method = record.method || DEFAULT_PROPERTY_VERIFICATION_METHOD;
    const checklist = certificateChecklist(rawChecklist, method);
    const verifiedAt = record.verifiedAt ? new Date(record.verifiedAt) : null;
    const reference = certificateReference(Number(property.id), Number(record.id));
    const location = certificateLocation(property);

    // The operating business, only when its record is active. Never personal data.
    let operator: string | null = null;
    try {
      const link = await prisma.merchantPropertyLink.findFirst({
        where: { propertyId: Number(property.id), effectiveTo: null, merchant: { status: "ACTIVE" } },
        orderBy: { effectiveFrom: "desc" },
        select: { merchant: { select: { legalName: true, tradingName: true } } },
      });
      operator = link?.merchant ? (link.merchant.tradingName || link.merchant.legalName || "").trim() || null : null;
    } catch {
      operator = null;
    }

    const printed = {
      reference,
      title: property.title,
      type: property.type,
      location,
      operator,
      verifiedAt: verifiedAt ? verifiedAt.toISOString().slice(0, 10) : null,
      method,
      checklist,
    };

    return res.json({
      ok: true,
      valid: true,
      certificate: {
        issuer: "NoLS Africa Co Ltd",
        reference,
        fingerprint: certificateFingerprint(printed),
        property: {
          title: property.title,
          type: property.type,
          location,
          operator,
        },
        verification: {
          status: "VERIFIED",
          verifiedAt: verifiedAt ? verifiedAt.toISOString() : null,
          verifiedBy: "NoLSAF Verification Team",
          reviewerCode: reviewerCode(record.verifierId),
          method,
          note: record.note || "This stay is listed publicly only after NoLSAF verification and approval.",
          checklist,
          lastRefreshedAt: property.updatedAt ? new Date(property.updatedAt).toISOString() : null,
        },
      },
    });
  } catch (err) {
    console.error("[public property verification] failed", err);
    return res.status(500).json({ ok: false, error: "verification_failed" });
  }
}) as RequestHandler);

/**
 * GET /api/public/properties/availability?ids=1,2,3&date=YYYY-MM-DD
 * GET /api/public/properties/availability?ids=1&checkIn=YYYY-MM-DD&checkOut=YYYY-MM-DD&roomCode=Single-1
 * GET /api/public/properties/availability?ids=1&checkIn=YYYY-MM-DD&checkOut=YYYY-MM-DD&roomType=Single
 * Returns rooms-available counts for a set of properties on a given day
 * (or for a check-in/check-out range, optionally narrowed to a room type).
 */
router.get("/availability", (async (req, res) => {
  const ids = String(req.query.ids || "")
    .split(",")
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => !isNaN(n));
  if (ids.length === 0) return res.status(400).json({ error: "invalid_ids" });

  const dateParam = req.query.date ? String(req.query.date) : undefined;
  const checkInParam = req.query.checkIn ? String(req.query.checkIn) : undefined;
  const checkOutParam = req.query.checkOut ? String(req.query.checkOut) : undefined;
  const { roomCode, roomType } = publicAvailabilityRoomFilter(req.query as Record<string, unknown>);

  let startDate: Date;
  let endDate: Date;
  let dateLabel: string;

  if (checkInParam && checkOutParam) {
    startDate = new Date(`${checkInParam}T00:00:00.000Z`);
    endDate = new Date(`${checkOutParam}T00:00:00.000Z`);
    dateLabel = checkInParam;
  } else if (dateParam) {
    startDate = new Date(`${dateParam}T00:00:00.000Z`);
    endDate = new Date(startDate.getTime() + 24 * 60 * 60 * 1000);
    dateLabel = dateParam;
  } else {
    return res.status(400).json({ error: "missing_date" });
  }

  if (isNaN(startDate.getTime()) || isNaN(endDate.getTime()) || endDate <= startDate) {
    return res.status(400).json({ error: "invalid_date" });
  }

  const items = await Promise.all(
    ids.map(async (id) => {
      try {
        const result = await calculateAvailability(id, startDate, endDate, roomCode, roomType, { marketplace: true });
        // Sellable, not physically free: an owner who closed these dates in
        // NRMS must read as unavailable here, or a guest is walked all the way
        // to payment before anything objects.
        const closed = result.restrictions[0] ?? null;
        return {
          id,
          roomsAvailable: result.summary.totalSellableRooms,
          totalRooms: result.summary.totalRooms,
          // Kept separate so the owner-facing calendar can still see real capacity behind a closure.
          roomsPhysicallyFree: result.summary.totalAvailableRooms,
          closed: !!closed,
          closedReason: closed ? closed.message : null,
        };
      } catch {
        return { id, roomsAvailable: null, totalRooms: null, roomsPhysicallyFree: null, closed: false, closedReason: null };
      }
    })
  );

  return res.json({ date: dateLabel, items });
}) as RequestHandler);

/**
 * GET /api/public/properties/:id/booking-count
 * Returns total number of confirmed/paid bookings for a property.
 */
const publicEventVenueSelect = {
  status: true,
  terms: true,
  termsFingerprint: true,
  approvedFingerprint: true,
  extraPhotos: true,
  property: { select: { id: true, nrmsBookingKey: true, title: true, type: true, rentalMode: true, city: true, ward: true, district: true, regionName: true, country: true, photos: true, photoAreas: true } },
} satisfies Prisma.PropertyEventHireSelect;

/**
 * GET /api/public/properties/event-venues
 * Every stay NoLSAF approved for event hire, as event venue cards for the
 * "Event venues" browse mode. Same rule as the property page (lib/eventHirePublic.ts);
 * the set is small, so the web filters it by event type, guests and place.
 * Location is the card's area line only (no street), as on every public card.
 */
router.get("/event-venues", (async (_req, res) => {
  try {
    const rows = await prisma.propertyEventHire.findMany({
      where: { status: "APPROVED", property: { status: "APPROVED", rentalMode: "NIGHTLY" } },
      select: publicEventVenueSelect,
      orderBy: { reviewedAt: "desc" },
      take: 200,
    });
    let requestsOpen = false;
    const items = rows.flatMap((row) => {
      const view = publicEventHireView(row, { photos: row.property.photos, photoAreas: row.property.photoAreas });
      if (!view) return [];
      requestsOpen = view.requestsOpen;
      const card = toPublicCard(row.property);
      const eventPhoto = view.photos.find((url) => /^https:\/\//i.test(url)) ?? null;
      return [{
        slug: card.slug,
        title: card.title,
        location: card.location,
        ward: card.ward,
        district: card.district,
        regionName: row.property.regionName ?? null,
        image: eventPhoto ?? card.primaryImage,
        spaceType: view.spaceType,
        eventTypes: view.eventTypes,
        capacitySeated: view.capacitySeated,
        capacityStanding: view.capacityStanding,
        earliestStart: view.earliestStart,
        latestEnd: view.latestEnd,
        fromPrice: view.fromPrice,
        packages: view.packages.map((p) => p.key),
        allowed: view.allowed,
        photoCount: view.photos.length,
      }];
    });
    res.set("Cache-Control", "public, max-age=60");
    return res.json({ items, total: items.length, requestsOpen });
  } catch (e: any) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2021" || e.code === "P2022")) {
      return res.json({ items: [], total: 0, requestsOpen: false, warning: "db_not_migrated" });
    }
    console.error("public.properties.event-venues failed", e);
    return res.status(500).json({ error: "failed" });
  }
}) as RequestHandler);

router.get("/event-venues/:idOrSlug", (async (req, res) => {
  const publicKey = extractPublicKeyFromSlug(String(req.params.idOrSlug ?? ""));
  res.set("Cache-Control", "no-store");
  if (!publicKey) return res.status(404).json({ error: "venue_not_found" });

  try {
    const row = await prisma.propertyEventHire.findFirst({
      where: { status: "APPROVED", property: { nrmsBookingKey: publicKey, status: "APPROVED", rentalMode: "NIGHTLY" } },
      select: publicEventVenueSelect,
    });
    const offer = row && publicEventHireView(row, row.property);
    if (!row || !offer) return res.status(404).json({ error: "venue_not_found" });

    const { slug, title, location } = toPublicCard(row.property);
    return res.json({ venue: { slug, title, location, offer, multiDayEstimates: publicEventMultiDayEstimates(row) } });
  } catch (error) {
    console.error("public.properties.event-venue failed", error);
    return res.status(503).json({ error: "venue_unavailable" });
  }
}) as RequestHandler);

router.get("/:id/booking-count", (async (req, res) => {
  const id = parseInt((req.params as any).id, 10);
  if (isNaN(id)) return res.status(400).json({ error: "invalid_id" });
  try {
    const count = await prisma.booking.count({
      where: {
        propertyId: id,
        status: { in: [...REAL_BOOKING_STATUSES] },
      },
    });
    return res.json({ count });
  } catch (err: any) {
    return res.status(500).json({ error: "failed" });
  }
}) as RequestHandler);

router.get("/:idOrSlug/long-stay-payment-guide.pdf", limitPaymentGuide as RequestHandler, asyncHandler(async (req, res) => {
  const publicKey = extractPublicKeyFromSlug(String(req.params.idOrSlug ?? ""));
  if (!publicKey) return res.status(404).json({ error: "Property not found." });
  const property = await prisma.property.findFirst({
    where: { nrmsBookingKey: publicKey, status: "APPROVED", ...MONTHLY_ON_SALE_WHERE },
    select: { title: true, district: true, regionName: true, roomsSpec: true, longStayListing: true },
  });
  const view = property?.longStayListing ? publicLongStayView(property.longStayListing, []) : null;
  const room = typeof req.query.room === "string" ? req.query.room : null;
  const lines = addonLines(property?.longStayListing);
  const line = room ? addonLineFor(property?.longStayListing, room) : lines?.length === 1 ? lines[0] : null;
  if ((room || lines) && !line) return res.status(400).json({ error: "Select a unit for the payment guide." });
  const terms = view ? termsForLine(view, line) : null;
  if (!property || !terms) return res.status(404).json({ error: "Payment guide is unavailable for this property." });
  const price = publicLongStayPrice(terms, await currentLongStayRates(prisma));
  if (!price) return res.status(404).json({ error: "Payment guide is unavailable for this property." });
  const pdf = await generateLongStayPaymentGuidePdf({
    homeTitle: line ? property.title + " · " + addonRoomLabel(property.roomsSpec, line.roomCode) : property.title,
    area: [property.district, property.regionName].filter(Boolean).join(", "),
    currency: terms.currency,
    termMonths: terms.minTermMonths,
    deposit: line ? depositForRent(terms, rentForTerm(terms, terms.minTermMonths)) : terms.depositAmount,
    utilities: terms.utilities,
    billEstimates: terms.billEstimates,
    price,
  });
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Disposition", 'attachment; filename="NoLSAF-Longstay-Payment-Guide.pdf"');
  return res.type("application/pdf").send(pdf);
}) as RequestHandler);

router.get("/:idOrSlug", getPublicProperty);

export default router;

