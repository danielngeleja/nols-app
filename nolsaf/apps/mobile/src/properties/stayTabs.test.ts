import { describe, expect, it } from "vitest";

import { DEFAULT_PROPERTY_FILTERS as NONE, filterSentence, STAY_TABS, stayQuery, tabOf, withTab } from "./stayFilters";

describe("the row of kinds and sizes", () => {
  it("shows each choice as chosen after it is touched", () => {
    for (const { value } of STAY_TABS) expect(tabOf(withTab(NONE, value))).toBe(value);
  });
  it("keeps apartments when a size is touched, and price always", () => {
    const flats = { ...NONE, kind: "HOMES" as const, types: ["APARTMENT"], bedrooms: "3", minPrice: "50000" };
    expect(withTab(flats, "2")).toMatchObject({ types: ["APARTMENT"], bedrooms: "2", minPrice: "50000" });
    expect(withTab(flats, "HOTELS")).toMatchObject({ types: [], bedrooms: "", minPrice: "50000" });
    expect(withTab({ ...NONE, kind: "HOTELS", types: ["LODGE"] }, "3")).toMatchObject({ kind: "HOMES", types: [], bedrooms: "3" });
  });
  it("asks for that size and says it", () => {
    const three = withTab(NONE, "3");
    expect(stayQuery(three, "").bedrooms).toBe("3");
    expect(filterSentence(three, "")).toBe("3-bedroom homes");
    expect(stayQuery(withTab(three, "ALL"), "").types).toBeUndefined();
  });
});
