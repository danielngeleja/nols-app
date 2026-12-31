/**
 * What an admin has to do about events, found by the system instead of by eye
 * (docs/SALES_DISTRIBUTION.md, Event stays): a city without stays, rooms running
 * out, a date nobody has set, a suggestion waiting for an answer. It also finds
 * the owners to ask, and remembers who was asked in the audit log, so an owner
 * is asked once for an event.
 */
import { parseAvailabilityDate, stayAnswers, type StayDates } from "./stayAvailability.js";
import { adminRecordReferenceOrNull } from "./adminRecordReference.js";
import { eventTablesMissing } from "./salesEventCredit.js";
import { countryOpen, placesOf, type EventPlace } from "./salesEventPlaces.js";
import { PLACES_WANTED, comingNear, goalsOf, type PlacesWanted } from "./salesEventPlacesWanted.js";
import { EVENT_RADIUS, defaultStayDates, eventEnded, isProgramme, isoDay, roomsOpenOn, sameEvent, staysNearPlace, todayEat } from "./salesEvents.js";

export const ASK_ACTION = "SALES_EVENT_ASK";
/** Rooms are read for this many of the nearest stays of a city. */
const ROOMS_READ = 40;
/** A city is filling up from here. */
const FEW_ROOMS = 3, FEW_PART = 0.2;
/** After asking, owners get this long before the city asks for attention again. */
const ANSWER_DAYS = 7;
/** A missing date is looked at again after this many days, a draft is late from here. */
const CHECK_DATE_DAYS = 30, DRAFT_LATE_DAYS = 120, /** Rooms can be held long before, so a page is worth starting early. */ PAGE_LATE_DAYS = 240;
const DAY_MS = 86_400_000;

export type CityRooms = { stays: number; free: number; rooms: number; checkIn: string; checkOut: string; /** More stays than were read. */ more: boolean };
export type CityAsk = { owners: number; lead: boolean; on: string };
export type EventAsks = { ownerIds: Set<number>; places: Map<number, CityAsk> };
export type Need = {
  kind: "NO_STAYS" | "FULL" | "FILLING" | "NO_DATE" | "NO_PAGE" | "SUGGESTED" | "DRAFT" | "GROUPS";
  event: string; name: string; place: string | null; region: string | null;
  /** Days until the event. */
  days: number | null;
  /** Days since it was suggested, or since the date was last looked at. */
  waited: number | null;
  free: number | null; rooms: number | null;
  /** Group requests nobody has offered rooms for, and their people. */
  groups?: number; people?: number;
};
export type GroupAsk = { ref: string | null; type: string; people: number; rooms: number; region: string; checkIn: string | null; checkOut: string | null; status: string; offers: number; waited: number };

const daysUntil = (day: Date | string | null, today: string) => (day == null ? null : Math.round((Date.parse(isoDay(day)) - Date.parse(today)) / DAY_MS));

const roomsKnown = new Map<string, { at: number; rooms: CityRooms }>();
const KEEP_ROOMS_MS = 5 * 60_000;

/** Rooms still free on the nights the event page offers. Null when it offers none yet. */
export async function roomsOfCity(db: any, event: any, place: EventPlace, now = new Date()): Promise<CityRooms | null> {
  const nights = place.latitude != null && countryOpen(place.country) && event.startsOn != null && !roomsOpenOn(event, now) && !eventEnded(event, now) ? defaultStayDates(event, place, now) : null;
  if (!nights) return null;
  const key = [place.id, place.latitude, place.longitude, place.radiusKm, nights.checkIn, nights.checkOut].join(":");
  const known = roomsKnown.get(key);
  if (known && now.getTime() - known.at < KEEP_ROOMS_MS) return known.rooms;
  const near = await staysNearPlace(db, place);
  const range = { checkIn: parseAvailabilityDate(nights.checkIn), checkOut: parseAvailabilityDate(nights.checkOut) };
  const answers = await roomsLeft(near.slice(0, ROOMS_READ).map((row) => row.property), range);
  const rooms: CityRooms = { stays: near.length, free: 0, rooms: 0, ...nights, more: near.length > ROOMS_READ };
  for (const { free, all } of answers.values()) { rooms.free += free; rooms.rooms += all; }
  if (roomsKnown.size > 500) roomsKnown.clear();
  roomsKnown.set(key, { at: now.getTime(), rooms });
  return rooms;
}

