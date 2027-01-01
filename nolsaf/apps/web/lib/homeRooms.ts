/*
 * The rooms of one monthly home and what is in each, from what the owner listed.
 * A room the listing does not name is never added. Both drawings of the home (the
 * front of the building and the opened house) are made from this list.
 */
import { furnishingKind, mainItems, type ItemAt } from "./furnishingView";
import { suppliedItemsOf, type SupplyKey } from "./listingInventory";

export type BedSize = "King" | "Queen" | "Full" | "Twin";
export type RoomKind = "BED" | "SITTING" | "DINING" | "KITCHEN" | "BATH" | "LAUNDRY" | "STORE" | "DSQ" | "BALCONY";
export type ThingKey = "BED" | "WARDROBE" | "SEATING" | "TABLE" | "COOKING" | "FRIDGE" | "TV" | "WASHER" | "WORKTOP" | "SHOWER" | "TUB" | "TOILET" | "SINK" | "MIRROR";
/** `own`: the tenant brings it. */
export type Thing = { key: ThingKey; name: string; own?: boolean; size?: BedSize };
export type HomeRoom = { id: string; kind: RoomKind; name: string; shared?: boolean; things: Thing[] };
export type HomeSource = {
  bookingMode?: "ROOM" | "ENTIRE_UNIT";
  bedrooms?: Array<{ name: string; bedsSummary: string }>;
  bedsSummary?: string;
  bathPrivate?: string;
  bathItems: string[];
  amenities: string[];
  supply?: Pick<NonNullable<Parameters<typeof suppliedItemsOf>[0]>, "beds" | "bedrooms" | "tenantBrings">;
};

const SIZES = /^(\d+)\s+(King|Queen|Full|Twin)$/i;
export const bedsOf = (summary: string | undefined): BedSize[] => (summary || "").split(",").flatMap((part) => {
  const [, count, name] = part.trim().match(SIZES) ?? [];
  return name ? Array<BedSize>(Math.min(12, Number(count))).fill((name[0].toUpperCase() + name.slice(1).toLowerCase()) as BedSize) : [];
});

export function homeRooms(home: HomeSource, furnishing: unknown, bathrooms?: number | null): HomeRoom[] {
  const items = home.amenities.map((item) => item.trim()), has = (match: RegExp) => items.some((item) => match.test(item));
  const kind = furnishingKind(furnishing)?.key ?? "FURNISHED";
  const main = new Map(mainItems([{ ...home.supply, bookingMode: home.bookingMode, amenities: items }], kind).map(({ key, at }) => [key, at]));
  const thing = (key: SupplyKey, name: string, at: ItemAt | undefined = main.get(key)): Thing[] => at ? [{ key, name, ...(at === "BRING" ? { own: true } : {}) }] : [];
  const listed = (key: ThingKey, name: string, match: RegExp): Thing[] => has(match) ? [{ key, name }] : [];
  const rooms: HomeRoom[] = [];
  const add = (room: RoomKind, name: string, things: Thing[], shared?: boolean) => rooms.push({ id: `${room}-${rooms.length}`, kind: room, name, things, ...(shared ? { shared } : {}) });

  const bedrooms = home.bedrooms?.length ? home.bedrooms : bedsOf(home.bedsSummary).length || home.bookingMode === "ROOM" ? [{ name: "Bedroom", bedsSummary: home.bedsSummary ?? "" }] : [];
  bedrooms.forEach((room, i) => {
    const beds = kind === "UNFURNISHED" ? [] : bedsOf(room.bedsSummary), saved = home.supply?.bedrooms?.[i];
    const wardrobe = kind !== "SEMI" || main.get("WARDROBE") === "STAYS" || !saved ? main.get("WARDROBE")
      : saved.wardrobe ? "STAYS" : saved.tenantBrings?.includes("WARDROBE") ? "BRING" : undefined;
    add("BED", room.name || `Bedroom ${i + 1}`, [
      ...(beds.length ? beds.map((size): Thing => ({ key: "BED", name: `${size} bed`, size })) : kind === "FURNISHED" ? [] : [{ key: "BED", name: "Bed", own: true } as Thing]),
      ...thing("WARDROBE", "Wardrobe", wardrobe === "PART" ? "STAYS" : wardrobe),
    ]);
  });

  const table = thing("TABLE", home.bookingMode === "ROOM" ? "Table or desk" : "Dining table"), seating = thing("SEATING", "Sofa or chairs"), tv = listed("TV", "TV", /\btv\b|television/i);
  const kitchen = items.find((item) => /^(private|shared) kitchen$|^kitchenette$/i.test(item)), dining = has(/^dining (area|room)$/i);
  const sitting = has(/^(sitting|living)( room| area)?$/i) || (home.bookingMode !== "ROOM" && seating.some(({ own }) => !own));
  const one = rooms.length === 1 && home.bookingMode === "ROOM" && !sitting ? rooms[0] : null;
  one?.things.push(...seating, ...table, ...tv);
  if (sitting) add("SITTING", "Sitting room", [...seating, ...(dining || kitchen ? [] : table), ...tv]);
  if (dining) add("DINING", "Dining area", table);
  const washer = listed("WASHER", "Washing machine", /^washing machine$/i), laundry = has(/^laundry area$/i);
  if (kitchen) add("KITCHEN", /^kitchenette$/i.test(kitchen) ? "Kitchenette" : /^shared/i.test(kitchen) ? "Shared kitchen" : "Kitchen", [
    ...listed("WORKTOP", "Sink and worktop", /worktop|kitchen (cupboard|cabinet)/i), ...thing("COOKING", "Stove or cooker"), ...thing("FRIDGE", "Fridge"),
    ...(dining || one ? [] : table), ...(laundry ? [] : washer),
  ], /^shared/i.test(kitchen));

  const bath = (key: ThingKey, name: string, match: RegExp): Thing[] => home.bathItems.some((item) => match.test(item.trim())) ? [{ key, name }] : [];
  const fixtures = [...bath("SHOWER", "Shower", /shower/i), ...bath("TUB", "Bathtub", /tub/i), ...bath("TOILET", "Toilet", /^toilet$/i), ...bath("SINK", "Sink", /^sink$/i), ...bath("MIRROR", "Mirror", /mirror/i)];
  const baths = bathrooms && bathrooms > 0 ? Math.min(6, bathrooms) : fixtures.length || home.bathPrivate === "yes" || home.bathPrivate === "no" ? 1 : 0;
  for (let i = 0; i < baths; i += 1) add("BATH", home.bathPrivate === "no" ? "Shared bathroom" : baths > 1 ? `Bathroom ${i + 1}` : "Bathroom", fixtures.map((item) => ({ ...item })), home.bathPrivate === "no");

  if (laundry) add("LAUNDRY", "Laundry area", washer);
  if (has(/^store ?room$/i)) add("STORE", "Store room", []);
  if (has(/servant quarter|\bdsq\b/i)) add("DSQ", "Servant quarter (DSQ)", []);
  if (has(/balcony|terrace|patio/i)) add("BALCONY", items.find((item) => /balcony|terrace|patio/i.test(item))!, []);
  return rooms;
}
