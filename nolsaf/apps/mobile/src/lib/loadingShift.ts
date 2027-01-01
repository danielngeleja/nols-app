/**
 * How far the loading logo moves so its middle is the middle of the screen.
 * `logo` is where its middle would be, `above` the empty room over it: it never
 * climbs onto what stands above it.
 */
export function loadingShift({ screen, logo, above }: { screen: number; logo: number; above: number }): number {
  return Math.round(Math.max(Math.min(0, 8 - above), screen / 2 - logo));
}
