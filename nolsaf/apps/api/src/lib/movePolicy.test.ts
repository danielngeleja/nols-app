import { describe, expect, it } from "vitest";
import { alike, islandOf, moveMoney, stepsFrom } from "./movePolicy.js";

describe("the money when a guest is moved", () => {
  // The table Daniel agreed to: the guest paid 1,000,000 and commission is 10%.
  it.each([
    [800000, 200000, 727273, 72727],
    [900000, 100000, 818182, 81818],
    [1000000, 0, 909091, 90909],
    [1050000, 0, 931818, 68182],
    [1100000, 0, 954545, 45455],
    [1200000, 0, 1000000, 0],
  ])("a place listed at %i", (listed, refund, owner, keeps) => {
    const m = moveMoney(1000000, listed, 10)!;
    expect([m.refund, Math.round(m.ownerNet), Math.round(m.commission)]).toEqual([refund, owner, keeps]);
    expect(m.refund + m.ownerNet + m.commission).toBeCloseTo(1000000, 1);
    expect(Math.abs(m.gives - m.topUp)).toBeLessThanOrEqual(0.011);
  });
  it("refuses the place from the screenshot, and anything outside 80% to 120%", () => {
    expect(moveMoney(4400000, 880000, 10)).toBeNull();
    expect(moveMoney(4400000, 3519999, 10)).toBeNull();
    expect(moveMoney(4400000, 3520000, 10)).not.toBeNull();
    expect(moveMoney(4400000, 5280000, 10)).not.toBeNull();
    expect(moveMoney(4400000, 5280001, 10)).toBeNull();
  });
  it("refuses a place with no price", () => expect(moveMoney(1000000, 0, 10)).toBeNull());
  it("never covers more than NoLSAF's own commission", () => {
    expect(moveMoney(1000000, 1100000, 5)).not.toBeNull();
    expect(moveMoney(1000000, 1150000, 5)).toBeNull();
    expect(moveMoney(1000000, 1050000, 0)).toBeNull();
  });
  it("always shares out exactly what was paid", () => {
    for (let listed = 80000; listed <= 120000; listed += 137) for (const pct of [0, 5, 10, 12.5, 15]) {
      const m = moveMoney(100000, listed, pct);
      if (!m) continue;
      expect(m.refund + m.ownerNet + m.commission).toBeCloseTo(100000, 1);
      expect(Math.min(m.refund, m.ownerNet, m.commission, m.topUp, m.gives)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("where the guest may go", () => {
  const dar = { lat: -6.77, lon: 39.25 }, stoneTown = { lat: -6.16, lon: 39.19 }, serengeti = { lat: -2.33, lon: 34.83 }, nungwi = { lat: -5.73, lon: 39.3 };
  it("stops at 10 km in a town and at 25 km outside one", () => {
    expect(stepsFrom(dar)).toEqual([3, 5, 10]);
    expect(stepsFrom(stoneTown)).toEqual([3, 5, 10]);
    expect(stepsFrom(serengeti)).toEqual([3, 5, 10, 25]);
    expect(stepsFrom(nungwi)).toEqual([3, 5, 10, 25]);
  });
  it("knows the islands", () => {
    expect([dar, stoneTown, { lat: -5.25, lon: 39.77 }, { lat: -7.92, lon: 39.66 }, { lat: -5.07, lon: 39.1 }, { lat: -6.44, lon: 38.9 }].map(islandOf)).toEqual([null, "UNGUJA", "PEMBA", "MAFIA", null, null]);
  });
  const hotel = { type: "HOTEL", hotelStar: "moderate", regionName: "DAR-ES-SALAAM" };
  it.each([
    [{}, true],
    [{ hotelStar: "luxury" }, true],
    [{ regionName: "Dar es Salaam" }, true],
    [{ hotelStar: "simple" }, false],
    [{ hotelStar: null }, false],
    [{ type: "APARTMENT" }, false],
    [{ regionName: "PWANI" }, false],
    [{ regionName: null }, false],
  ])("compares %j with the place being left", (change, fits) => expect(alike(hotel, dar, { ...hotel, ...change }, dar)).toBe(fits));
  it("never crosses the sea, even inside one region", () => expect(alike(hotel, dar, hotel, stoneTown)).toBe(false));
});
