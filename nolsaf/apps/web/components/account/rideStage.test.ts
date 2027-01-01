import { describe, expect, it } from "vitest";
import { rideStage } from "./rideStage";

const now = Date.parse("2026-12-30T10:00:00Z");
const ride = { status: "PENDING_ASSIGNMENT", scheduledDate: "2026-12-31T06:00:00Z", paymentStatus: "PAID", driver: null };

describe("rideStage", () => {
  it("never looks for a driver once the day has passed", () => {
    expect(rideStage({ ...ride, status: "PENDING", paymentStatus: "UNPAID", scheduledDate: "2026-06-07T06:00:00Z" }, now)).toBe("expired");
    expect(rideStage({ ...ride, scheduledDate: "2026-12-29T06:00:00Z", driver: { id: 1 } }, now)).toBe("expired");
  });
  it("keeps a ride alive for the whole of its own day in East Africa", () => {
    expect(rideStage({ ...ride, scheduledDate: "2026-12-30T01:00:00Z" }, now)).toBe("finding");
    expect(rideStage({ ...ride, scheduledDate: "2026-12-29T22:00:00Z" }, now)).toBe("finding");
  });
  it("says a ride is unpaid before it says a driver is being found", () => {
    expect(rideStage({ ...ride, status: "PAYMENT_PENDING", paymentStatus: "UNPAID" }, now)).toBe("unpaid");
    expect(rideStage(ride, now)).toBe("finding");
    expect(rideStage({ ...ride, status: "CONFIRMED", driver: { id: 1 } }, now)).toBe("coming");
  });
  it("lets the status speak when the ride moved, ended or was cancelled", () => {
    expect(rideStage({ ...ride, status: "IN_PROGRESS", scheduledDate: "2026-12-29T06:00:00Z" }, now)).toBe("moving");
    expect(rideStage({ ...ride, status: "COMPLETED" }, now)).toBe("arrived");
    expect(rideStage({ ...ride, status: "CANCELED" }, now)).toBe("cancelled");
  });
});
