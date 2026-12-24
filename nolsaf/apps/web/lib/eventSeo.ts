/** What Google and shared links are told about an event page, and the short answers people search for. */
import { eventDays, inWords, placesLine, shortDay, type EventBasics, type EventPage } from "./eventStays";
import { SITE_URL } from "./seo";
import { shareText } from "./shareText";

/** "Kilimanjaro Marathon 2027": people search with the year. */
export const namedYear = ({ name, startsOn }: Pick<EventBasics, "name" | "startsOn">) => (startsOn && !/\b20\d\d\b/.test(name) ? `${name} ${startsOn.slice(0, 4)}` : name);
const pageOf = (slug: string) => `${SITE_URL}/public/events/${slug}`;

/** A new address whenever what the picture says changes, because WhatsApp keeps the old one. */
const mark = (text: string) => { let n = 5381; for (const c of text) n = ((n * 33) ^ c.codePointAt(0)!) >>> 0; return n.toString(36); };

/** `named`: the link names a city, so the title does too. The address stays one for the whole event. */
export function eventHead(page: EventPage, named = false) {
  const { event } = page, full = namedYear(event);
  const place = event.places.find((p) => p.slug === page.city), one = Boolean(place) && (named || event.places.length === 1);
  const open = event.places.filter((p) => p.open);
  const where = one ? [place!.venue, place!.region].filter((part, i, all) => part && all.indexOf(part) === i).join(", ") : placesLine(open.length ? open : event.places);
  const picks = named && event.places.length > 1 ? `?${new URLSearchParams({ city: page.city! })}&` : "?";
  return {
    title: event.ended ? `${full}, ${one ? place!.region : placesLine(event.places)}` : `Stays and hotels for ${full}${named && event.places.length > 1 && place ? ` in ${place.region}` : ""}`,
    description: shareText(event.ended
      ? `${full} was held ${event.startsOn === event.endsOn ? "on" : "from"} ${eventDays(event)}. ${inWords(event.story) ?? ""}`
      : `Hotels, lodges and guest houses near ${where} for ${event.name}, ${eventDays(event)}. See how far each one is and book your nights.`),
    canonical: pageOf(event.slug),
    picture: { url: `${pageOf(event.slug)}/picture${picks}v=${mark(JSON.stringify([event.name, eventDays(event), where]))}`, width: 1200, height: 630, alt: `Places to stay for ${full}` },
    // A finished event stays in search only when its page still says something.
    keep: !event.ended || Boolean(inWords(event.story)),
  };
}

const trail = (...steps: [string, string][]) => ({ "@type": "BreadcrumbList", itemListElement: steps.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) });

/** The event in Google's own form. It names no organiser and no tickets: NoLSAF is not one and sells none. */
export function eventFacts({ event }: EventPage) {
  const url = pageOf(event.slug), story = inWords(event.story);
  return {
    "@context": "https://schema.org",
    "@graph": [
      trail(["NoLSAF", `${SITE_URL}/public`], ["Events", `${SITE_URL}/public/events`], [event.name, url]),
      ...(event.startsOn && event.endsOn && event.places.length ? [{
        "@type": "Event", "@id": `${url}#event`, name: event.name, startDate: event.startsOn, endDate: event.endsOn,
        eventStatus: "https://schema.org/EventScheduled", eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
        location: event.places.map((p) => ({ "@type": "Place", name: p.venue || p.region, address: { "@type": "PostalAddress", addressRegion: p.region, addressCountry: p.country } })),
        image: [`${url}/picture`], ...(story ? { description: story } : {}), ...(event.officialUrl ? { sameAs: event.officialUrl } : {}),
      }] : []),
    ],
  };
}

export const eventList = (events: Pick<EventBasics, "slug" | "name">[]) => ({
  "@context": "https://schema.org", "@type": "ItemList", itemListElement: events.slice(0, 50).map((e, i) => ({ "@type": "ListItem", position: i + 1, name: e.name, url: pageOf(e.slug) })),
});

/** The questions people type before a trip, answered from what this page knows and nothing else. */
export function eventAnswers(page: EventPage): { ask: string; say: string }[] {
  const { event, dates, roomsOpenOn, staysNear } = page, place = event.places.find((p) => p.slug === page.city);
  const start = place?.venue || place?.region, km = place?.radiusKm;
  const day = (on: string) => `${shortDay(on)} ${on.slice(0, 4)}`;
  return [
    ...(place && start ? [{
      ask: `Where can I sleep near ${event.name}?`,
      say: `${staysNear ? `NoLSAF has ${staysNear} ${staysNear === 1 ? "stay" : "stays"}${km ? ` within ${km} km` : " close to"}${km ? " of" : ""} ${start}. ` : ""}This page shows the free ones, nearest to ${start} first.`,
    }] : []),
    ...(event.places.length ? [{ ask: `Where is ${event.name} held?`, say: event.places.length === 1 ? `${[place?.venue, event.places[0].region, event.places[0].countryName].filter((part, i, all) => part && all.indexOf(part) === i).join(", ")}.` : `In ${placesLine(event.places, 12)}.` }] : []),
    { ask: "Which nights should I book?", say: roomsOpenOn ? `Rooms open on ${day(roomsOpenOn)}, one year before the event.` : dates ? `Arrive ${day(dates.checkIn)} and leave ${day(dates.checkOut)} to be there in time. You can choose other nights.` : "The dates are not announced yet. This page will have them first." },
    { ask: "Where do I get my entry?", say: "From the organiser. NoLSAF books the stays only." },
  ];
}
