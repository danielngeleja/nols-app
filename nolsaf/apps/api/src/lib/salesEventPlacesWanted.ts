/**
 * The circle around a venue (docs/SALES_DISTRIBUTION.md, Event stays): how many
 * places to sleep NoLSAF wants near it, how many are ready and how many are
 * being listed. The number wanted is a goal an admin sets, never a limit. It is
 * kept in the audit log, where every change of it is recorded anyway.
 */
import { countryOpen, type EventPlace } from "./salesEventPlaces.js";
import { EVENT_RADIUS, kmBetween, staysNearPlace } from "./salesEvents.js";

export const TARGET_ACTION = "SALES_EVENT_TARGET";
export const PLACES_WANTED = { min: 1, max: 200, default: 20 };
/** A listing left alone this long is not on its way. */
const DRAFT_DAYS = 60;

export type PlacesWanted = { wanted: number; ready: number; coming: number };

/** The goals admins have set, by place. */
export async function goalsOf(db: any, eventIds: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (!eventIds.length) return out;
  // Newest first, so a long history never hides the last word.
  const rows = await db.auditLog.findMany({ where: { action: TARGET_ACTION, entity: "SALES_EVENT", entityId: { in: eventIds } }, orderBy: { id: "desc" }, select: { afterJson: true }, take: 2000 });
  for (const row of rows) {
    const placeId = Number((row.afterJson as any)?.placeId), wanted = Number((row.afterJson as any)?.wanted);
    if (placeId && wanted >= PLACES_WANTED.min && !out.has(placeId)) out.set(placeId, Math.min(PLACES_WANTED.max, wanted));
  }
  return out;
}

/** Nightly places within an event's distance, whatever their status. */
export async function propertiesAround(db: any, place: EventPlace, where: object): Promise<Array<{ id: number; ownerId: number }>> {
  if (place.latitude == null || place.longitude == null || !countryOpen(place.country)) return [];
  const venue = { latitude: Number(place.latitude), longitude: Number(place.longitude) }, radius = Number(place.radiusKm) || EVENT_RADIUS.default;
  const lat = radius / 111.2, lng = lat / Math.max(0.2, Math.cos((venue.latitude * Math.PI) / 180));
  const rows = await db.property.findMany({
    where: { rentalMode: "NIGHTLY", ...where, latitude: { gte: venue.latitude - lat, lte: venue.latitude + lat }, longitude: { gte: venue.longitude - lng, lte: venue.longitude + lng } },
    select: { id: true, ownerId: true, latitude: true, longitude: true }, take: 500,
  });
  return rows.filter((p: any) => kmBetween(venue, { latitude: Number(p.latitude), longitude: Number(p.longitude) }) <= radius);
}

/** Listings near the venue that are being written or waiting for approval. */
export const comingNear = async (db: any, place: EventPlace, now = new Date()): Promise<number> =>
  (await propertiesAround(db, place, { OR: [{ status: "PENDING" }, { status: "DRAFT", updatedAt: { gte: new Date(now.getTime() - DRAFT_DAYS * 86_400_000) } }] })).length;

/** The circle for the owner's page. Ready stays stand where the event map already shows them: a private home at its shifted point. */
export async function circleOf(db: any, eventId: number, place: EventPlace) {
  const [near, coming, goals] = await Promise.all([staysNearPlace(db, place, { count: true }), comingNear(db, place), goalsOf(db, [eventId])]);
  return { wanted: goals.get(place.id) ?? PLACES_WANTED.default, ready: near.length, coming, at: near.sort((a, b) => a.km - b.km).slice(0, 40).map((row) => [row.at.longitude, row.at.latitude] as [number, number]) };
}
