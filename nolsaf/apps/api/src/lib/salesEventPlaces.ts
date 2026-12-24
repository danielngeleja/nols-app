/**
 * Where an event happens (docs/SALES_DISTRIBUTION.md, Event stays): one place
 * for a marathon, several for a tournament, also across borders.
 *
 * Any country can be written down. Rooms are offered only in the ones NoLSAF
 * is open in, because a page must never sell a stay nobody can host, be paid
 * for or be taxed on. Opening a country is a business decision: add its code to
 * NOLSAF_STAY_COUNTRIES once owners there can be verified and paid.
 */
import { slugify } from "./publicPropertyDto.js";

export const MAX_EVENT_PLACES = 16;
export const MAX_KEY_DAYS = 20;

export function openCountries(): string[] {
  const codes = (process.env.NOLSAF_STAY_COUNTRIES || "TZ").split(",").map((code) => code.trim().toUpperCase()).filter((code) => /^[A-Z]{2}$/.test(code));
  return codes.length ? codes : ["TZ"];
}
export const countryOpen = (code: unknown) => openCountries().includes(String(code || "").toUpperCase());

const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
/** The country's name, or null when the code is not a country. */
export function countryNameOf(code: string): string | null {
  try { return /^[A-Z]{2}$/.test(code) && code !== "ZZ" ? names.of(code) ?? null : null; } catch { return null; }
}

/** Rough edges of the countries around us: enough to catch swapped or mistyped numbers. */
const EDGES: Record<string, [south: number, north: number, west: number, east: number]> = {
  TZ: [-12, -0.9, 29, 41], KE: [-4.9, 5.1, 33.8, 42], UG: [-1.6, 4.3, 29.5, 35.1], RW: [-2.9, -1, 28.8, 31], BI: [-4.5, -2.3, 28.9, 30.9],
};
export function pointInCountry(code: string, latitude: number, longitude: number): boolean {
  const [south, north, west, east] = EDGES[code] ?? [-90, 90, -180, 180];
  return latitude >= south && latitude <= north && longitude >= west && longitude <= east;
}

export type KeyDay = { on: string; label: string };
/** The days something happens at a place, oldest first; anything unreadable is left out. */
export function keyDays(value: unknown): KeyDay[] {
  if (!Array.isArray(value)) return [];
  return value.filter((d): d is KeyDay => /^\d{4}-\d{2}-\d{2}$/.test(d?.on) && typeof d?.label === "string")
    .map(({ on, label }) => ({ on, label })).sort((a, b) => a.on.localeCompare(b.on));
}

/** An address for a place that no other place of the event uses. */
export function placeSlug(region: string, venue: string | null | undefined, taken: Set<string>): string {
  const city = slugify(region).slice(0, 55).replace(/-$/, "") || "place";
  const both = `${city}-${slugify(venue || "")}`.slice(0, 55).replace(/-$/, "");
  for (const slug of [city, both]) if (!taken.has(slug)) return slug;
  for (let n = 2; ; n++) if (!taken.has(`${city}-${n}`)) return `${city}-${n}`;
}

export type EventPlace = { id: number; eventId: number; slug: string; country: string; region: string; venue: string | null; latitude: unknown; longitude: unknown; radiusKm: number; days: unknown; sortOrder: number };

/** The places of these events, in the order NoLSAF set. */
export async function placesOf(db: any, eventIds: number[]): Promise<Map<number, EventPlace[]>> {
  const out = new Map<number, EventPlace[]>(eventIds.map((id) => [id, []]));
  if (!eventIds.length) return out;
  const rows: EventPlace[] = await db.salesEventPlace.findMany({ where: { eventId: { in: eventIds } }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
  for (const row of rows) out.get(row.eventId)?.push(row);
  return out;
}

export const placeView = (place: EventPlace) => ({
  slug: place.slug, country: place.country, countryName: countryNameOf(place.country) ?? place.country, region: place.region, venue: place.venue,
  open: countryOpen(place.country), days: keyDays(place.days), radiusKm: Number(place.radiusKm) || 15,
});

/** "Nairobi", "Arusha and Zanzibar", "Nairobi, Arusha and 4 more". */
export function placesInWords(places: Array<{ region: string }>): string {
  const cities = [...new Set(places.map((p) => p.region))];
  if (cities.length <= 2) return cities.join(" and ");
  return `${cities.slice(0, 2).join(", ")} and ${cities.length - 2} more`;
}