/** Free rooms on these nights, and all of them, by stay. */
export async function roomsLeft(stays: any[], range: StayDates): Promise<Map<number, { free: number; all: number }>> {
  const out = new Map<number, { free: number; all: number }>();
  if (!stays.length) return out;
  for (const [id, answer] of await stayAnswers(stays, range)) {
    out.set(id, { free: answer.available ? answer.summary.totalAvailableRooms : 0, all: Object.values(answer.byRoomType).reduce((sum, type) => sum + type.totalRooms, 0) });
  }
  return out;
}

/** Whom an admin already asked, per event. */
export async function asksOf(db: any, eventIds: number[]): Promise<Map<number, EventAsks>> {
  const out = new Map<number, EventAsks>(eventIds.map((id) => [id, { ownerIds: new Set<number>(), places: new Map() }]));
  if (!eventIds.length) return out;
  const rows = await db.auditLog.findMany({ where: { action: ASK_ACTION, entity: "SALES_EVENT", entityId: { in: eventIds } }, orderBy: { id: "asc" }, select: { entityId: true, afterJson: true, createdAt: true }, take: 2000 });
  for (const row of rows) {
    const asks = out.get(row.entityId), was = row.afterJson as any;
    if (!asks || !was) continue;
    const owners = Array.isArray(was.ownerIds) ? was.ownerIds.map(Number) : [];
    owners.forEach((id: number) => asks.ownerIds.add(id));
    const before = asks.places.get(Number(was.placeId));
    asks.places.set(Number(was.placeId), { owners: (before?.owners ?? 0) + owners.length, lead: Boolean(before?.lead || was.lead), on: new Date(row.createdAt).toISOString() });
  }
  return out;
}

/** A group request gets this long to receive a first offer before an admin is asked to help. */
const OFFER_DAYS = 2;
const noOffer = (g: GroupAsk) => g.status === "PENDING" && !g.offers;

/** Group requests made for these events, the ones still without an offer first. No names or contacts: those stay on the request itself. */
export async function groupsOfEvents(db: any, eventIds: number[], now = new Date()): Promise<Map<number, GroupAsk[]>> {
  const out = new Map<number, GroupAsk[]>();
  if (!eventIds.length || !db.groupBookingEvent) return out;
  try {
    const links = await db.groupBookingEvent.findMany({ where: { eventId: { in: eventIds } }, select: { groupBookingId: true, eventId: true }, orderBy: { id: "desc" }, take: 1000 });
    if (!links.length) return out;
    const rows = await db.groupBooking.findMany({
      where: { id: { in: links.map((l: any) => l.groupBookingId) }, status: { not: "CANCELED" } },
      select: { id: true, groupType: true, headcount: true, roomsNeeded: true, toRegion: true, checkIn: true, checkOut: true, status: true, createdAt: true, _count: { select: { claims: true } } },
    });
    const eventOf = new Map<number, number>(links.map((l: any) => [l.groupBookingId, l.eventId]));
    for (const row of rows) {
      const list = out.get(eventOf.get(row.id)!) ?? [];
      list.push({
        ref: adminRecordReferenceOrNull("group-stay", row.id), type: row.groupType, people: row.headcount, rooms: row.roomsNeeded, region: row.toRegion,
        checkIn: row.checkIn ? isoDay(row.checkIn) : null, checkOut: row.checkOut ? isoDay(row.checkOut) : null, status: row.status, offers: row._count?.claims ?? 0,
        waited: Math.max(0, Math.floor((now.getTime() - new Date(row.createdAt).getTime()) / DAY_MS)),
      });
      out.set(eventOf.get(row.id)!, list);
    }
    for (const list of out.values()) list.sort((a, b) => Number(noOffer(b)) - Number(noOffer(a)) || b.waited - a.waited);
  } catch (error) {
    // Its table arrives with its own release.
    if (!eventTablesMissing(error)) throw error;
  }
  return out;
}

/** The year in "Early 2030s" or "Late July 2027". */
const expectedYear = (text: unknown) => Number(/20\d\d/.exec(String(text ?? ""))?.[0]) || null;

