export type BedKey = "twin" | "full" | "queen" | "king";
/** The main items a semi-furnished home answers one by one: it stays, or the tenant brings it. */
export type SupplyKey = "BED" | "WARDROBE" | "SEATING" | "TABLE" | "COOKING" | "FRIDGE";
export type BedroomLayout = { name: string; beds: Record<BedKey, number>; sleeps?: number; wardrobe?: boolean; tenantBrings?: SupplyKey[]; /** Form only: "stays" was chosen and the bed is still to be picked. */ bedStays?: boolean };
export type Furnishing = "FURNISHED" | "SEMI" | "UNFURNISHED";

export const FURNISHING_LABELS: Record<Furnishing, string> = {
  FURNISHED: "Furnished",
  SEMI: "Semi-furnished",
  UNFURNISHED: "Unfurnished",
};

export function bedsRequired(furnishing: Furnishing | null | undefined): boolean {
  return furnishing !== "SEMI" && furnishing !== "UNFURNISHED";
}

export const LONG_STAY_HOME_FURNISHINGS = [
  "Sofa set", "Dining table", "Freestanding wardrobe", "Curtains", "Washing machine", "TV", "Mosquito nets",
] as const;

export const LONG_STAY_KITCHEN_APPLIANCES = ["Stove", "Oven", "Refrigerator", "Freezer", "Microwave"] as const;

export const LONG_STAY_BATHROOM_FEATURES = ["Shower", "Bathtub", "Toilet", "Sink", "Fitted mirror"] as const;
export const LONG_STAY_BATHROOM_SUPPLIES = ["Hairdryer", "Trash Bin", "Toilet Brush", "Bath Mat", "Towel"] as const;
export const WATER_HEATER = "Water heater";

const hotelBathroomExtras = new Set(["free toiletries", "toiletries", "toilet paper", "slippers", "bathrobe"]);
const bathroomSupplies = new Set(LONG_STAY_BATHROOM_SUPPLIES.map(item => item.toLowerCase()));
const bathroomNames = new Map([...LONG_STAY_BATHROOM_FEATURES, ...LONG_STAY_BATHROOM_SUPPLIES]
  .map(item => [item.toLowerCase(), item]));
bathroomNames.set("mirror", "Fitted mirror");

function isWaterHeater(item: unknown): boolean {
  return typeof item === "string" && item.trim().toLowerCase() === WATER_HEATER.toLowerCase();
}

const longStayFurnishings = new Set([
  ...LONG_STAY_HOME_FURNISHINGS,
  ...LONG_STAY_KITCHEN_APPLIANCES,
  "Wardrobes", "Wardrobe", "Table", "Chair", "Desk", "Couches", "Blackout Curtains", "Bedside Lamps",
  "Flat Screen TV", "Mini Fridge", "Coffee Maker", "Electric kettle", "Iron", "PS Station", "Clothes Rack",
  "Cookware", "Dishes and cutlery",
].map(item => item.toLowerCase()));

const SEATING = /\b(sofas?|couch(es)?|(arm)?chairs?)\b/i;
const COOKING = /\b(stove|oven|cooker|hob|hot ?plate)\b/i;

export function isLongStaySuppliedFurnishing(item: unknown): boolean {
  return typeof item === "string" && (longStayFurnishings.has(item.trim().toLowerCase()) || SEATING.test(item));
}

/** Listed items that mean a main item stays. */
export const SUPPLY_ITEMS: Record<Exclude<SupplyKey, "BED">, RegExp> = {
  WARDROBE: /^(freestanding )?wardrobes?$/i,
  SEATING,
  TABLE: /\b(tables?|desks?)\b/i,
  COOKING,
  FRIDGE: /\b(fridges?|refrigerators?)\b/i,
};
export const isMainItem = (item: string) => Object.values(SUPPLY_ITEMS).some(match => match.test(item.trim()));

type SuppliedLayout = {
  bookingMode?: string;
  roomType?: string;
  beds?: Partial<Record<BedKey, number>>;
  bedrooms?: Array<{ name?: string; beds?: Partial<Record<BedKey, number>>; wardrobe?: boolean; tenantBrings?: string[] }>;
  tenantBrings?: string[];
  otherAmenities?: string[];
  amenities?: string[];
};
const BED_ORDER: BedKey[] = ["king", "queen", "full", "twin"];
const layoutItems = (room: SuppliedLayout) => [...(room.otherAmenities ?? []), ...(room.amenities ?? [])].filter(item => typeof item === "string" && item.trim());

