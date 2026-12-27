import { beforeEach, describe, expect, it, vi } from "vitest";

const { findUnique, create } = vi.hoisted(() => ({ findUnique: vi.fn(), create: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { transportBooking: { findUnique }, notification: { create } } }));
vi.mock("./notifications.js", () => ({ publishUserNotification: vi.fn() }));
vi.mock("./customerBookingReference.js", () => ({ customerRecordReference: () => "rd_x" }));

import { driverNews, tellGuestDriver } from "./rideNotices.js";

const now = Date.parse("2027-01-08T05:00:00Z");

describe("telling the guest about the driver", () => {
  beforeEach(() => { vi.clearAllMocks(); create.mockResolvedValue({ id: 1 }); });

  it("says who comes and when", () => {
    expect(driverNews("found", { scheduledDate: new Date("2027-01-08T07:00:00Z"), name: "Asha", plate: "T 123 ABC" }, now).body)
      .toBe("Asha, plate T 123 ABC, picks you up on Fri 8 Jan, 10:00 EAT. Open the ride to call them.");
    expect(driverNews("changed", { scheduledDate: new Date("2027-01-08T05:10:00Z"), name: null }, now))
      .toEqual({ title: "Your ride has a new driver", body: "Your driver is coming to pick you up. Open the ride to call them." });
  });

  it("writes to the guest of the ride and opens that ride", async () => {
    findUnique.mockResolvedValue({ id: 5, userId: 9, status: "CONFIRMED", scheduledDate: null, driver: { name: "Asha", plateNumber: null, vehiclePlate: null } });
    await tellGuestDriver(5, "found");
    expect(create.mock.calls[0][0].data).toMatchObject({ userId: 9, type: "ride", meta: { action: { screen: "RideDetail", params: { id: 5, ref: "rd_x" } } } });
  });

  it("stays silent when the news is no longer true, and never throws", async () => {
    findUnique.mockResolvedValue({ id: 5, userId: 9, status: "PENDING", scheduledDate: null, driver: null });
    await tellGuestDriver(5, "found");
    expect(create).not.toHaveBeenCalled();
    findUnique.mockRejectedValue(new Error("down"));
    await expect(tellGuestDriver(5, "lost")).resolves.toBeUndefined();
  });
});
