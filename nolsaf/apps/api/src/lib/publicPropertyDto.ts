import type { FurnishingCard } from "./longStay/furnishing.js";
import type { PropertyImage } from "@prisma/client";
import { APPROX_LOCATION_RADIUS_M, approximateCoordinates, hasPublicExactLocation, publicServices } from "./propertyLocationPrivacy.js";
import { discountedNightlyNet, roomDiscountPercent } from "./roomDiscount.js";
import { isPhotoArea } from "./photoAreas.js";
import { homeSizes } from "./homeSizes.js";

const DEFAULT_PROPERTY_VERIFICATION_METHOD = "Site visit and listing review";

export type PublicPropertyCard = {
  id: number;
  slug: string;
  title: string;
  type: string;
  location: string;
  regionName: string | null;
  district: string | null;
  ward: string | null;
  /** Only where the exact address is public (hotels, lodges); null for private homes. */
  street: string | null;
  city: string | null;
  country: string | null;
  parkPlacement: "INSIDE" | "NEARBY" | null;
  primaryImage: string | null;
  services: string[];
  basePrice: number | null;
  currency: string | null;
  rentalMode: "NIGHTLY" | "LONG_STAY";
  monthly?: { monthlyRent: number; currency: string; inspected: boolean; furnishing: FurnishingCard | null };
  stayView?: "month" | "night";
  longStay: { monthlyRent: number; currency: string; inspected: boolean; furnishing: FurnishingCard | null } | null;
  maxGuests: number | null;
  totalBedrooms: number | null;
  totalBathrooms: number | null;
  /** Bedrooms in each kind of unit let here; 0 is a private room. */
  bedroomSizes: number[];
  /** The size that was searched for; basePrice is then that unit's price. */
  matchedBedrooms?: number;
};

export type PublicPropertyDetail = {
  id: number;
  slug: string;
  title: string;
  type: string;
  status: string;
  description: string | null;
  buildingType?: string | null;
  totalFloors?: number | null;
  regionName: string | null;
  district: string | null;
  ward: string | null;
  city: string | null;
  street: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  /** APPROXIMATE for private homes before booking: the point is shifted and street is withheld. */
  locationPrecision: "EXACT" | "APPROXIMATE";
  /** Radius of the area to draw when the location is approximate. */
  locationRadiusMeters: number | null;
  images: string[];
  /** Area of the home per public image URL (keys match `images`), for the photo tour. */
  photoAreas?: Record<string, string> | null;
  basePrice: number | null;
  currency: string | null;
  maxGuests: number | null;
  totalBedrooms: number | null;
  totalBathrooms: number | null;
  services: any; // Can be array of strings OR object with commissionPercent and discountRules
  roomsSpec: any[];
  physicalVerification?: {
    status: "VERIFIED" | "PENDING";
    verifiedAt: string | null;
    verifiedBy: string | null;
    verifiedByRole: string | null;
    method: string;
    note: string | null;
    checklist: string[];
    verificationUrl?: string | null;
    qrCodeDataUrl?: string | null;
  };
  ownerId?: number; // Include ownerId to check ownership on frontend
  /// Read-only preview of the property's live NRMS restaurant/bar menu, only
  /// present when the owner has opted in. Null means either NRMS isn't
  /// active, there's no restaurant/bar, or the owner hasn't published it.
  nrmsMenuUrl?: string | null;
};

export function slugify(input: string) {
  return String(input || "")
    .toLowerCase()
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function buildPropertySlug(title: string, publicKey: string) {
  const base = slugify(title);
  return base ? `${base}-${publicKey}` : publicKey;
}

function safeString(v: any): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s ? s : null;
}

