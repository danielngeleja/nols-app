/**
 * Stays near the place a visitor is coming for, for people who know the name of
 * a university or a hospital but not our regions and districts.
 *
 * Distances for private homes are measured from the same shifted point guests
 * see everywhere, so asking again and again from different places never finds a home.
 */
import { buildPropertySlug, nightlyPriceOptions, pickImages } from "./publicPropertyDto.js";
import { extractPublicKeyFromSlug } from "./publicPropertyKey.js";
import { approximateCoordinates, hasPublicExactLocation } from "./propertyLocationPrivacy.js";
import { homeUnits } from "./homeSizes.js";
import { addonLines, MONTHLY_ON_SALE_WHERE } from "./longStay/leaseBlock.js";
import { effectiveRoomSelectionCode, roomsSpecEntries } from "./roomSelectionCode.js";
import { freeRoomsOf, freeStays, STAY_AVAILABILITY_SELECT, type StayAvailability, type StayDates } from "./stayAvailability.js";
import { asGuestPays, driveBetween, kmBetween, onMap, type StayDrive } from "./salesEvents.js";
import { pointInCountry } from "./salesEventPlaces.js";
import { knownPlaces, placeWords, type FoundPlace, type PlaceKind } from "./knownPlaces.js";

/** Close first; further out only when nothing is close. */
export const NEAR_KM = 15, FAR_KM = 30;
export const MAX_NEAR = 40;
/** A private home is moved up to 350 m, so the search box is a little wider than the circle. */
const SHIFT_KM = 0.5;

export type Point = { latitude: number; longitude: number };
export type NearAsk = { point: Point; monthly: boolean; /** 3 means three or more. */ bedrooms?: number; dates?: StayDates | null };

export const NEAR_COLUMNS = {
  ...STAY_AVAILABILITY_SELECT,
  nrmsBookingKey: true, title: true, type: true, basePrice: true, currency: true, services: true, totalBedrooms: true,
  ward: true, district: true, city: true, regionName: true, latitude: true, longitude: true, photos: true,
  images: { select: { url: true, thumbnailUrl: true, status: true }, orderBy: { createdAt: "asc" } },
  longStayListing: { select: { monthlyRent: true, currency: true, roomCode: true, addonRooms: true } },
};

export const shownAt = (property: any) => {
  const exact = { latitude: Number(property.latitude), longitude: Number(property.longitude) };
  const approximate = !hasPublicExactLocation(property.type);
  return { approximate, at: approximate ? approximateCoordinates(property.id, exact.latitude, exact.longitude) : exact };
};
const fits = (bedrooms: number, wanted: number | undefined) => wanted === undefined || (wanted >= 3 ? bedrooms >= 3 : bedrooms === wanted);

/** What the guest pays for a month, or null when no home here has the size asked for. */
export function monthlyFrom(property: any, bedrooms: number | undefined): number | null {
  const listing = property.longStayListing;
  if (!listing) return null;
  const lines = addonLines(listing), rooms = roomsSpecEntries(property.roomsSpec) as any[];
  const homes = lines
    ? lines.map((line) => {
        const room = rooms.find((one) => effectiveRoomSelectionCode(one) === line.roomCode);
        const [unit] = room ? homeUnits({ roomsSpec: [room], totalBedrooms: rooms.length === 1 ? property.totalBedrooms : null }) : [];
        return { bedrooms: unit?.bedrooms ?? null, price: line.monthlyRent ?? Number(listing.monthlyRent) };
      })
    : [{ bedrooms: homeUnits(property)[0]?.bedrooms ?? null, price: Number(listing.monthlyRent) }];
  const prices = homes.filter((home) => home.price > 0 && (bedrooms === undefined || (home.bedrooms != null && fits(home.bedrooms, bedrooms)))).map((home) => home.price);
  return prices.length ? Math.min(...prices) : null;
}

/** The lowest price for one night, commission included, or null when nothing fits. */
export function nightlyFrom(property: any, bedrooms: number | undefined, systemCommission: number, answer?: StayAvailability): number | null {
  const units = homeUnits(property).filter((unit) => unit.price != null && (!answer || freeRoomsOf(answer, unit.code, property.roomsSpec) !== 0));
  const prices = bedrooms === undefined
    ? units.length ? units.map((unit) => unit.price as number) : nightlyPriceOptions(property)
    : units.filter((unit) => fits(unit.bedrooms, bedrooms)).map((unit) => unit.price as number);
  return prices.length ? asGuestPays(property, Math.min(...prices), systemCommission) : null;
}