/** The list itself, most urgent first. No reading here, so it can be tested alone. */
export function eventNeeds(events: any[], places: Map<number, EventPlace[]>, coverage: Record<string, Record<string, number>>, rooms: Record<string, Record<string, CityRooms>>, asks: Map<number, EventAsks>, now = new Date(), groups: Map<number, GroupAsk[]> = new Map()): Need[] {
  const today = todayEat(now), needs: Array<Need & { rank: number }> = [];
  for (const event of events) {
    if (eventEnded(event, now)) continue;
    const days = daysUntil(event.startsOn, today);
    const since = (date: unknown) => Math.max(0, Math.floor((now.getTime() - new Date(date as any).getTime()) / DAY_MS));
    const base = { event: event.publicKey, name: event.name, place: null, region: null, days, waited: null, free: null, rooms: null };
    if (event.status === "PROPOSED") {
      const waited = since(event.createdAt);
      needs.push({ ...base, kind: "SUGGESTED", waited, rank: Math.max(5, 60 - waited * 5) });
      continue;
    }
    // Its page has taken over from the line on the list.
    if (event.status === "COMING" && events.some((e) => e !== event && e.status !== "COMING" && !eventEnded(e, now) && sameEvent(e.name) === sameEvent(event.name))) continue;
    if (days == null) {
      const waited = since(event.updatedAt), year = expectedYear(event.expected);
      // Something years away is not asked about every month.
      const patience = year && year > Number(today.slice(0, 4)) + 1 ? 180 : CHECK_DATE_DAYS;
      if (waited >= patience) needs.push({ ...base, kind: "NO_DATE", waited, rank: 150 });
      continue;
    }
    if (event.status === "COMING") {
      if (days <= PAGE_LATE_DAYS && (places.get(event.id) ?? []).some((p) => countryOpen(p.country))) needs.push({ ...base, kind: "NO_PAGE", rank: days + 40 });
      continue;
    }
    if (event.status === "DRAFT") {
      if (days <= DRAFT_LATE_DAYS) needs.push({ ...base, kind: "DRAFT", rank: days + 30 });
      continue;
    }
    if (event.status !== "LIVE" || roomsOpenOn(event, now)) continue;
    const alone = (groups.get(event.id) ?? []).filter((g) => noOffer(g) && g.waited >= OFFER_DAYS);
    if (alone.length) needs.push({ ...base, kind: "GROUPS", waited: alone[0].waited, groups: alone.length, people: alone.reduce((sum, g) => sum + g.people, 0), rank: Math.min(days, 30) });
    for (const place of places.get(event.id) ?? []) {
      const stays = coverage[event.publicKey]?.[place.slug], left = rooms[event.publicKey]?.[place.slug];
      if (stays == null) continue;
      const asked = asks.get(event.id)?.places.get(place.id);
      if (asked && now.getTime() - Date.parse(asked.on) < ANSWER_DAYS * DAY_MS) continue;
      const city = { ...base, place: place.slug, region: place.region };
      if (!stays) needs.push({ ...city, kind: "NO_STAYS", rank: days });
      // With more stays than were read, a low count proves nothing.
      else if (left && !left.more && left.rooms && (left.free <= FEW_ROOMS || left.free / left.rooms <= FEW_PART)) {
        needs.push({ ...city, kind: left.free ? "FILLING" : "FULL", free: left.free, rooms: left.rooms, rank: days + (left.free ? 10 : 0) });
      }
    }
  }
  return needs.sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...need }) => need);
}

/** Cities looked at in one reading: enough for a tournament and the races around it. */
const MAX_CITIES = 60;

/** Stays, rooms and what needs doing, over every event that is not finished. */
export async function readEventNeeds(db: any, now = new Date()) {
  const events = await db.salesEvent.findMany({
    where: { status: { in: ["PROPOSED", "DRAFT", "LIVE", "COMING"] }, OR: [{ endsOn: null }, { endsOn: { gte: new Date(`${todayEat(now)}T00:00:00Z`) } }] }, orderBy: { startsOn: "asc" }, take: 100,
  });
  const ids = events.map((e: any) => e.id);
  const [places, asks, groups, goals] = await Promise.all([placesOf(db, ids), asksOf(db, ids), groupsOfEvents(db, ids, now), goalsOf(db, ids)]);
  const cities = events.flatMap((event: any) => places.get(event.id)!.filter((p) => countryOpen(p.country) && p.latitude != null).map((place) => ({ event, place }))).slice(0, MAX_CITIES);
  const coverage: Record<string, Record<string, number>> = {}, rooms: Record<string, Record<string, CityRooms>> = {}, asked: Record<string, Record<string, CityAsk>> = {}, wanted: Record<string, Record<string, PlacesWanted>> = {};
  // A few at a time, so one screen never takes every database connection.
  for (let i = 0; i < cities.length; i += 3) {
    await Promise.all(cities.slice(i, i + 3).map(async ({ event, place }: any) => {
      const key = event.publicKey;
      const left = event.status === "LIVE" ? await roomsOfCity(db, event, place, now).catch((error: any) => { console.warn("[sales-events] rooms were not read:", error?.message); return null; }) : null;
      (coverage[key] ??= {})[place.slug] = left?.stays ?? (await staysNearPlace(db, place, { count: true })).length;
      if (left) (rooms[key] ??= {})[place.slug] = left;
      if (event.status === "LIVE") (wanted[key] ??= {})[place.slug] = { wanted: goals.get(place.id) ?? PLACES_WANTED.default, ready: coverage[key][place.slug], coming: await comingNear(db, place, now) };
      const ask = asks.get(event.id)?.places.get(place.id);
      if (ask) (asked[key] ??= {})[place.slug] = ask;
    }));
  }
  return {
    coverage, rooms, asked, wanted, needs: eventNeeds(events.filter((e: any) => !isProgramme(e)), places, coverage, rooms, asks, now, groups),
    groups: Object.fromEntries(events.filter((e: any) => groups.has(e.id)).map((e: any) => [e.publicKey, groups.get(e.id)!])) as Record<string, GroupAsk[]>,
  };
}

