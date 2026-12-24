// Tanzania for the admin home: a simplified national outline and region capitals.
// No map service. Region names from the database are matched loosely ("ARUSHA CBD",
// "Dar-es-Salaam", "Unguja") to one of the regions.

export type RegionPoint = { key: string; name: string; lon: number; lat: number; aliases: string[] };
type Pt = [number, number];

export const MAP_W = 230;
export const MAP_H = 222;
/** Degrees to drawing units; twenty units a degree. */
export const mapX = (lon: number) => (lon - 29.2) * 20;
export const mapY = (lat: number) => (-0.8 - lat) * 20;

// Mainland border, simplified, clockwise from the north-west shore of Lake Victoria.
const BORDER: Pt[] = [
  [30.48, -1.0], [33.9, -1.0], [34.1, -1.05], [35.6, -1.95], [36.9, -2.6], [37.6, -3.0], [37.7, -3.45], [38.7, -4.05], [39.2, -4.67],
  [39.05, -5.3], [38.85, -5.95], [39.25, -6.6], [39.4, -7.2], [39.3, -7.85], [39.55, -8.6], [39.6, -9.2], [39.85, -9.8], [40.2, -10.3], [40.45, -10.47],
  [39.85, -10.85], [39.2, -11.15], [38.5, -11.38], [37.8, -11.55], [37.1, -11.68], [36.4, -11.7], [35.8, -11.45], [35.0, -11.55],
  [34.65, -11.05], [34.55, -10.45], [34.3, -9.75], [33.95, -9.55], [33.3, -9.45], [32.95, -9.38], [32.4, -9.1], [31.65, -8.75], [31.05, -8.6], [30.75, -8.2],
  [30.45, -7.4], [30.15, -6.85], [29.75, -6.3], [29.55, -5.6], [29.45, -4.9], [29.75, -4.45], [30.25, -4.05], [30.55, -3.6], [30.75, -3.25], [30.85, -2.75],
  [30.7, -2.35], [30.5, -1.95], [30.45, -1.45],
];

// The Tanzanian part of Lake Victoria, south of the border line, simplified.
const LAKE_VICTORIA: Pt[] = [
  [31.95, -1.0], [33.65, -1.0], [33.65, -1.5], [33.35, -2.05], [33.0, -2.3], [32.6, -2.25], [32.15, -2.0], [31.98, -1.55],
];

const REGIONS: RegionPoint[] = [
  { key: "dar", name: "Dar es Salaam", lon: 39.28, lat: -6.8, aliases: ["dar es salaam", "dar-es-salaam", "dar", "dsm", "kinondoni", "ilala", "temeke", "ubungo", "kigamboni"] },
  { key: "arusha", name: "Arusha", lon: 36.68, lat: -3.37, aliases: ["arusha", "arumeru", "karatu", "monduli", "ngorongoro", "longido"] },
  { key: "kilimanjaro", name: "Kilimanjaro", lon: 37.34, lat: -3.35, aliases: ["kilimanjaro", "moshi", "hai", "rombo", "mwanga", "same"] },
  { key: "zanzibar", name: "Zanzibar", lon: 39.2, lat: -6.16, aliases: ["zanzibar", "unguja", "mjini magharibi", "stone town", "kaskazini unguja", "kusini unguja"] },
  { key: "pemba", name: "Pemba", lon: 39.75, lat: -5.2, aliases: ["pemba", "kaskazini pemba", "kusini pemba", "chake chake", "wete"] },
  { key: "tanga", name: "Tanga", lon: 39.1, lat: -5.07, aliases: ["tanga", "lushoto", "pangani", "muheza", "korogwe"] },
  { key: "pwani", name: "Pwani", lon: 38.9, lat: -6.95, aliases: ["pwani", "coast", "kibaha", "bagamoyo", "mafia", "rufiji"] },
  { key: "morogoro", name: "Morogoro", lon: 37.66, lat: -6.82, aliases: ["morogoro", "kilombero", "ifakara", "mikumi"] },
  { key: "dodoma", name: "Dodoma", lon: 35.74, lat: -6.17, aliases: ["dodoma"] },
  { key: "mwanza", name: "Mwanza", lon: 32.9, lat: -2.52, aliases: ["mwanza", "ilemela", "nyamagana"] },
  { key: "mara", name: "Mara", lon: 33.8, lat: -1.5, aliases: ["mara", "musoma", "serengeti", "tarime", "bunda"] },
  { key: "kagera", name: "Kagera", lon: 31.81, lat: -1.33, aliases: ["kagera", "bukoba"] },
  { key: "geita", name: "Geita", lon: 32.23, lat: -2.87, aliases: ["geita"] },
  { key: "simiyu", name: "Simiyu", lon: 33.98, lat: -2.8, aliases: ["simiyu", "bariadi"] },
  { key: "shinyanga", name: "Shinyanga", lon: 33.42, lat: -3.66, aliases: ["shinyanga", "kahama"] },
  { key: "manyara", name: "Manyara", lon: 35.75, lat: -4.2, aliases: ["manyara", "babati", "mbulu"] },
  { key: "singida", name: "Singida", lon: 34.74, lat: -4.82, aliases: ["singida"] },
  { key: "tabora", name: "Tabora", lon: 32.8, lat: -5.02, aliases: ["tabora"] },
  { key: "kigoma", name: "Kigoma", lon: 29.63, lat: -4.88, aliases: ["kigoma"] },
  { key: "katavi", name: "Katavi", lon: 31.07, lat: -6.34, aliases: ["katavi", "mpanda"] },
  { key: "rukwa", name: "Rukwa", lon: 31.62, lat: -7.96, aliases: ["rukwa", "sumbawanga"] },
  { key: "iringa", name: "Iringa", lon: 35.69, lat: -7.77, aliases: ["iringa", "mufindi"] },
  { key: "mbeya", name: "Mbeya", lon: 33.46, lat: -8.9, aliases: ["mbeya"] },
  { key: "songwe", name: "Songwe", lon: 32.93, lat: -9.1, aliases: ["songwe", "vwawa", "tunduma"] },
  { key: "njombe", name: "Njombe", lon: 34.77, lat: -9.33, aliases: ["njombe", "makete"] },
  { key: "ruvuma", name: "Ruvuma", lon: 35.65, lat: -10.68, aliases: ["ruvuma", "songea", "mbinga"] },
  { key: "lindi", name: "Lindi", lon: 39.71, lat: -10.0, aliases: ["lindi", "kilwa"] },
  { key: "mtwara", name: "Mtwara", lon: 40.18, lat: -10.27, aliases: ["mtwara", "masasi", "newala"] },
];