/** Beds, furniture and appliances one tenant receives, worded as the lease lists them. */
export function suppliedItemsOf(room: SuppliedLayout | null | undefined): string[] {
  if (!room) return [];
  const holders = Array.isArray(room.bedrooms) && room.bedrooms.length ? room.bedrooms : [room];
  const beds = BED_ORDER.flatMap(key => {
    const count = holders.reduce((sum, holder) => sum + Math.max(0, Number(holder.beds?.[key]) || 0), 0);
    return count ? [`${count} ${key} ${count === 1 ? "bed" : "beds"}`] : [];
  });
  const wardrobes = holders.filter(holder => "wardrobe" in holder && holder.wardrobe === true).length;
  const items = new Map(layoutItems(room).filter(item => (isLongStaySuppliedFurnishing(item) || isMainItem(item)) && !(wardrobes && SUPPLY_ITEMS.WARDROBE.test(item.trim()))).map(item => [item.trim().toLowerCase(), item.trim()]));
  return [...beds, ...(wardrobes ? [`${wardrobes} ${wardrobes === 1 ? "wardrobe" : "wardrobes"}`] : []), ...items.values()];
}

export const hasOwnKitchen = (items: string[]) => items.some(item => ["private kitchen", "kitchenette"].includes(item.trim().toLowerCase()));
const SUPPLY_NAMES: Record<SupplyKey, string> = { BED: "Bed", WARDROBE: "Wardrobe", SEATING: "Sofa or chairs", TABLE: "Dining table", COOKING: "Stove or cooker", FRIDGE: "Fridge" };
export const supplyName = (key: SupplyKey, whole: boolean) => !whole && key === "TABLE" ? "Table or desk" : SUPPLY_NAMES[key];
type SupplyAnswer = { key: SupplyKey; bedroom: number | null; name: string; stays: boolean; brings: boolean };
const holdsBed = (holder?: { beds?: Partial<Record<BedKey, number>> }) => BED_ORDER.some(key => Number(holder?.beds?.[key]) > 0);

/**
 * Each main item of a semi-furnished layout and what the owner said about it.
 * What is listed as supplied always wins over an older "tenant brings".
 */
export function supplyAnswers(room: SuppliedLayout): SupplyAnswer[] {
  const whole = room.bookingMode === "ENTIRE_UNIT", items = layoutItems(room).map(item => item.trim());
  const answer = (key: SupplyKey, stays: boolean, holder: { tenantBrings?: string[] }, bedroom: number | null = null): SupplyAnswer =>
    ({ key, bedroom, name: supplyName(key, whole), stays, brings: !stays && Boolean(holder.tenantBrings?.includes(key)) });
  const shared = (key: Exclude<SupplyKey, "BED">) => answer(key, items.some(item => SUPPLY_ITEMS[key].test(item)), room);
  if (!whole) return [answer("BED", holdsBed(room), room), shared("WARDROBE"), shared("SEATING"), shared("TABLE")];
  return [
    ...(room.bedrooms ?? []).flatMap((bedroom, i) => [answer("BED", holdsBed(bedroom), bedroom, i), answer("WARDROBE", bedroom.wardrobe === true, bedroom, i)]),
    shared("SEATING"), shared("TABLE"), ...(hasOwnKitchen(items) ? [shared("COOKING"), shared("FRIDGE")] : []),
  ];
}

const bedroomNameOf = (room: SuppliedLayout, i: number) => room.bedrooms?.[i]?.name?.replace(/\s+/g, " ").trim().slice(0, 50) || `Bedroom ${i + 1}`;

/** What the owner said the tenant brings, worded as the lease lists it. Undefined when the owner was never asked. */
export function tenantBringsOf(room: SuppliedLayout | null | undefined): string[] | undefined {
  if (!room || !Array.isArray(room.tenantBrings)) return undefined;
  const answers = supplyAnswers(room);
  return answers.filter(answer => answer.brings).flatMap(answer => {
    if (answer.bedroom == null) return [answer.name];
    const same = answers.filter(other => other.key === answer.key);
    if (same.length === 1) return [answer.name];
    if (same.every(other => other.brings)) return answer.bedroom === 0 ? [`${answer.name}s for all bedrooms`] : [];
    return [`${answer.name} for ${bedroomNameOf(room, answer.bedroom)}`];
  });
}

