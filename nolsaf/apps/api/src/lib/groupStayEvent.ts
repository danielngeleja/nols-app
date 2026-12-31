/**
 * A group stay request made for a listed event (docs/SALES_DISTRIBUTION.md, Event stays).
 *
 * The guest picks the event, not a region. The owners who see the request and
 * may offer are the ones with an approved property within the distance NoLSAF
 * set for that venue, the same limit and the same point as the event page.
 */
import { approximateCoordinates, hasPublicExactLocation } from "./propertyLocationPrivacy.js";
import { eventTablesMissing } from "./salesEventCredit.js";
import { countryOpen, placesOf } from "./salesEventPlaces.js";
import { EVENT_RADIUS, EVENT_SLUG, eventEnded, isProgramme, kmBetween, roomsOpenOn } from "./salesEvents.js";

export type GroupEvent = { name: string; region: string; venue: string | null; radiusKm: number; at: { latitude: number; longitude: number } };

/** The live event and city a guest picked, or null when a group cannot be asked for there now. */
export async function eventForGroup(db: any, slug: string, city: string) {
  if (slug.length > 90 || !EVENT_SLUG.test(slug)) return null;
  const event = await db.salesEvent.findFirst({ where: { slug, status: "LIVE" } });
  // Offers come from every owner near the venue, so a programme takes no group requests.
  if (!event || isProgramme(event) || event.startsOn == null || eventEnded(event) || roomsOpenOn(event)) return null;
  const place = (await placesOf(db, [event.id])).get(event.id)!.find((p) => p.slug === city);
  if (!place || !countryOpen(place.country) || place.latitude == null || place.longitude == null) return null;
  return { eventId: event.id as number, placeId: place.id, region: place.region, title: [event.name, place.venue].filter(Boolean).join(", ") };
}

/** The events of these requests. A request without one, or whose venue has lost its point, is left out and keeps the region rule. */
export async function eventsOfGroups(db: any, groupBookingIds: number[]): Promise<Map<number, GroupEvent>> {
  const out = new Map<number, GroupEvent>();
  if (!groupBookingIds.length || !db.groupBookingEvent) return out;
  try {
    const links: Array<{ groupBookingId: number; eventId: number; placeId: number }> = await db.groupBookingEvent.findMany({ where: { groupBookingId: { in: groupBookingIds } }, select: { groupBookingId: true, eventId: true, placeId: true } });
    if (!links.length) return out;
    const [events, places] = await Promise.all([
      db.salesEvent.findMany({ where: { id: { in: [...new Set(links.map((l) => l.eventId))] } }, select: { id: true, name: true } }),
      db.salesEventPlace.findMany({ where: { id: { in: [...new Set(links.map((l) => l.placeId))] } } }),
    ]);
    for (const link of links) {
      const event = events.find((e: any) => e.id === link.eventId), place = places.find((p: any) => p.id === link.placeId);
      if (!event || !place || place.latitude == null || place.longitude == null) continue;
      out.set(link.groupBookingId, {
        name: event.name, region: place.region, venue: place.venue ?? null, radiusKm: Number(place.radiusKm) || EVENT_RADIUS.default,
        at: { latitude: Number(place.latitude), longitude: Number(place.longitude) },
      });
    }
  } catch (error) {
    // Not deployed yet: no request can have an event.
    if (!eventTablesMissing(error)) throw error;
  }
  return out;
}

/** From the venue to a property, measured as on the event page. Null when the property has no point on the map. */
export function kmFromEvent(event: GroupEvent, property: { id: number; type?: unknown; latitude?: unknown; longitude?: unknown }): number | null {
  if (property.latitude == null || property.longitude == null) return null;
  const exact = { latitude: Number(property.latitude), longitude: Number(property.longitude) };
  const at = hasPublicExactLocation(property.type as any) ? exact : approximateCoordinates(property.id, exact.latitude, exact.longitude);
  return kmBetween(event.at, at);
}
