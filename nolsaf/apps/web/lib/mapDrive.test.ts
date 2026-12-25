import { expect, it } from "vitest";
import { boundsOf, circle, ease, trackOf, type Spot } from "./mapDrive";

// North for a while, then east.
const line: Spot[] = [[39, -6.01], [39, -6], [39.01, -6]];
const road = trackOf(line);

it("follows the road and stops at its end", () => {
  expect(road.long).toBeCloseTo(1.112 + 1.106, 2);
  expect(road.at(-1)).toEqual(line[0]);
  expect(road.at(0.556)[1]).toBeCloseTo(-6.005, 5);
  expect(road.at(road.long + 5)[0]).toBeCloseTo(39.01, 9);
  expect(trackOf([line[0], line[0], line[1]]).at(0)).toEqual(line[0]);
});

it("points the car the way it goes, and turns it by the shorter side", () => {
  expect(road.turn(0)).toBeCloseTo(0, 5);
  expect(road.turn(road.long)).toBeCloseTo(90, 1);
  expect(ease(170, -170, 0.5)).toBe(180);
  expect(ease(-170, 170, 0.5)).toBe(-180);
  expect(ease(10, 50, 0.25)).toBe(20);
});

it("holds every point, and draws a circle of the asked size", () => {
  expect(boundsOf(line)).toEqual([[39, -6.01], [39.01, -6]]);
  for (const spot of circle([39, -6], 0.5)) expect(trackOf([[39, -6], spot]).long).toBeCloseTo(0.5, 2);
});
