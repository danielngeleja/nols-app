/** The circle around a venue on the owner's page: where each place stands in it, drawn to scale. */
export type Spot = { x: number; y: number };
export type LngLat = [longitude: number, latitude: number];
export type OwnersPage = { event: import("./eventStays").EventBasics; programme?: import("./eventStays").ProgrammeShort | null; city: string; today: string; venue: LngLat; radiusKm: number; wanted: number; ready: number; coming: number; at: LngLat[]; /** Whose link this is. */ partner?: { name: string } | null };

/** The picture: its middle, and how far the edge of the circle is from it. */
export const MIDDLE = 150, EDGE = 112;
const RAD = Math.PI / 180;

export function kmApart(a: LngLat, b: LngLat): number {
  const lat = (b[1] - a[1]) * RAD, lng = (b[0] - a[0]) * RAD;
  const h = Math.sin(lat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(lng / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** North is up. A place outside the circle stands just past its edge, on its own side. */
export function spotOf(venue: LngLat, at: LngLat, radiusKm: number, nearest = 24): Spot {
  const east = (at[0] - venue[0]) * Math.cos(venue[1] * RAD), north = at[1] - venue[1], km = kmApart(venue, at);
  const angle = east || north ? Math.atan2(-north, east) : -Math.PI / 2;
  // The flag stands in the middle, so nothing sits on top of it.
  const far = km > radiusKm ? EDGE + 18 : Math.max(nearest, (km / radiusKm) * EDGE);
  return { x: Math.round((MIDDLE + Math.cos(angle) * far) * 10) / 10, y: Math.round((MIDDLE + Math.sin(angle) * far) * 10) / 10 };
}

/** Empty places, spread evenly where no ready stay stands. They are a picture of the number, not addresses. */
export function emptySpots(count: number, taken: Spot[], most = 14): Spot[] {
  const spots: Spot[] = [];
  for (let i = 1; i <= 90 && spots.length < Math.min(count, most); i++) {
    const far = 34 + ((i * 0.618034) % 1) * (EDGE - 44), angle = i * 2.399963;
    const spot = { x: Math.round((MIDDLE + Math.cos(angle) * far) * 10) / 10, y: Math.round((MIDDLE + Math.sin(angle) * far) * 10) / 10 };
    if ([...taken, ...spots].every((o) => Math.hypot(o.x - spot.x, o.y - spot.y) >= 23)) spots.push(spot);
  }
  return spots;
}

/** "3.4 km", or metres when it is close. */
export const farAway = (km: number) => (km < 1 ? `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m` : `${km < 10 ? Math.round(km * 10) / 10 : Math.round(km).toLocaleString("en-US")} km`);

/** Where a finger touched the picture, kept inside the circle and off the flag, and how far from the venue that is. */
export function touched(at: Spot, radiusKm: number, nearest = 34): { spot: Spot; km: number } {
  const x = at.x - MIDDLE, y = at.y - MIDDLE, real = Math.min(EDGE, Math.hypot(x, y)), angle = x || y ? Math.atan2(y, x) : -Math.PI / 2;
  const drawn = Math.max(nearest, real);
  return { spot: { x: Math.round((MIDDLE + Math.cos(angle) * drawn) * 10) / 10, y: Math.round((MIDDLE + Math.sin(angle) * drawn) * 10) / 10 }, km: Math.max(0.1, (real / EDGE) * radiusKm) };
}

/** How a place would stand among the ones ready, in few words; nothing when there is nothing good or true to say. */
export function standing(km: number, ready: number[], radiusKm: number): string | null {
  if (km > radiusKm) return null;
  if (!ready.length) return "You would be the first here";
  const further = ready.filter((other) => other > km).length;
  if (further === ready.length) return ready.length === 1 ? "Nearer than the one ready place" : `The nearest of all ${ready.length + 1}`;
  return further * 2 >= ready.length ? `Nearer than ${further} of the ${ready.length} ready places` : null;
}
