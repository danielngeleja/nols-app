import { describe, expect, it } from "vitest";
import { MAX_RECONSTRUCTED_MONTHS, asReconstructed, backtest, historyWith, monthsToBuild, reconstructionWindow } from "./companyReconstruction.js";

const v = (revenue: number) => ({ revenue: { value: revenue, basis: "RECORDED" as const } });

describe("reconstruction window", () => {
  it("ends the month before the first real seal", () => {
    expect(reconstructionWindow(new Date("2026-12-18T09:00:00Z"), ["2026-11", "2026-12"]).latest).toBe("2026-10");
  });
  it("with no seal, leaves last month for the first real seal", () => {
    const w = reconstructionWindow(new Date("2026-12-18T09:00:00Z"), []);
    expect(w.latest).toBe("2026-10");
    expect(w.earliest).toBe("2024-11");
    expect(MAX_RECONSTRUCTED_MONTHS).toBe(24);
  });
});

describe("months to build", () => {
  const w = { latest: "2026-04", earliest: "2024-05" };
  it("lists the range oldest first and skips built months", () => {
    expect(monthsToBuild("2026-01", w, ["2026-02"])).toEqual(["2026-01", "2026-03", "2026-04"]);
  });
  it("refuses months outside the window", () => {
    expect(() => monthsToBuild("2026-05", w, [])).toThrow(/sealed for real/);
    expect(() => monthsToBuild("2024-04", w, [])).toThrow(/reaches back/);
  });
});

describe("as reconstructed", () => {
  it("blanks today-only counts and says it was rebuilt", () => {
    const out = asReconstructed({ month: "2026-01", live: true, values: { ...v(10), liveSupply: { value: 99, basis: "RECORDED" } }, quality: [] }, new Date("2026-12-18T00:00:00Z"));
    expect(out.live).toBe(false);
    expect(out.values.liveSupply).toMatchObject({ value: null, basis: "MISSING" });
    expect(out.values.revenue.value).toBe(10);
    expect(out.quality[0].detail).toContain("2026-12-18");
  });
});

describe("history with reconstruction", () => {
  it("puts rebuilt months before the seals and drops any at or after the first seal", () => {
    const h = historyWith([{ month: "2026-01", values: v(1) }, { month: "2026-03", values: v(3) }], [{ month: "2026-02", values: v(2) }]);
    expect(h.map((x) => [x.month, x.reconstructed])).toEqual([["2026-01", true], ["2026-02", false]]);
  });
});

describe("backtest", () => {
  it("scores forecasts made at past months against what followed", () => {
    const history = Array.from({ length: 8 }, (_, i) => ({ month: `2026-0${i + 1}`, values: v(1000 * 1.1 ** i) }));
    const out = backtest(history, ["revenue"]);
    const revenue = out.metrics.find((m) => m.metricKey === "revenue")!;
    // Forecasts start at the 4th month; each looks up to 3 months ahead within the history.
    expect(revenue.checked).toBe(3 + 3 + 2 + 1);
    expect(revenue.meanAbsErrorPercent).toBeLessThan(1);
  });
  it("has nothing to score below four months", () => {
    expect(backtest([{ month: "2026-01", values: v(1) }, { month: "2026-02", values: v(2) }], ["revenue"]).points).toBe(0);
  });
});
