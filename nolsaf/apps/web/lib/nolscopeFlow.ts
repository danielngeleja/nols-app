/** Bands between two lists: how thick each side stands, and the path of every road between them. */
export type FlowRoad = { country: string; place: string; count: number };
export type Band = FlowRoad & { d: string };

const REST = "+";
export const REST_KEY = REST;

/** Everything past the first rows is one row, so the picture never grows out of its card. */
export function foldRoads(roads: FlowRoad[], countries: string[], places: string[], size: number) {
  const left = countries.length > size ? [...countries.slice(0, size - 1), REST] : countries, right = places.length > size ? [...places.slice(0, size - 1), REST] : places;
  const sums = new Map<string, FlowRoad>();
  for (const road of roads) {
    const country = left.includes(road.country) ? road.country : REST, place = right.includes(road.place) ? road.place : REST, key = `${country}|${place}`;
    if (!left.includes(country) || !right.includes(place)) continue;
    const sum = sums.get(key) ?? { country, place, count: 0 };
    sum.count += road.count;
    sums.set(key, sum);
  }
  return { left, right, roads: [...sums.values()] };
}

/** One scale for both sides, so a band is as thick where it lands as where it starts. */
export function flowBands(left: string[], right: string[], roads: FlowRoad[], row: number, thick: number) {
  const total = (side: "country" | "place", key: string) => roads.filter((road) => road[side] === key).reduce((sum, road) => sum + road.count, 0);
  const most = Math.max(1, ...left.map((key) => total("country", key)), ...right.map((key) => total("place", key)));
  const height = Math.max(left.length, right.length) * row, one = thick / most;
  // The shorter list stands in the middle of the taller one.
  const tops = (keys: string[], side: "country" | "place") => new Map(keys.map((key, i) => [key, (height - keys.length * row) / 2 + i * row + row / 2 - (total(side, key) * one) / 2]));
  const from = tops(left, "country"), to = tops(right, "place");
  const order = [...roads].sort((a, b) => right.indexOf(a.place) - right.indexOf(b.place) || left.indexOf(a.country) - left.indexOf(b.country));
  const starts = new Map<FlowRoad, number>();
  for (const road of order) { const at = from.get(road.country)!; starts.set(road, at); from.set(road.country, at + road.count * one); }
  const bands: Band[] = order.map((road) => {
    const a = starts.get(road)!, b = to.get(road.place)!, wide = Math.max(1, road.count * one);
    to.set(road.place, b + road.count * one);
    const f = (value: number) => value.toFixed(1);
    return { ...road, d: `M0 ${f(a)}C46 ${f(a)} 54 ${f(b)} 100 ${f(b)}V${f(b + wide)}C54 ${f(b + wide)} 46 ${f(a + wide)} 0 ${f(a + wide)}Z` };
  });
  return { height, bands };
}
