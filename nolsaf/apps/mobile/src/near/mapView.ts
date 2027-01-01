/** Where a flat picture of the map looks, and where a point falls on it. Longitude first, as maps read it. */
export type Point = [number, number];
export type MapView = { at: Point; zoom: number };
export type Spot = { x: number; y: number };
export type Size = { width: number; height: number };

const TILE = 512, radians = Math.PI / 180;
/** The whole world as a square from 0 to 1. */
const flat = ([lng, lat]: Point) => ({ x: (lng + 180) / 360, y: (1 - Math.log(Math.tan(lat * radians) + 1 / Math.cos(lat * radians)) / Math.PI) / 2 });
const round = (n: number, to: number) => Math.round(n * to) / to;

export function placeOn(point: Point, view: MapView, { width, height }: Size) {
  const world = TILE * 2 ** view.zoom, to = flat(point), middle = flat(view.at);
  return { x: width / 2 + (to.x - middle.x) * world, y: height / 2 + (to.y - middle.y) * world };
}
/** The closest look that keeps every point inside the edges. */
export function viewOf(points: Point[], { width, height }: Size, edge: number, closest: number): MapView {
  const all = points.map(flat), xs = all.map(({ x }) => x), ys = all.map(({ y }) => y);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), foot = Math.max(...ys);
  const fits = Math.min(Math.max(60, width - edge * 2) / Math.max(1e-9, right - left), Math.max(60, height - edge * 2) / Math.max(1e-9, foot - top));
  const y = (top + foot) / 2, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / radians;
  return { at: [round(((left + right) / 2) * 360 - 180, 1e4), round(lat, 1e4)], zoom: round(Math.min(closest, Math.log2(fits / TILE)) - 0.005, 100) };
}
/** The point of the world under a spot of the picture. */
export function pointAt({ x, y }: Spot, view: MapView, { width, height }: Size): Point {
  const world = TILE * 2 ** view.zoom, middle = flat(view.at);
  const across = middle.x + (x - width / 2) / world, down = middle.y + (y - height / 2) / world;
  return [across * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * down))) / radians];
}
const CLOSEST = 16;
const hold = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
/** Closer or further, with the spot under the finger staying where it is. Never off the country, nor further than all of it. */
export function zoomAround(view: MapView, spot: Spot, by: number, size: Size, widest: number): MapView {
  const zoom = hold(view.zoom + by, widest, CLOSEST), kept = pointAt(spot, view, size), at = placeOn(kept, { ...view, zoom }, size);
  return shift({ ...view, zoom }, at.x - spot.x, at.y - spot.y, size);
}
/** Moved by so many pixels. */
export function shift(view: MapView, x: number, y: number, size: Size): MapView {
  const [lng, lat] = pointAt({ x: size.width / 2 + x, y: size.height / 2 + y }, view, size), [[west, north], [east, south]] = COUNTRY;
  return { zoom: view.zoom, at: [hold(lng, west, east), hold(lat, south, north)] };
}
/** Between two looks: the zoom goes evenly and the middle keeps pace with it, so the way in feels straight. */
export function between(from: MapView, to: MapView, part: number): MapView {
  if (part >= 1) return to;
  const zoom = from.zoom + (to.zoom - from.zoom) * part, a = 2 ** -from.zoom, b = 2 ** -to.zoom;
  const moved = Math.abs(to.zoom - from.zoom) < 0.05 ? part : (2 ** -zoom - a) / (b - a);
  return { zoom, at: [from.at[0] + (to.at[0] - from.at[0]) * moved, from.at[1] + (to.at[1] - from.at[1]) * moved] };
}
export const settled = ({ at, zoom }: MapView): MapView => ({ at: [round(at[0], 1e5), round(at[1], 1e5)], zoom: round(zoom, 100) });

/** Marks that would lie on each other stand as one, which opens when it is touched. */
export function bunch<T extends { at: Point }>(all: T[], view: MapView, size: Size, gap: number): Array<{ at: Point; all: T[] }> {
  const groups: Array<{ at: Point; all: T[] }> = [];
  for (const one of all) {
    const here = placeOn(one.at, view, size);
    const near = groups.find(({ at }) => { const { x, y } = placeOn(at, view, size); return Math.hypot(x - here.x, y - here.y) < gap; });
    if (!near) { groups.push({ at: one.at, all: [one] }); continue; }
    near.all.push(one);
    near.at = [near.all.reduce((sum, { at }) => sum + at[0], 0) / near.all.length, near.all.reduce((sum, { at }) => sum + at[1], 0) / near.all.length];
  }
  return groups;
}
/** The look of every map in the app, the same as the stay pages on our website: blue water, clear roads, names that can be read. */
export const MAP_STYLE = "https://api.mapbox.com/styles/v1/mapbox/streets-v12/static";
/** Over the whole country our own town names stand on the map, so the picture leaves its cities out. */
const NO_CITIES = `&setfilter=${encodeURIComponent('["==","name","-"]')}&layer_id=settlement-minor-label`;
/** The picture without its maker's marks: every map drawn from it carries MapCredit. */
export const pictureOf = ({ at, zoom }: MapView, { width, height }: Size, token: string) =>
  `${MAP_STYLE}/${at[0]},${at[1]},${zoom},0/${Math.min(1280, Math.round(width))}x${Math.min(1280, Math.round(height))}@2x?attribution=false&logo=false${zoom < 7.4 ? NO_CITIES : ""}&access_token=${encodeURIComponent(token)}`;

/** How the wide look is moved and stretched to show this one: the middle stays the middle. */
export function wayTo(view: MapView, whole: MapView, size: Size): { s: number; x: number; y: number } {
  const s = 2 ** (view.zoom - whole.zoom), { x, y } = placeOn(view.at, whole, size);
  return { s, x: -(x - size.width / 2) * s, y: -(y - size.height / 2) * s };
}

/** Its corners, with room for the names of the towns on the coast. */
export const COUNTRY: Point[] = [[29.3, -0.9], [42.2, -11.8]];
/** The mainland, simply drawn: enough to put Tanzania in the light and its neighbours in the shade. The sea is left open. */
export const TANZANIA: Point[] = [[33.9, -0.95], [34.07, -1.06], [37.7, -3.1], [37.77, -3.68], [39.2, -4.68], [40.05, -3.3], [40.9, -2.3], [41.6, -1.7], [42.6, -0.3], [44.1, 1.1], [46, 2.6], [60, 12], [60, -24], [36, -24], [36.6, -18.3], [39.2, -16.3], [40.7, -15], [40.75, -13.5], [40.55, -12.4], [40.62, -11], [40.45, -10.35], [39.52, -10.9], [38.43, -11.29], [37.83, -11.27], [37.47, -11.57], [36.78, -11.59], [36.51, -11.72], [35.31, -11.44], [34.56, -11.52], [34.28, -10.16], [33.94, -9.69], [33.74, -9.42], [32.76, -9.23], [32.19, -8.93], [31.56, -8.76], [31.16, -8.59], [30.74, -8.34], [30.2, -7.08], [29.62, -6.52], [29.42, -5.94], [29.52, -5.42], [29.34, -4.5], [29.75, -4.45], [30.12, -4.09], [30.51, -3.57], [30.75, -3.36], [30.74, -3.03], [30.53, -2.81], [30.47, -2.41], [30.76, -2.29], [30.82, -1.7], [30.42, -1.13], [30.77, -1.01], [31.87, -1.03]];
