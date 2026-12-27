import type { PropertySearchParams } from "./types";

export type PropertySort = "newest" | "price_asc" | "price_desc";
/** Sold by the room, or a whole home chosen by its bedrooms. Empty is both. */
export type StayKind = "" | "HOTELS" | "HOMES";

export type PropertyFilters = {
  kind: StayKind;
  types: string[];
  /** "" any size, "0" a private room, "1" to "3" exactly, "4" four or more. Read by the API as is. */
  bedrooms: string;
  extras: string[];
  minPrice: string;
  maxPrice: string;
  sort: PropertySort;
};

export const DEFAULT_PROPERTY_FILTERS: PropertyFilters = {
  kind: "", types: [], bedrooms: "", extras: [], minPrice: "", maxPrice: "", sort: "newest"
};

/** The same split as the website's home types (web lib/homeSizes.ts). */
export const PROPERTY_TYPES: Array<{ value: string; label: string; plural: string; kind: Exclude<StayKind, ""> }> = [
  { value: "HOTEL", label: "Hotel", plural: "hotels", kind: "HOTELS" },
  { value: "LODGE", label: "Lodge", plural: "lodges", kind: "HOTELS" },
  { value: "GUEST_HOUSE", label: "Guest house", plural: "guest houses", kind: "HOTELS" },
  { value: "APARTMENT", label: "Apartment", plural: "apartments", kind: "HOMES" },
  { value: "VILLA", label: "Villa", plural: "villas", kind: "HOMES" },
  { value: "HOUSE", label: "House", plural: "houses", kind: "HOMES" },
  { value: "BUNGALOW", label: "Bungalow", plural: "bungalows", kind: "HOMES" },
  { value: "CONDO", label: "Condo", plural: "condos", kind: "HOMES" },
  { value: "CABIN", label: "Cabin", plural: "cabins", kind: "HOMES" },
  { value: "HOMESTAY", label: "Homestay", plural: "homestays", kind: "HOMES" },
  { value: "TOWNHOUSE", label: "Townhouse", plural: "townhouses", kind: "HOMES" }
];

export const SORT_OPTIONS: Array<{ value: PropertySort; label: string }> = [
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price low to high" },
  { value: "price_desc", label: "Price high to low" }
];

export const HOME_SIZES = [
  { value: "1", label: "1", name: "1 bedroom" },
  { value: "2", label: "2", name: "2 bedrooms" },
  { value: "3", label: "3", name: "3 bedrooms" },
  { value: "4", label: "4+", name: "4 or more bedrooms" },
  { value: "0", label: "Room", name: "Private room" }
] as const;

/** `tag` is the service name owners' listings carry. */
export const STAY_EXTRAS = [
  { tag: "Free parking", label: "Parking" },
  { tag: "Laundry", label: "Laundry" },
  { tag: "Pool", label: "Pool" },
  { tag: "24h security", label: "Security" }
] as const;

export const homeSizeName = (value: string) => HOME_SIZES.find((size) => size.value === value)?.name;
export const kindOfType = (type?: string | null): StayKind => PROPERTY_TYPES.find((row) => row.value === type)?.kind ?? "";

/** Changing the kind drops what belongs only to the other one. */
export function withKind(filters: PropertyFilters, kind: StayKind): PropertyFilters {
  return { ...filters, kind, types: filters.types.filter((type) => kindOfType(type) === kind), bedrooms: kind === "HOMES" ? filters.bedrooms : "" };
}

/** How many choices are on, for the button's number. Sorting is not a filter. */
export function countAdvancedFilters(f: PropertyFilters): number {
  return (f.types.length || (f.kind && !f.bedrooms ? 1 : 0)) + (f.bedrooms ? 1 : 0) + f.extras.length + (f.minPrice || f.maxPrice ? 1 : 0);
}

const NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, kimoja: 1, viwili: 2, vitatu: 3, vinne: 4, vitano: 5, sita: 6
};
const COUNT = `(\\d{1,2}|${Object.keys(NUMBERS).join("|")})`;
const SIZE = new RegExp(`\\b${COUNT}\\+?[\\s-]*(?:bed ?-?rooms?|bed(?:s|r|ro|roo)?|bdrms?|br)\\b`);
/** Kiswahili says the number last: "vyumba viwili", "vyumba 3 vya kulala". */
const SIZE_SW = new RegExp(`\\b(?:chumba|vyumba)\\s+(?:vya kulala\\s+)?${COUNT}(?:\\s+(?:cha|vya) kulala)?\\b`);
const TYPE_WORDS: Array<[RegExp, string[]]> = [
  [/\btown ?-?houses?\b/, ["TOWNHOUSE"]],
  [/\b(ap+artments?|flats?|apatimenti|fleti)\b/, ["APARTMENT"]],
  [/\bvillas?\b/, ["VILLA"]],
  [/\bcondos?\b/, ["CONDO"]],
  [/\bbungalows?\b/, ["BUNGALOW"]],
  [/\bcabins?\b/, ["CABIN"]],
  [/\bhome ?-?stays?\b/, ["HOMESTAY"]],
  [/\b(houses?|nyumba)\b/, ["HOUSE", "TOWNHOUSE", "VILLA", "BUNGALOW"]]
];
const REGION_WORDS: Array<[RegExp, string]> = [
  [/\b(dar(?:[- ]?es(?:[- ]?s[a-z]*)?)?|dsm)\b/, "Dar es Salaam"],
  [/\b(zanzibar|unguja|znz)\b/, "Zanzibar"]
];
const FILLER = /\b(i|we|want|need|looking|find|show|me|for|a|an|the|in|at|with|near|around|of|home|homes|stay|place|please|natafuta|nataka|nahitaji|ya|yenye|katika|huko|kwa)\b/g;

export type StayWords = { bedrooms: string; types: string[]; region: string; rest: string };

/**
 * Reads "3 bedroom apartment in Dar es Salaam" the way it is meant. Only when a
 * number of bedrooms is written: every other search stays a plain name or place
 * search, so a stay called "White Villa" is still found by its name.
 */
export function readStayWords(text: string, regions: readonly string[]): StayWords | null {
  let left = ` ${text.toLowerCase().replace(/[,.?!]/g, " ")} `;
  const size = left.match(SIZE) ?? left.match(SIZE_SW);
  if (!size) return null;
  const count = NUMBERS[size[1]] ?? Number(size[1]);
  if (!count) return null;
  left = left.replace(size[0], " ");
  const take = <T,>(rows: Array<[RegExp, T]>): T | undefined => {
    const row = rows.find(([words]) => words.test(left));
    if (row) left = left.replace(row[0], " ");
    return row?.[1];
  };
  const types = take(TYPE_WORDS) ?? [];
  const region = take([...REGION_WORDS, ...regions.map((name): [RegExp, string] => [new RegExp(`\\b${name.toLowerCase()}\\b`), name])]) ?? "";
  return { bedrooms: String(Math.min(count, 4)), types, region, rest: left.replace(FILLER, " ").replace(/\s+/g, " ").trim() };
}

/** What was typed becomes real choices, so they show as chips and can be taken off one by one. */
export function applyStayWords(words: StayWords, filters: PropertyFilters, region: string) {
  return {
    filters: { ...withKind(filters, "HOMES"), bedrooms: words.bedrooms, ...(words.types.length ? { types: words.types } : {}) },
    region: words.region || region,
    query: words.rest
  };
}

