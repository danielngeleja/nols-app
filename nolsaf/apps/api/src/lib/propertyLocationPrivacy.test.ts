import { describe, expect, it, vi } from "vitest";
import { APPROX_LOCATION_RADIUS_M, approximateCoordinates, hasPublicExactLocation, publicServices } from "./propertyLocationPrivacy.js";
import { toPublicDetail } from "./publicPropertyDto.js";

function metresBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

describe("property location privacy", () => {
  it("keeps businesses exact and treats homes as private", () => {
    expect(hasPublicExactLocation("HOTEL")).toBe(true);
    expect(hasPublicExactLocation("Guest House")).toBe(true);
    expect(hasPublicExactLocation("LODGE")).toBe(true);
    expect(hasPublicExactLocation("APARTMENT")).toBe(false);
    expect(hasPublicExactLocation("VILLA")).toBe(false);
    expect(hasPublicExactLocation("OTHER")).toBe(false);
    expect(hasPublicExactLocation(null)).toBe(false);
  });

  it("shifts a home by a stable amount that stays inside the drawn circle", () => {
    const real = { latitude: -6.7938, longitude: 39.2103 };
    for (let id = 1; id <= 200; id++) {
      const shifted = approximateCoordinates(id, real.latitude, real.longitude);
      const d = metresBetween(real, shifted);
      expect(d).toBeGreaterThan(130); // 150 m minimum, less 4-decimal rounding
      expect(d).toBeLessThan(APPROX_LOCATION_RADIUS_M);
      expect(approximateCoordinates(id, real.latitude, real.longitude)).toEqual(shifted);
    }
  });

  it("does not move a home when the public link secret is rotated", () => {
    vi.stubEnv("JWT_SECRET", "session-secret-used-for-the-offset-0123456789");
    vi.stubEnv("PUBLIC_LINK_TOKEN_SECRET", "");
    const before = approximateCoordinates(7, -6.7938, 39.2103);
    vi.stubEnv("PUBLIC_LINK_TOKEN_SECRET", "a-brand-new-public-link-secret-0123456789");
    expect(approximateCoordinates(7, -6.7938, 39.2103)).toEqual(before);
    vi.stubEnv("LOCATION_OFFSET_SECRET", "session-secret-used-for-the-offset-0123456789");
    vi.stubEnv("JWT_SECRET", "a-rotated-session-secret-0123456789abcdef");
    expect(approximateCoordinates(7, -6.7938, 39.2103)).toEqual(before);
    vi.unstubAllEnvs();
  });

  it("does not give a home away through its distances to named places", () => {
    const services = { parking: "free", nearbyFacilities: [
      { name: "Hospital", distanceKm: 3.2, lat: -6.8, lng: 39.2 }, { name: "Pharmacy", distanceKm: 0.1 },
      { name: "Airport", distanceKm: 66.3 }, { name: "Road", distanceKm: "" },
    ] };
    const home = publicServices("APARTMENT", services) as any;
    expect(home.parking).toBe("free");
    expect(home.nearbyFacilities.map((p: any) => p.distanceKm)).toEqual([3, 0.5, 66, null]);
    expect(home.nearbyFacilities[0]).not.toHaveProperty("lat");
    expect((publicServices("VILLA", JSON.stringify(services)) as any).nearbyFacilities[0].distanceKm).toBe(3);
    expect(publicServices("HOTEL", services)).toBe(services);
    expect(publicServices("VILLA", ["Wi-Fi"])).toEqual(["Wi-Fi"]);
    expect(publicServices("VILLA", null)).toBeNull();
    expect((toPublicDetail({ id: 7, title: "Zion", type: "APARTMENT", services }).services as any).nearbyFacilities[0].distanceKm).toBe(3);
  });

  it("withholds street and exact point for homes in the public detail", () => {
    const base = { id: 7, title: "Zion Apartment", nrmsBookingKey: "abc", latitude: -6.7938, longitude: 39.2103, street: "Mburahati Rd" };
    const home = toPublicDetail({ ...base, type: "APARTMENT" });
    expect(home.locationPrecision).toBe("APPROXIMATE");
    expect(home.street).toBeNull();
    expect(home.latitude).not.toBe(base.latitude);
    expect(home.locationRadiusMeters).toBe(APPROX_LOCATION_RADIUS_M);

    const hotel = toPublicDetail({ ...base, type: "HOTEL" });
    expect(hotel.locationPrecision).toBe("EXACT");
    expect(hotel.street).toBe("Mburahati Rd");
    expect(hotel.latitude).toBe(base.latitude);
    expect(hotel.longitude).toBe(base.longitude);
  });
});
