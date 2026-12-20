import { describe, expect, it } from "vitest";
import { isLocationLocked, LOCATION_LOCKED_MESSAGE, locationLockRefusal, sameCoordinates } from "./propertyLocationLock.js";

const stored = { latitude: "-6.792354", longitude: "39.208328", locationVerifiedAt: new Date("2026-12-20T08:00:00Z") };

describe("property location lock", () => {
  it("leaves an unverified pin free to move", () => {
    expect(locationLockRefusal({ ...stored, locationVerifiedAt: null }, { latitude: -6.8, longitude: 39.3 })).toBeNull();
    expect(isLocationLocked({ locationVerifiedAt: null })).toBe(false);
  });

  it("refuses any move of a verified pin, even a tiny one or one side only", () => {
    expect(locationLockRefusal(stored, { latitude: -6.8, longitude: 39.3 })).toBe(LOCATION_LOCKED_MESSAGE);
    expect(locationLockRefusal(stored, { latitude: -6.792355, longitude: 39.208328 })).toBe(LOCATION_LOCKED_MESSAGE);
    expect(locationLockRefusal(stored, { latitude: -6.5 })).toBe(LOCATION_LOCKED_MESSAGE);
  });

  it("refuses clearing a verified pin", () => {
    expect(locationLockRefusal(stored, { latitude: null, longitude: null })).toBe(LOCATION_LOCKED_MESSAGE);
  });

  it("allows a whole-form save that sends the same pin back, or none", () => {
    expect(locationLockRefusal(stored, { latitude: -6.792354, longitude: 39.208328 })).toBeNull();
    expect(locationLockRefusal(stored, { latitude: -6.7923541, longitude: 39.2083279 })).toBeNull();
    expect(locationLockRefusal(stored, {})).toBeNull();
  });

  it("compares at the stored precision", () => {
    expect(sameCoordinates({ latitude: "-6.792354", longitude: "39.208328" }, { latitude: -6.792354, longitude: 39.208328 })).toBe(true);
    expect(sameCoordinates({ latitude: null, longitude: null }, { latitude: null, longitude: null })).toBe(true);
    expect(sameCoordinates({ latitude: 1, longitude: 2 }, { latitude: null, longitude: 2 })).toBe(false);
  });
});
