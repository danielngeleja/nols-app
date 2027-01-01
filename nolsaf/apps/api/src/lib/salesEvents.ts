/**
 * Event stay pages (docs/SALES_DISTRIBUTION.md, Event stays): one NoLSAF page
 * per public event, listing the approved nightly stays near each of its places.
 *
 * NoLSAF owns the page (name, dates, start point, story, which stays lead or
 * leave). Distances for private homes are measured from the same shifted point
 * guests see elsewhere, so an event page never narrows down a home's address.
 */
import { randomBytes } from "node:crypto";
import { buildPropertySlug, nightlyPriceOptions, pickImages, publicPhotoAreas, slugify, toPublicImageUrl } from "./publicPropertyDto.js";
import { extractPublicKeyFromSlug } from "./publicPropertyKey.js";
import { discountedNightlyNet, roomDiscountPercent } from "./roomDiscount.js";
import { existingRoomCode, roomTypeNameFor, roomsSpecEntries } from "./roomSelectionCode.js";
import { approximateCoordinates, hasPublicExactLocation } from "./propertyLocationPrivacy.js";
import { getRouteWithTraffic } from "./mapbox.js";
import { homeUnits } from "./homeSizes.js";
import { blockedPickIds, lowRatedAmong } from "./salesDistributionReferral.js";
import { REPEAT_OPEN_WINDOW_MS, bookingOutcome } from "./salesDistribution.js";
import { STAY_AVAILABILITY_SELECT, freeRoomsOf, freeStays, parseAvailabilityDate, type StayAvailability } from "./stayAvailability.js";
import { liveCollectionTours, isTourBlocked, tourBlocks, tourCards, tourCommissionPercent, type TourCard } from "./salesDistributionTours.js";
import { approvedOperatorProfile, bookablePackages, tourKey } from "./salesAgencyTours.js";
import { NOLSAF_ITSELF, eventTablesMissing } from "./salesEventCredit.js";
import { countryOpen, keyDays } from "./salesEventPlaces.js";

export const EVENT_KEY = /^[a-f0-9]{20}$/;
export const EVENT_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A tournament runs for a month. */
export const MAX_EVENT_DAYS = 45;
/** An event up to this long is booked whole; a longer one day by day. */
const WHOLE_EVENT_DAYS = 4;
/** Rooms open this long before the first day: owners have not set prices for later. */
export const ROOMS_OPEN_DAYS = 365;
/** Nights may be chosen this many days around the event. */
export const EVENT_MARGIN_DAYS = 7;
export const EVENT_RADIUS = { min: 1, max: 60, default: 15 };
/** Stays checked for free rooms on one page: the nearest, after the ones NoLSAF put first. */
export const MAX_EVENT_STAYS = 40;
const MAX_EVENT_TOURS = 3;
const DAY_MS = 86_400_000;

export const newEventKey = () => randomBytes(10).toString("hex");

export const isoDay = (date: Date | string) => new Date(date).toISOString().slice(0, 10);
export const addDays = (day: string, days: number) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS));
export const todayEat = (now = new Date()) => isoDay(new Date(now.getTime() + 3 * 3_600_000));

/** Dates are null until the organiser announces them. */
export type EventDates = { startsOn: Date | string | null; endsOn: Date | string | null };

export function eventEnded(event: Pick<EventDates, "endsOn">, now = new Date()): boolean {
  return event.endsOn != null && isoDay(event.endsOn) < todayEat(now);
}

