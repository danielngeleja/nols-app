import { describe, expect, it } from "vitest";

import { applyStayWords, cardSize, countAdvancedFilters, DEFAULT_PROPERTY_FILTERS as none, filterSentence, readStayWords, stayQuery, withKind } from "./stayFilters";

const regions = ["Dar es Salaam", "Arusha", "Zanzibar"];

describe("reading a typed search", () => {
  it.each([
    ["3-bedroom in dar es salaam", "3", [], "Dar es Salaam", ""],
    ["i want a 3 bedroom apartment in Dar-es-Salaam", "3", ["APARTMENT"], "Dar es Salaam", ""],
    ["3 bedro", "3", [], "", ""],
    ["3 bedroom in dar es sal", "3", [], "Dar es Salaam", ""],
    ["two bedrooms masaki", "2", [], "", "masaki"],
    ["6 bed villa arusha", "4", ["VILLA"], "Arusha", ""],
    ["natafuta apartment ya vyumba viwili zanzibar", "2", ["APARTMENT"], "Zanzibar", ""]
  ])("%s", (text, bedrooms, types, region, rest) => {
    expect(readStayWords(text, regions)).toEqual({ bedrooms, types, region, rest });
  });
  it.each(["White Villa", "Arusha", "hotel 3", "", "0 bedroom"])("leaves %j as an ordinary search", (text) => {
    expect(readStayWords(text, regions)).toBeNull();
  });
  it("turns the words into choices and keeps the region already chosen", () => {
    const next = applyStayWords(readStayWords("2 bedroom masaki", regions)!, { ...none, kind: "HOTELS", types: ["HOTEL"] }, "Dar es Salaam");
    expect(next).toEqual({ filters: { ...none, kind: "HOMES", bedrooms: "2" }, region: "Dar es Salaam", query: "masaki" });
  });
});

describe("what the API is asked", () => {
  it("asks for the size only among homes", () => {
    const asked = stayQuery({ ...none, kind: "HOMES", bedrooms: "3", extras: ["Pool"] }, "Dar es Salaam", " ");
    expect(asked).toMatchObject({ bedrooms: "3", region: "Dar es Salaam", services: "Pool", q: undefined });
    expect(asked.types).toContain("APARTMENT");
    expect(asked.types).not.toContain("HOTEL");
    expect(stayQuery({ ...none, bedrooms: "3" }, "").bedrooms).toBeUndefined();
    expect(stayQuery(none, "").types).toBeUndefined();
  });
  it("drops the size and the home types when hotels are chosen", () => {
    expect(withKind({ ...none, kind: "HOMES", types: ["VILLA"], bedrooms: "2" }, "HOTELS")).toEqual({ ...none, kind: "HOTELS" });
  });
  it("counts choices, never the sort", () => {
    expect(countAdvancedFilters({ ...none, sort: "price_asc" })).toBe(0);
    expect(countAdvancedFilters({ ...none, kind: "HOMES", bedrooms: "3", extras: ["Pool"] })).toBe(2);
  });
});

describe("saying it back", () => {
  it.each([
    [none, "", "Any stay"],
    [{ ...none, kind: "HOMES", bedrooms: "3" }, "Dar es Salaam", "3-bedroom homes in Dar es Salaam"],
    [{ ...none, kind: "HOMES", types: ["APARTMENT"], bedrooms: "4", extras: ["Free parking", "Pool"] }, "Arusha", "4+ bedroom apartments in Arusha with parking and pool"],
    [{ ...none, kind: "HOMES", types: ["APARTMENT"], bedrooms: "0" }, "Arusha", "Private rooms in apartments, Arusha"],
    [{ ...none, kind: "HOTELS" }, "Arusha", "Hotels and lodges in Arusha"]
  ] as const)("%#", (filters, region, text) => {
    expect(filterSentence(filters as unknown as typeof none, region)).toBe(text);
  });
  it("names a card's size only for homes", () => {
    expect(cardSize({ type: "HOTEL", bedroomSizes: [0] })).toBe("");
    expect(cardSize({ type: "APARTMENT", bedroomSizes: [0, 2, 3] })).toBe("2 and 3 bedrooms");
    expect(cardSize({ type: "APARTMENT", bedroomSizes: [2, 3], matchedBedrooms: 3 })).toBe("3 bedrooms");
    expect(cardSize({ type: "Apartment", bedroomSizes: [0] })).toBe("Private rooms");
  });
});
