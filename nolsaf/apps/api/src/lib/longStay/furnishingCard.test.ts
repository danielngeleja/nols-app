import { describe, expect, it } from "vitest";
import { furnishingCard } from "./furnishing.js";

const bed = { beds: { queen: 1 } }, bare = { beds: {} };
const home = (more: any = {}) => ({ code: "A", roomType: "Apartment", bookingMode: "ENTIRE_UNIT", bedrooms: [bed, bed], otherAmenities: ["Private kitchen", "Sofa set", "Stove"], ...more });
const said = (...args: Parameters<typeof furnishingCard>) => Object.fromEntries(furnishingCard(...args).items.map(({ key, at }) => [key, at]));

describe("furnishingCard", () => {
  it("shows only what a furnished home lists", () => {
    expect(said([home()], "FURNISHED")).toEqual({ BED: "STAYS", SEATING: "STAYS", COOKING: "STAYS" });
  });
  it("splits a semi-furnished home, and says when only some bedrooms keep the bed", () => {
    const semi = home({ bedrooms: [{ ...bed, wardrobe: true }, { ...bare, wardrobe: true, tenantBrings: ["BED"] }], tenantBrings: ["TABLE", "FRIDGE"] });
    expect(said([semi], "SEMI")).toEqual({ BED: "PART", WARDROBE: "STAYS", SEATING: "STAYS", TABLE: "BRING", COOKING: "STAYS", FRIDGE: "BRING" });
  });
  it("does not guess for a semi-furnished home that was never asked", () => {
    expect(said([home({ bedrooms: [bare], otherAmenities: ["Private kitchen", "Stove"] })], "SEMI")).toEqual({ COOKING: "STAYS" });
  });
  it("asks everything of an unfurnished tenant except a built-in wardrobe", () => {
    expect(said([home({ bedrooms: [bare], otherAmenities: ["Private kitchen", "Built-in wardrobes"] })], "UNFURNISHED"))
      .toEqual({ BED: "BRING", WARDROBE: "STAYS", SEATING: "BRING", TABLE: "BRING", COOKING: "BRING", FRIDGE: "BRING" });
  });
  it("looks only at the rooms let by the month, with what is added for monthly tenants", () => {
    const rooms = [home(), { code: "R", roomType: "Single", bookingMode: "ROOM", ...bed, otherAmenities: [] }];
    expect(said(rooms, "FURNISHED", ["R"], [{ roomCode: "R", items: ["Refrigerator"] }])).toEqual({ BED: "STAYS", FRIDGE: "STAYS" });
    expect(said(rooms, "FURNISHED")).toEqual({ BED: "STAYS", SEATING: "PART", COOKING: "PART" });
    expect(said(JSON.stringify(rooms), "FURNISHED", ["R"])).toEqual({ BED: "STAYS" });
    expect(furnishingCard("not json", "SEMI")).toEqual({ kind: "SEMI", items: [] });
  });
});
