/**
 * What "furnished", "semi-furnished" and "unfurnished" promise a tenant, in one
 * place. Every save, submit, approval and room edit asks the same question
 * here, and a new lease lists the supplied items from the same data.
 *
 *  - Furnished: a bed in every bedroom. A whole home or apartment also has
 *    somewhere to sit and, when it has its own kitchen, something to cook on.
 *  - Semi-furnished: every main item either stays or is brought by the tenant,
 *    and at least one stays. The owner's answers are the room's `tenantBrings`
 *    and each bedroom's `tenantBrings` and `wardrobe`. A layout saved without
 *    them (older ones, and the partners app) only has to keep one main item.
 *  - Unfurnished: fixed fittings only.
 *
 * The item names match apps/web/lib/listingInventory.ts; change both together.
 */
import { effectiveRoomSelectionCode, roomsSpecEntries } from "../roomSelectionCode.js";

export type Furnishing = "FURNISHED" | "SEMI" | "UNFURNISHED";
/** Items an owner adds for monthly tenants only (residencyRules.monthlyAmenities). */
export type MonthlyExtras = Array<{ roomCode: string | null; items: string[] }> | null | undefined;

const SUPPLIED_FURNISHINGS = new Set([
  "sofa set", "dining table", "freestanding wardrobe", "curtains", "washing machine", "tv", "mosquito nets",
  "stove", "oven", "refrigerator", "freezer", "microwave", "wardrobes", "wardrobe", "table", "chair", "desk",
  "couches", "blackout curtains", "bedside lamps", "flat screen tv", "mini fridge", "coffee maker", "electric kettle",
  "iron", "ps station", "clothes rack", "cookware", "dishes and cutlery",
]);
const SEATING = /\b(sofas?|couch(es)?|(arm)?chairs?)\b/i;
const COOKING = /\b(stove|oven|cooker|hob|hot ?plate)\b/i;
/** The main items of a semi-furnished home, and the listed items that mean one stays. */
const MAIN_ITEMS = {
  WARDROBE: /^(freestanding )?wardrobes?$/i,
  SEATING,
  TABLE: /\b(tables?|desks?)\b/i,
  COOKING,
  FRIDGE: /\b(fridges?|refrigerators?)\b/i,
} as const;
type MainItem = "BED" | keyof typeof MAIN_ITEMS;
const OWN_KITCHEN = new Set(["private kitchen", "kitchenette"]);
const BEDS = [["king", "king"], ["queen", "queen"], ["full", "full"], ["twin", "twin"]] as const;

const isSupplied = (item: string) => SUPPLIED_FURNISHINGS.has(item.toLowerCase()) || SEATING.test(item);
const bedCount = (holder: any, key: string) => Math.max(0, Number(holder?.beds?.[key]) || 0);
const hasBed = (holder: any) => BEDS.some(([key]) => bedCount(holder, key) > 0);
const bedroomsOf = (room: any): any[] => (Array.isArray(room?.bedrooms) && room.bedrooms.length ? room.bedrooms : [room]);

function selectedRooms(spec: unknown, roomCodes?: Array<string | null>): any[] {
  const rooms = roomsSpecEntries(spec) as any[];
  return roomCodes && roomCodes.some(code => code != null)
    ? rooms.filter(room => roomCodes.includes(effectiveRoomSelectionCode(room)))
    : rooms;
}

