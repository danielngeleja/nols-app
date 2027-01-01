import { placeName } from "./placeWords";
import { cardSize, kindOfType, PROPERTY_TYPES } from "./stayFilters";
import type { PublicPropertyCard } from "./types";

type Place = Pick<PublicPropertyCard, "ward" | "district" | "city" | "regionName" | "location" | "country">;
const sameName = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");
const once = (names: string[]) => names.filter((name, i) => name && names.findIndex((other) => sameName(other, name)) === i);

/**
 * Where a place is on one line, ward first and each name once: "Sinza, Ubungo, Dar es Salaam".
 * A card cuts the end with dots, so what is nearest always shows. The street is on the place's own page.
 */
export function cardPlace(card: Place): string {
  const names = once([card.ward, card.district || card.city, card.regionName || card.city].map((part) => placeName(part ?? "")));
  return (names.length ? names : once((card.location || card.country || "").split(",").map(placeName))).join(", ");
}

/** The bedrooms a place lets, or what it is when nobody chooses by bedroom: "Hotel rooms". */
export function cardKind(card: Pick<PublicPropertyCard, "type" | "bedroomSizes" | "matchedBedrooms">): string {
  const size = cardSize(card);
  if (size) return size;
  const type = String(card.type ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  const row = PROPERTY_TYPES.find((one) => one.value === type);
  if (!row) return "Rooms";
  return kindOfType(type) === "HOTELS" ? `${row.label} rooms` : row.label;
}

export type StayNote = { words: string; free: boolean };

/** What the chosen dates mean for one place. Null when it could not be checked: never a guess. */
export function stayNote(left: number | null | undefined, total: number | null | undefined, nights: number): StayNote | null {
  if (left == null) return null;
  const stay = nights === 1 ? "1 night" : `${nights} nights`;
  if (left <= 0) return { words: "Full on your dates", free: false };
  if (total === 1) return { words: `Free for ${stay}`, free: true };
  return { words: left === 1 ? `Last one, ${stay}` : `${left} free, ${stay}`, free: true };
}