/** One event through the years: its name without the year. */
export const sameEvent = (name: string) => name.toLowerCase().replace(/\b20\d\d\b/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** What a partner and an admin see: ENDED follows from the date, never from a job. */
export function eventState(event: { status: string; endsOn: Date | string | null }, now = new Date()): string {
  return event.status === "LIVE" && eventEnded(event, now) ? "ENDED" : event.status;
}

/** The day rooms open for this event, or null when they are open already or it has no dates. */
export function roomsOpenOn(event: EventDates, now = new Date()): string | null {
  if (event.startsOn == null) return null;
  const opens = addDays(isoDay(event.startsOn), -ROOMS_OPEN_DAYS);
  return opens > todayEat(now) ? opens : null;
}

/**
 * Arrive the day before, leave the day after; never in the past. A short event
 * is taken whole. A long one starts from the next day something happens at the
 * chosen place, because nobody means to book the whole month.
 */
export function defaultStayDates(event: EventDates, place: { days?: unknown } | null = null, now = new Date()) {
  if (event.startsOn == null || event.endsOn == null) return null;
  const today = todayEat(now), startsOn = isoDay(event.startsOn), endsOn = isoDay(event.endsOn);
  const next = keyDays(place?.days).find((d) => d.on >= today)?.on;
  const whole = endsOn < addDays(startsOn, WHOLE_EVENT_DAYS);
  const from = next ?? (whole ? startsOn : startsOn < today ? today : startsOn);
  const to = next ?? (whole ? endsOn : from);
  const before = addDays(from, -1);
  return { checkIn: before < today ? today : before, checkOut: addDays(to, 1) };
}

/** The nights a guest asked for, or why they cannot be used on this page. */
export function eventStayDates(event: EventDates, place: { days?: unknown } | null, checkIn: unknown, checkOut: unknown, now = new Date()) {
  const usual = defaultStayDates(event, place, now);
  if (!usual || event.startsOn == null || event.endsOn == null || roomsOpenOn(event, now)) return null;
  const chosen = checkIn || checkOut ? { checkIn: String(checkIn ?? ""), checkOut: String(checkOut ?? "") } : usual;
  const real = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && isoDay(`${day}T00:00:00Z`) === day;
  if (!real(chosen.checkIn) || !real(chosen.checkOut) || chosen.checkOut <= chosen.checkIn || chosen.checkIn < todayEat(now)) return null;
  if (chosen.checkIn < addDays(isoDay(event.startsOn), -EVENT_MARGIN_DAYS) || chosen.checkOut > addDays(isoDay(event.endsOn), EVENT_MARGIN_DAYS)) return null;
  const nights = Math.round((Date.parse(chosen.checkOut) - Date.parse(chosen.checkIn)) / DAY_MS);
  return { ...chosen, nights, range: { checkIn: parseAvailabilityDate(chosen.checkIn), checkOut: parseAvailabilityDate(chosen.checkOut) } };
}

/** A free public address for an event: its name and year (when known), with a number when taken. */
export async function freeEventSlug(db: any, name: string, startsOn: string | null, exceptId = 0): Promise<string> {
  const year = startsOn?.slice(0, 4) ?? "";
  const plain = slugify(name).slice(0, 78).replace(/-$/, "") || "event";
  const base = year ? plain.replace(new RegExp(`-${year}$`), "") : plain;
  for (let n = 1; n <= 50; n++) {
    const slug = [base, year, n > 1 ? n : ""].filter(Boolean).join("-");
    const taken = await db.salesEvent.findUnique({ where: { slug }, select: { id: true } });
    if (!taken || taken.id === exceptId) return slug;
  }
  return [base, year, randomBytes(3).toString("hex")].filter(Boolean).join("-");
}

export function kmBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad, dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 12_742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const stayColumns = {
  ...STAY_AVAILABILITY_SELECT,
  nrmsBookingKey: true, title: true, type: true, basePrice: true, currency: true, services: true,
  ward: true, district: true, city: true, regionName: true, latitude: true, longitude: true, photos: true,
  images: { select: { url: true, thumbnailUrl: true, status: true }, orderBy: { createdAt: "asc" } },
};

/** `at`: the point guests are shown, already shifted for a private home. */
export type EventStayRow = { property: any; at: { latitude: number; longitude: number }; km: number; approximate: boolean; choice: "FEATURED" | "HIDDEN" | null };

/** An event that is a programme, for good. The event says so itself; nothing else is asked. */
export const isProgramme = (event: { kind?: string | null } | null | undefined) => event?.kind === "PROGRAMME";
/** The places that joined the programme of this event; null for an ordinary event. */
async function placesInProgramme(db: any, eventId: unknown): Promise<number[] | null> {
  if (eventId == null || !isProgramme(await db.salesEvent?.findUnique?.({ where: { id: eventId } }))) return null;
  const programme = await db.eventProgramme.findUnique({ where: { eventId }, select: { id: true } });
  const joined: any[] = programme ? await db.eventProgrammeProperty.findMany({ where: { programmeId: programme.id, state: "JOINED" }, select: { propertyId: true } }) : [];
  return joined.map((j) => j.propertyId);
}

/**
 * Approved nightly stays in range of one place of an event: featured first,
 * then the nearest. None where NoLSAF is not open yet. Stays NoLSAF keeps out of partner collections, and ones guests rate
 * below the pick rating, stay out here too.
 */
export async function staysNearPlace(db: any, place: any, options: { only?: number; withHidden?: boolean; count?: boolean; /** Also places that did not join: only for asking their owners. */ everyone?: boolean } = {}): Promise<EventStayRow[]> {
  if (place.latitude == null || place.longitude == null || !countryOpen(place.country)) return [];
  const members = options.everyone ? null : await placesInProgramme(db, place.eventId);
  if (members && (!members.length || (options.only && !members.includes(options.only)))) return [];
  const start = { latitude: Number(place.latitude), longitude: Number(place.longitude) };
  const radius = Number(place.radiusKm) || EVENT_RADIUS.default;
  // Half a kilometre more, because a private home is measured from its shifted point.
  const lat = (radius + 0.5) / 111.2, lng = lat / Math.max(0.2, Math.cos((start.latitude * Math.PI) / 180));
  const [rows, choices] = await Promise.all([
    db.property.findMany({
      where: {
        status: "APPROVED", rentalMode: "NIGHTLY", ...(options.only ? { id: options.only } : members ? { id: { in: members } } : {}),
        latitude: { gte: start.latitude - lat, lte: start.latitude + lat },
        longitude: { gte: start.longitude - lng, lte: start.longitude + lng },
      },
      select: options.only || options.count ? { id: true, type: true, latitude: true, longitude: true } : stayColumns,
      take: 500,
    }),
    // A pin not saved yet has no choices.
    place.id == null ? [] : db.salesEventStay.findMany({ where: { placeId: place.id, ...(options.only ? { propertyId: options.only } : {}) }, select: { propertyId: true, choice: true } }),
  ]);
  const choiceOf = new Map<number, any>(choices.map((c: any) => [c.propertyId, c.choice]));
  const near: EventStayRow[] = [];
  for (const property of rows) {
    if (members && !members.includes(property.id)) continue;
    // What was shown first or hidden while it was an ordinary event no longer counts.
    const choice = members ? null : choiceOf.get(property.id) ?? null;
    if (choice === "HIDDEN" && !options.withHidden) continue;
    const exact = { latitude: Number(property.latitude), longitude: Number(property.longitude) };
    const approximate = !hasPublicExactLocation(property.type);
    const at = approximate ? approximateCoordinates(property.id, exact.latitude, exact.longitude) : exact;
    const km = kmBetween(start, at);
    if (km <= radius) near.push({ property, at, km: Math.round(km * 10) / 10, approximate, choice });
  }
  const ids = near.map((row) => row.property.id);
  const [blocked, low] = await Promise.all([blockedPickIds(db, ids), lowRatedAmong(db, ids)]);
  return near
    .filter((row) => !blocked.has(row.property.id) && !low.has(row.property.id))
    .sort((a, b) => Number(b.choice === "FEATURED") - Number(a.choice === "FEATURED") || a.km - b.km || b.property.id - a.property.id);
}

const counted = new Map<string, { at: number; ids: number[] }>();
let counting = false;
const COUNT_FOR_MS = 3_600_000, MAX_COUNTED = 2000;
const countKey = (place: any) => `${place.id}:${place.latitude}:${place.longitude}:${place.radiusKm}`;

/**
 * How many stays are near an event, for the list of events: null until counted. Nobody waits for it;
 * a reading starts the next count in the background, one place after another.
 */
export function staysNearEvent(places: any[]): number | null {
  const known = places.filter((p) => p.latitude != null && countryOpen(p.country)).map((p) => counted.get(countKey(p)));
  return known.some((k) => !k) ? null : new Set(known.flatMap((k) => k!.ids)).size;
}
export async function countStaysNear(db: any, places: any[]): Promise<void> {
  if (counting) return;
  counting = true;
  try {
    for (const place of places) {
      if (place.latitude == null || !countryOpen(place.country)) continue;
      const key = countKey(place), known = counted.get(key);
      if (known && Date.now() - known.at < COUNT_FOR_MS) continue;
      const ids = (await staysNearPlace(db, place, { count: true })).map((row) => row.property.id);
      if (counted.size >= MAX_COUNTED) counted.delete(counted.keys().next().value!);
      counted.set(key, { at: Date.now(), ids });
    }
  } catch (error) {
    console.warn("[sales-events] stays near events were not counted:", (error as any)?.message);
  } finally { counting = false; }
}

/** The lowest nightly price still free on these nights, as the guest pays it. */
export function guestNightlyFrom(property: any, answer: StayAvailability, systemCommission: number): number | null {
  const free = homeUnits(property)
    .filter((unit) => unit.price != null && freeRoomsOf(answer, unit.code, property.roomsSpec) !== 0)
    .map((unit) => unit.price as number);
  const options = free.length ? free : nightlyPriceOptions(property);
  return options.length ? asGuestPays(property, Math.min(...options), systemCommission) : null;
}

/** The owner's nightly price with NoLSAF's commission on it. */
export function asGuestPays(property: any, net: number, systemCommission: number): number {
  const own = Number(readJson(property.services)?.commissionPercent);
  const percent = Number.isFinite(own) && own >= 0 && own <= 100 ? own : systemCommission;
  return Math.round(net * (1 + Math.max(0, Math.min(100, percent || 0)) / 100) * 100) / 100;
}

/** MariaDB can hand JSON columns back as strings. */
const readJson = (value: unknown): any => { if (typeof value !== "string") return value; try { return JSON.parse(value); } catch { return null; } };
const positive = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : null; };
const PEEK_PHOTOS = 24;
const words = (value: unknown): string[] => (Array.isArray(value) ? value : []).filter((item) => typeof item === "string").map((item) => item.trim()).filter(Boolean);
const bedList = (beds: any) => ["king", "queen", "full", "twin"].flatMap((kind) => { const count = positive(beds?.[kind]); return count ? [{ kind, count: Math.floor(count) }] : []; });

