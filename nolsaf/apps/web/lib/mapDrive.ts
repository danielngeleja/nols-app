/** A road on a map, as a car follows it. Points are longitude first. */
export type Spot = [number, number];

const LAT_KM = 111.2;
const between = ([lng1, lat1]: Spot, [lng2, lat2]: Spot): Spot => [(lng2 - lng1) * LAT_KM * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180), (lat2 - lat1) * LAT_KM];
const far = (a: Spot, b: Spot) => Math.hypot(...between(a, b));

/** A road measured once, so finding the car on it costs almost nothing at every frame. */
export function trackOf(line: Spot[]) {
  const marks = [0];
  for (let n = 1; n < line.length; n++) marks.push(marks[n - 1] + far(line[n - 1], line[n]));
  const long = marks[marks.length - 1];
  const at = (km: number): Spot => {
    const want = Math.min(long, Math.max(0, km));
    let low = 0, high = line.length - 1;
    while (high - low > 1) { const mid = (low + high) >> 1; if (marks[mid] <= want) low = mid; else high = mid; }
    const leg = marks[high] - marks[low], part = leg > 0 ? (want - marks[low]) / leg : 0, a = line[low], b = line[high];
    return [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part];
  };
  /** Which way the car points, clockwise from north, looked at over 60 metres so it never jumps on a short bend. */
  const turn = (km: number): number => {
    const [east, north] = between(at(Math.max(0, km - 0.03)), at(Math.min(long, km + 0.03)));
    return (Math.atan2(east, north) * 180) / Math.PI;
  };
  return { long, at, turn };
}
/** From one angle towards another by the shorter side. */
export const ease = (from: number, to: number, part: number) => from + ((((to - from) % 360) + 540) % 360 - 180) * part;

/** South-west and north-east corners that hold every point. */
export const boundsOf = (spots: Spot[]): [Spot, Spot] => {
  const lngs = spots.map((s) => s[0]), lats = spots.map((s) => s[1]);
  return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
};

export function circle([lng, lat]: Spot, km: number): Spot[] {
  const up = km / LAT_KM, side = up / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  return Array.from({ length: 49 }, (_, n) => { const turn = (n / 48) * 2 * Math.PI; return [lng + side * Math.cos(turn), lat + up * Math.sin(turn)]; });
}
