import { describe, expect, it } from "vitest";
import { stayServices, textBlocks } from "./stayOffer";

const told = (included: string[], available: string[]) => stayServices({ included, available }).map((group) => `${group.title}: ${group.items.map((x) => [x.label, x.note].filter(Boolean).join(" ")).join(", ")}`);

describe("what the place offers", () => {
  it("groups the place's own services by kind", () => {
    expect(told(["Free parking", "Breakfast included"], ["Breakfast available", "Restaurant", "Bar", "Pool", "Sauna", "Laundry", "24h security", "First aid"])).toEqual([
      "Food and drink: Breakfast included, Restaurant, Bar", "Leisure: Pool, Sauna", "Practical: Parking free, Laundry", "Safety: 24h security, First aid",
    ]);
  });
  it("leaves out a kind with nothing to offer", () => {
    expect(told([], ["Gym"])).toEqual(["Leisure: Gym"]);
    expect(told([], ["No parking"])).toEqual([]);
    expect(told([], [])).toEqual([]);
  });
  it("is plain about what parking costs", () => {
    expect(told([], ["Paid parking (3000 TZS)"])).toEqual(["Practical: Parking TSh 3,000"]);
    expect(told([], ["Covered parking for 2 cars, TZS 50,000 a month"])).toEqual(["Practical: Parking TSh 50,000 a month"]);
    expect(told(["Open parking for 2 cars"], [])).toEqual(["Practical: Parking free"]);
    expect(told([], ["Paid parking"])).toEqual(["Practical: Parking costs extra"]);
  });
  it("shows every service, even ones it has no words for", () => {
    expect(told([], ["Bicycle hire", "Smoke alarm"])).toEqual(["Practical: Bicycle hire", "Safety: Smoke alarm"]);
  });
});

describe("textBlocks", () => {
  it("parts a long run of text between sentences and loses nothing", () => {
    const text = "This room is nice and close to the lake. ".repeat(8).trim();
    const blocks = textBlocks(text);
    expect(blocks.length).toBeGreaterThan(1);
    expect(blocks.every((block) => block.length <= 180 && block.endsWith("."))).toBe(true);
    expect(blocks.join(" ")).toBe(text);
  });
  it("keeps the owner's lines and short text as they are", () => {
    expect(textBlocks("Quiet room.\r\n\r\nSea view. Breakfast at 7.30 a.m. daily.")).toEqual(["Quiet room.", "Sea view. Breakfast at 7.30 a.m. daily."]);
    expect(textBlocks(null)).toEqual([]);
  });
});