function inside(shape: Pt[], x: number, y: number) {
  let hit = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [ax, ay] = shape[i], [bx, by] = shape[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

/** The whole country as dots, in one path: draw it with a round-capped stroke. */
export const COUNTRY_DOTS = (() => {
  const dots: Pt[] = [[39.32, -5.9], [39.32, -6.2], [39.4, -6.45], [39.75, -5.05], [39.77, -5.35]]; // Unguja and Pemba
  for (let lat = -1.1; lat > -11.8; lat -= 0.36)
    for (let lon = 29.4; lon < 40.6; lon += 0.36)
      if (inside(BORDER, lon, lat) && !inside(LAKE_VICTORIA, lon, lat)) dots.push([lon, lat]);
  return dots.map(([lon, lat]) => `M${mapX(lon).toFixed(1)} ${mapY(lat).toFixed(1)}h0`).join("");
})();

const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z]/g, "");

/** Match a free-text region name to one of the regions above, or null. */
export function matchRegion(name?: string | null): RegionPoint | null {
  const n = norm(name || "");
  if (!n || n === "unknown") return null;
  for (const r of REGIONS) if (r.aliases.some((a) => n === norm(a))) return r;
  for (const r of REGIONS) if (r.aliases.some((a) => norm(a).length >= 4 && n.includes(norm(a)))) return r;
  return null;
}

export type PlacedRegion = { region: RegionPoint; bookings: number; rawName: string };
export type WaitingListing = { title: string; regionName?: string | null; days: number };

/** Fold database rows into map regions. What cannot be placed is counted, never dropped. */
export function placeActivity(rows: Array<{ regionName: string; bookings: number }>, waiting: WaitingListing[]) {
  const placed = new Map<string, PlacedRegion>();
  let elsewhere = 0;
  for (const row of [...rows].sort((a, b) => b.bookings - a.bookings)) {
    if (!(row.bookings > 0)) continue;
    const region = matchRegion(row.regionName);
    if (!region) { elsewhere += row.bookings; continue; }
    const known = placed.get(region.key);
    if (known) known.bookings += row.bookings;
    else placed.set(region.key, { region, bookings: row.bookings, rawName: row.regionName });
  }
  const waitingAt = new Map<string, RegionPoint>();
  for (const listing of waiting) {
    const region = matchRegion(listing.regionName);
    if (region) waitingAt.set(region.key, region);
  }
  const ranked = [...placed.values()].sort((a, b) => b.bookings - a.bookings);
  return { ranked, elsewhere, total: ranked.reduce((sum, row) => sum + row.bookings, elsewhere), waitingAt: [...waitingAt.values()] };
}

/** Where each stream starts and how thick it is, so together they stack into one total. */
export function flowBands(values: number[], row: number, thick: number) {
  const earned = values.map((value) => Math.max(0, value));
  const total = earned.reduce((sum, value) => sum + value, 0);
  const widths = earned.map((value) => (total > 0 && value > 0 ? Math.max(2, (value / total) * thick) : 0));
  const middle = (values.length * row) / 2;
  const stack = widths.reduce((sum, width) => sum + width, 0);
  let at = middle - stack / 2;
  return widths.map((width, i) => {
    const end = width ? at + width / 2 : middle + (stack ? stack / 2 + 5 : 0); // a dry stream ends just under the stack
    at += width;
    return { from: row * (i + 0.5), to: end, width, share: total > 0 ? Math.round((earned[i] / total) * 100) : 0 };
  });
}
