import { stopName } from "../tours/tourStops";
import type { CitySummaryItem, ParkSummaryItem } from "./propertiesApi";

/** The towns and regions NoLSAF counts stays for. */
export const TOWNS = ["Dar es Salaam", "Arusha", "Zanzibar", "Dodoma", "Mwanza", "Kilimanjaro", "Tanga", "Morogoro", "Mbeya", "Iringa", "Kigoma", "Mtwara", "Lindi", "Tabora", "Bagamoyo", "Pemba"];

export type Place = { key: string; name: string; kind: "town" | "park"; stays: number; guides: number; image: string | null };
type Guide = { stops: { name: string }[]; cardPhotos: string[] };

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
/** "Serengeti National Park" and the tours' "Serengeti" are one place. */
const keyOf = (name: string) => plain(stopName(name)) || plain(name);

/** Every place with something to open: stays there, or a tour that goes there. Fullest first. */
export function buildPlaces(towns: CitySummaryItem[], parks: ParkSummaryItem[], guides: Guide[]): Place[] {
  const found = new Map<string, Place>();
  for (const { city, count, sample } of towns) if (count) found.set(keyOf(city), { key: keyOf(city), name: city, kind: "town", stays: count, guides: 0, image: sample?.primaryImage ?? null });
  for (const { name, stays, image } of parks) {
    const key = keyOf(name), same = found.get(key);
    // A park that shares its name with a region stays a place of its own.
    found.set(same ? `${key} park` : key, { key: same ? `${key} park` : key, name, kind: "park", stays, guides: 0, image });
  }
  for (const { stops, cardPhotos } of guides) for (const key of new Set(stops.map((stop) => keyOf(stop.name)))) {
    if (!key) continue;
    const place = found.get(`${key} park`) ?? found.get(key);
    if (place) { place.guides += 1; place.image ??= cardPhotos[0] ?? null; }
    else found.set(key, { key, name: stopName(key), kind: "park", stays: 0, guides: 1, image: cardPhotos[0] ?? null });
  }
  return [...found.values()].sort((a, b) => b.stays - a.stays || b.guides - a.guides || a.name.localeCompare(b.name));
}

/** What fits the letters typed: names that start with them, then names with a word that does. */
export function matchPlaces(places: Place[], typed: string, most = 4): Place[] {
  const words = plain(typed);
  if (!words) return [];
  const rank = (place: Place) => { const name = plain(place.name); return name.startsWith(words) ? 0 : ` ${name}`.includes(` ${words}`) ? 1 : 2; };
  return places.filter((place) => rank(place) < 2).sort((a, b) => rank(a) - rank(b)).slice(0, most);
}

export const samePlace = (a: string, b: string) => plain(a) === plain(b);

/** "12 stays · 2 tour operators", leaving out what there is none of. */
export function placeNote({ stays, guides }: Pick<Place, "stays" | "guides">): string {
  const say = (count: number, one: string) => (count ? `${count} ${one}${count === 1 ? "" : "s"}` : "");
  return [say(stays, "stay"), say(guides, "tour operator")].filter(Boolean).join(" · ");
}

/** The name split around the letters typed, so those can stand out. */
export function litName(name: string, typed: string): [string, string, string] {
  const words = typed.trim(), at = words ? name.toLowerCase().indexOf(words.toLowerCase()) : -1;
  return at < 0 ? [name, "", ""] : [name.slice(0, at), name.slice(at, at + words.length), name.slice(at + words.length)];
}
