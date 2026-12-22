import { describe, expect, it } from "vitest";
import { tourLength, tourLengthText, tourName, tourStops } from "./tourCardText";

describe("tour card text", () => {
  it("tidies names without rewriting them", () => {
    expect(tourName("4-DAY TANZANIA CLASSIC SAFARI TO TARANGIRE, SERENGETI & NGORONGORO  ")).toBe("Tanzania Classic Safari to Tarangire, Serengeti & Ngorongoro");
    expect(tourName("5DAYS_Tarangire, Serengeti, Ngorongoro & Manyara Tour_Safari")).toBe("Tarangire, Serengeti, Ngorongoro & Manyara Tour Safari");
    expect(tourName("Day trip to Chumbe")).toBe("Day trip to Chumbe");
    expect(tourName("3 Days")).toBe("3 Days");
  });
  it("lists places in order", () => {
    expect(tourStops("TARANGIRE, SERENGETI, NGORONGORO")).toEqual(["Tarangire", "Serengeti", "Ngorongoro"]);
    expect(tourStops("Tarangire, Serengeti, Ngorongoro & Manyara")).toEqual(["Tarangire", "Serengeti", "Ngorongoro", "Manyara"]);
    expect(tourStops(null)).toEqual([]);
  });
  it("reads the length however it was typed", () => {
    expect(tourLength("4 Days/3 night")).toEqual({ days: 4, nights: 3 });
    expect(tourLength("5 Days/ 4 Night")).toEqual({ days: 5, nights: 4 });
    expect(tourLength("1 day")).toEqual({ days: 1, nights: null });
    expect(tourLength("Half a day")).toBeNull();
    expect(tourLengthText("5 Days/ 4 Night")).toBe("5 days, 4 nights");
    expect(tourLengthText("Half a day")).toBeNull();
  });
});