function normalizeRoomsSpecInput(roomsSpec: any): any[] {
  if (Array.isArray(roomsSpec)) return roomsSpec;
  if (typeof roomsSpec === "string") {
    try {
      const parsed = JSON.parse(roomsSpec);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** Public pages name the team, never the staff member who did the review. */
function publicVerifierName(actor: any): string | null {
  if (!actor || typeof actor !== "object") return null;
  return "NoLSAF Verification Team";
}

function buildPhysicalVerification(p: any): PublicPropertyDetail["physicalVerification"] | undefined {
  const record = p?.physicalVerification || p?.verification;
  if (!record || typeof record !== "object") return undefined;

  const status = String(record.status || "").toUpperCase();
  if (status !== "VERIFIED" && status !== "PENDING") return undefined;

  const verifiedAt = record?.verifiedAt instanceof Date
    ? record.verifiedAt.toISOString()
    : typeof record?.verifiedAt === "string"
      ? record.verifiedAt
      : null;
  const checklist = Array.isArray(record.checklist)
    ? record.checklist.map((item: any) => String(item || "").trim()).filter(Boolean)
    : [];

  return {
    status,
    verifiedAt,
    verifiedBy: publicVerifierName(record.verifier),
    verifiedByRole: "ADMIN",
    method: safeString(record.method) || DEFAULT_PROPERTY_VERIFICATION_METHOD,
    note: safeString(record.note),
    checklist: checklist.length
      ? checklist
      : ["Property details reviewed", "Location and listing information checked", "Photos and stay information reviewed", "Host listing approved"],
    verificationUrl: safeString(record.verificationUrl),
    qrCodeDataUrl: safeString(record.qrCodeDataUrl)
  };
}

/** Owner form flags in Property.services and the tag each one stands for (owner add-property servicesToArray). */
const SERVICE_FLAG_TAGS: Record<string, string> = {
  breakfastIncluded: "Breakfast included",
  breakfastAvailable: "Breakfast available",
  restaurant: "Restaurant",
  bar: "Bar",
  pool: "Pool",
  sauna: "Sauna",
  laundry: "Laundry",
  roomService: "Room service",
  privateChef: "Private chef",
  security24: "24h security",
  firstAid: "First aid",
  fireExtinguisher: "Fire extinguisher",
  onSiteShop: "On-site shop",
  nearbyMall: "Nearby mall",
  socialHall: "Social hall",
  sportsGames: "Sports & games",
  gym: "Gym",
  acceptGroupBookings: "Group stay",
  freeCancellation: "Free cancellation",
};

/**
 * Every service tag a property carries, lower-cased, whatever shape
 * Property.services was saved in: a legacy array of tags, or the current
 * object with a `tags` list plus yes/no flags (older objects may have flags
 * and no tags). The public amenities filter matches against this set.
 */
export function serviceTagSet(services: unknown): Set<string> {
  let value: unknown = services;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return new Set(); }
  }
  const tags = new Set<string>();
  const add = (t: unknown) => { if (typeof t === "string" && t.trim()) tags.add(t.trim().toLowerCase()); };
  if (Array.isArray(value)) {
    value.forEach(add);
  } else if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.tags)) obj.tags.forEach(add);
    for (const [flag, tag] of Object.entries(SERVICE_FLAG_TAGS)) if (obj[flag] === true) add(tag);
    if (obj.parking === "free") add("Free parking");
  }
  return tags;
}

/**
 * Every nightly price a guest can book at this property: the base price and
 * each room option's price. The public price filter matches against these, so
 * a stay priced only through its rooms (no basePrice) is still found, and a
 * stay whose cheapest room is below the range but has a room inside it counts.
 */
export function nightlyPriceOptions(p: any): number[] {
  const out: number[] = [];
  const basePrice = p?.basePrice != null ? Number(p.basePrice) : NaN;
  if (Number.isFinite(basePrice) && basePrice > 0) out.push(basePrice);
  for (const room of normalizeRoomsSpecInput(p?.roomsSpec)) {
    const value = Number((room as any)?.pricePerNight ?? (room as any)?.price ?? NaN);
    // Filter on what the guest actually pays: the room's discount applies.
    if (Number.isFinite(value) && value > 0) out.push(discountedNightlyNet(value, roomDiscountPercent(room)));
  }
  return out;
}

function extractEffectiveBasePrice(p: any): number | null {
  const basePrice = p?.basePrice != null ? Number(p.basePrice) : NaN;
  if (Number.isFinite(basePrice) && basePrice > 0) return basePrice;

  const roomsSpec = normalizeRoomsSpecInput(p?.roomsSpec);
  const roomPrices = roomsSpec
    .map((room: any) => {
      const raw = room?.pricePerNight ?? room?.price ?? null;
      const value = Number(raw);
      // The "from" price is the lowest a guest pays, discount included.
      return Number.isFinite(value) && value > 0 ? discountedNightlyNet(value, roomDiscountPercent(room)) : null;
    })
    .filter((value: number | null): value is number => value != null);

  if (roomPrices.length === 0) return null;
  return Math.min(...roomPrices);
}

