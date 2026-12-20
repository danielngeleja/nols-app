/**
 * Property location lock.
 *
 * When an admin approves a listing and verifies that its GPS pin is the real
 * place (or verifies a live listing later), Property.locationVerifiedAt is set
 * and the coordinates are locked. From then on no owner edit, Sales Partner
 * (assisted listing) edit or support session can move the pin: every owner-side
 * write path calls locationLockRefusal before writing. Only an admin can
 * correct the pin (with a reason, audited) or unlock it.
 */

export const LOCATION_LOCKED_MESSAGE =
  "NoLSAF verified this listing's GPS location, so the map pin is locked. Contact NoLSAF support if the property has really moved.";

type Coordinate = number | string | { toString(): string } | null | undefined;

function asFixed(value: Coordinate): string | null {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const n = Number(String(value));
  return Number.isFinite(n) ? n.toFixed(6) : null;
}

/** Same point at the stored precision (6 decimal places, about 11 cm). */
export function sameCoordinates(a: { latitude: Coordinate; longitude: Coordinate }, b: { latitude: Coordinate; longitude: Coordinate }): boolean {
  return asFixed(a.latitude) === asFixed(b.latitude) && asFixed(a.longitude) === asFixed(b.longitude);
}

export function isLocationLocked(property: { locationVerifiedAt?: Date | string | null } | null | undefined): boolean {
  return Boolean(property?.locationVerifiedAt);
}

/**
 * Why an owner-side write may not change these coordinates, or null.
 * A body that leaves the coordinates out, or sends the stored ones back
 * unchanged (clients send the whole form), is allowed.
 */
export function locationLockRefusal(
  stored: { latitude: Coordinate; longitude: Coordinate; locationVerifiedAt?: Date | string | null },
  incoming: { latitude?: Coordinate; longitude?: Coordinate },
): string | null {
  if (!isLocationLocked(stored)) return null;
  if (incoming.latitude === undefined && incoming.longitude === undefined) return null;
  const next = {
    latitude: incoming.latitude === undefined ? stored.latitude : incoming.latitude,
    longitude: incoming.longitude === undefined ? stored.longitude : incoming.longitude,
  };
  return sameCoordinates(stored, next) ? null : LOCATION_LOCKED_MESSAGE;
}