/**
 * What a guest sees of one stay without leaving the event: its rooms still free on these nights with
 * the price of each, its photos, what it offers and what guests think of it. Null when the stay is
 * not on this event's page.
 */
export async function eventStayPeek(db: any, place: any, dates: NonNullable<ReturnType<typeof eventStayDates>>, slug: string) {
  const key = extractPublicKeyFromSlug(slug);
  if (!key) return null;
  const property = await db.property.findFirst({ where: { nrmsBookingKey: key, status: "APPROVED", rentalMode: "NIGHTLY" }, select: { ...stayColumns, photoAreas: true, description: true, totalBedrooms: true, totalBathrooms: true } });
  const [near] = property ? await staysNearPlace(db, place, { only: property.id }) : [];
  if (!near) return null;
  const spec = readJson(property.roomsSpec), services = readJson(property.services);
  const stay = { ...property, roomsSpec: spec, services };
  const reviewed = { propertyId: property.id, isPublished: true, isHidden: false };
  const [free, settings, rating, said] = await Promise.all([
    freeStays([property], dates.range),
    db.systemSetting.findUnique({ where: { id: 1 }, select: { commissionPercent: true } }),
    db.propertyReview.aggregate({ where: reviewed, _avg: { rating: true }, _count: { _all: true } }).catch(() => null),
    db.propertyReview.findFirst({ where: { ...reviewed, isVerified: true, comment: { not: null } }, orderBy: { createdAt: "desc" }, select: { rating: true, comment: true } }).catch(() => null),
  ]);
  const answer = free.get(property.id), system = Number(settings?.commissionPercent ?? 0);
  const totalOf = (net: number | null) => (net == null ? null : Math.round(asGuestPays(stay, net, system) * dates.nights * 100) / 100);
  const saved = roomsSpecEntries(spec) as any[];
  const rooms = !answer ? [] : saved.flatMap((room, index) => {
    const code = existingRoomCode(room), name = roomTypeNameFor(room);
    const left = freeRoomsOf(answer, code || name, spec);
    const own = positive(room?.pricePerNight ?? room?.price);
    const discount = own ? roomDiscountPercent(room) : null;
    const total = totalOf(own ? discountedNightlyNet(own, discount) : positive(property.basePrice)), extra = positive(room?.extraGuestFee);
    if (left === 0 || total == null) return [];
    return [{
      code, index, name: name || "Room", whole: room?.bookingMode === "ENTIRE_UNIT", total, left,
      was: discount ? totalOf(own) : null, discount: discount || null,
      guests: positive(room?.maxGuestsPerUnit), priceFor: extra ? positive(room?.includedGuests) : null, extraGuest: extra ? asGuestPays(stay, extra, system) : null,
      beds: bedList(room?.beds),
      bedrooms: (Array.isArray(room?.bedrooms) ? room.bedrooms : []).slice(0, 12).map((bedroom: any, n: number) => ({ name: String(bedroom?.name || `Bedroom ${n + 1}`), beds: bedList(bedroom?.beds) })),
      about: String(room?.roomDescription || room?.description || "").trim().slice(0, 600),
      bath: ["yes", "no"].includes(String(room?.bathPrivate || "").toLowerCase()) ? String(room.bathPrivate).toLowerCase() === "yes" : null,
      has: [...new Set([...words(room?.otherAmenities), ...words(room?.amenities), ...words(room?.bathItems)])].slice(0, 40),
      photos: words(room?.roomImages).map((url) => toPublicImageUrl(url, 1280)).filter(Boolean).slice(0, 5),
    }];
  });
  // A listing sold only as a whole, with no rooms written down.
  if (!saved.length && answer) {
    const total = totalOf(positive(property.basePrice));
    if (total != null) rooms.push({ code: null, index: -1, name: "The whole place", whole: true, total, left: null, was: null, discount: null, guests: positive(property.maxGuests), priceFor: null, extraGuest: null, beds: [], bedrooms: [], about: "", bath: null, has: [], photos: [] });
  }
  const areas = publicPhotoAreas(property) ?? {};
  const { commissionPercent: _commission, discountRules: _discounts, verification: _check, physicalVerification: _physical, ...offers } = services && !Array.isArray(services) ? services : {} as any;
  // Named places with distances would give a private home away.
  if (near.approximate) delete (offers as any).nearbyFacilities;
  const count = Number(rating?._count?._all ?? 0);
  return {
    rooms: rooms.sort((a, b) => a.total - b.total),
    photos: pickImages({ images: property.images, photos: property.photos, limit: PEEK_PHOTOS }).map((url) => ({ url, area: areas[url] ?? null })),
    services: Array.isArray(services) ? services : offers,
    about: String(property.description || "").trim().slice(0, 2000),
    facts: { guests: positive(property.maxGuests), bedrooms: positive(property.totalBedrooms), bathrooms: positive(property.totalBathrooms) },
    said: said?.comment?.trim() ? { rating: said.rating, comment: String(said.comment).trim().slice(0, 400) } : null,
    rating: count ? { average: Math.round(Number(rating._avg.rating) * 10) / 10, count } : null,
  };
}

