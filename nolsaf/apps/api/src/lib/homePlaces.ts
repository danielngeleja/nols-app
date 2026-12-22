/**
 * Where to stay in Tanzania: every region that has stays, the biggest first, each with
 * its real lowest nightly price. The home page shows these and nothing else, so a region
 * appears with its first stay and leaves with its last.
 */
type Group = { regionName: string | null; _count: { _all: number } };
type PriceGroup = { regionName: string | null; _min: { basePrice: unknown } };

export type HomePlace = { name: string; region: string; stays: number; from: number | null; rows: string[] };

export function homePlaces(groups: Group[], prices: PriceGroup[]): HomePlace[] {
  const places = new Map<string, HomePlace>();
  // Regions were saved in different ways over time ("DAR-ES-SALAAM", "Dar es Salaam"): one place each.
  const keyOf = (value: string | null) => String(value ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "-");

  for (const group of groups) {
    const region = keyOf(group.regionName);
    if (!region) continue;
    const name = region.split("-").map((word) => (word === "es" ? word : word.charAt(0).toUpperCase() + word.slice(1))).join(" ");
    const place = places.get(region) ?? { name, region, stays: 0, from: null, rows: [] };
    place.stays += group._count._all;
    place.rows.push(String(group.regionName));
    places.set(region, place);
  }
  for (const price of prices) {
    const place = places.get(keyOf(price.regionName));
    const lowest = Number(price._min.basePrice);
    if (place && lowest > 0) place.from = place.from === null ? lowest : Math.min(place.from, lowest);
  }
  return [...places.values()].sort((a, b) => b.stays - a.stays || a.name.localeCompare(b.name));
}