/** `within`: how far we had to look. `otherSizes`: stays as near that have another number of bedrooms. */
export async function staysNear(db: any, { point, monthly, bedrooms, dates }: NearAsk) {
  const lat = (FAR_KM + SHIFT_KM) / 111.2, lng = lat / Math.max(0.2, Math.cos((point.latitude * Math.PI) / 180));
  const [rows, settings] = await Promise.all([
    db.property.findMany({
      where: {
        status: "APPROVED",
        latitude: { gte: point.latitude - lat, lte: point.latitude + lat },
        longitude: { gte: point.longitude - lng, lte: point.longitude + lng },
        ...(monthly ? { AND: [MONTHLY_ON_SALE_WHERE] } : { rentalMode: "NIGHTLY" }),
      },
      select: NEAR_COLUMNS,
      take: 1000,
    }),
    db.systemSetting.findUnique({ where: { id: 1 }, select: { commissionPercent: true } }),
  ]);
  let near = (rows as any[])
    .map((property) => { const shown = shownAt(property); return { property, ...shown, km: kmBetween(point, shown.at) }; })
    .filter((row) => row.km <= FAR_KM)
    .sort((a, b) => a.km - b.km || b.property.id - a.property.id);
  const free = dates && !monthly && near.length ? await freeStays(near.map((row) => row.property), dates) : undefined;
  if (free) near = near.filter((row) => free.has(row.property.id));

  const commission = Number(settings?.commissionPercent ?? 0);
  const priced = near.map((row) => ({ ...row, price: monthly ? monthlyFrom(row.property, bedrooms) : nightlyFrom(row.property, bedrooms, commission, free?.get(row.property.id)) }));
  const fitting = priced.filter((row) => row.price != null);
  const within = fitting.some((row) => row.km <= NEAR_KM) ? NEAR_KM : FAR_KM;
  return {
    within,
    otherSizes: bedrooms === undefined ? 0 : priced.filter((row) => row.price == null).length,
    stays: fitting.filter((row) => row.km <= within).slice(0, MAX_NEAR).map(({ property, at, km, approximate, price }) => ({
      slug: buildPropertySlug(String(property.title || ""), String(property.nrmsBookingKey || "")),
      title: String(property.title || ""),
      type: String(property.type || ""),
      area: [...new Set([property.ward, property.city || property.district || property.regionName].filter(Boolean))].join(", "),
      image: pickImages({ images: property.images, photos: property.photos, limit: 1 })[0] ?? null,
      at: onMap(at), km: Math.round(km * 10) / 10, approximate, first: false,
      currency: (monthly ? property.longStayListing?.currency : property.currency) || "TZS",
      total: price as number,
    })),
  };
}

/** The road from one of our stays to that place. One end is always ours, so this is not a free route service. */
export async function driveNear(db: any, slug: string, to: Point): Promise<StayDrive | "none" | null> {
  const key = extractPublicKeyFromSlug(slug);
  const property = key ? await db.property.findFirst({ where: { nrmsBookingKey: key, status: "APPROVED", latitude: { not: null }, longitude: { not: null } }, select: { id: true, type: true, latitude: true, longitude: true } }) : null;
  if (!property) return null;
  const { at } = shownAt(property);
  return kmBetween(to, at) > FAR_KM + SHIFT_KM ? null : driveBetween(onMap(at), onMap(to));
}

const answered = new Map<string, { until: number; places: FoundPlace[] }>();
const KEEP_MS = 10 * 60_000, MAX_ANSWERS = 500, WAIT_MS = 6000;
const kindOf = (properties: any): PlaceKind => {
  if (properties.feature_type !== "poi") return "area";
  const about = String(properties.poi_category ?? "").toLowerCase();
  return /universit|college/.test(about) ? "university" : /hospital/.test(about) ? "hospital" : /airport/.test(about) ? "airport" : /stadium|arena|conference/.test(about) ? "venue" : /bus station/.test(about) ? "bus" : "place";
};

/** Places in Tanzania by name: ours first, then the map service's. Null when nothing could be asked and nothing is known. */
export async function findPlaces(query: string): Promise<FoundPlace[] | null> {
  const ours = knownPlaces(query).slice(0, 4), key = placeWords(query).join(" ");
  const had = answered.get(key);
  if (had && had.until > Date.now()) return had.places;
  const token = process.env.MAPBOX_ACCESS_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";
  if (!token || !key) return ours.length ? ours : null;
  try {
    const ask = new URLSearchParams({ q: query, country: "tz", language: "en", limit: "6", access_token: token });
    const response = await fetch(`https://api.mapbox.com/search/searchbox/v1/forward?${ask}`, { signal: AbortSignal.timeout(WAIT_MS) });
    if (!response.ok) throw new Error(String(response.status));
    const seen = [...ours];
    const theirs: FoundPlace[] = ((await response.json())?.features ?? []).flatMap((feature: any) => {
      const [longitude, latitude] = feature?.geometry?.coordinates ?? [], about = feature?.properties ?? {};
      const name = String(about.name || "").slice(0, 120), same = placeWords(name).join(" ");
      if (!same || ["country", "region"].includes(about.feature_type) || !Number.isFinite(latitude) || !Number.isFinite(longitude) || !pointInCountry("TZ", latitude, longitude)) return [];
      // The same name again is a repeat only when it is the same spot: Tanzania has more than one Masaki.
      if (seen.some((place) => placeWords(place.name).join(" ") === same && kmBetween({ latitude, longitude }, { latitude: place.at[1], longitude: place.at[0] }) < 5)) return [];
      const area = String(about.place_formatted || "").split(",").map((part) => part.trim().replace(/ Region$/, "")).filter((part) => part && part !== "Tanzania" && part !== name);
      const place: FoundPlace = { name, area: [...new Set(area)].join(", "), kind: kindOf(about), at: [Number(longitude.toFixed(5)), Number(latitude.toFixed(5))] };
      seen.push(place);
      return [place];
    });
    const places = [...ours, ...theirs].slice(0, 7);
    if (answered.size >= MAX_ANSWERS) answered.delete(answered.keys().next().value!);
    answered.set(key, { until: Date.now() + KEEP_MS, places });
    return places;
  } catch (error) {
    console.warn("[near-place] the map service did not answer:", (error as Error)?.message);
    return ours.length ? ours : null;
  }
}