/** The public list for the chosen nights: only stays with a room free on all of them. */
export async function eventStayCards(db: any, place: any, dates: NonNullable<ReturnType<typeof eventStayDates>>, choose: (rows: EventStayRow[]) => EventStayRow[] = (rows) => rows.slice(0, MAX_EVENT_STAYS)) {
  const rows = choose(await staysNearPlace(db, place));
  if (!rows.length) return [];
  const [free, settings] = await Promise.all([
    freeStays(rows.map((row) => row.property), dates.range),
    db.systemSetting.findUnique({ where: { id: 1 }, select: { commissionPercent: true } }),
  ]);
  return rows.flatMap(({ property, at, km, approximate, choice }) => {
    const answer = free.get(property.id);
    const nightly = answer ? guestNightlyFrom(property, answer, Number(settings?.commissionPercent ?? 0)) : null;
    if (!nightly) return [];
    return [{
      slug: buildPropertySlug(String(property.title || ""), String(property.nrmsBookingKey || "")),
      title: String(property.title || ""),
      type: String(property.type || ""),
      area: [...new Set([property.ward, property.city || property.district || property.regionName].filter(Boolean))].join(", "),
      image: pickImages({ images: property.images, photos: property.photos, limit: 1 })[0] ?? null,
      // For the map: a private home gives its shifted point, as on its own page.
      at: onMap(at),
      km, approximate, first: choice === "FEATURED",
      currency: property.currency || "TZS",
      total: Math.round(nightly * dates.nights * 100) / 100,
      /** For our own reckoning; an ordinary event page never sends it. */
      free: Number(answer!.summary?.totalAvailableRooms ?? 0),
    }];
  });
}

