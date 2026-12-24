import { describe, expect, it } from "vitest";
import { NO_MONEY } from "./reportMoney";
import { incomeNote, incomePoints, incomeStarts, shortMoney } from "./incomeLine";

const NOW = new Date("2026-12-24T18:20:00Z");
const months = (values: number[]) => incomePoints("months", incomeStarts("months", values.length, NOW), incomeStarts("months", values.length, NOW).map((start, i) => ({ label: new Date(start.getTime() + 10_800_000).toISOString().slice(0, 7), income: { ...NO_MONEY.income, stays: values[i] } })));

describe("income line", () => {
  it("keeps the quiet months of a window with one paid month", () => {
    const points = incomePoints("months", incomeStarts("months", 6, NOW), [{ label: "2026-12", income: { ...NO_MONEY.income, stays: 700_000, eventHire: 10_000 } }]);
    expect(points.map((p) => p.label)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(points.map((p) => p.total)).toEqual([0, 0, 0, 0, 0, 710_000]);
  });
  it("starts months and hours in EAT, across a year and a day", () => {
    // 22:30 UTC on 31 December is already 01:30 on 1 January in EAT.
    const late = new Date("2026-12-31T22:30:00Z");
    expect(incomePoints("months", incomeStarts("months", 2, late), []).map((p) => p.label)).toEqual(["2026-12", "2027-01"]);
    expect(incomeStarts("months", 1, late)[0].toISOString()).toBe("2026-12-31T21:00:00.000Z");
    expect(incomePoints("hours", incomeStarts("hours", 3, late), []).map((p) => p.label)).toEqual(["2026-12-31 23:00", "2027-01-01 00:00", "2027-01-01 01:00"]);
  });
  it("says how a month stands, and never calls a running month a fall", () => {
    expect(incomeNote("months", months([0, 0, 710]), 2)).toBe("First income in this view");
    expect(incomeNote("months", months([100, 200, 50]), 1)).toBe("Best month, up 100% from Oct");
    expect(incomeNote("months", months([100, 200, 50]), 2)).toBe("25% of Nov so far");
    expect(incomeNote("months", months([400, 200, 50]), 1)).toBe("Down 50% from Oct");
    expect(incomeNote("months", months([400, 0, 0]), 2)).toBe("Nothing yet this month");
  });
  it("shortens money", () => { expect([950, 710_000, 999_900, 1_220_000].map(shortMoney)).toEqual(["950", "710k", "1.0M", "1.2M"]); });
});
