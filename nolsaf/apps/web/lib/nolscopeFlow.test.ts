import { expect, test } from "vitest";
import { flowBands, foldRoads, REST_KEY } from "./nolscopeFlow";

const roads = [{ country: "KE", place: "A", count: 6 }, { country: "KE", place: "B", count: 2 }, { country: "FR", place: "A", count: 2 }, { country: "DE", place: "B", count: 1 }];

test("the rows that do not fit become one, and nothing is lost", () => {
  const folded = foldRoads(roads, ["KE", "FR", "DE"], ["A", "B"], 2);
  expect(folded.left).toEqual(["KE", REST_KEY]);
  expect(folded.roads.reduce((sum, road) => sum + road.count, 0)).toBe(11);
  expect(folded.roads.find((road) => road.country === REST_KEY && road.place === "B")).toEqual({ country: REST_KEY, place: "B", count: 1 });
});

test("bands start and land one under the other on one scale", () => {
  const { height, bands } = flowBands(["KE", "FR", "DE"], ["A", "B"], roads, 40, 32);
  expect(height).toBe(120);
  expect(bands).toHaveLength(4);
  // KE and A both hold 8, the most: 32 px thick, so KE runs from 4 to 36 in its row.
  expect(bands.find((band) => band.country === "KE" && band.place === "A")!.d).toMatch(/^M0 4\.0C.* 0 28\.0Z$/);
  expect(bands.find((band) => band.country === "KE" && band.place === "B")!.d).toMatch(/^M0 28\.0C.* 0 36\.0Z$/);
});

test("nothing to draw is an empty picture, not a broken one", () => {
  expect(flowBands([], [], [], 40, 32)).toEqual({ height: 0, bands: [] });
});
