export type BedKey = "twin" | "full" | "queen" | "king";
export type BedroomLayout = { name: string; beds: Record<BedKey, number>; sleeps?: number };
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

export function listsSuppliedFurnishing(items: unknown): boolean {
  return Array.isArray(items) && items.some(isLongStaySuppliedFurnishing);
}

type SuppliedLayout = {
  bookingMode?: string;
  roomType?: string;
  beds?: Partial<Record<BedKey, number>>;
  bedrooms?: Array<{ beds?: Partial<Record<BedKey, number>> }>;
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
  const items = new Map(layoutItems(room).filter(item => isLongStaySuppliedFurnishing(item) || COOKING.test(item)).map(item => [item.trim().toLowerCase(), item.trim()]));
  return [...beds, ...items.values()];
}

/**
 * What a saved layout still lacks for its furnishing label, or null. Beds are
 * checked with the bedrooms. The API applies the same rule
 * (apps/api/src/lib/longStay/furnishing.ts); change both together.
 */
export function furnishingGap(room: SuppliedLayout, furnishing: Furnishing | null | undefined): { needs: string; text: string } | null {
  const items = layoutItems(room);
  if (furnishing === "SEMI" && !suppliedItemsOf(room).length) {
    return { needs: "one bed, piece of furniture or appliance", text: "Semi-furnished needs at least one supplied bed, piece of furniture or appliance. List what stays, or choose unfurnished." };
  }
  if (furnishing !== "FURNISHED" || room.bookingMode !== "ENTIRE_UNIT") return null;
  const seat = !items.some(item => SEATING.test(item));
  const cook = items.some(item => ["private kitchen", "kitchenette"].includes(item.trim().toLowerCase())) && !items.some(item => COOKING.test(item));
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
      beds: NO_SUPPLIED_BEDS,
      ...(Array.isArray(room.bedrooms) && { bedrooms: room.bedrooms.map(bedroom => ({ ...bedroom, beds: NO_SUPPLIED_BEDS })) }),
    }),
  };
}

export function firstIncompleteBedroomIndex(bedrooms: BedroomLayout[], requireBeds = true): number {
  return bedrooms.findIndex((bedroom) =>
    !bedroom?.name?.trim() ||
    (requireBeds && !(["twin", "full", "queen", "king"] as BedKey[]).some((key) => Number(bedroom?.beds?.[key]) > 0)) ||
    !Number.isInteger(Number(bedroom?.sleeps)) || Number(bedroom?.sleeps) < 1 || Number(bedroom?.sleeps) > 99
  );
}

export function hasCompleteBedrooms(bedrooms: BedroomLayout[] | undefined, requireBeds = true): boolean {
  return Array.isArray(bedrooms) && bedrooms.length > 0 && firstIncompleteBedroomIndex(bedrooms, requireBeds) === -1;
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
