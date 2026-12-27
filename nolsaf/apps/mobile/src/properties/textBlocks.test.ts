import { describe, expect, it } from "vitest";

import { sameText, textBlocks } from "./textBlocks";

const lodge = "New Dalig Executive Lodge is a welcoming accommodation property located in Mlimwa C, Dodoma, offering comfortable rooms and family apartment accommodation for different guest needs. The property provides a relaxing environment with air-conditioned rooms, private bathrooms, garden views, complimentary Wi-Fi, and private parking. Guests can also enjoy on-site dining, a bar, room service, and a 24-hour front desk. Whether travelling for business, leisure, or with family, the lodge offers a convenient and comfortable place to stay in Dodoma.";

describe("a description in blocks", () => {
  it("parts one long paragraph between sentences and loses nothing", () => {
    const blocks = textBlocks(lodge);
    expect(blocks).toHaveLength(4);
    expect(blocks.join(" ")).toBe(lodge);
    expect(blocks[2]).toBe("Guests can also enjoy on-site dining, a bar, room service, and a 24-hour front desk.");
  });
  it("keeps the owner's own lines and short sentences together", () => {
    expect(textBlocks("Quiet room.\r\n\r\nSea view. Breakfast at 7.30 a.m. daily.")).toEqual(["Quiet room.", "Sea view. Breakfast at 7.30 a.m. daily."]);
    expect(textBlocks(null)).toEqual([]);
  });
  it("knows a room that copies its place", () => {
    expect(sameText(lodge, `  ${lodge.toUpperCase().replace(". ", ".\n\n")}`)).toBe(true);
    expect(sameText(lodge, "A bright apartment.")).toBe(false);
  });
  it("reads coded letters", () => expect(textBlocks("The supplier&amp;amp;amp;amp;#x27;s site")).toEqual(["The supplier's site"]));
});