/** The one place a search is turned into what the API reads. */
export function stayQuery(filters: PropertyFilters, region: string, query = ""): PropertySearchParams {
  const types = filters.types.length ? filters.types : filters.kind ? PROPERTY_TYPES.filter((row) => row.kind === filters.kind).map((row) => row.value) : [];
  return {
    q: query.trim() || undefined,
    region: region || undefined,
    types: types.join(",") || undefined,
    bedrooms: filters.kind === "HOMES" && filters.bedrooms ? filters.bedrooms : undefined,
    services: filters.extras.join(",") || undefined,
    minPrice: filters.minPrice ? Number(filters.minPrice) : undefined,
    maxPrice: filters.maxPrice ? Number(filters.maxPrice) : undefined,
    sort: filters.sort
  };
}

const joined = (words: string[]) => words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

/** What is being looked for, said back: "3-bedroom apartments in Dar es Salaam with a pool". */
export function filterSentence(filters: PropertyFilters, region: string): string {
  const names = PROPERTY_TYPES.filter((row) => filters.types.includes(row.value)).map((row) => row.plural);
  const what = names.length > 2 ? `${names.length} kinds of ${filters.kind === "HOMES" ? "home" : "stay"}` : joined(names)
    || (filters.kind === "HOMES" ? "homes" : filters.kind === "HOTELS" ? "hotels and lodges" : "any stay");
  const size = filters.kind === "HOMES" ? filters.bedrooms : "";
  const sized = size === "0" ? names.length ? `private rooms in ${what}` : "private rooms"
    : !size ? what
    : names.length > 2 ? `homes with ${homeSizeName(size)}` : size === "4" ? `4+ bedroom ${what}` : `${size}-bedroom ${what}`;
  const extras = STAY_EXTRAS.filter((extra) => filters.extras.includes(extra.tag)).map((extra) => extra.label.toLowerCase());
  const place = region ? size === "0" && names.length ? `, ${region}` : ` in ${region}` : "";
  const text = `${sized}${place}${extras.length ? ` with ${joined(extras)}` : ""}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What a card says about size: the size asked for, or what the place has. Rooms in a hotel say nothing. */
export function cardSize(card: { type?: string | null; bedroomSizes?: number[] | null; matchedBedrooms?: number | null }): string {
  const name = (count: number) => `${count} bedroom${count === 1 ? "" : "s"}`;
  if (card.matchedBedrooms != null) return card.matchedBedrooms === 0 ? "Private room" : name(card.matchedBedrooms);
  if (kindOfType(String(card.type ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_")) !== "HOMES" || !card.bedroomSizes?.length) return "";
  const homes = card.bedroomSizes.filter((count) => count > 0);
  if (!homes.length) return "Private rooms";
  if (homes.length > 2) return `${homes[0]} to ${homes[homes.length - 1]} bedrooms`;
  return homes.length === 2 ? `${homes[0]} and ${homes[1]} bedrooms` : name(homes[0]);
}

export type StayTab = "ALL" | "HOTELS" | "HOMES" | "1" | "2" | "3" | "4" | "0";
/** The row on the stays page: the two kinds, then the sizes a home comes in. */
export const STAY_TABS: Array<{ value: StayTab; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "HOTELS", label: "Hotels" },
  { value: "HOMES", label: "Homes" },
  { value: "1", label: "1 bedroom" },
  { value: "2", label: "2 bedrooms" },
  { value: "3", label: "3 bedrooms" },
  { value: "4", label: "4 or more" },
  { value: "0", label: "Private room" }
];

export const tabOf = (filters: PropertyFilters): StayTab =>
  filters.kind === "HOMES" ? (filters.bedrooms as StayTab) || "HOMES" : filters.kind || "ALL";

/** A size keeps the kind of home already chosen: apartments stay apartments. The kinds start fresh. */
export function withTab(filters: PropertyFilters, tab: StayTab): PropertyFilters {
  if (tab === "ALL") return { ...filters, kind: "", types: [], bedrooms: "" };
  if (tab === "HOTELS" || tab === "HOMES") return { ...filters, kind: tab, types: [], bedrooms: "" };
  return { ...withKind(filters, "HOMES"), bedrooms: tab };
}