/** Everything listed for a room: its own amenities and the ones added for monthly tenants. */
function itemsOf(room: any, extras: MonthlyExtras): string[] {
  const added = Array.isArray(extras)
    ? extras.filter(group => group?.roomCode == null || group.roomCode === effectiveRoomSelectionCode(room)).flatMap(group => group.items ?? [])
    : [];
  const all = [room?.otherAmenities, room?.amenities, added].flatMap(list => (Array.isArray(list) ? list : []));
  const seen = new Set<string>();
  return all.filter((item): item is string => typeof item === "string").map(item => item.trim()).filter(item => {
    const key = item.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

type SemiAnswer = { key: MainItem; bedroom: number | null; name: string; stays: boolean; brings: boolean };
const NAMES: Record<MainItem, string> = { BED: "Bed", WARDROBE: "Wardrobe", SEATING: "Sofa or chairs", TABLE: "Dining table", COOKING: "Stove or cooker", FRIDGE: "Fridge" };
const lists = (holder: any, key: MainItem) => Array.isArray(holder?.tenantBrings) && holder.tenantBrings.includes(key);

/** Each main item of a semi-furnished layout and what the owner said about it. What is listed as supplied always wins. */
function semiAnswers(room: any, items: string[]): SemiAnswer[] {
  const whole = room?.bookingMode === "ENTIRE_UNIT";
  const listed = (key: keyof typeof MAIN_ITEMS) => items.some(item => MAIN_ITEMS[key].test(item));
  const answer = (key: MainItem, stays: boolean, holder: any, bedroom: number | null = null): SemiAnswer => ({
    key, bedroom, stays, brings: !stays && lists(holder, key),
    name: !whole && key === "TABLE" ? "Table or desk" : NAMES[key],
  });
  const shared = (key: keyof typeof MAIN_ITEMS) => answer(key, listed(key), room);
  if (!whole) return [answer("BED", hasBed(room), room), shared("WARDROBE"), shared("SEATING"), shared("TABLE")];
  return [
    ...bedroomsOf(room).flatMap((bedroom, i) => [answer("BED", hasBed(bedroom), bedroom, i), answer("WARDROBE", bedroom?.wardrobe === true, bedroom, i)]),
    shared("SEATING"), shared("TABLE"),
    ...(items.some(item => OWN_KITCHEN.has(item.toLowerCase())) ? [shared("COOKING"), shared("FRIDGE")] : []),
  ];
}

const bedroomName = (room: any, i: number) => String(bedroomsOf(room)[i]?.name || "").replace(/\s+/g, " ").trim().slice(0, 50) || `Bedroom ${i + 1}`;

/** Built-in wardrobes are a fixed fitting, so they do not make a home semi-furnished. */
function keepsMainItem(room: any, items: string[]): boolean {
  const builtIn = items.some(item => item.toLowerCase() === "built-in wardrobes");
  return [room, ...bedroomsOf(room)].some(hasBed) || items.some(item =>
    Object.entries(MAIN_ITEMS).some(([key, match]) => !(builtIn && key === "WARDROBE") && match.test(item)));
}

/** Why the furnishing label does not match what the listing supplies, or null when it does. */
export function furnishingInventoryRefusal(spec: unknown, furnishing: Furnishing, roomCodes?: Array<string | null>, extras?: MonthlyExtras): string | null {
  for (const room of selectedRooms(spec, roomCodes)) {
    const bedrooms = bedroomsOf(room);
    const anyBeds = [room, ...bedrooms].some(hasBed);
    const items = itemsOf(room, extras);
    if (furnishing === "UNFURNISHED" && anyBeds) return "An unfurnished monthly home cannot list supplied beds. Remove the beds or choose semi-furnished.";
    if (furnishing === "FURNISHED" && !bedrooms.every(hasBed)) return "A furnished monthly home needs a supplied bed in every bedroom.";
    if (!anyBeds && items.some(item => item.toLowerCase() === "beds and mattresses")) return "Remove 'Beds and mattresses' from the amenities when no beds are supplied.";
    if (furnishing === "SEMI") {
      if (!keepsMainItem(room, items)) return "A semi-furnished home needs at least one main item that stays: a bed, wardrobe, seating, table, stove or fridge. Otherwise choose unfurnished.";
      const open = Array.isArray(room?.tenantBrings) ? semiAnswers(room, items).find(answer => !answer.stays && !answer.brings) : undefined;
      if (open) return `Say whether this stays or the tenant brings it: ${open.name.toLowerCase()}${open.bedroom == null ? "" : ` in ${bedroomName(room, open.bedroom)}`}.`;
    }
    if (furnishing === "UNFURNISHED") {
      const supplied = items.filter(isSupplied);
      if (supplied.length) return `An unfurnished home has fixed fittings only. Remove ${supplied.slice(0, 3).join(", ")}${supplied.length > 3 ? ` and ${supplied.length - 3} more` : ""}, or choose semi-furnished.`;
    }
    if (furnishing === "FURNISHED" && room?.bookingMode === "ENTIRE_UNIT") {
      if (!items.some(item => SEATING.test(item))) return "A furnished home needs somewhere to sit. List the sofa set or chairs you supply, or choose semi-furnished.";
      if (items.some(item => OWN_KITCHEN.has(item.toLowerCase())) && !items.some(item => COOKING.test(item))) return "A furnished home with a kitchen needs something to cook on. List the stove or oven you supply, or choose semi-furnished.";
    }
  }
  return null;
}

/** What one room of the listing already has, so the owner's monthly window can say what is still missing. */
export function furnitureFacts(spec: unknown, roomCode: string) {
  const room = selectedRooms(spec, [roomCode])[0], items = room ? itemsOf(room, null) : [], bedrooms = bedroomsOf(room);
  return {
    whole: room?.bookingMode === "ENTIRE_UNIT",
    kitchen: items.some(item => OWN_KITCHEN.has(item.toLowerCase())),
    beds: bedrooms.every(hasBed) ? "ALL" as const : [room, ...bedrooms].some(hasBed) ? "SOME" as const : "NONE" as const,
    has: Object.entries(MAIN_ITEMS).filter(([, match]) => items.some(item => match.test(item))).map(([key]) => key),
  };
}

/** The beds, furniture and appliances one tenant receives, for the lease. */
export function suppliedItems(spec: unknown, furnishing: string, roomCode?: string | null, extras?: MonthlyExtras): string[] {
  if (furnishing === "UNFURNISHED") return [];
  const out: string[] = [];
  const names = new Set<string>();
  const rooms = selectedRooms(spec, roomCode ? [roomCode] : undefined);
  for (const [key, label] of BEDS) {
    const count = rooms.reduce((sum, room) => sum + bedroomsOf(room).reduce((n, bedroom) => n + bedCount(bedroom, key), 0), 0);
    if (count) out.push(`${count} ${label} ${count === 1 ? "bed" : "beds"}`);
  }
  const wardrobes = furnishing === "SEMI" ? rooms.flatMap(bedroomsOf).filter(bedroom => bedroom?.wardrobe === true).length : 0;
  if (wardrobes) out.push(`${wardrobes} ${wardrobes === 1 ? "wardrobe" : "wardrobes"}`);
  for (const item of rooms.flatMap(room => itemsOf(room, extras))) {
    if (wardrobes && MAIN_ITEMS.WARDROBE.test(item)) continue;
    if (!(isSupplied(item) || Object.values(MAIN_ITEMS).some(match => match.test(item))) || names.has(item.toLowerCase())) continue;
    names.add(item.toLowerCase());
    out.push(item.replace(/\s+/g, " ").slice(0, 80));
  }
  return out.slice(0, 60);
}

/** What the owner said the tenant brings to a semi-furnished home, or undefined when it was never asked. */
export function tenantItems(spec: unknown, furnishing: string, roomCode?: string | null, extras?: MonthlyExtras): string[] | undefined {
  if (furnishing !== "SEMI") return undefined;
  const rooms = selectedRooms(spec, roomCode ? [roomCode] : undefined).filter(room => Array.isArray(room?.tenantBrings));
  if (!rooms.length) return undefined;
  const out = rooms.flatMap(room => {
    const answers = semiAnswers(room, itemsOf(room, extras));
    return answers.filter(answer => answer.brings).flatMap(answer => {
      if (answer.bedroom == null) return [answer.name];
      const same = answers.filter(other => other.key === answer.key);
      if (same.length === 1) return [answer.name];
      if (same.every(other => other.brings)) return answer.bedroom === 0 ? [`${answer.name}s for all bedrooms`] : [];
      return [`${answer.name} for ${bedroomName(room, answer.bedroom)}`];
    });
  });
  return [...new Set(out)].slice(0, 60);
}

/** STAYS: in the home. BRING: the tenant's own. PART: some of it stays, or only some of the homes have it. */
export type FurnishingCard = { kind: Furnishing; items: Array<{ key: MainItem; at: "STAYS" | "BRING" | "PART" }> };
const MAIN_ORDER: MainItem[] = ["BED", "WARDROBE", "SEATING", "TABLE", "COOKING", "FRIDGE"];

/**
 * The main items of a monthly listing at a glance, for its card in the search.
 * An item nobody said anything about is left out, never guessed. The home page
 * works out the same answer (apps/web/lib/furnishingView.ts); change both together.
 */
export function furnishingCard(spec: unknown, furnishing: Furnishing, roomCodes?: Array<string | null>, extras?: MonthlyExtras): FurnishingCard {
  if (typeof spec === "string") try { spec = JSON.parse(spec); } catch { spec = null; }
  const homes = selectedRooms(spec, roomCodes).map(room => {
    const items = itemsOf(room, extras), answers = semiAnswers(room, items);
    const builtIn = items.some(item => item.toLowerCase() === "built-in wardrobes");
    const at = (key: MainItem): "STAYS" | "BRING" | "PART" | null => {
      const own = answers.filter(answer => answer.key === key);
      if (key === "WARDROBE" && builtIn) return "STAYS";
      if (furnishing === "UNFURNISHED") return own.length ? "BRING" : null;
      if (key !== "BED" && items.some(item => MAIN_ITEMS[key].test(item))) return "STAYS";
      const stays = own.filter(answer => answer.stays).length;
      if (stays) return stays === own.length ? "STAYS" : "PART";
      return furnishing === "SEMI" && own.length && own.every(answer => answer.brings) ? "BRING" : null;
    };
    return new Map(MAIN_ORDER.map(key => [key, at(key)]));
  });
  return {
    kind: furnishing,
    items: MAIN_ORDER.flatMap(key => {
      const said = homes.map(home => home.get(key));
      if (said.every(at => !at)) return [];
      return [{ key, at: said.every(at => at === "STAYS") ? "STAYS" : said.some(at => at === "STAYS" || at === "PART") ? "PART" : "BRING" }];
    }),
  };
}

/** BUILT_IN: the home has built-in wardrobes, so an unfurnished home does not ask the tenant for one. */
type Keeps = "STAYS" | "TENANT" | "OPEN" | "BUILT_IN";
export type FurnishingReview = {
  label: Furnishing;
  /** Why the label does not match the list; the same rule refuses the approval. */
  refusal: string | null;
  homes: Array<{
    code: string | null; name: string; count: number; whole: boolean; sleeps: number | null; description: string | null;
    bedrooms: Array<{ name: string; beds: string | null; sleeps: number | null; bed: Keeps; wardrobe: Keeps | null }>;
    supplied: string[]; brings: string[] | null; fixed: string[]; bathroom: string[];
  }>;
};

/** Everything the owner said about each monthly home, for the admin who approves it. Nothing listed is left out. */
export function furnishingReview(spec: unknown, furnishing: Furnishing, roomCodes?: Array<string | null>, extras?: MonthlyExtras): FurnishingReview {
  const positive = (value: unknown) => (Number(value) > 0 ? Number(value) : null);
  return {
    label: furnishing,
    refusal: furnishingInventoryRefusal(spec, furnishing, roomCodes, extras),
    homes: selectedRooms(spec, roomCodes).map(room => {
      const supplied = suppliedItems([room], furnishing, null, extras), known = new Set(supplied.map(item => item.toLowerCase()));
      const code = effectiveRoomSelectionCode(room);
      const builtIn = furnishing === "UNFURNISHED" && itemsOf(room, extras).some(item => item.trim().toLowerCase() === "built-in wardrobes");
      const asked = furnishing === "SEMI" && Array.isArray(room?.tenantBrings);
      const keeps = (stays: boolean, holder: any, key: MainItem): Keeps => stays ? "STAYS" : furnishing === "UNFURNISHED" || lists(holder, key) ? "TENANT" : "OPEN";
      return {
        code: code ?? null, name: String(room?.roomType || room?.name || "Home").slice(0, 120), count: positive(room?.roomsCount) ?? 1,
        whole: room?.bookingMode === "ENTIRE_UNIT", sleeps: positive(room?.maxGuestsPerUnit),
        description: String(room?.roomDescription || room?.description || "").trim() || null,
        bedrooms: Array.isArray(room?.bedrooms) ? room.bedrooms.map((bedroom: any, i: number) => ({
          name: bedroomName(room, i), sleeps: positive(bedroom?.sleeps),
          beds: BEDS.flatMap(([key, label]) => bedCount(bedroom, key) ? [`${bedCount(bedroom, key)} ${label}`] : []).join(", ") || null,
          bed: keeps(hasBed(bedroom), bedroom, "BED"),
          wardrobe: builtIn && bedroom?.wardrobe !== true ? "BUILT_IN" : asked || furnishing === "UNFURNISHED" ? keeps(bedroom?.wardrobe === true, bedroom, "WARDROBE") : null,
        })) : [],
        supplied, brings: tenantItems([room], furnishing, null, extras) ?? null,
        // The rest of the list, whatever it is: an item the rules do not expect must still be seen.
        fixed: itemsOf(room, extras).filter(item => !known.has(item.toLowerCase())),
        bathroom: Array.isArray(room?.bathItems) ? room.bathItems.filter((item: unknown): item is string => typeof item === "string" && Boolean(item.trim())) : [],
      };
    }),
  };
}
