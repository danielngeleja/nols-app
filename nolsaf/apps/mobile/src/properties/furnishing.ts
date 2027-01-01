import type { FurnishingCard, FurnishingKind, FurnitureAt, FurnitureItem, FurnitureKey, RoomSpec } from "./types";

/**
 * How a monthly home comes: what is in it and what the tenant brings. Same rules and words as the website
 * (apps/web/lib/furnishingView.ts and listingInventory.ts), which agree with the lease. Change them together.
 */
const ORDER: FurnitureKey[] = ["BED", "WARDROBE", "SEATING", "TABLE", "COOKING", "FRIDGE"];
const typical = (rest: FurnitureAt, bring: FurnitureKey[] = []): FurnitureItem[] => ORDER.map((key) => ({ key, at: bring.includes(key) ? "BRING" : rest }));

/** The three kinds, in the words a tenant chooses by, with a typical home of each. */
export const FURNISHING_KINDS: Array<{ key: FurnishingKind; name: string; promise: string; items: FurnitureItem[] }> = [
  { key: "FURNISHED", name: "Furnished", promise: "Move in with your clothes", items: typical("STAYS") },
  { key: "SEMI", name: "Semi-furnished", promise: "Some things stay, you bring the rest", items: typical("STAYS", ["BED", "TABLE"]) },
  { key: "UNFURNISHED", name: "Unfurnished", promise: "An empty home, ready for your furniture", items: typical("BRING") }
];
export const furnishingKind = (value: unknown) => FURNISHING_KINDS.find(({ key }) => key === value) ?? null;

const SAID: Record<FurnitureKey, string> = { BED: "bed", WARDROBE: "wardrobe", SEATING: "seating", TABLE: "table", COOKING: "stove", FRIDGE: "fridge" };
/** The drawing in words, for anyone who cannot see it. */
export function furnitureInWords(items: FurnitureItem[]): string {
  const of = (at: FurnitureAt) => items.filter((item) => item.at === at).map(({ key }) => SAID[key]).join(", ");
  return ([["In the home", of("STAYS")], ["Partly in the home", of("PART")], ["You bring", of("BRING")]] as const).filter(([, list]) => list).map(([what, list]) => `${what}: ${list}.`).join(" ");
}

const SEATING = /\b(sofas?|couch(es)?|(arm)?chairs?)\b/i, COOKING = /\b(stove|oven|cooker|hob|hot ?plate)\b/i;
/** Listed items that mean a main item stays. */
const LISTED: Record<Exclude<FurnitureKey, "BED">, RegExp> = {
  WARDROBE: /^(freestanding )?wardrobes?$/i, SEATING, TABLE: /\b(tables?|desks?)\b/i, COOKING, FRIDGE: /\b(fridges?|refrigerators?)\b/i
};
const SUPPLIED = new Set([
  "sofa set", "dining table", "freestanding wardrobe", "curtains", "washing machine", "tv", "mosquito nets", "stove", "oven", "refrigerator",
  "freezer", "microwave", "wardrobes", "wardrobe", "table", "chair", "desk", "couches", "blackout curtains", "bedside lamps", "flat screen tv",
  "mini fridge", "coffee maker", "electric kettle", "iron", "ps station", "clothes rack", "cookware", "dishes and cutlery"
]);
const FITTINGS = /kitchen (cupboard|cabinet)|worktop|wardrobe|curtain rail|air condition|ceiling fan|water heater/i;
const BEDS = ["king", "queen", "full", "twin"];
const NAMES: Record<FurnitureKey, string> = { BED: "Bed", WARDROBE: "Wardrobe", SEATING: "Sofa or chairs", TABLE: "Dining table", COOKING: "Stove or cooker", FRIDGE: "Fridge" };

type Holder = { name?: unknown; beds?: unknown; wardrobe?: unknown; tenantBrings?: unknown };
const holdsBed = (holder: Holder) => Boolean(holder.beds) && typeof holder.beds === "object" && BEDS.some((key) => Number((holder.beds as Record<string, unknown>)[key]) > 0);
const brings = (holder: Holder, key: FurnitureKey) => Array.isArray(holder.tenantBrings) && holder.tenantBrings.includes(key);
const bedroomsOf = (home: RoomSpec) => (Array.isArray(home.bedrooms) ? home.bedrooms : []) as Holder[];

/** Things listed for the home, with those added for monthly tenants only. */
function itemsOf(home: RoomSpec): string[] {
  const seen = new Map<string, string>();
  for (const list of [home.otherAmenities, home.amenities]) for (const item of Array.isArray(list) ? list : []) {
    const words = typeof item === "string" ? item.trim() : "";
    if (words && !seen.has(words.toLowerCase())) seen.set(words.toLowerCase(), words);
  }
  return [...seen.values()];
}
const hasBuiltIn = (home: RoomSpec) => itemsOf(home).some((item) => item.toLowerCase() === "built-in wardrobes");

type Answer = { key: FurnitureKey; bedroom: number | null; stays: boolean; brings: boolean };
/** Each main item and what the owner said about it. What is listed as supplied always wins. */
function answersOf(home: RoomSpec): Answer[] {
  const whole = home.bookingMode === "ENTIRE_UNIT", items = itemsOf(home);
  const answer = (key: FurnitureKey, stays: boolean, holder: Holder, bedroom: number | null = null): Answer => ({ key, bedroom, stays, brings: !stays && brings(holder, key) });
  const shared = (key: Exclude<FurnitureKey, "BED">) => answer(key, items.some((item) => LISTED[key].test(item)), home);
  if (!whole) return [answer("BED", holdsBed(home), home), shared("WARDROBE"), shared("SEATING"), shared("TABLE")];
  return [
    ...bedroomsOf(home).flatMap((room, i) => [answer("BED", holdsBed(room), room, i), answer("WARDROBE", room.wardrobe === true, room, i)]),
    shared("SEATING"), shared("TABLE"),
    ...(items.some((item) => /^(private kitchen|kitchenette)$/i.test(item)) ? [shared("COOKING"), shared("FRIDGE")] : [])
  ];
}