/** Longitude first, as maps read it. */
export const onMap = (point: { latitude: unknown; longitude: unknown }): [number, number] => [Number(point.longitude), Number(point.latitude)];

export type StayDrive = { km: number; minutes: number; line: Array<[number, number]> };
const knownDrives = new Map<string, { at: number; drive: StayDrive }>();
const KEEP_DRIVE_MS = 24 * 3_600_000, MAX_DRIVES = 500;

/**
 * The drive from a stay of this page to the venue on an ordinary day. Both ends are ours, never the
 * caller's, so this cannot be used as a free route service; a private home starts from its shifted point.
 * Null when the stay is not on the page, "none" when no road was found.
 */
export async function eventStayDrive(db: any, place: any, slug: string): Promise<StayDrive | "none" | null> {
  const key = extractPublicKeyFromSlug(slug);
  const property = key ? await db.property.findFirst({ where: { nrmsBookingKey: key, status: "APPROVED", rentalMode: "NIGHTLY" }, select: { id: true } }) : null;
  const [near] = property ? await staysNearPlace(db, place, { only: property.id }) : [];
  return near ? driveBetween(onMap(near.at), onMap(place)) : null;
}

/** The road between two points, kept a day. Callers make sure one end is a stay of ours. */
export async function driveBetween(from: [number, number], to: [number, number]): Promise<StayDrive | "none"> {
  const pair = `${from}:${to}`;
  const known = knownDrives.get(pair);
  if (known && Date.now() - known.at < KEEP_DRIVE_MS) return known.drive;
  const answer = await getRouteWithTraffic({ from: { lng: from[0], lat: from[1] }, to: { lng: to[0], lat: to[1] }, profile: "driving", alternatives: false });
  const route = answer?.routes[0], points = route?.geometry?.coordinates;
  if (!route || !Array.isArray(points) || points.length < 2) return "none";
  const drive: StayDrive = {
    km: Math.round(route.distance / 100) / 10, minutes: Math.max(1, Math.round(route.duration / 60)),
    line: points.map(([lng, lat]: [number, number]) => [Number(lng.toFixed(5)), Number(lat.toFixed(5))]),
  };
  if (knownDrives.size >= MAX_DRIVES) knownDrives.delete(knownDrives.keys().next().value!);
  knownDrives.set(pair, { at: Date.now(), drive });
  return drive;
}

