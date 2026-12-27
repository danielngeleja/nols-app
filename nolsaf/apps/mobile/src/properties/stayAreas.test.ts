import { describe, expect, it } from "vitest";

import { placeLines } from "./placeWords";
import { rentWords } from "./rentRange";
import { freeWords, stripDays, touchDay } from "./stayDays";

describe("rent in words", () => {
  it("says every kind of range", () => {
    expect(rentWords(undefined, undefined)).toBe("Any rent");
    expect(rentWords(undefined, undefined, "USD")).toBe("Any rent in USD");
    expect(rentWords(400_000, 1_200_000, "TZS")).toBe("TZS 400k to 1.2M");
    expect(rentWords(undefined, 1_250_000, "TZS")).toBe("Up to TZS 1.25M");
    expect(rentWords(500, undefined, "USD")).toBe("$500 and up");
  });
});

describe("places in words", () => {
  it("reads capital letters as names", () => {
    expect(placeLines("UPANGA MAGHARIBI, ILALA CBD, DAR-ES-SALAAM, Tanzania")).toEqual({ near: "Upanga Magharibi, Ilala CBD", rest: "Dar es Salaam" });
    expect(placeLines("Nungwi, Kaskazini A, Zanzibar, Tanzania")).toEqual({ near: "Nungwi, Kaskazini A", rest: "Zanzibar" });
    expect(placeLines("")).toEqual({ near: "", rest: "" });
  });
});

describe("touching days", () => {
  it("runs from today, across the year end", () => {
    const days = stripDays("2026-12-26", "", "");
    expect([days[0], days[6], days.length]).toEqual(["2026-12-26", "2027-01-01", 21]);
  });
  it("moves to dates further away, never before today", () => {
    expect(stripDays("2026-12-26", "2027-03-01", "2027-03-04")[0]).toBe("2027-02-27");
    expect(stripDays("2026-12-26", "2026-12-27", "2027-02-20")[0]).toBe("2026-12-26");
  });
  it("takes arrival, then leaving, then starts again", () => {
    expect(touchDay("", "2027-01-02")).toEqual({ from: "2027-01-02", to: "" });
    expect(touchDay("2027-01-02", "2027-01-05")).toEqual({ from: "2027-01-02", to: "2027-01-05" });
    expect(touchDay("2027-01-02", "2027-01-02").to).toBe("");
    expect(touchDay("2027-01-02", "2027-01-01")).toEqual({ from: "2027-01-01", to: "" });
  });
  it("counts rooms, and only says free when it is", () => {
    expect(freeWords("free", 4, "unit", "2027-01-02", "2027-01-05")).toBe("4 units free on these nights");
    expect(freeWords("free", 1, "place", "2027-01-02", "2027-01-03")).toBe("Free on that night");
    expect(freeWords("taken", 0, "room", "2027-01-02", "2027-01-05")).toBe("No rooms free on these nights");
    expect(freeWords("unknown", null, "room", "2027-01-02", "2027-01-05")).toMatch(/could not check/);
  });
});
