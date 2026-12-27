/**
 * The road the light takes along the NoLSAF mark, down the middle of its strokes:
 * round the frame to where the tail joins it, then back along the letter.
 * In thousandths of the mark's width, over components/NolsafLogoMark.tsx.
 */
type Point = [number, number];
const ROAD: Array<{ to: Point; by?: Point }> = [
  { to: [853, 195] },
  { by: [805, 88], to: [614, 88] },
  { to: [327, 88] },
  { by: [98, 88], to: [98, 314] },
  { to: [98, 781] },
  { by: [98, 1008], to: [327, 1008] },
  { to: [662, 1008] },
  { by: [882, 1008], to: [882, 793] },
  { to: [880, 747] },
  { by: [733, 780], to: [640, 663] },
  { to: [477, 427] },
  { by: [420, 347], to: [365, 350] },
  { to: [365, 733] }
];

/** `x`, `y`: middle of the piece. `length`: in mark widths. `at`: how far along the road, 0 to 1. */
export type RoadPiece = { x: number; y: number; length: number; angle: number; at: number };
/** Both in mark widths. */
export const LIGHT_WIDTH = 0.048;

/** Height of the mark for a width of 1. */
export const MARK_RATIO = 260 / 235;

export function roadPieces(count: number): RoadPiece[] {
  const line: Point[] = [];
  let here = ROAD[0].to;
  for (const step of ROAD) {
    for (let i = 1; i <= 24; i++) {
      const t = i / 24, u = 1 - t, by = step.by ?? [(here[0] + step.to[0]) / 2, (here[1] + step.to[1]) / 2];
      line.push([u * u * here[0] + 2 * u * t * by[0] + t * t * step.to[0], u * u * here[1] + 2 * u * t * by[1] + t * t * step.to[1]]);
    }
    here = step.to;
  }
  const far = [0];
  for (let i = 1; i < line.length; i++) far.push(far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = far[far.length - 1];
  const point = (share: number): Point => {
    const want = share * total, i = Math.max(1, far.findIndex((d) => d >= want)), span = far[i] - far[i - 1] || 1, t = (want - far[i - 1]) / span;
    return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
  };
  return Array.from({ length: count }, (_, i) => {
    const a = point(i / count), b = point(Math.min(0.99999, (i + 1) / count));
    return { x: (a[0] + b[0]) / 2000, y: (a[1] + b[1]) / 2000, length: Math.hypot(b[0] - a[0], b[1] - a[1]) / 1000, angle: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI, at: (i + 0.5) / count };
  });
}
