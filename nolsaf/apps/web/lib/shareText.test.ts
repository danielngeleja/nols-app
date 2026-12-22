import { describe, expect, it } from "vitest";
import { shareText, stayTitle } from "./shareText";

describe("what a shared link says", () => {
  it("names the place once, as people write it", () => {
    expect(stayTitle("Niwa Apartments", "APARTMENT", "DAR-ES-SALAAM")).toBe("Niwa Apartments, Dar es Salaam");
    expect(stayTitle("Belladona Homes", "HOMESTAY", "KILIMANJARO")).toBe("Belladona Homes: Homestay in Kilimanjaro");
    expect(stayTitle("Arusha Garden Lodge", "LODGE", "ARUSHA")).toBe("Arusha Garden Lodge");
    expect(stayTitle("Palm View", "OTHER", null)).toBe("Palm View");
  });

  it("never cuts a word in half", () => {
    const long = shareText("A furnished apartment with a balcony, ".repeat(10));
    expect(long.length).toBeLessThanOrEqual(155);
    expect(long).toMatch(/(furnished|apartment|with|a|balcony|A)\.\.\.$/);
    expect(shareText("  Short\n text ")).toBe("Short text");
  });
});
