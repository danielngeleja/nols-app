import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  transportBooking: { findMany: vi.fn(), update: vi.fn((args: unknown) => args) },
  auditLog: { findMany: vi.fn(), create: vi.fn((args: unknown) => args) },
  $transaction: vi.fn(async (work: unknown[]) => work),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));

import { rideSearchStarts, startPaidRidesNow } from "./rideNow.js";
import { AUTO_DISPATCH_GRACE_MS, AUTO_DISPATCH_LOOKAHEAD_MS, NOW_RIDE_PICKUP_MS } from "./transportPolicy.js";

const now = new Date("2026-12-27T09:00:00Z");

describe("a ride wanted now", () => {
  beforeEach(() => vi.clearAllMocks());

  it("starts its clock at the payment, not at the booking", async () => {
    db.transportBooking.findMany.mockResolvedValue([{ id: 7, scheduledDate: new Date("2026-12-27T08:50:00Z") }]);
    db.auditLog.findMany.mockResolvedValue([]);
    expect(await startPaidRidesNow([7], now)).toEqual([7]);
    expect(db.transportBooking.update).toHaveBeenCalledWith({ where: { id: 7 }, data: { scheduledDate: new Date("2026-12-27T09:15:00Z") } });
    expect(db.auditLog.create.mock.calls[0][0]).toMatchObject({ data: { entityId: 7, createdAt: now } });
  });

  it("asks only for paid, unassigned rides without a planned arrival", async () => {
    db.transportBooking.findMany.mockResolvedValue([]);
    expect(await startPaidRidesNow([7, 8], now)).toEqual([]);
    expect(db.transportBooking.findMany.mock.calls[0][0].where).toMatchObject({ paymentStatus: "PAID", driverId: null, arrivalType: null, arrivalTime: null, scheduledDate: { lt: new Date("2026-12-27T09:15:00Z") } });
    expect(db.transportBooking.update).not.toHaveBeenCalled();
  });

  it("starts only once when the payment is reported twice", async () => {
    db.transportBooking.findMany.mockResolvedValue([{ id: 7, scheduledDate: now }]);
    db.auditLog.findMany.mockResolvedValue([{ entityId: 7 }]);
    expect(await startPaidRidesNow([7], now)).toEqual([]);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("stays in the search until our team has taken over", () => {
    // The search and the hand-over both look at coming rides only, within the lookahead.
    expect(NOW_RIDE_PICKUP_MS).toBeGreaterThan(AUTO_DISPATCH_GRACE_MS);
    expect(NOW_RIDE_PICKUP_MS).toBeLessThan(AUTO_DISPATCH_LOOKAHEAD_MS);
  });

  it("knows when each search began", async () => {
    db.auditLog.findMany.mockResolvedValue([{ entityId: 7, createdAt: now }, { entityId: null, createdAt: now }]);
    expect([...await rideSearchStarts({ rideIds: [7] })]).toEqual([[7, now]]);
  });
});
