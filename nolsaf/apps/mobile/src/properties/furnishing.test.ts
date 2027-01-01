import { describe, expect, it } from "vitest";

import { furnitureInWords, furnitureLists, homeFurnishing, mainFurniture } from "./furnishing";
import type { FurnishingKind, RoomSpec } from "./types";

const home = (more: Partial<RoomSpec> = {}): RoomSpec => ({
  code: "A", bookingMode: "ENTIRE_UNIT", otherAmenities: ["Private kitchen", "Sofa set", "Stove"],
  bedrooms: [{ name: "Main", beds: { king: 1 }, tenantBrings: [] }, { name: "Kids", beds: {}, tenantBrings: ["BED", "WARDROBE"] }], ...more
});
const said = (homes: RoomSpec[], kind: FurnishingKind) => Object.fromEntries(mainFurniture(homes, kind).map(({ key, at }) => [key, at]));

describe("what a monthly home comes with", () => {
  it("says what stays, what is partly there and what the tenant brings", () => {
    const semi = home({ tenantBrings: ["TABLE", "FRIDGE"] });
    expect(said([semi], "SEMI")).toEqual({ BED: "PART", SEATING: "STAYS", TABLE: "BRING", COOKING: "STAYS", FRIDGE: "BRING" });
    expect(furnitureLists(semi, "SEMI")).toEqual({ stays: ["1 king bed", "Sofa set", "Stove"], brings: ["Bed for Kids", "Wardrobe for Kids", "Dining table", "Fridge"] });
  });
  it("never guesses when the owner was not asked", () => {
    expect(furnitureLists(home(), "SEMI").brings).toBeNull();
    expect(said([home()], "SEMI")).not.toHaveProperty("TABLE");
  });
  it("lists only fixed fittings in an empty home", () => {
    const empty = home({ otherAmenities: ["Kitchenette", "Built-in wardrobes", "Kitchen cupboards", "CCTV"], bedrooms: [{ name: "1", beds: {} }, { name: "2", beds: {} }] });
    expect(furnitureLists(empty, "UNFURNISHED")).toEqual({ stays: ["Built-in wardrobes", "Kitchen cupboards"], brings: ["Beds for all bedrooms", "Sofa or chairs", "Dining table", "Stove or cooker", "Fridge"] });
    expect(said([empty], "UNFURNISHED").WARDROBE).toBe("STAYS");
    expect(homeFurnishing([empty], "UNFURNISHED", null)?.ownBeds).toEqual([true, true]);
  });
  it("looks at the unit chosen, with what is added for monthly tenants", () => {
    const rooms = [home(), home({ code: "B", otherAmenities: [] })];
    expect(homeFurnishing(rooms, "FURNISHED", "B", [{ roomCode: "B", items: ["Dining table"] }, { roomCode: "A", items: ["TV"] }])?.lists?.stays).toEqual(["1 king bed", "Dining table"]);
    expect(homeFurnishing(rooms, "FURNISHED", null)?.lists).toBeNull();
    expect(homeFurnishing(rooms, null, null)).toBeNull();
  });
  it("puts the drawing in words", () => {
    expect(furnitureInWords([{ key: "BED", at: "BRING" }, { key: "FRIDGE", at: "STAYS" }])).toBe("In the home: fridge. You bring: bed.");
  });
});