/** A car must be able to come this close to an event's point, or directions end in the wrong place. */
export const ROAD_WITHIN_M = 100;
const ROAD_WAIT_MS = 6000;

/** Where a car can really stop for this point, and how far that is from it. Null when the road service did not answer. */
export async function roadNear(point: { latitude: number; longitude: number }): Promise<{ metres: number; at: [number, number] } | null> {
  const to = { lng: point.longitude, lat: point.latitude };
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Any drive to the point ends where the road does, so a short one from the north is enough.
  const answer = await Promise.race([
    getRouteWithTraffic({ from: { lng: to.lng, lat: to.lat + 0.01 }, to, profile: "driving", alternatives: false }).catch(() => null),
    new Promise<null>((done) => { timer = setTimeout(() => done(null), ROAD_WAIT_MS); }),
  ]).finally(() => clearTimeout(timer));
  const end = answer?.routes[0]?.geometry?.coordinates?.at(-1);
  if (!Array.isArray(end) || !end.every(Number.isFinite)) return null;
  const at: [number, number] = [Number(end[0].toFixed(6)), Number(end[1].toFixed(6))];
  return { metres: Math.round(kmBetween(point, { latitude: at[1], longitude: at[0] }) * 1000), at };
}

type EventTour = TourCard & { fromCollection: boolean };

