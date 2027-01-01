import { expect, it } from "vitest";
import { COUNTRY, between, bunch, placeOn, pointAt, shift, viewOf, zoomAround, type Point } from "./mapView";

const dar: Point = [39.2803, -6.8161], mwanza: Point = [32.9, -2.52];
it("keeps every point inside the edges, on a computer and on a phone", () => {
  for (const size of [{ width: 640, height: 720 }, { width: 340, height: 230 }]) {
    const view = viewOf(COUNTRY, size, 14, 7);
    for (const point of [...COUNTRY, dar, mwanza]) {
      const { x, y } = placeOn(point, view, size);
      expect(x).toBeGreaterThan(12); expect(x).toBeLessThan(size.width - 12);
      expect(y).toBeGreaterThan(12); expect(y).toBeLessThan(size.height - 12);
    }
  }
});
it("puts north above south and west before east", () => {
  const size = { width: 600, height: 600 }, view = viewOf([dar, mwanza], size, 40, 12), a = placeOn(mwanza, view, size), b = placeOn(dar, view, size);
  expect(a.x).toBeLessThan(b.x); expect(a.y).toBeLessThan(b.y);
});
it("looks at one place from close by, in the middle", () => {
  const size = { width: 400, height: 300 }, view = viewOf([dar], size, 40, 13), { x, y } = placeOn(dar, view, size);
  expect(view.zoom).toBeCloseTo(13, 1); expect(x).toBeCloseTo(200, -1); expect(y).toBeCloseTo(150, -1);
});
it("zooms with the spot under the finger staying still, and stops at the whole country", () => {
  const size = { width: 640, height: 720 }, all = viewOf(COUNTRY, size, 10, 7), finger = { x: 420, y: 300 }, under = pointAt(finger, all, size);
  const close = zoomAround(all, finger, 2, size, all.zoom), { x, y } = placeOn(under, close, size);
  expect(x).toBeCloseTo(420, 3); expect(y).toBeCloseTo(300, 3);
  expect(zoomAround(close, finger, -9, size, all.zoom).zoom).toBe(all.zoom);
  expect(shift(all, 99999, 0, size).at[0]).toBe(COUNTRY[1][0]);
});
it("flies from one look to the other without leaving either end", () => {
  const from = { at: dar, zoom: 5 }, to = { at: mwanza, zoom: 12 };
  expect(between(from, to, 0)).toEqual(from); expect(between(from, to, 1)).toEqual(to);
  expect(between(from, to, 0.5).zoom).toBe(8.5);
});
it("stands marks that touch as one, and lets them go when closer", () => {
  const size = { width: 640, height: 720 }, two: Array<{ at: Point }> = [{ at: dar }, { at: [39.29, -6.82] }, { at: mwanza }];
  expect(bunch(two, viewOf(COUNTRY, size, 10, 7), size, 26).map(({ all }) => all.length)).toEqual([2, 1]);
  expect(bunch(two, { at: dar, zoom: 14 }, size, 26)).toHaveLength(3);
});