/** The main items of the homes one lease covers. An item nobody said anything about is left out, never guessed. */
export function mainFurniture(homes: RoomSpec[], kind: FurnishingKind): FurnitureItem[] {
  const each = homes.map((home) => {
    const answers = answersOf(home), items = itemsOf(home);
    return (key: FurnitureKey): FurnitureAt | null => {
      const own = answers.filter((answer) => answer.key === key);
      if (key === "WARDROBE" && hasBuiltIn(home)) return "STAYS";
      if (kind === "UNFURNISHED") return own.length ? "BRING" : null;
      if (key !== "BED" && items.some((item) => LISTED[key].test(item))) return "STAYS";
      const stays = own.filter((answer) => answer.stays).length;
      if (stays) return stays === own.length ? "STAYS" : "PART";
      return kind === "SEMI" && own.length > 0 && own.every((answer) => answer.brings) ? "BRING" : null;
    };
  });
  return ORDER.flatMap((key) => {
    const said = each.map((at) => at(key));
    if (said.every((at) => !at)) return [];
    return [{ key, at: said.every((at) => at === "STAYS") ? "STAYS" as const : said.some((at) => at === "STAYS" || at === "PART") ? "PART" as const : "BRING" as const }];
  });
}

function bringsOf(home: RoomSpec): string[] {
  const answers = answersOf(home), name = (key: FurnitureKey) => home.bookingMode !== "ENTIRE_UNIT" && key === "TABLE" ? "Table or desk" : NAMES[key];
  return answers.filter((answer) => answer.brings).flatMap((answer) => {
    if (answer.bedroom == null) return [name(answer.key)];
    const same = answers.filter((other) => other.key === answer.key);
    if (same.length === 1) return [name(answer.key)];
    if (same.every((other) => other.brings)) return answer.bedroom === 0 ? [`${name(answer.key)}s for all bedrooms`] : [];
    return [`${name(answer.key)} for ${String(bedroomsOf(home)[answer.bedroom]?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 50) || `Bedroom ${answer.bedroom + 1}`}`];
  });
}

/** One home in lists. `brings` is null when the owner of a semi-furnished home was never asked: the page says so instead of guessing. */
export function furnitureLists(home: RoomSpec, kind: FurnishingKind): { stays: string[]; brings: string[] | null } {
  if (kind === "UNFURNISHED") {
    const empty = { ...home, beds: {}, tenantBrings: ORDER, bedrooms: bedroomsOf(home).map((room) => ({ ...room, beds: {}, wardrobe: false, tenantBrings: ["BED", "WARDROBE"] })) } as RoomSpec;
    return { stays: itemsOf(home).filter((item) => FITTINGS.test(item)), brings: bringsOf(empty).filter((item) => !(hasBuiltIn(home) && item.startsWith("Wardrobe"))) };
  }
  const holders: Holder[] = bedroomsOf(home).length ? bedroomsOf(home) : [home];
  const beds = BEDS.flatMap((key) => {
    const count = holders.reduce((sum, holder) => sum + Math.max(0, Number((holder.beds as Record<string, unknown> | undefined)?.[key]) || 0), 0);
    return count ? [`${count} ${key} ${count === 1 ? "bed" : "beds"}`] : [];
  });
  const wardrobes = kind === "SEMI" ? holders.filter((holder) => holder.wardrobe === true).length : 0;
  const items = itemsOf(home).filter((item) => (SUPPLIED.has(item.toLowerCase()) || Object.values(LISTED).some((match) => match.test(item))) && !(wardrobes && LISTED.WARDROBE.test(item)));
  return {
    stays: [...beds, ...(wardrobes ? [`${wardrobes} ${wardrobes === 1 ? "wardrobe" : "wardrobes"}`] : []), ...items],
    brings: kind === "FURNISHED" ? [] : Array.isArray(home.tenantBrings) ? bringsOf(home) : null
  };
}

export type HomeFurnishing = FurnishingCard & { lists: { stays: string[]; brings: string[] | null } | null; /** The tenant's own bed, per bedroom. */ ownBeds: boolean[]; /** Everything listed for the homes, for the drawing. */ fittings: string[] };

/**
 * What the lease on show comes with. `code` is the unit type chosen, empty for the whole place.
 * `extras` are things the owner adds for monthly tenants only.
 */
export function homeFurnishing(rooms: RoomSpec[], value: unknown, code: string | null, extras?: Array<{ roomCode: string | null; items: string[] }> | null): HomeFurnishing | null {
  const kind = furnishingKind(value)?.key;
  if (!kind) return null;
  const codeOf = (room: RoomSpec) => String(room.code ?? room.roomCode ?? "").trim() || null;
  const homes = rooms.filter((room) => !code || codeOf(room) === code).map((room) => {
    const added = (extras ?? []).filter((group) => group.roomCode == null || group.roomCode === codeOf(room)).flatMap((group) => group.items);
    return added.length ? { ...room, otherAmenities: [...(Array.isArray(room.otherAmenities) ? room.otherAmenities : []), ...added] } : room;
  });
  const one = homes.length === 1 ? homes[0] : null;
  return {
    kind, items: mainFurniture(homes, kind), lists: one ? furnitureLists(one, kind) : null,
    ownBeds: one ? bedroomsOf(one).map((room) => !holdsBed(room) && (kind === "UNFURNISHED" || (kind === "SEMI" && brings(room, "BED")))) : [],
    fittings: homes.flatMap(itemsOf)
  };
}
