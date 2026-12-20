import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  property: { findUnique: vi.fn() },
  booking: { findMany: vi.fn() },
  propertyAvailabilityBlock: { findMany: vi.fn() },
  nrmsRateRestriction: { findMany: vi.fn() },
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("./nrmsAvailability.js", () => ({ getNrmsMarketplaceHolds: async () => [] }));
import { calculateAvailability } from "./availabilityCalculator.js";

describe("marketplace inventory", () => {
  const start = new Date("2027-02-01"), middle = new Date("2027-02-02"), end = new Date("2027-02-03");
  const search = () => calculateAvailability(1, start, end, "Studio", undefined, { marketplace: true });
  beforeEach(() => {
    db.property.findUnique.mockResolvedValue({ id: 1, rentalMode: "NIGHTLY",
      roomsSpec: [{ roomType: "Studio", code: "Studio", rooms: 2 }] });
    db.booking.findMany.mockResolvedValue([]);
    db.propertyAvailabilityBlock.findMany.mockResolvedValue([]);
    db.nrmsRateRestriction.findMany.mockResolvedValue([]);
  });
  it("allows back-to-back use of one room while the other remains sellable", async () => {
    db.booking.findMany.mockResolvedValue([{ checkIn: start, checkOut: middle, roomCode: "Studio", roomsQty: 1 }]);
    db.propertyAvailabilityBlock.findMany.mockResolvedValue([{ startDate: middle, endDate: end, source: "LONG_STAY", roomCode: "Studio" }]);
    expect((await search()).summary).toMatchObject({ totalRooms: 2, totalSellableRooms: 1 });
  });
  it("keeps a whole-home lease out of room-specific search", async () => {
    db.propertyAvailabilityBlock.findMany.mockResolvedValue([{ startDate: start, endDate: end, source: "LONG_STAY", roomCode: null }]);
    expect((await search()).summary.totalSellableRooms).toBe(0);
  });
  it("respects a nightly booking for two rooms", async () => {
    db.booking.findMany.mockResolvedValue([{ checkIn: start, checkOut: end, roomCode: "Studio", roomsQty: 2 }]);
    expect((await search()).summary.totalSellableRooms).toBe(0);
  });
});
