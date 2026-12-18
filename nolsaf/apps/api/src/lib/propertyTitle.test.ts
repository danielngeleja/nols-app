import { describe, expect, it } from "vitest";
import { smartTitleCase } from "./propertyTitle.js";

describe("smartTitleCase", () => {
  it("title-cases names typed in capitals", () => {
    expect(smartTitleCase("MAJALIWA HOME")).toBe("Majaliwa Home");
    expect(smartTitleCase("ECOJOMA APARTMENTS")).toBe("Ecojoma Apartments");
    expect(smartTitleCase("JERUSALEM NEW HOTEL")).toBe("Jerusalem New Hotel");
  });

  it("title-cases names typed in lowercase", () => {
    expect(smartTitleCase("zion apartment")).toBe("Zion Apartment");
  });

  it("keeps a name that already mixes cases", () => {
    expect(smartTitleCase("Zion Apartment")).toBe("Zion Apartment");
    expect(smartTitleCase("NoLS Suites")).toBe("NoLS Suites");
    expect(smartTitleCase("McMillan Lodge")).toBe("McMillan Lodge");
  });

  it("keeps abbreviations, numbers and Roman numerals", () => {
    expect(smartTitleCase("NHC FLATS")).toBe("NHC Flats");
    expect(smartTitleCase("MAMA B&B")).toBe("Mama B&B");
    expect(smartTitleCase("VIP LODGE II")).toBe("VIP Lodge II");
    expect(smartTitleCase("4X4 CAMP")).toBe("4X4 Camp");
  });

  it("keeps joining words lowercase inside a name", () => {
    expect(smartTitleCase("NYUMBA YA WAGENI")).toBe("Nyumba ya Wageni");
    expect(smartTitleCase("HOUSE OF PEACE AND JOY")).toBe("House of Peace and Joy");
    expect(smartTitleCase("THE PALMS")).toBe("The Palms");
  });

  it("handles hyphens, apostrophes and spacing", () => {
    expect(smartTitleCase("KILI-VIEW LODGE")).toBe("Kili-View Lodge");
    expect(smartTitleCase("MAMA'S PLACE")).toBe("Mama's Place");
    expect(smartTitleCase("O'BRIEN  HOUSE ")).toBe("O'Brien House");
  });
});
