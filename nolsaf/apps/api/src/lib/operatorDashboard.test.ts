import { expect, it, vi } from "vitest";
import { loadOperatorDashboard, operatorBookingGroup } from "./operatorDashboard";
it("uses only this operator's paid bookings and buckets actual creation dates in EAT", async () => {
  const db: any = { tourBooking: {
    groupBy: vi.fn().mockResolvedValue([{ status: "COMPLETED", _count: { _all: 2 } }, { status: "CONFIRMED", _count: { _all: 3 } }, { status: "OPERATOR_COMPLETED", _count: { _all: 1 } }, { status: "REFUNDED", _count: { _all: 1 } }]),
    findMany: vi.fn().mockResolvedValue([{ createdAt: new Date("2026-12-10T20:59:00Z"), status: "COMPLETED" }, { createdAt: new Date("2026-12-10T21:01:00Z"), status: "CONFIRMED" }]),
  } };
  const data = await loadOperatorDashboard(db, 42, new Date("2026-12-11T21:30:00Z"));
  expect(data.from).toBe("2026-11-29"); expect(data.to).toBe("2026-12-12"); expect(data.days).toHaveLength(14);
  expect(data.counts).toEqual({ total: 7, completed: 2, active: 3, awaiting: 1, cancelled: 1 }); expect(data.completion).toBe(29);
  expect(data.days.find(d => d.date === "2026-12-10")?.completed).toBe(1);
  expect(data.days.find(d => d.date === "2026-12-11")?.active).toBe(1);
  expect(db.tourBooking.groupBy.mock.calls[0][0].where).toEqual({ operatorAgentId: 42, OR: [{ paymentStatus: "PAID" }, { paidAt: { not: null } }] });
  expect(db.tourBooking.findMany.mock.calls[0][0].where.createdAt).toEqual({ gte: new Date("2026-11-28T21:00:00Z"), lt: new Date("2026-12-12T21:00:00Z") });
});
it("returns real zero buckets with no fabricated completion percentage", async () => {
  const db: any = { tourBooking: { groupBy: vi.fn().mockResolvedValue([]), findMany: vi.fn().mockResolvedValue([]) } };
  const data = await loadOperatorDashboard(db, 9); expect(data.counts.total).toBe(0); expect(data.completion).toBeNull(); expect(data.days.every(day => day.total === 0)).toBe(true);
});
it("does not count operator completion as final guest-confirmed completion", () => {
  expect(operatorBookingGroup("OPERATOR_COMPLETED")).toBe("awaiting"); expect(operatorBookingGroup("COMPLETED")).toBe("completed"); expect(operatorBookingGroup("CANCELLED")).toBe("cancelled");
});
