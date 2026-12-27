/**
 * The road of the light that writes the slogan: out of the bottom of the logo,
 * round to the start of the words, then straight under them.
 * `x` is measured from the left of the words, `y` from the top of the road.
 */
type Point = [number, number];

export const ROAD_DOWN = 58;
/** How far left of the words the light swings. */
export const SWING = 18;

/** `at`: how far along the bend the piece starts, in dp. */
export type BendPiece = { x: number; y: number; length: number; angle: number; at: number };

const curve = (a: Point, b: Point, c: Point, d: Point, t: number): Point => {
  const u = 1 - t;
  return [0, 1].map((i) => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i]) as Point;
};

/** The bend from the middle of the words' width down to their left end, as short straight pieces. */
export function sloganBend(width: number, count = 30): { pieces: BendPiece[]; length: number } {
  const start: Point = [width / 2, 0], side: Point = [-SWING, ROAD_DOWN - 14], end: Point = [0, ROAD_DOWN];
  const down = Math.round(count * 0.8);
  const points: Point[] = [start];
  for (let i = 1; i <= down; i++) points.push(curve(start, [width / 2, 26], [-SWING, 22], side, i / down));
  for (let i = 1; i <= count - down; i++) points.push(curve(side, [-SWING, ROAD_DOWN - 3], [-SWING + 6, ROAD_DOWN], end, i / (count - down)));
  let length = 0;
  const pieces = points.slice(1).map((b, i) => {
    const a = points[i], long = Math.hypot(b[0] - a[0], b[1] - a[1]), at = length;
    length += long;
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, length: long, angle: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI, at };
  });
  return { pieces, length };
}
