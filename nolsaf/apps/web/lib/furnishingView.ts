/**
 * How a monthly home presents itself: what is in it, what the tenant brings.
 * The same answers draw the furniture on the search cards; those come from
 * apps/api/src/lib/longStay/furnishing.ts (furnishingCard). Change both together.
 */
import { SUPPLY_ITEMS, suppliedItemsOf, supplyAnswers, tenantBringsOf, type Furnishing, type SupplyKey } from "./listingInventory";

/** STAYS: in the home. BRING: the tenant's own. PART: some of it stays, or only some of the homes have it. */
export type ItemAt = "STAYS" | "BRING" | "PART";
export type MainItems = Array<{ key: SupplyKey; at: ItemAt }>;
export type FurnishingCard = { kind: Furnishing; items: MainItems };
type Layout = NonNullable<Parameters<typeof suppliedItemsOf>[0]>;

export const MAIN_ORDER: SupplyKey[] = ["BED", "WARDROBE", "SEATING", "TABLE", "COOKING", "FRIDGE"];
const all = (at: Partial<Record<SupplyKey, ItemAt>>, rest: ItemAt): MainItems => MAIN_ORDER.map((key) => ({ key, at: at[key] ?? rest }));

/** The three kinds, in the words a guest chooses by, with a typical home of each drawn. */
export const FURNISHING_KINDS: Array<{ key: Furnishing; name: string; promise: string; items: MainItems }> = [
  { key: "FURNISHED", name: "Furnished", promise: "Move in with your clothes", items: all({}, "STAYS") },
  { key: "SEMI", name: "Semi-furnished", promise: "Some things stay, you bring the rest", items: all({ BED: "BRING", TABLE: "BRING" }, "STAYS") },
  { key: "UNFURNISHED", name: "Unfurnished", promise: "An empty home, ready for your furniture", items: all({}, "BRING") },
];
export const furnishingKind = (value: unknown) => FURNISHING_KINDS.find(({ key }) => key === value) ?? null;

const NAMES: Record<SupplyKey, string> = { BED: "bed", WARDROBE: "wardrobe", SEATING: "seating", TABLE: "table", COOKING: "stove", FRIDGE: "fridge" };
/** The drawing in words, for anyone who cannot see it. */
export function furnitureInWords(items: MainItems): string {
  const named = (at: ItemAt) => items.filter((item) => item.at === at).map(({ key }) => NAMES[key]).join(", ");
  const said = [["In the home", named("STAYS")], ["Partly in the home", named("PART")], ["You bring", named("BRING")]].filter(([, list]) => list);
  return said.map(([what, list]) => `${what}: ${list}.`).join(" ");
}

const itemsOf = (home: Layout) => [...(home.otherAmenities ?? []), ...(home.amenities ?? [])].map((item) => item.trim());
const hasBuiltIn = (home: Layout) => itemsOf(home).some((item) => item.toLowerCase() === "built-in wardrobes");

export function mainItems(homes: Layout[], kind: Furnishing): MainItems {
  const each = homes.map((home) => {
    const answers = supplyAnswers(home), items = itemsOf(home);
    return (key: SupplyKey): ItemAt | null => {
      const own = answers.filter((answer) => answer.key === key);
      if (key === "WARDROBE" && hasBuiltIn(home)) return "STAYS";
      if (kind === "UNFURNISHED") return own.length ? "BRING" : null;
      if (key !== "BED" && items.some((item) => SUPPLY_ITEMS[key].test(item))) return "STAYS";
      const stays = own.filter((answer) => answer.stays).length;
      if (stays) return stays === own.length ? "STAYS" : "PART";
      return kind === "SEMI" && own.length > 0 && own.every((answer) => answer.brings) ? "BRING" : null;
    };
  });
  return MAIN_ORDER.flatMap((key) => {
    const said = each.map((at) => at(key));
    if (said.every((at) => !at)) return [];
    return [{ key, at: said.every((at) => at === "STAYS") ? "STAYS" as const : said.some((at) => at === "STAYS" || at === "PART") ? "PART" as const : "BRING" as const }];
  });
}

const FITTINGS = /kitchen (cupboard|cabinet)|worktop|wardrobe|curtain rail|air condition|ceiling fan|water heater/i;
const BEDS = /^\d+ (king|queen|full|twin) beds?$/;

/**
 * One home in lists. `brings` is null when a semi-furnished home's owner was
 * never asked, so the page can say that instead of guessing.
 */
export function homeLists(home: Layout, kind: Furnishing): { stays: string[]; brings: string[] | null } {
  if (kind === "FURNISHED") return { stays: suppliedItemsOf(home).filter((item) => !BEDS.test(item)), brings: [] };
  if (kind === "SEMI") return { stays: suppliedItemsOf(home), brings: tenantBringsOf(home) ?? null };
  const empty = { ...home, beds: {}, tenantBrings: [...MAIN_ORDER], bedrooms: home.bedrooms?.map((room) => ({ ...room, beds: {}, wardrobe: false, tenantBrings: ["BED", "WARDROBE"] })) };
  return {
    stays: [...new Set(itemsOf(home))].filter((item) => FITTINGS.test(item)),
    brings: (tenantBringsOf(empty) ?? []).filter((item) => !(hasBuiltIn(home) && item.startsWith("Wardrobe"))),
  };
}
