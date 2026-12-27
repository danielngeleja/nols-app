import { describe, expect, it } from "vitest";

import { rideEnd, rideFacts, rideIsComing, rideMonth, rideUntil, rideWhen, splitRides, whatsappNumber } from "./rideList";
import type { RideListItem } from "./types";

const now = Date.parse("2026-12-27T09:00:00Z");
const ride = (over: Partial<RideListItem> = {}) =>
  ({ id: 1, status: "PENDING_ASSIGNMENT", scheduledDate: "2026-12-28T09:00:00Z", driver: null, property: null, ...over }) as RideListItem;
const driver = { id: 3, name: "A", phone: null };

describe("my rides", () => {
  it("does not end a ride because its pickup time passed", () => {
    expect(rideIsComing(ride({ status: "IN_PROGRESS", driver, scheduledDate: "2026-12-27T08:00:00Z" }), now)).toBe(true);
    expect(rideIsComing(ride({ status: "CONFIRMED", driver, scheduledDate: "2026-12-27T08:50:00Z" }), now)).toBe(true);
    expect(rideIsComing(ride({ scheduledDate: "2026-12-27T08:50:00Z" }), now)).toBe(true);
    expect(rideIsComing(ride({ scheduledDate: "2026-12-26T08:50:00Z" }), now)).toBe(false);
  });

  it("keeps finished, cancelled and never paid rides in the past", () => {
    expect(rideIsComing(ride({ status: "COMPLETED" }), now)).toBe(false);
    expect(rideIsComing(ride({ status: "CANCELED" }), now)).toBe(false);
    expect(rideIsComing(ride({ status: "PAYMENT_PENDING" }), now)).toBe(true);
    expect(rideIsComing(ride({ status: "PAYMENT_PENDING", scheduledDate: "2026-12-27T08:50:00Z" }), now)).toBe(false);
  });

  it("puts the nearest ride first and the newest past one on top", () => {
    const { coming, past } = splitRides([
      ride({ id: 1, scheduledDate: "2027-01-08T09:00:00Z" }), ride({ id: 2 }),
      ride({ id: 3, status: "COMPLETED", scheduledDate: "2026-10-01T09:00:00Z" }), ride({ id: 4, status: "COMPLETED", scheduledDate: "2026-11-01T09:00:00Z" })
    ], now);
    expect(coming.map((r) => r.id)).toEqual([2, 1]);
    expect(past.map((r) => r.id)).toEqual([4, 3]);
  });

  it("speaks in Tanzanian time", () => {
    expect(rideWhen(Date.parse("2026-11-15T16:54:00Z"))).toBe("Sun 15 Nov, 19:54 EAT");
    expect(rideMonth(Date.parse("2026-10-31T22:00:00Z"))).toBe("November 2026");
    expect(rideUntil(now + 25 * 60_000, now)).toBe("In 25 min");
    expect(rideUntil(now + 3 * 3_600_000, now)).toBe("In 3 h");
    expect(rideUntil(now + 24 * 3_600_000, now)).toBe("Tomorrow");
    expect(rideUntil(now + 5 * 86_400_000, now)).toBe("In 5 days");
    expect(rideUntil(now - 1, now)).toBe("Now");
  });

  it("tells what was asked for in short sentences", () => {
    const none = { status: "CONFIRMED", vehicleType: null, numberOfPassengers: null, arrivalType: null, arrivalNumber: null, transportCompany: null, arrivalTime: null, pickupLocation: null, pickupTime: null, dropoffTime: null };
    expect(rideFacts(none)).toEqual([]);
    expect(rideFacts({ ...none, vehicleType: "PREMIUM", numberOfPassengers: 1, arrivalType: "FLIGHT", arrivalNumber: "KQ 482", transportCompany: "Kenya Airways", arrivalTime: "2027-01-08T06:30:00Z", pickupLocation: "Terminal 3 exit" }).map((f) => f.words))
      .toEqual(["VIP, 1 person", "Flight KQ 482 with Kenya Airways, lands at 09:30", "Meet at Terminal 3 exit"]);
    expect(rideFacts({ ...none, status: "COMPLETED", pickupTime: "2026-11-15T16:54:00Z", dropoffTime: "2026-11-15T17:30:00Z" })[0].words).toBe("Picked up at 19:54, arrived at 20:30");
  });

  it("names how a ride ended and dials a local number", () => {
    expect(rideEnd({ status: "PENDING_ASSIGNMENT" }).words).toBe("Time passed");
    expect(rideEnd({ status: "PAYMENT_PENDING" }).kind).toBe("unpaid");
    expect(whatsappNumber("0712 345 678")).toBe("255712345678");
    expect(whatsappNumber("+255 712 345 678")).toBe("255712345678");
  });
});
