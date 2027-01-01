import { expect, test } from "vitest";
import { furnitureInWords, homeLists, mainItems } from "./furnishingView";

const bed = { beds: { queen: 1 } }, bare = { beds: {} };
const home = (more: any = {}): any => ({ bookingMode: "ENTIRE_UNIT", bedrooms: [bed, bed], amenities: ["Private kitchen", "Sofa set", "Stove"], ...more });
const said = (homes: any[], kind: "FURNISHED" | "SEMI" | "UNFURNISHED") => Object.fromEntries(mainItems(homes, kind).map(({ key, at }) => [key, at]));

test("a furnished home shows only what it lists", () => {
  expect(said([home()], "FURNISHED")).toEqual({ BED: "STAYS", SEATING: "STAYS", COOKING: "STAYS" });
  expect(homeLists(home(), "FURNISHED")).toEqual({ stays: ["Sofa set", "Stove"], brings: [] });
});
test("a semi-furnished home is split, and never guessed when its owner was not asked", () => {
  const semi = home({ bedrooms: [{ ...bed, wardrobe: true }, { ...bare, wardrobe: true, tenantBrings: ["BED"] }], tenantBrings: ["TABLE", "FRIDGE"] });
  expect(said([semi], "SEMI")).toEqual({ BED: "PART", WARDROBE: "STAYS", SEATING: "STAYS", TABLE: "BRING", COOKING: "STAYS", FRIDGE: "BRING" });
  expect(homeLists(home(), "SEMI").brings).toEqual(null);
});
test("an unfurnished home keeps its fittings and asks for the rest", () => {
  const empty = home({ bedrooms: [bare, bare], amenities: ["Private kitchen", "Built-in wardrobes", "Kitchen cupboards", "Balcony"] });
  expect(said([empty], "UNFURNISHED").WARDROBE).toEqual("STAYS");
  expect(homeLists(empty, "UNFURNISHED")).toEqual({ stays: ["Built-in wardrobes", "Kitchen cupboards"], brings: ["Beds for all bedrooms", "Sofa or chairs", "Dining table", "Stove or cooker", "Fridge"] });
});
test("the drawing can be read out", () => {
  expect(furnitureInWords([{ key: "BED", at: "STAYS" }, { key: "TABLE", at: "BRING" }])).toEqual("In the home: bed. You bring: table.");
});
