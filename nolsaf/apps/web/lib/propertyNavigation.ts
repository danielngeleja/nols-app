import { readTrip, writeTrip } from "./stayTrip";

const propertiesPath = "/public/properties";
const resultsParam = "returnTo";

type HistoryEntry = { key: string; index: number; url: string | null };
type BrowserNavigation = {
  currentEntry: HistoryEntry | null;
  entries(): HistoryEntry[];
  traverseTo(key: string): { committed: Promise<unknown>; finished: Promise<unknown> };
};

/** A stay's own page. The dates and people of the search it was found with go along, so nobody picks them twice. */
export function propertyDetailHref(slug: string, resultsHref?: string) {
  const path = `${propertiesPath}/${slug}`;
  if (!resultsHref) return path;
  const params = new URLSearchParams({ [resultsParam]: resultsHref });
  const search = new URLSearchParams(resultsHref.split("?")[1]);
  if (search.get("rental") !== "long-stay") writeTrip(params, readTrip(search));
  return `${path}?${params}`;
}

export function propertyShareFallbackUrl(href: string) {
  const url = new URL(href);
  if (!url.searchParams.has(resultsParam)) return href;
  url.searchParams.delete(resultsParam);
  return url.href;
}

/** The properties list itself, with whatever search it carried; null for any other page. */
function resultsPage(href: string | null, current: URL) {
  if (!href) return null;
  const url = new URL(href, current);
  return url.origin === current.origin && url.pathname.replace(/\/$/, "") === propertiesPath ? url : null;
}

/** The event page a stay was opened from, or null. Only an event page of this site is accepted. */
export function eventReturn(search: string) {
  const asked = new URLSearchParams(search).get(resultsParam);
  return asked && /^\/public\/events\/[a-z0-9-]+(\?[a-z0-9=&-]*)?$/.test(asked) ? asked : null;
}

/** A stay's page opened from an event: its nights go along, and so does the way back. */
export function eventStayHref(slug: string, nights: { checkIn: string; checkOut: string }, eventHref: string) {
  return `${propertiesPath}/${encodeURIComponent(slug)}?${new URLSearchParams({ checkIn: nights.checkIn, checkOut: nights.checkOut, [resultsParam]: eventHref })}`;
}

/**
 * Back from a stay always means the properties list, never the page that happened to
 * come before (booking details, an account page). The guest's own list is reused when
 * there is one, so their search and place on it are kept. A stay opened from an event
 * goes back to that event.
 */
export function goBackFromProperty(replace: (href: string) => void) {
  const current = new URL(window.location.href);
  const returnTo = current.searchParams.get(resultsParam);
  const event = eventReturn(current.search);
  // Only the browse route can supply a return URL.
  const asked = returnTo?.startsWith(`${propertiesPath}?`) ? returnTo.slice(propertiesPath.length) : null;
  const referrer = asked === null ? resultsPage(document.referrer, current) : null;
  const fallback = () => replace(event ?? propertiesPath + (asked ?? referrer?.search ?? ""));

  const navigation = (window as unknown as { navigation?: BrowserNavigation }).navigation;
  const entry = navigation?.currentEntry;
  const list = navigation && entry && entry.index >= 0
    ? navigation.entries().slice(0, entry.index).reverse().find(({ url }) => (event ? url && new URL(url).origin === current.origin && new URL(url).pathname === event.split("?")[0] : resultsPage(url, current)))
    : undefined;
  if (!navigation || !list) return fallback();

  const traversal = navigation.traverseTo(list.key);
  void traversal.finished.catch(() => {});
  void traversal.committed.catch(() => {
    if (window.location.href === current.href) fallback();
  });
}
