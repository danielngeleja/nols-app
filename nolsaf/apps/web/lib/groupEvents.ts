/** The listed events a group can ask stays for. The server checks the choice again. */
import { addDays, isLong, type EventBasics, type Nights, type ProgrammeShort } from "./eventStays";

export type GroupEventOption = { key: string; slug: string; city: string; name: string; region: string; venue: string | null; radiusKm: number; startsOn: string; endsOn: string; nights: Nights };

/** Owners have not set prices for later than this (ROOMS_OPEN_DAYS on the server). */
const OPEN_DAYS = 365;
export const eventKey = (slug: string, city: string) => `${slug}/${city}`;

/** One choice for each city where NoLSAF books stays, soonest first. A programme takes no group requests: offers come from every owner near the venue. */
export function groupEventOptions(events: Array<EventBasics & { programme?: ProgrammeShort | null }>, today: string): GroupEventOption[] {
  return events.flatMap(({ slug, name, startsOn, endsOn, places, programme }) => {
    if (programme || !startsOn || !endsOn || endsOn < today || addDays(startsOn, -OPEN_DAYS) > today) return [];
    return places.filter((p) => p.open).map((p) => {
      // As the event page opens: the night before and the night after, around the next day something happens there.
      const next = p.days.find((d) => d.on >= today)?.on;
      const long = isLong({ startsOn, endsOn });
      const from = next ?? (long && startsOn < today ? today : startsOn), to = next ?? (long ? from : endsOn);
      const before = addDays(from, -1);
      return { key: eventKey(slug, p.slug), slug, city: p.slug, name, region: p.region, venue: p.venue, radiusKm: p.radiusKm ?? 15, startsOn, endsOn, nights: { checkIn: before < today ? today : before, checkOut: addDays(to, 1) } };
    });
  });
}

/** The choice an event page's address stands for; without a city, its first. */
export function optionOfHref(options: GroupEventOption[], href: string | null): GroupEventOption | null {
  const [path, search] = (href ?? "").split("?");
  const slug = path.split("/").pop(), city = new URLSearchParams(search).get("city");
  const same = options.filter((o) => o.slug === slug);
  return same.find((o) => o.city === city) ?? same[0] ?? null;
}

/** Whether these nights belong to the event: a guest who only changed them a little keeps them. */
export const nightsFit = ({ checkIn, checkOut }: Nights, { startsOn, endsOn }: GroupEventOption) => Boolean(checkIn && checkOut) && checkOut >= startsOn && checkIn <= endsOn;
