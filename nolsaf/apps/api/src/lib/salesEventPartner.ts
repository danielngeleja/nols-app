/**
 * One event as a Sales Partner works on it (docs/SALES_DISTRIBUTION.md, Event
 * stays): the cities and what each still needs, the partner's own places near
 * the venues with their free rooms, and the few things worth doing next.
 */
import { parseAvailabilityDate } from "./stayAvailability.js";
import { countryOpen, type EventPlace } from "./salesEventPlaces.js";
import { PLACES_WANTED, comingNear, goalsOf } from "./salesEventPlacesWanted.js";
import { defaultStayDates, eventEnded, roomsOpenOn, staysNearPlace } from "./salesEvents.js";
import { roomsLeft } from "./salesEventNeeds.js";

export type PartnerCity = { slug: string; region: string; venue: string | null; wanted: number; ready: number; coming: number };
/** free is null while rooms cannot be asked for yet, or when they were not read. */
export type PartnerPlace = { title: string; region: string; city: string; km: number; approximate: boolean; free: number | null; rooms: number | null };
export type NextStep = { kind: "SHARE" | "ROOMS" | "OWNERS" | "REMIND"; count: number; city: string | null; region: string | null };

/** Never more than three, the ones that help guests soonest first. */
export function partnerNextSteps(input: { ended: boolean; bookable: boolean; opened: number; viewed: number; booked: number; cities: PartnerCity[]; mine: PartnerPlace[] }): NextStep[] {
  if (input.ended) return [];
  const steps: NextStep[] = [], full = input.mine.filter((p) => p.free === 0);
  if (!input.opened) steps.push({ kind: "SHARE", count: 0, city: null, region: null });
  if (input.bookable && full.length) steps.push({ kind: "ROOMS", count: full.length, city: full[0].city, region: full[0].region });
  if (input.viewed && !input.booked) steps.push({ kind: "REMIND", count: input.viewed, city: null, region: null });
  const short = input.cities.map((c) => ({ ...c, missing: c.wanted - c.ready - c.coming })).filter((c) => c.missing > 0).sort((a, b) => a.ready / a.wanted - b.ready / b.wanted || b.missing - a.missing)[0];
  if (short) steps.push({ kind: "OWNERS", count: short.missing, city: short.slug, region: short.region });
  return steps.slice(0, 3);
}

/** The rest of the page is still worth showing without the free rooms. */
const roomsUnread = (error: any) => { console.warn("[sales-events] rooms were not read:", error?.message); return new Map<number, { free: number; all: number }>(); };

export async function partnerEvent(db: any, event: any, places: EventPlace[], partnerId: number, now = new Date()) {
  const open = places.filter((p) => countryOpen(p.country) && p.latitude != null && p.longitude != null), ended = eventEnded(event, now);
  const goals = await goalsOf(db, [event.id]), cities: PartnerCity[] = [], mine: Array<PartnerPlace & { id: number }> = [];
  for (let i = 0; i < open.length; i += 3) {
    const read = await Promise.all(open.slice(i, i + 3).map(async (place) => {
      const [near, coming] = await Promise.all([staysNearPlace(db, place), comingNear(db, place, now)]);
      const signed = near.length ? await db.propertySalesAttribution.findMany({ where: { propertyId: { in: near.map((r) => r.property.id) }, salesPartnerId: partnerId, status: { in: ["VERIFIED", "ACTIVE"] } }, select: { propertyId: true } }) : [];
      const ids = new Set(signed.map((s: any) => s.propertyId)), own = near.filter((r) => ids.has(r.property.id)).slice(0, 40);
      const nights = !ended && !roomsOpenOn(event, now) ? defaultStayDates(event, place, now) : null;
      const left = nights && own.length ? await roomsLeft(own.map((r) => r.property), { checkIn: parseAvailabilityDate(nights.checkIn), checkOut: parseAvailabilityDate(nights.checkOut) }).catch(roomsUnread) : new Map();
      return {
        city: { slug: place.slug, region: place.region, venue: place.venue ?? null, wanted: goals.get(place.id) ?? PLACES_WANTED.default, ready: near.length, coming },
        own: own.map(({ property, km, approximate }) => ({ id: property.id, title: String(property.title || "Stay"), region: place.region, city: place.slug, km, approximate, free: left.get(property.id)?.free ?? null, rooms: left.get(property.id)?.all ?? null })),
      };
    }));
    for (const { city, own } of read) { cities.push(city); for (const p of own) if (!mine.some((m) => m.id === p.id)) mine.push(p); }
  }
  mine.sort((a, b) => Number(b.free === 0) - Number(a.free === 0) || a.km - b.km);
  return { cities, mine: mine.map(({ id: _id, ...p }) => p) };
}
