/** Furniture of a home let by the month. The rule itself is in apps/api/src/lib/longStay/furnishing.ts. */
import { SUPPLY_ITEMS } from "./listingInventory";

export type FurnitureKey = "BED" | keyof typeof SUPPLY_ITEMS;
/** What the listing already has in this home (GET /api/owner/long-stay/addon/:key). */
export type FurnitureFacts = { whole: boolean; kitchen: boolean; beds: "ALL" | "SOME" | "NONE"; has: string[] };

/** What the owner can add here for monthly tenants. Beds belong to the listing's own rooms. */
export const FURNITURE: Array<{ key: Exclude<FurnitureKey, "BED">; items: string[] }> = [
  { key: "SEATING", items: ["Sofa set", "Chairs"] },
  { key: "COOKING", items: ["Stove", "Oven"] },
  { key: "TABLE", items: ["Dining table"] },
  { key: "FRIDGE", items: ["Refrigerator"] },
  { key: "WARDROBE", items: ["Wardrobes"] },
];
/** Shown with the furniture, so the extras do not list them again. */
export const FURNITURE_ITEMS = new Set([...FURNITURE.flatMap(({ items }) => items), "Beds and mattresses"]);

export const staysIn = (key: Exclude<FurnitureKey, "BED">, facts: FurnitureFacts, added: string[]) => facts.has.includes(key) || added.some((item) => SUPPLY_ITEMS[key].test(item));

/** What a furnished home still needs before it can go to NoLSAF. Semi-furnished needs one main item that stays. */
export function furnitureNeeds(furnishing: string | null | undefined, facts: FurnitureFacts | undefined, added: string[]): FurnitureKey[] {
  if (!facts) return [];
  if (furnishing === "SEMI") return facts.beds === "NONE" && !FURNITURE.some(({ key }) => staysIn(key, facts, added)) ? ["SEATING"] : [];
  if (furnishing !== "FURNISHED") return [];
  const kitchen = facts.kitchen || added.some((item) => item === "Private kitchen" || item === "Kitchenette");
  return [
    ...(facts.beds === "ALL" ? [] : ["BED" as const]),
    ...(facts.whole && !staysIn("SEATING", facts, added) ? ["SEATING" as const] : []),
    ...(facts.whole && kitchen && !staysIn("COOKING", facts, added) ? ["COOKING" as const] : []),
  ];
}