function isRenderablePublicImageUrl(url: string) {
  // Never expose browser-only blob URLs on the public site (they won't load for other users)
  // Also exclude file:// style local paths and base64 data URIs. Data URIs can make
  // public property payloads multiple megabytes before the browser even paints.
  const u = url.trim();
  if (!u) return false;
  if (u.startsWith("blob:")) return false;
  if (u.startsWith("file:")) return false;
  if (u.startsWith("data:")) return false;
  return true;
}

function optimizeCloudinaryImageUrl(url: string, width = 1280): string {
  if (!/res\.cloudinary\.com\/.+\/image\/upload\//i.test(url)) return url;
  if (/\/image\/upload\/[^/]*(?:f_auto|q_auto|w_)\b/i.test(url)) return url;
  const clampedWidth = Math.min(2400, Math.max(320, Math.round(width)));
  return url.replace("/image/upload/", `/image/upload/f_auto,q_auto,w_${clampedWidth}/`);
}

export function toPublicImageUrl(url: string, width?: number): string | null {
  const safe = safeString(url);
  if (!safe || !isRenderablePublicImageUrl(safe)) return null;
  return optimizeCloudinaryImageUrl(safe, width);
}

function pickRoomImages(roomsSpec: any): string[] {
  if (!Array.isArray(roomsSpec)) return [];
  const out: string[] = [];
  for (const r of roomsSpec) {
    const arr = (r as any)?.roomImages;
    if (!Array.isArray(arr)) continue;
    for (const v of arr) {
      const s = safeString(v);
      if (s && isRenderablePublicImageUrl(s)) out.push(s);
    }
  }
  return out;
}

export function pickImages(opts: {
  images?: Array<Pick<PropertyImage, "url" | "thumbnailUrl" | "status">> | null;
  photos?: any;
  limit?: number | null;
}): string[] {
  const { images, limit = 12 } = opts;

  // Normalize photos: MariaDB adapter may return JSON fields as strings rather than parsed arrays
  let photos = opts.photos;
  if (typeof photos === "string") {
    try { photos = JSON.parse(photos); } catch { photos = null; }
  }

  const out: string[] = [];

  // The owner's photos list carries their chosen order, cover first. When it
  // holds real web URLs it decides the order; each photo still uses its
  // processed thumbnail when an image row has one. Image rows are sorted by
  // upload time, so leading with them ignored "Make cover".
  const orderedPhotoUrls = Array.isArray(photos)
    ? photos.map((p: any) => String(p || "").trim()).filter((u: string) => /^https?:\/\//i.test(u))
    : [];
  const rows = Array.isArray(images) ? images : [];
  if (orderedPhotoUrls.length) {
    const rowByUrl = new Map<string, Pick<PropertyImage, "url" | "thumbnailUrl" | "status">>();
    for (const row of rows) {
      const u = safeString(row.url);
      if (u) rowByUrl.set(u, row);
    }
    for (const u of orderedPhotoUrls) {
      const row = rowByUrl.get(u);
      const thumb = row ? safeString(row.thumbnailUrl) : null;
      const pub = toPublicImageUrl(thumb || u, thumb ? 900 : 1600);
      if (pub) out.push(pub);
    }
  }

  // Prefer moderated/processed images when available; otherwise take whatever exists.
  if (rows.length) {
    const urls = rows
      .map((i) => toPublicImageUrl(safeString(i.thumbnailUrl) || safeString(i.url) || "", i.thumbnailUrl ? 900 : 1600))
      .filter((u): u is string => typeof u === "string");
    out.push(...urls);
  }

  if (Array.isArray(photos) && photos.length) {
    const urls = photos
      .map((p: any) => toPublicImageUrl(String(p || ""), 1600))
      .filter((u): u is string => typeof u === "string");
    out.push(...urls);
  }

  // Unique, preserve order
  const uniq = Array.from(new Set(out));
  if (limit === null) return uniq;
  return uniq.slice(0, Math.max(1, limit));
}

export function formatLocation(p: {
  city?: string | null;
  district?: string | null;
  ward?: string | null;
  regionName?: string | null;
  country?: string | null;
}) {
  const parts = [p.city, p.ward, p.district, p.regionName, p.country]
    .map((s) => (typeof s === "string" ? s.trim() : ""))
    .filter(Boolean);
  return parts.join(", ");
}

export function toBrowseCard(row: any, terms: any, inspected: boolean, monthlySearch: boolean): PublicPropertyCard | null {
  const dual = row.rentalMode === "NIGHTLY" && terms?.kind === "ADDON" && terms.addonStatus === "APPROVED";
  if (monthlySearch && row.rentalMode !== "LONG_STAY" && !dual) return null;
  const card = toPublicCard({ ...row, longStayListing: terms, longStayInspected: inspected });
  if (!dual) return card;
  return { ...card, monthly: { monthlyRent: Number(terms.monthlyRent), currency: terms.currency, inspected, furnishing: terms.furnishing ?? null },
    stayView: monthlySearch ? "month" : "night" };
}

export function toPublicCard(p: any): PublicPropertyCard {
  const id = Number(p.id);
  const slug = buildPropertySlug(String(p.title || ""), String(p.nrmsBookingKey || ""));
  const rentalMode = p.rentalMode === "LONG_STAY" ? "LONG_STAY" : "NIGHTLY";
  const monthlyRent = Number(p.longStayListing?.monthlyRent);
  const longStay = rentalMode === "LONG_STAY" && Number.isFinite(monthlyRent) && monthlyRent > 0
    ? { monthlyRent, currency: p.longStayListing.currency ?? "TZS", inspected: p.longStayInspected === true, furnishing: p.longStayListing.furnishing ?? null }
    : null;
  // If primaryImage is pre-extracted (e.g. from a raw SQL query using JSON_EXTRACT or
  // batchResolvePrimaryImages), use it directly — but still validate it's a renderable URL
  // so base64 data URIs from the legacy photos JSON field can never reach the browser.
  let primaryImage: string | null;
  if (Object.prototype.hasOwnProperty.call(p, 'primaryImage')) {
    const raw = typeof p.primaryImage === 'string' ? p.primaryImage.trim() : null;
    const batched = raw ? toPublicImageUrl(raw, 900) : null;
    if (batched) {
      primaryImage = batched;
    } else if (p.photos || p.images) {
      // batchResolvePrimaryImages only checks photos[0]. If that was a data: URI, it returns null.
      // Fall back to pickImages which scans the entire photos array for any valid URL.
      // This handles properties that have a valid URL at photos[1+] but a data: URI at photos[0].
      const fallback = pickImages({ images: p.images, photos: p.photos, limit: 1 });
      primaryImage = fallback[0] ?? null;
    } else {
      primaryImage = null;
    }
  } else {
    const images = pickImages({ images: p.images, photos: p.photos, limit: 1 });
    primaryImage = images[0] ?? null;
  }

  return {
    id,
    slug,
    title: String(p.title || ""),
    type: String(p.type || ""),
    location: formatLocation(p),
    regionName: p.regionName ?? null,
    district: p.district ?? null,
    ward: p.ward ?? null,
    street: hasPublicExactLocation(p.type) ? p.street ?? null : null,
    city: p.city ?? null,
    country: p.country ?? null,
    parkPlacement: p.parkPlacement === "INSIDE" || p.parkPlacement === "NEARBY" ? p.parkPlacement : null,
    primaryImage,
    services: publicServices(p.type, p.services) as any, // Preserve full services object (may contain commissionPercent, discountRules)
    basePrice: rentalMode === "NIGHTLY" ? extractEffectiveBasePrice(p) : null,
    currency: p.currency ?? null,
    rentalMode,
    longStay,
    maxGuests: typeof p.maxGuests === "number" ? p.maxGuests : (p.maxGuests != null ? Number(p.maxGuests) : null),
    bedroomSizes: homeSizes(p),
    totalBedrooms: typeof p.totalBedrooms === "number" ? p.totalBedrooms : (p.totalBedrooms != null ? Number(p.totalBedrooms) : null),
    totalBathrooms: typeof p.totalBathrooms === "number" ? p.totalBathrooms : (p.totalBathrooms != null ? Number(p.totalBathrooms) : null),
  };
}

/**
 * Re-keys the owner's { originalUrl: area } map to the public URLs that
 * pickImages produces (thumbnail or resized original), so the page can match
 * them. Only known area keys pass (lib/photoAreas.ts).
 */
export function publicPhotoAreas(p: any): Record<string, string> | null {
  let raw = p?.photoAreas;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rowByUrl = new Map<string, any>();
  for (const row of Array.isArray(p?.images) ? p.images : []) {
    const u = safeString(row?.url);
    if (u) rowByUrl.set(u, row);
  }
  const out: Record<string, string> = {};
  for (const [url, area] of Object.entries(raw as Record<string, unknown>)) {
    if (!isPhotoArea(area)) continue;
    const u = String(url || "").trim();
    if (!u) continue;
    const row = rowByUrl.get(u);
    const thumb = row ? safeString(row.thumbnailUrl) : null;
    for (const pub of [toPublicImageUrl(thumb || u, thumb ? 900 : 1600), toPublicImageUrl(u, 1600)]) {
      if (pub) out[pub] = area;
    }
  }
  return Object.keys(out).length ? out : null;
}

export function toPublicDetail(p: any): PublicPropertyDetail {
  const id = Number(p.id);
  const slug = buildPropertySlug(String(p.title || ""), String(p.nrmsBookingKey || ""));
  const propertyImages = pickImages({ images: p.images, photos: p.photos, limit: null });
  const roomImages = pickRoomImages(p.roomsSpec);
  const images = Array.from(new Set<string>([...propertyImages, ...roomImages]));
  const effectiveBasePrice = extractEffectiveBasePrice(p);

  // Private homes: approximate point and no street before booking. The exact
  // location reaches the guest through their confirmed booking instead.
  const exactLocation = hasPublicExactLocation(p.type);
  const rawLat = p.latitude !== null && typeof p.latitude !== "undefined" ? Number(p.latitude) : null;
  const rawLng = p.longitude !== null && typeof p.longitude !== "undefined" ? Number(p.longitude) : null;
  const hasPoint = rawLat != null && rawLng != null && Number.isFinite(rawLat) && Number.isFinite(rawLng);
  const point = hasPoint
    ? exactLocation
      ? { latitude: rawLat as number, longitude: rawLng as number }
      : approximateCoordinates(id, rawLat as number, rawLng as number)
    : { latitude: null, longitude: null };

  return {
    id,
    slug,
    title: String(p.title || ""),
    type: String(p.type || ""),
    status: String(p.status || ""),
    description: typeof p.description === "string" ? p.description : null,
    buildingType: typeof p.buildingType === "string" ? p.buildingType : (p.buildingType ?? null),
    totalFloors: typeof p.totalFloors === "number" ? p.totalFloors : (p.totalFloors != null ? Number(p.totalFloors) : null),
    regionName: p.regionName ?? null,
    district: p.district ?? null,
    ward: p.ward ?? null,
    city: p.city ?? null,
    street: exactLocation ? p.street ?? null : null,
    country: p.country ?? null,
    latitude: point.latitude,
    longitude: point.longitude,
    locationPrecision: exactLocation ? "EXACT" : "APPROXIMATE",
    locationRadiusMeters: exactLocation ? null : APPROX_LOCATION_RADIUS_M,
    images,
    photoAreas: publicPhotoAreas(p),
    basePrice: effectiveBasePrice,
    currency: p.currency ?? null,
    maxGuests: typeof p.maxGuests === "number" ? p.maxGuests : (p.maxGuests != null ? Number(p.maxGuests) : null),
    totalBedrooms: typeof p.totalBedrooms === "number" ? p.totalBedrooms : (p.totalBedrooms != null ? Number(p.totalBedrooms) : null),
    totalBathrooms: typeof p.totalBathrooms === "number" ? p.totalBathrooms : (p.totalBathrooms != null ? Number(p.totalBathrooms) : null),
    services: publicServices(p.type, p.services) as any, // Preserve full services object (may contain commissionPercent, discountRules)
    roomsSpec: Array.isArray(p.roomsSpec) ? p.roomsSpec : [],
    physicalVerification: buildPhysicalVerification(p),
    ownerId: p.ownerId ? Number(p.ownerId) : undefined, // Include ownerId to check ownership
    nrmsMenuUrl: typeof p.nrmsMenuUrl === "string" ? p.nrmsMenuUrl : null,
  };
}

