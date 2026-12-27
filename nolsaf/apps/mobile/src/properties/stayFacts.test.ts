import { describe, expect, it } from "vitest";

import { stayFacts } from "./stayFacts";

const base = { bedrooms: [] as number[], bathrooms: 0, guests: 0, total: 0, roomTypes: 1, check: "checked" as const };

describe("the first line of a stay", () => {
  it("speaks for units, a whole place and a hotel", () => {
    expect(stayFacts({ ...base, type: "APARTMENT", style: "UNITS", bedrooms: [3, 2], total: 6 })).toEqual([
      { title: "Apartment", detail: "2 and 3 bedrooms" }, { title: "Whole unit", detail: "6 units" }, { title: "Checked", detail: "by NoLSAF" }]);
    expect(stayFacts({ ...base, type: "BUNGALOW", style: "ENTIRE", bedrooms: [6], bathrooms: 1, guests: 9 }).slice(0, 2)).toEqual([
      { title: "Bungalow", detail: "6 bedrooms, 1 bathroom" }, { title: "Whole place", detail: "up to 9 guests" }]);
    expect(stayFacts({ ...base, type: "guest-house", style: "ROOM", total: 21, roomTypes: 3 }).slice(0, 2)).toEqual([
      { title: "Guest house", detail: "21 rooms" }, { title: "One room", detail: "3 kinds to pick" }]);
  });
  it("shows no zero and claims no check that is not there", () => {
    const [what, , trust] = stayFacts({ ...base, type: "TENTED_CAMP", style: "ROOM", check: "none" });
    expect(what).toEqual({ title: "Tented camp", detail: "" });
    expect(trust.title).toBe("Approved");
    expect(stayFacts({ ...base, type: null, style: "ROOM", check: "pending" }).map((fact) => fact.title)).toEqual(["Stay", "One room", "Being checked"]);
  });
});
