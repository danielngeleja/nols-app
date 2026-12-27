import { placeName } from "./placeWords";
import { cardSize, kindOfType, PROPERTY_TYPES } from "./stayFilters";
import type { PublicPropertyCard } from "./types";

/** Region first, then the district: "Dar es Salaam, Kinondoni". */
export function cardPlace(card: Pick<PublicPropertyCard, "regionName" | "district" | "location" | "country">): string {
  const parts = [card.regionName, card.district].map((part) => placeName(part ?? "")).filter(Boolean);
  const names = parts.length ? parts : (card.location || card.country || "").split(",").map(placeName).filter(Boolean);
  return names.filter((name, i) => names.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === i).join(", ");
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