/** Built-in wardrobes are a fixed fitting, so they do not make a home semi-furnished. */
function keepsMainItem(room: SuppliedLayout): boolean {
  const items = layoutItems(room).map(item => item.trim()), builtIn = items.some(item => item.toLowerCase() === "built-in wardrobes");
  return supplyAnswers(room).some(({ key, stays }) => stays && !(builtIn && key === "WARDROBE")) || items.some(item => isMainItem(item) && !(builtIn && SUPPLY_ITEMS.WARDROBE.test(item)));
}

/** True when a semi-furnished layout supplies everything a furnished one must. */
export function couldBeFurnished(room: SuppliedLayout): boolean {
  return supplyAnswers(room).every(answer => answer.stays) && !furnishingGap(room, "FURNISHED");
}

/**
 * What a saved layout still lacks for its furnishing label, or null. Beds are
 * checked with the bedrooms. The API applies the same rule
 * (apps/api/src/lib/longStay/furnishing.ts); change both together.
 */
export function furnishingGap(room: SuppliedLayout, furnishing: Furnishing | null | undefined): { needs: string; text: string } | null {
  const items = layoutItems(room);
  if (furnishing === "SEMI") {
    const open = supplyAnswers(room).filter(answer => !answer.stays && !answer.brings)
      .map(({ name, bedroom }) => name.toLowerCase() + (bedroom == null ? "" : ` in ${bedroomNameOf(room, bedroom)}`));
    if (open.length) {
      const named = open.length > 3 ? `${open.slice(0, 2).join(", ")} and ${open.length - 2} more` : open.join(", ");
      return { needs: `"stays" or "tenant brings" for ${named}`, text: `Stays, or tenant brings? Still to answer: ${named}.` };
    }
    if (!keepsMainItem(room)) return { needs: "one main item that stays", text: "The tenant brings every main item, so this home is unfurnished. Mark one item that stays, or choose Unfurnished in Listing setup." };
    return null;
  }
  if (furnishing !== "FURNISHED" || room.bookingMode !== "ENTIRE_UNIT") return null;
  const seat = !items.some(item => SEATING.test(item));
  const cook = hasOwnKitchen(items) && !items.some(item => COOKING.test(item));
  if (!seat && !cook) return null;
  const needs = [seat ? "a sofa set or chairs" : null, cook ? "a stove or oven" : null].filter(Boolean).join(" and ");
  return { needs, text: `Furnished needs ${needs}. List what you supply, or choose semi-furnished.` };
}

export const NO_SUPPLIED_BEDS = { twin: 0, full: 0, queen: 0, king: 0 } as const;

export function monthlyRoomAmenities(items: string[], unfurnished: boolean): string[] {
  return [...new Set(items.filter(item => {
    if (typeof item !== "string") return false;
    const name = item.trim().toLowerCase();
    return name !== "beds and mattresses" && !hotelBathroomExtras.has(name) &&
      (!unfurnished || (!bathroomSupplies.has(name) && !isLongStaySuppliedFurnishing(item)));
  }).map(item => isWaterHeater(item) ? WATER_HEATER : item))];
}

export function monthlyBathroomItems(items: string[], unfurnished: boolean): string[] {
  const features: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const key = item.trim().toLowerCase();
    const name = bathroomNames.get(key);
    if (name && (!unfurnished || !bathroomSupplies.has(key))) features.push(name);
  }
  return [...new Set(features)];
}

export function monthlyRoomInventory<T extends {
  beds: Record<BedKey, number>;
  bedrooms?: BedroomLayout[];
  tenantBrings?: SupplyKey[];
  otherAmenities?: string[];
  amenities?: string[];
  bathItems?: string[];
  towelColor?: string;
}>(room: T, unfurnished: boolean): T {
  const other = Array.isArray(room.otherAmenities) ? room.otherAmenities : [];
  const legacy = Array.isArray(room.amenities) ? room.amenities : [];
  const bath = Array.isArray(room.bathItems) ? room.bathItems : [];
  const hasWaterHeater = bath.some(isWaterHeater) || legacy.some(isWaterHeater);
  return {
    ...room,
    ...(Array.isArray(room.otherAmenities) || hasWaterHeater
      ? { otherAmenities: monthlyRoomAmenities(hasWaterHeater ? [...other, WATER_HEATER] : other, unfurnished) }
      : {}),
    ...(Array.isArray(room.amenities) && { amenities: monthlyRoomAmenities(legacy.filter(item => !isWaterHeater(item)), unfurnished) }),
    ...(Array.isArray(room.bathItems) && { bathItems: monthlyBathroomItems(bath, unfurnished) }),
    ...(room.towelColor && { towelColor: "" }),
    ...(unfurnished && {
      beds: NO_SUPPLIED_BEDS, tenantBrings: undefined,
      ...(Array.isArray(room.bedrooms) && { bedrooms: room.bedrooms.map(bedroom => ({ ...bedroom, beds: NO_SUPPLIED_BEDS, wardrobe: undefined, tenantBrings: undefined })) }),
    }),
  };
}

