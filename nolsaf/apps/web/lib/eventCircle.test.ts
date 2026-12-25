import { describe, expect, it } from "vitest";
import { EDGE, MIDDLE, emptySpots, farAway, kmApart, spotOf, standing, touched, type LngLat } from "./eventCircle";

const venue: LngLat = [36.68, -3.37], north = (km: number): LngLat => [36.68, -3.37 + km / 111.2];
const from = (s: { x: number; y: number }) => Math.hypot(s.x - MIDDLE, s.y - MIDDLE);

describe("the circle around a venue", () => {
  it("draws a place to scale, north up, and one outside just past the edge", () => {
    expect(kmApart(venue, north(7.5))).toBeCloseTo(7.5, 1);
    const half = spotOf(venue, north(7.5), 15);
    expect(half.x).toBe(MIDDLE);
    expect(half.y).toBeCloseTo(MIDDLE - EDGE / 2, 0);
    expect(from(spotOf(venue, north(300), 15))).toBeCloseTo(EDGE + 18, 0);
    expect(from(spotOf(venue, venue, 15))).toBe(24);
  });
  it("keeps empty places inside, apart, and never more than needed", () => {
    const taken = [spotOf(venue, north(7.5), 15)], spots = emptySpots(9, taken);
    expect(spots).toHaveLength(9);
    for (const s of spots) expect(from(s)).toBeLessThan(EDGE);
    const all = [...taken, ...spots];
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(23)));
    expect(emptySpots(0, [])).toEqual([]);
    expect(emptySpots(150, []).length).toBeLessThanOrEqual(14);
  });
  it("says how far in few words", () => { expect([0.02, 0.43, 3.44, 27.6, 1234].map(farAway)).toEqual(["50 m", "450 m", "3.4 km", "28 km", "1,234 km"]); });
  it("reads a touch as a distance, and never past the edge", () => {
    expect(touched({ x: MIDDLE + EDGE / 2, y: MIDDLE }, 15)).toEqual({ spot: { x: MIDDLE + EDGE / 2, y: MIDDLE }, km: 7.5 });
    expect(touched({ x: MIDDLE + 900, y: MIDDLE }, 15)).toEqual({ spot: { x: MIDDLE + EDGE, y: MIDDLE }, km: 15 });
    expect(touched({ x: MIDDLE, y: MIDDLE }, 15)).toEqual({ spot: { x: MIDDLE, y: MIDDLE - 34 }, km: 0.1 });
  });
  it("only says what is true and worth saying", () => {
    expect([standing(4, [], 15), standing(1, [2, 3], 15), standing(4, [2, 6, 9], 15), standing(8, [2, 6, 9], 15), standing(20, [], 15)])
      .toEqual(["You would be the first here", "The nearest of all 3", "Nearer than 2 of the 3 ready places", null, null]);
  });
});
