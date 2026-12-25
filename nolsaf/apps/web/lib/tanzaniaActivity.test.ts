import { describe, expect, it } from "vitest";
import { flowBands, matchRegion, placeActivity } from "./tanzaniaActivity";

describe("tanzania activity", () => {
  it("matches loose region names", () => {
    expect(matchRegion("DAR-ES-SALAAM")?.key).toBe("dar");
    expect(matchRegion("ARUSHA CBD")?.key).toBe("arusha");
    expect(matchRegion("Unknown")).toBeNull();
  });
  it("folds names of one region together and counts what it cannot place", () => {
    const result = placeActivity(
      [{ regionName: "Unguja", bookings: 2 }, { regionName: "Zanzibar", bookings: 5 }, { regionName: "Nowhere", bookings: 1 }, { regionName: "Mwanza", bookings: 0 }],
      [{ title: "A", regionName: "Arusha", days: 1 }, { title: "B", regionName: null, days: 0 }],
    );
    expect(result.ranked.map((row) => [row.region.key, row.bookings, row.rawName])).toEqual([["zanzibar", 7, "Zanzibar"]]);
    expect(result).toMatchObject({ elsewhere: 1, total: 8 });
    expect(result.waitingAt.map((region) => region.key)).toEqual(["arusha"]);
  });
  it("stacks streams without gaps, and survives nothing earned or a refund", () => {
    const bands = flowBands([60, 40, 0], 30, 50);
    expect(bands[0].to + bands[0].width / 2).toBeCloseTo(bands[1].to - bands[1].width / 2);
    expect(bands.map((band) => band.share)).toEqual([60, 40, 0]);
    expect(flowBands([0, -5], 30, 50).every((band) => band.width === 0 && band.share === 0)).toBe(true);
  });
});
