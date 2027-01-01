import { describe, expect, it } from "vitest";
import { furnitureNeeds } from "./monthlyFurniture";

describe("what a monthly home still needs", () => {
  const facts = { whole: true, kitchen: true, beds: "ALL" as const, has: ["TABLE"] };
  it("asks a furnished home for a seat, and a stove when it has a kitchen", () => {
    expect(furnitureNeeds("FURNISHED", facts, [])).toEqual(["SEATING", "COOKING"]);
    expect(furnitureNeeds("FURNISHED", facts, ["Chairs", "Stove"])).toEqual([]);
    expect(furnitureNeeds("FURNISHED", { ...facts, kitchen: false, beds: "SOME" }, ["Sofa set"])).toEqual(["BED"]);
    expect(furnitureNeeds("FURNISHED", { ...facts, kitchen: false }, ["Sofa set", "Kitchenette"])).toEqual(["COOKING"]);
  });
  it("asks a single room only for its bed, and a semi-furnished home for one thing that stays", () => {
    expect(furnitureNeeds("FURNISHED", { ...facts, whole: false }, [])).toEqual([]);
    expect(furnitureNeeds("SEMI", facts, [])).toEqual([]);
    expect(furnitureNeeds("SEMI", { ...facts, beds: "NONE", has: [] }, [])).toEqual(["SEATING"]);
  });
});
