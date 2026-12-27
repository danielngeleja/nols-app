import { describe, expect, it } from "vitest";

import { bedList, bedWords, planRows, sleepWords } from "./sleeping";

describe("where people sleep", () => {
  it("reads beds from their summary", () => {
    expect(bedList("1 Twin, 2 King")).toEqual([{ bed: "Twin", count: 1 }, { bed: "King", count: 2 }]);
    expect(bedList("")).toEqual([]);
    expect([bedWords("1 Twin, 1 King"), bedWords("2 Twin"), bedWords("")]).toEqual(["Twin, King", "2 Twin", "Beds not listed"]);
  });
  it("puts rooms side by side and loses none", () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => planRows(Array.from({ length: n }, (_, i) => i)).map((row) => row.length))).toEqual([[1], [2], [3], [2, 2], [3, 2], [3, 3]]);
  });
  it("says who fits", () => {
    expect(sleepWords(6, 3, true)).toBe("Sleeps 6, all 3 bedrooms are yours");
    expect(sleepWords(null, 2, true)).toBe("Both bedrooms are yours");
    expect(sleepWords(2, 0, false)).toBe("Sleeps 2");
    expect(sleepWords(null, 0, false)).toBe("");
  });
});