/** Every bookable tour naming the place's region, kept a few minutes: reading it loads every operator. */
const regionTours = new Map<string, { until: number; tours: Promise<any[]> }>();
function toursOfRegion(db: any, region: string): Promise<any[]> {
  const key = region.trim().toLowerCase();
  const known = regionTours.get(key);
  if (known && known.until > Date.now()) return known.tours;
  const tours = (async () => {
    const [agents, blocks] = await Promise.all([
      db.agent.findMany({ where: { status: "ACTIVE", operatorProfile: { not: null } }, select: { id: true, publicKey: true, operatorProfile: true }, take: 300 }),
      tourBlocks(db),
    ]);
    return agents.flatMap((agent: any) => {
      const profile = approvedOperatorProfile(agent.operatorProfile);
      if (!profile) return [];
      return bookablePackages(profile)
        .filter(({ id, pkg }) => !isTourBlocked(blocks, agent.id, id) && `${pkg?.name || pkg?.title || ""} ${pkg?.destination || ""}`.toLowerCase().includes(key))
        .map(({ id, pkg }) => ({ agent: { id: agent.id, publicKey: agent.publicKey }, profile, packageId: id, pkg }));
    });
  })();
  regionTours.set(key, { until: Date.now() + 5 * 60_000, tours });
  if (regionTours.size > 60) regionTours.delete(regionTours.keys().next().value!);
  tours.catch(() => regionTours.delete(key));
  return tours;
}

/** Tours to stay on for. The sharing partner's own come first, because only those credit them. */
export async function eventTours(db: any, place: { region: string }, collectionPartnerId: number | null): Promise<EventTour[]> {
  try {
    const [all, own, percent] = await Promise.all([
      toursOfRegion(db, place.region),
      collectionPartnerId ? liveCollectionTours(db, collectionPartnerId) : [],
      tourCommissionPercent(db),
    ]);
    const mine = new Set((own as any[]).map((t) => tourKey(t.agent.publicKey, t.packageId)));
    const isMine = (t: any) => mine.has(tourKey(t.agent.publicKey, t.packageId));
    const chosen = [...all.filter(isMine), ...all.filter((t) => !isMine(t))].slice(0, MAX_EVENT_TOURS);
    return tourCards(chosen, percent).map((card) => ({ ...card, fromCollection: mine.has(card.key) }));
  } catch (error) {
    // Tours are an extra on this page; the stays still show.
    console.warn("[sales-events] tours unavailable:", (error as any)?.message);
    return [];
  }
}

/** Count a stay opened from an event page this visit came through. True when the stay belongs to that page. */
export async function recordEventStayOpen(db: any, visit: { id: number; partnerId: number }, propertyId: number, now = new Date()): Promise<boolean> {
  if (!db.salesEventOpen) return false;
  try {
    const pages = await db.salesEventOpen.findMany({ where: { visitId: visit.id, propertyId: null }, orderBy: { openedAt: "desc" }, select: { eventId: true, source: true }, take: 20 });
    if (!pages.length) return false;
    const ids = [...new Set<number>(pages.map((p: any) => p.eventId))].slice(0, 3);
    const [events, places] = await Promise.all([
      db.salesEvent.findMany({ where: { id: { in: ids }, status: "LIVE" } }),
      db.salesEventPlace.findMany({ where: { eventId: { in: ids } }, orderBy: { sortOrder: "asc" } }),
    ]);
    for (const id of ids) {
      const event = events.find((e: any) => e.id === id);
      if (!event || eventEnded(event, now)) continue;
      let place: any = null;
      for (const candidate of places) {
        if (candidate.eventId === id && (await staysNearPlace(db, candidate, { only: propertyId })).length) { place = candidate; break; }
      }
      if (!place) continue;
      const recent = await db.salesEventOpen.findFirst({
        where: { visitId: visit.id, eventId: id, propertyId, openedAt: { gte: new Date(now.getTime() - REPEAT_OPEN_WINDOW_MS) } }, select: { id: true },
      });
      if (!recent) await db.salesEventOpen.create({ data: { eventId: id, visitId: visit.id, partnerId: visit.partnerId, propertyId, placeId: place.id, source: pages.find((p: any) => p.eventId === id)?.source ?? null } });
      return true;
    }
    return false;
  } catch (error) {
    if (!eventTablesMissing(error)) console.warn("[sales-events] stay open unavailable:", (error as any)?.message);
    return false;
  }
}

