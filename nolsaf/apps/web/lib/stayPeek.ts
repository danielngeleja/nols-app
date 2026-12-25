/** One stay to read over before booking, for the popup on an event page. */
type Beds = Array<{ kind: string; count: number }>;
export type PeekRoom = {
  code: string | null; index: number; name: string; whole: boolean; left: number | null; guests: number | null; beds: Beds; bedrooms: Array<{ name: string; beds: Beds }>;
  /** For all the nights. `was`: before the discount. `priceFor`: guests it covers; each one more pays `extraGuest` a night. */
  total: number; was: number | null; discount: number | null; priceFor: number | null; extraGuest: number | null;
  about: string; bath: boolean | null; has: string[]; photos: string[];
};
export type StayPeek = {
  rooms: PeekRoom[]; photos: Array<{ url: string; area: string | null }>; services: unknown; about: string; facts: { guests: number | null; bedrooms: number | null; bathrooms: number | null };
  rating: { average: number; count: number } | null; said: { rating: number; comment: string } | null;
};
export type Shot = { url: string; area: string | null; room: string | null };

/** The place's photos, then those of its free rooms; a photo saved in both is shown once, under its room. */
export function gallery(photos: StayPeek["photos"], rooms: Array<Pick<PeekRoom, "name" | "photos">>): Shot[] {
  const roomOf = new Map<string, string>();
  for (const room of rooms) for (const url of room.photos) if (!roomOf.has(url)) roomOf.set(url, room.name);
  const own = photos.map((photo) => ({ ...photo, room: roomOf.get(photo.url) ?? null })), seen = new Set(own.map((photo) => photo.url));
  return [...own, ...[...roomOf].filter(([url]) => !seen.has(url)).map(([url, room]) => ({ url, area: null, room }))];
}

type Offer = { key: string; label: string; note?: string };
export type OfferRow = { key: string; title: string; items: Offer[] };
const CALLED: Record<string, string> = { food: "Food", leisure: "Relax", practical: "Useful", safety: "Safe" };

/** What the place offers, by what it means to a guest: first what the price already covers, then each kind. */
export function offerRows(groups: Array<{ key: string; title: string; items: Offer[] }>, included: string[]): OfferRow[] {
  const paid = (item: Offer) => item.note === "free" || item.note === "included" || (item.key === "wifi" && included.some((name) => /wi[ -]?fi/i.test(name)));
  const covered = groups.flatMap((group) => group.items.filter(paid)).map(({ key, label }) => ({ key, label }));
  return [{ key: "price", title: "In the price", items: covered }, ...groups.map((group) => ({ key: group.key, title: CALLED[group.key] ?? group.title, items: group.items.filter((item) => !paid(item)) }))].filter((row) => row.items.length);
}

/** Named places the owner wrote down, nearest first. */
export function nearbyPlaces(services: any): Array<{ name: string; type: string; km: number | null }> {
  return (Array.isArray(services?.nearbyFacilities) ? services.nearbyFacilities : []).filter((place: any) => place && typeof place === "object" && place.name)
    .map((place: any) => ({ name: String(place.name), type: String(place.type || ""), km: typeof place.distanceKm === "number" && Number.isFinite(place.distanceKm) ? place.distanceKm : null }))
    .sort((a: any, b: any) => (a.km ?? 9999) - (b.km ?? 9999));
}

export function bedsLine(beds: Beds): string {
  const said = beds.map(({ kind, count }) => `${count} ${kind}`);
  const all = beds.reduce((sum, bed) => sum + bed.count, 0);
  return said.length ? `${said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]}` : said[0]} ${all === 1 ? "bed" : "beds"}` : "";
}

export type RuleItem = { key: "in" | "out" | "smoke" | "no-smoke" | "pets" | "no-pets" | "quiet" | "power" | "more"; label: string; note?: string };

/** Only what the owner said; `smoking: true` in a saved listing means smoking is not allowed. */
export function ruleItems(rules: any, power: string | null): RuleItem[] {
  if (!rules) return [];
  const items: RuleItem[] = [];
  if (rules.checkIn) items.push({ key: "in", label: "Check in", note: rules.checkIn });
  if (rules.checkOut) items.push({ key: "out", label: "Check out", note: rules.checkOut });
  if (rules.smoking !== undefined) items.push(rules.smoking ? { key: "no-smoke", label: rules.smokingPolicy === "outside" ? "Smoke outside only" : "No smoking" } : { key: "smoke", label: "Smoking allowed" });
  if (rules.pets !== undefined) items.push(rules.pets ? { key: "pets", label: "Pets welcome" } : { key: "no-pets", label: "No pets" });
  if (rules.quietHours) items.push({ key: "quiet", label: "Quiet hours", note: rules.quietHours });
  if (power) items.push({ key: "power", label: power });
  if (rules.other || rules.petsNote) items.push({ key: "more", label: "More rules" });
  return items;
}

export function bookingHref(slug: string, nights: { checkIn: string; checkOut: string }, room: Pick<PeekRoom, "code" | "index">): string {
  const params = new URLSearchParams({ property: slug, ...nights });
  if (room.code) params.set("roomCode", room.code);
  else if (room.index >= 0) params.set("roomIndex", String(room.index));
  return `/public/booking/confirm?${params}`;
}
