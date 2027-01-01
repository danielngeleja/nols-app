import { describe, expect, it } from "vitest";
import { EDGE, MAP, MAP_PX, MIDDLE, farAway, kmApart, mapZoom, rimSpots, spotOf, standing, touched, type LngLat } from "./eventCircle";
import { placeOn } from "./mapView";

const venue: LngLat = [36.68, -3.37], north = (km: number): LngLat => [36.68, -3.37 + km / 111.2];
const from = (s: { x: number; y: number }) => Math.hypot(s.x - MIDDLE, s.y - MIDDLE);

describe("the circle around a venue", () => {
  it("draws a place to scale, north up, and one outside just past the edge", () => {
    expect(kmApart(venue, north(7.5))).toBeCloseTo(7.5, 1);
    const half = spotOf(venue, north(7.5), 15);
    expect(half.x).toBe(MIDDLE);
    expect(half.y).toBeCloseTo(MIDDLE - EDGE / 2, 0);
    expect(from(spotOf(venue, north(300), 15))).toBeCloseTo(EDGE + 18, 0);
    expect(from(spotOf(venue, venue, 15))).toBe(0);
  });
  it("lays the map under the circle at the same scale", () => {
    const at = north(9), size = { width: MAP_PX, height: MAP_PX }, on = placeOn(at, { at: venue, zoom: mapZoom(venue, 15) }, size), spot = spotOf(venue, at, 15);
    expect((on.y / MAP_PX) * MAP + MIDDLE - MAP / 2).toBeCloseTo(spot.y, 0);
    const east: LngLat = [36.75, -3.4], there = placeOn(east, { at: venue, zoom: mapZoom(venue, 15) }, size);
    expect((there.x / MAP_PX) * MAP + MIDDLE - MAP / 2).toBeCloseTo(spotOf(venue, east, 15).x, 0);
  });
  it("counts what is wanted along the rim, clear of the distance", () => {
    const spots = rimSpots(9);
    expect(spots).toHaveLength(9);
    for (const s of spots) { expect(from(s)).toBeCloseTo(EDGE, 0); expect(Math.hypot(s.x - MIDDLE, s.y - MIDDLE - EDGE)).toBeGreaterThan(30); }
    expect([rimSpots(0).length, rimSpots(150).length]).toEqual([0, 24]);
  });
  it("says how far in few words", () => { expect([0.02, 0.43, 3.44, 27.6, 1234].map(farAway)).toEqual(["50 m", "450 m", "3.4 km", "28 km", "1,234 km"]); });
  it("reads a touch as a distance, and never past the edge", () => {
    expect(touched({ x: MIDDLE + EDGE / 2, y: MIDDLE }, 15)).toEqual({ spot: { x: MIDDLE + EDGE / 2, y: MIDDLE }, km: 7.5 });
    expect(touched({ x: MIDDLE + 900, y: MIDDLE }, 15)).toEqual({ spot: { x: MIDDLE + EDGE, y: MIDDLE }, km: 15 });
    expect(touched({ x: MIDDLE, y: MIDDLE }, 15)).toEqual({ spot: { x: MIDDLE, y: MIDDLE }, km: 0.1 });
  });
  it("only says what is true and worth saying", () => {
    expect([standing(4, [], 15), standing(1, [2, 3], 15), standing(4, [2, 6, 9], 15), standing(8, [2, 6, 9], 15), standing(20, [], 15)])
      .toEqual(["You would be the first here", "The nearest of all 3", "Nearer than 2 of the 3 ready places", null, null]);
  });
});
