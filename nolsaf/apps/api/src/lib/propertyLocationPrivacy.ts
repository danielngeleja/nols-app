// apps/api/src/lib/propertyLocationPrivacy.ts
// Before booking, private homes show an approximate area instead of the exact
// spot (owner safety, and guests cannot bypass the platform at the door).
// Businesses whose address is public anyway keep the exact pin.
import { createHmac } from "node:crypto";

/** Property types whose location is public knowledge: always shown exactly. */
const EXACT_LOCATION_TYPES = new Set(["HOTEL", "LODGE", "GUEST_HOUSE", "RESORT", "HOSTEL", "MOTEL", "CAMP", "CAMPSITE"]);

/** Radius of the area circle drawn around an approximate location. */
export const APPROX_LOCATION_RADIUS_M = 500;

export function hasPublicExactLocation(type: unknown): boolean {
  return EXACT_LOCATION_TYPES.has(String(type ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_"));
}

/**
 * The shift must never change: two different shifts of the same home, once
 * both seen, narrow down the true spot. So this key is deliberately NOT the
 * rotating public link secret. Prod has always used JWT_SECRET here; set
 * LOCATION_OFFSET_SECRET to that same value before JWT_SECRET is ever rotated.
 */
function offsetSecret(): string {
  return (
    process.env.LOCATION_OFFSET_SECRET ||
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV !== "production" ? process.env.DEV_JWT_SECRET || "dev_jwt_secret" : "nolsaf-location")
  );
}

/**
 * Moves a point 150 to 350 m in a direction derived from the property id and a
 * server secret. The shift is the same on every request, so repeated lookups
 * cannot be averaged back to the true spot, and the true spot always lies inside
 * the APPROX_LOCATION_RADIUS_M circle drawn around the returned point.
 */
export function approximateCoordinates(propertyId: number, latitude: number, longitude: number): { latitude: number; longitude: number } {
  const digest = createHmac("sha256", offsetSecret()).update(`property-location:${propertyId}`).digest();
  const bearing = (digest.readUInt16BE(0) / 0xffff) * 2 * Math.PI;
  const distanceM = 150 + (digest.readUInt16BE(2) / 0xffff) * 200;
  const dLat = (distanceM * Math.cos(bearing)) / 111_320;
  const dLng = (distanceM * Math.sin(bearing)) / (111_320 * Math.max(0.2, Math.cos((latitude * Math.PI) / 180)));
  return {
    latitude: Number((latitude + dLat).toFixed(4)),
    longitude: Number((longitude + dLng).toFixed(4)),
  };
}

/**
 * Property.services as the public may see it. Distances to three named places
 * are enough to work out where a home stands, so for private homes they are
 * rounded (half a kilometre, whole kilometres beyond 10) and the saved points
 * are left out. Businesses with a public address keep theirs.
 */
export function publicServices(type: unknown, services: unknown): unknown {
  if (services == null || hasPublicExactLocation(type)) return services ?? null;
  let value: any = services;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return services; }
  }
  if (!value || typeof value !== "object" || Array.isArray(value) || !Array.isArray(value.nearbyFacilities)) return services;
  return {
    ...value,
    nearbyFacilities: value.nearbyFacilities.map((place: any) => {
      if (!place || typeof place !== "object") return place;
      const { lat: _lat, lng: _lng, ...rest } = place;
      const km = typeof rest.distanceKm === "string" ? Number.parseFloat(rest.distanceKm) : rest.distanceKm;
      if (typeof km !== "number" || !Number.isFinite(km)) return { ...rest, distanceKm: null };
      return { ...rest, distanceKm: km > 10 ? Math.round(km) : Math.max(0.5, Math.round(km * 2) / 2) };
    }),
  };
}
