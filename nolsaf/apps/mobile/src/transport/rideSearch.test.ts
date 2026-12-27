import { describe, expect, it } from "vitest";

import { rideFor, rideMoves, rideStage, rideWords, rideTryIsFresh } from "./rideSearch";
import type { RideDetail, RideListItem } from "./types";

const now = Date.parse("2026-12-27T09:00:00Z");
const ride = (over: Partial<RideDetail> = {}) => ({ status: "PENDING_ASSIGNMENT", paymentStatus: "PAID", scheduledDate: "2026-12-27T09:15:00Z", arrivalType: null, driver: null, ...over });

describe("the driver search", () => {
  it("says what is really happening", () => {
    expect(rideStage(ride(), now)).toBe("looking");
    expect(rideStage(ride({ status: "PAYMENT_PENDING", paymentStatus: "UNPAID" }), now)).toBe("unpaid");
    expect(rideStage(ride({ paymentStatus: "PENDING" }), now)).toBe("unpaid");
    expect(rideStage(ride({ status: "PENDING_ADMIN_ASSIGNMENT" }), now)).toBe("team");
    expect(rideStage(ride({ scheduledDate: "2027-01-04T09:00:00Z", arrivalType: "FLIGHT" }), now)).toBe("planned");
    expect(rideStage(ride({ scheduledDate: "2026-12-27T08:59:00Z" }), now)).toBe("late");
    expect(rideStage(ride({ driver: { id: 3, name: "A" }, status: "CONFIRMED" }), now)).toBe("driver");
    expect(rideStage(ride({ status: "CANCELED" }), now)).toBe("over");
  });

  it("asks again only while something can change", () => {
    expect((["looking", "team", "planned", "driver", "late", "unpaid", "over"] as const).filter(rideMoves)).toEqual(["looking", "team"]);
    expect(rideWords("looking", false).line).toContain("10 minutes");
  });
});

describe("the ride of a stay", () => {
  const item = (over: Partial<RideListItem>) => ({ id: 1, status: "PENDING_ASSIGNMENT", scheduledDate: "2027-01-04T09:00:00Z", property: { id: 9, title: "" }, ...over }) as RideListItem;
  const stay = { propertyId: 9, checkIn: "2027-01-04", checkOut: "2027-01-06" };
  it("belongs to the same place and days, and is not cancelled", () => {
    expect(rideFor(stay, [item({ property: { id: 8, title: "" } }), item({ status: "CANCELED" }), item({ id: 5 })])?.id).toBe(5);
    expect(rideFor(stay, [item({ scheduledDate: "2027-02-04T09:00:00Z" })])).toBeNull();
    expect(rideFor({ propertyId: null, checkIn: "2027-01-04" }, [item({})])).toBeNull();
  });
});

describe("rideTryIsFresh", () => {
  const now = Date.parse("2026-12-28T08:00:00Z");
  it("waits only for a payment asked for in the last minutes", () => {
    expect(rideTryIsFresh({ lastTry: "PENDING", triedAt: "2026-12-28T07:58:00Z" }, now)).toBe(true);
    expect(rideTryIsFresh({ lastTry: "PENDING", triedAt: "2026-12-28T07:50:00Z" }, now)).toBe(false);
    expect(rideTryIsFresh({ lastTry: "FAILED", triedAt: "2026-12-28T07:59:00Z" }, now)).toBe(false);
    expect(rideTryIsFresh({ lastTry: null, triedAt: null }, now)).toBe(false);
  });
});