/** What a semi-furnished bedroom has not said yet. */
export function openBedroomAnswers(bedroom: BedroomLayout): Array<"BED" | "WARDROBE"> {
  return [
    ...(holdsBed(bedroom) || bedroom.tenantBrings?.includes("BED") ? [] : ["BED" as const]),
    ...(bedroom.wardrobe || bedroom.tenantBrings?.includes("WARDROBE") ? [] : ["WARDROBE" as const]),
  ];
}

/** `split` is a semi-furnished home: every bedroom also says whether its bed and wardrobe stay. */
export function firstIncompleteBedroomIndex(bedrooms: BedroomLayout[], requireBeds = true, split = false): number {
  return bedrooms.findIndex((bedroom) =>
    !bedroom?.name?.trim() ||
    (requireBeds && !(["twin", "full", "queen", "king"] as BedKey[]).some((key) => Number(bedroom?.beds?.[key]) > 0)) ||
    (split && openBedroomAnswers(bedroom).length > 0) ||
    !Number.isInteger(Number(bedroom?.sleeps)) || Number(bedroom?.sleeps) < 1 || Number(bedroom?.sleeps) > 99
  );
}

export function hasCompleteBedrooms(bedrooms: BedroomLayout[] | undefined, requireBeds = true, split = false): boolean {
  return Array.isArray(bedrooms) && bedrooms.length > 0 && firstIncompleteBedroomIndex(bedrooms, requireBeds, split) === -1;
}

export function aggregateBedroomBeds(bedrooms: BedroomLayout[]): Record<BedKey, number> {
  return bedrooms.reduce<Record<BedKey, number>>((total, bedroom) => {
    for (const key of ["twin", "full", "queen", "king"] as BedKey[]) {
      total[key] += Math.max(0, Number(bedroom.beds?.[key]) || 0);
    }
    return total;
  }, { twin: 0, full: 0, queen: 0, king: 0 });
}

export function countPropertyBedrooms(entries: Array<{ bookingMode?: string; roomsCount?: number; bedrooms?: BedroomLayout[] }>): number {
  return entries.reduce((sum, entry) => {
    const units = Math.max(0, Number(entry.roomsCount) || 0);
    return sum + units * (entry.bookingMode === "ENTIRE_UNIT" && Array.isArray(entry.bedrooms) ? entry.bedrooms.length : 1);
  }, 0);
}

export function sleepingCapacity(beds: Record<BedKey, number>): number {
  return (Number(beds.twin) || 0) + 2 * ((Number(beds.full) || 0) + (Number(beds.queen) || 0) + (Number(beds.king) || 0));
}

export function declaredGuestCapacity(bedrooms: BedroomLayout[]): number {
  return bedrooms.reduce((sum, bedroom) => sum + (Number.isInteger(Number(bedroom.sleeps)) && Number(bedroom.sleeps) >= 1 && Number(bedroom.sleeps) <= 99 ? Number(bedroom.sleeps) : 0), 0);
}

type LeaseLayout = { bookingMode?: string; bedrooms?: BedroomLayout[]; maxGuestsPerUnit?: number };

export function leaseUnitCapacity(layout: LeaseLayout | null | undefined): number | null {
  if (!layout) return null;
  const valid = (value: unknown) => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 99;
  if (layout.bookingMode === "ROOM") return valid(layout.maxGuestsPerUnit) ? Number(layout.maxGuestsPerUnit) : null;
  const bedrooms = layout.bedrooms;
  return Array.isArray(bedrooms) && bedrooms.length && bedrooms.every(bedroom => valid(bedroom?.sleeps))
    ? declaredGuestCapacity(bedrooms)
    : null;
}

export function leaseListingCapacity(layouts: ReadonlyArray<LeaseLayout | null | undefined>): number | null {
  const capacities = layouts.map(leaseUnitCapacity);
  return capacities.length && capacities.every(capacity => capacity != null)
    ? capacities.reduce<number>((max, capacity) => Math.max(max, capacity ?? 0), 0)
    : null;
}
