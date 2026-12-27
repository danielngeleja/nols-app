import { describe, expect, it } from "vitest";

import { barWords, topRegions } from "./longStayBar";

describe("long stay bar", () => {
  it("shows its names until something is chosen", () => {
    expect(Object.values(barWords({})).map((part) => [part.words, part.set])).toEqual([["Area", false], ["Beds", false], ["Months", false], ["Rent", false]]);
  });
  it("says each choice shortly", () => {
    const words = barWords({ region: "Dar es Salaam", beds: 2, months: 6, high: 1_000_000, currency: "TZS" });
    expect(Object.values(words).map((part) => part.words)).toEqual(["Dar", "2+ beds", "6 mo", "to 1M"]);
    expect(barWords({ low: 300, high: 900, currency: "USD" }).rent.words).toBe("$300 to 900");
    expect(barWords({ text: "Mbezi", region: "Arusha" }).area.words).toBe("Mbezi");
    expect(barWords({ currency: "USD" }).rent.words).toBe("USD");
  });
  it("offers only regions that have homes, the fullest first", () => {
    expect(topRegions([{ regionName: "Arusha" }, { regionName: "Dodoma" }, { regionName: "Dodoma" }, { regionName: null }])).toEqual(["Dodoma", "Arusha"]);
  });
});
