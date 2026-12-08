import { describe, expect, it, vi } from "vitest";
import { isShareableTrip, loadTripSnapshot, tripShareExpiry, type SafeTripSnapshot } from "./tripSafety";

const { findRide } = vi.hoisted(() => ({ findRide: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { transportBooking: { findFirst: findRide } } }));

const NOW = new Date("2026-10-04T09:00:00.000Z");

function trip(overrides: Partial<SafeTripSnapshot> = {}): SafeTripSnapshot {
  return {
    serviceKind: "STAY",
    serviceId: 42,
    title: "Example stay",
    destination: "Arusha",
    startAt: new Date("2026-10-05T09:00:00.000Z"),
    endAt: new Date("2026-10-07T09:00:00.000Z"),
    status: "CONFIRMED",
    provider: { name: "Example", phone: null, email: null },
    ...overrides,
  };
}

describe("trip safety sharing", () => {
  it("includes the pickup area for shared rides without exposing the pickup address", async () => {
    findRide.mockResolvedValueOnce({
      id: 42,
      fromDistrict: "Kinondoni",
      fromRegion: "Dar es Salaam",
      fromAddress: "Private pickup address",
      fromLatitude: 12.34,
      fromLongitude: 56.78,
      toAddress: "Arrival hotel",
      status: "PAYMENT_PENDING"
    });
    const snapshot = await loadTripSnapshot("RIDE", 42);
    expect(snapshot?.pickupArea).toBe("Kinondoni, Dar es Salaam");
    expect(snapshot?.destination).toBe("Arrival hotel");
    expect(JSON.stringify(snapshot)).not.toContain("Private pickup address");
    expect(snapshot).not.toHaveProperty("fromLatitude");
  });

  it("allows active upcoming trips and blocks terminal services", () => {
    expect(isShareableTrip(trip(), NOW)).toBe(true);
    expect(isShareableTrip(trip({ status: "COMPLETED" }), NOW)).toBe(false);
    expect(isShareableTrip(trip({ status: "EXPIRED" }), NOW)).toBe(false);
  });

  it("expires at the earlier of seven days or one day after the trip", () => {
    expect(tripShareExpiry(trip(), NOW).toISOString()).toBe("2026-10-08T09:00:00.000Z");
    expect(tripShareExpiry(trip({ endAt: new Date("2026-11-01T09:00:00.000Z") }), NOW).toISOString()).toBe("2026-10-11T09:00:00.000Z");
  });
});