/** What partners earned on these bookings, without reversed money and money held for review. */
export const commissionsOf = (db: any, bookingIds: number[], partnerId?: number): Promise<any[]> => db.salesCommission.findMany({
  where: {
    sourceBookingId: { in: bookingIds }, type: { in: ["DISTRIBUTION_REFERRAL", "MARKETPLACE_BOOKING"] }, reversalOfId: null, heldForReviewAt: null,
    status: { notIn: ["REVERSED", "CANCELLED"] }, ...(partnerId ? { salesPartnerId: partnerId } : {}),
  },
  select: { sourceBookingId: true, salesPartnerId: true, currency: true, commissionAmount: true },
});

export type EventFigures = { opened: number; viewed: number; booked: number; started: number; earned: Array<{ currency: string; amount: number }> };
export const noFigures = (): EventFigures => ({ opened: 0, viewed: 0, booked: 0, started: 0, earned: [] });

/**
 * Figures per event and partner, keyed "eventId:partnerId", or per place keyed
 * by its id (a page is opened for the whole event, so places have no opens). Booked counts paid
 * stays that stand; started counts ones the guest has not paid. Earned leaves
 * out reversed money and money still held for review.
 */
export async function eventFigures(db: any, eventIds: number[], partnerId?: number, by: "partner" | "place" = "partner"): Promise<Map<string, EventFigures>> {
  const out = new Map<string, EventFigures>();
  if (!eventIds.length) return out;
  const at = (row: { eventId: number; partnerId?: number; placeId?: number | null }) => {
    const key = by === "place" ? String(row.placeId ?? 0) : `${row.eventId}:${row.partnerId}`;
    if (!out.has(key)) out.set(key, noFigures());
    return out.get(key)!;
  };
  const where = { eventId: { in: eventIds }, partnerId: partnerId ?? { gte: NOLSAF_ITSELF } };
  const [pages, stays, booked] = await Promise.all([
    by === "place" ? [] : db.salesEventOpen.groupBy({ by: ["eventId", "partnerId"], where: { ...where, propertyId: null }, _count: { id: true } }),
    db.salesEventOpen.groupBy({ by: by === "place" ? ["eventId", "placeId"] : ["eventId", "partnerId"], where: { ...where, propertyId: { not: null } }, _count: { id: true } }),
    db.salesEventBooking.findMany({ where, select: { bookingId: true, eventId: true, partnerId: true, placeId: true }, take: 20_000 }),
  ]);
  for (const row of pages) at(row).opened = Number(row._count.id);
  for (const row of stays) at(row).viewed = Number(row._count.id);
  if (!booked.length) return out;
  const bookingIds = booked.map((b: any) => b.bookingId);
  const [bookings, earnings] = await Promise.all([
    db.booking.findMany({ where: { id: { in: bookingIds } }, select: { id: true, status: true } }),
    commissionsOf(db, bookingIds, partnerId),
  ]);
  const status = new Map<number, string>(bookings.map((b: any) => [b.id, String(b.status)]));
  const eventOf = new Map<number, any>(booked.map((b: any) => [b.bookingId, b]));
  for (const row of booked) {
    const outcome = status.has(row.bookingId) ? bookingOutcome(status.get(row.bookingId)!) : null;
    if (outcome === "completed" || outcome === "confirmed") at(row).booked++;
    if (outcome === "unfinished") at(row).started++;
  }
  for (const row of earnings) {
    const source = eventOf.get(row.sourceBookingId);
    // Another partner's commission on the same stay is theirs, not the sharer's.
    if (!source || source.partnerId !== row.salesPartnerId) continue;
    const figures = at(source);
    const line = figures.earned.find((e) => e.currency === row.currency);
    if (line) line.amount += Number(row.commissionAmount);
    else figures.earned.push({ currency: row.currency, amount: Number(row.commissionAmount) });
  }
  return out;
}

/** The live page of the same event on the same days, when one of the two is a programme. Guests must never find both. */
export async function sameElsewhere(db: any, event: any, becoming = false): Promise<any | null> {
  if (event.startsOn == null) return null;
  const live: any[] = await db.salesEvent.findMany({ where: { status: "LIVE", id: { not: event.id }, startsOn: { lte: event.endsOn ?? event.startsOn }, endsOn: { gte: event.startsOn } }, take: 200 });
  return live.find((e) => e.id !== event.id && sameEvent(e.name) === sameEvent(event.name) && (becoming || isProgramme(event) || isProgramme(e))) ?? null;
}
