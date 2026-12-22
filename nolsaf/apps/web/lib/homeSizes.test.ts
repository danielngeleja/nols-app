import { describe, expect, it } from "vitest";
import { onlyHomes, sizeText } from "./homeSizes";

describe("home sizes", () => {
  it("asks for bedrooms only when every chosen type is a home", () => {
    expect([[], ["APARTMENT"], ["APARTMENT", "VILLA"], ["APARTMENT", "HOTEL"], ["Guest House"]].map(onlyHomes)).toEqual([false, true, true, false, false]);
  });
  it("says the size in plain words", () => {
    expect(sizeText("APARTMENT", [1])).toBe("1 bedroom");
    expect(sizeText("Apartment", [2, 3])).toBe("2 and 3 bedrooms");
    expect(sizeText("VILLA", [0, 1, 2, 4])).toBe("1 to 4 bedrooms");
    expect(sizeText("APARTMENT", [0])).toBe("Private rooms");
    expect(sizeText("HOTEL", [0])).toBe("");
    expect(sizeText("APARTMENT", [2, 3], 3)).toBe("3 bedrooms");
    expect(sizeText("APARTMENT", undefined)).toBe("");
  });
});