export type OwnerNear = { propertyId: number; ownerId: number; title: string; area: string | null; km: number; /** Already within the event's own distance. */ inside: boolean; free: number | null; asked: boolean };

/** Approved nightly stays around a city, also past the event's distance, for asking their owners. */
export async function ownersNear(db: any, event: any, place: EventPlace, now = new Date()): Promise<OwnerNear[]> {
  const reach = Number(place.radiusKm) || EVENT_RADIUS.default;
  const near = (await staysNearPlace(db, { ...place, radiusKm: EVENT_RADIUS.max }, { everyone: true })).sort((a, b) => a.km - b.km);
  if (!near.length) return [];
  const nights = defaultStayDates(event, place, now);
  const [owners, asks, left] = await Promise.all([
    db.property.findMany({ where: { id: { in: near.map((r) => r.property.id) } }, select: { id: true, ownerId: true } }),
    asksOf(db, [event.id]),
    nights ? roomsLeft(near.slice(0, ROOMS_READ).map((r) => r.property), { checkIn: parseAvailabilityDate(nights.checkIn), checkOut: parseAvailabilityDate(nights.checkOut) }) : new Map(),
  ]);
  const ownerOf = new Map<number, number>(owners.map((o: any) => [o.id, o.ownerId]));
  return near.flatMap(({ property, km }) => {
    const ownerId = ownerOf.get(property.id);
    return ownerId ? [{ propertyId: property.id, ownerId, title: String(property.title || "Stay"), area: property.district || property.regionName || null, km, inside: km <= reach, free: left.get(property.id)?.free ?? null, asked: asks.get(event.id)!.ownerIds.has(ownerId) }] : [];
  });
}

/** "19 June to 17 July 2027" */
export function eventDaysInWords(event: { startsOn: Date | string | null; endsOn: Date | string | null }): string {
  if (event.startsOn == null) return "a date to be confirmed";
  const say = (day: Date | string, options: Intl.DateTimeFormatOptions) => new Date(day).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
  const last = say(event.endsOn ?? event.startsOn, { day: "numeric", month: "long", year: "numeric" });
  return event.endsOn == null || isoDay(event.startsOn) === isoDay(event.endsOn) ? last : `${say(event.startsOn, { day: "numeric", month: "long" })} to ${last}`;
}

/** One line of the daily alert. */
export function needInWords(need: Need): string {
  const { kind, name, region, days, waited, free } = need;
  const when = days == null ? "" : days > 0 ? `, ${days} ${days === 1 ? "day" : "days"} away` : ", on now";
  if (kind === "NO_STAYS") return `${region} has no stays for ${name}${when}.`;
  if (kind === "FULL") return `${region} has no rooms left for ${name}${when}.`;
  if (kind === "FILLING") return `${region} has ${free} ${free === 1 ? "room" : "rooms"} left for ${name}${when}.`;
  if (kind === "GROUPS") return `${need.groups === 1 ? "A group" : `${need.groups} groups`} for ${name}, ${need.people} people, ${need.groups === 1 ? "has" : "have"} no offer yet.`;
  if (kind === "SUGGESTED") return `A partner suggested ${name}${waited ? ` ${waited} ${waited === 1 ? "day" : "days"} ago` : " today"}.`;
  if (kind === "DRAFT") return `${name} is still a draft${when}.`;
  if (kind === "NO_PAGE") return `${name} is coming and has no page yet${when}.`;
  return `${name} has no date yet.`;
}

