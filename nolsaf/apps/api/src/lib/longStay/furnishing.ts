/**
 * What "furnished", "semi-furnished" and "unfurnished" promise a tenant, in one
 * place. Every save, submit, approval and room edit asks the same question
 * here, and a new lease lists the supplied items from the same data.
 *
 *  - Furnished: a bed in every bedroom. A whole home or apartment also has
 *    somewhere to sit and, when it has its own kitchen, something to cook on.
 *  - Semi-furnished: at least one listed bed, piece of furniture or appliance.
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

/** Why the furnishing label does not match what the listing supplies, or null when it does. */
export function furnishingInventoryRefusal(spec: unknown, furnishing: Furnishing, roomCodes?: Array<string | null>, extras?: MonthlyExtras): string | null {
  for (const room of selectedRooms(spec, roomCodes)) {
    const bedrooms = bedroomsOf(room);
    const anyBeds = [room, ...bedrooms].some(hasBed);
    const items = itemsOf(room, extras);
    if (furnishing === "UNFURNISHED" && anyBeds) return "An unfurnished monthly home cannot list supplied beds. Remove the beds or choose semi-furnished.";
    if (furnishing === "FURNISHED" && !bedrooms.every(hasBed)) return "A furnished monthly home needs a supplied bed in every bedroom.";
    if (!anyBeds && items.some(item => item.toLowerCase() === "beds and mattresses")) return "Remove 'Beds and mattresses' from the amenities when no beds are supplied.";
    if (furnishing === "SEMI" && !anyBeds && !items.some(isSupplied)) return "A semi-furnished home needs at least one listed bed, piece of furniture or appliance. Otherwise choose unfurnished.";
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
  for (const item of rooms.flatMap(room => itemsOf(room, extras))) {
    if (!(isSupplied(item) || COOKING.test(item)) || names.has(item.toLowerCase())) continue;
    names.add(item.toLowerCase());
    out.push(item.replace(/\s+/g, " ").slice(0, 80));
  }
  return out.slice(0, 60);
}
