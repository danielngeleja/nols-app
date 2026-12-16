import { expect, it, vi } from "vitest";
import { loadOperatorPackagePerformance } from "./operatorPackagePerformance";
const now = new Date("2026-12-12T08:00:00Z");
const booking = (createdAt: string, over = {}) => ({ packageId: "safari", createdAt: new Date(createdAt), paidAt: new Date(createdAt), status: "CONFIRMED", paymentStatus: "PAID", currency: "USD", operatorPayoutAmount: 125, ...over });
it("scopes all history and trend queries to this operator and exact approved package ids", async () => {
  const db: any = { tourBooking: { groupBy: vi.fn().mockResolvedValue([]), findMany: vi.fn().mockResolvedValue([]) } };
  await loadOperatorPackagePerformance(db, 42, ["safari"], now);
  for (const call of [...db.tourBooking.groupBy.mock.calls, ...db.tourBooking.findMany.mock.calls]) expect(call[0].where).toMatchObject({ operatorAgentId: 42, packageId: { in: ["safari"] }, OR: [{ paymentStatus: { in: ["PAID","APPROVED","DISBURSED"] } }, { paidAt: { not: null } }] });
  expect(db.tourBooking.groupBy.mock.calls[1][0].where).toMatchObject({ paymentStatus: { in: ["PAID","APPROVED","DISBURSED"] }, status: { notIn: expect.arrayContaining(["CANCELED","CANCELLED","REFUNDED","PENDING_PAYMENT"]) } });
  expect(db.tourBooking.findMany.mock.calls[0][0].where.AND).toEqual([{ OR: [{ createdAt: { gte: new Date("2026-11-14T21:00:00Z"), lt: new Date("2026-12-12T21:00:00Z") } }, { paidAt: { gte: new Date("2026-11-14T21:00:00Z"), lt: new Date("2026-12-12T21:00:00Z") } }] }]);
});
it("counts real received/completed/cancelled bookings and keeps revenue currencies separate", async () => {
  const db: any = { tourBooking: { groupBy: vi.fn().mockResolvedValueOnce([{ packageId: "safari", status: "COMPLETED", _count: { _all: 2 } }, { packageId: "safari", status: "CANCELED", _count: { _all: 1 } }]).mockResolvedValueOnce([{ packageId: "safari", currency: "USD", _sum: { operatorPayoutAmount: "250.50" } }, { packageId: "safari", currency: "TZS", _sum: { operatorPayoutAmount: 500000 } }]), findMany: vi.fn().mockResolvedValue([]) } };
  const data = await loadOperatorPackagePerformance(db, 42, ["safari","beach"], now);
  expect(data.items[0]).toMatchObject({ bookingsReceived: 3, completed: 2, cancelled: 1, revenue: [{ currency: "USD", amount: 250.5 }, { currency: "TZS", amount: 500000 }] });
  expect(data.items[1]).toMatchObject({ key: "beach", bookingsReceived: 0, revenue: [], changePercent: null });
});
it("buckets booking and revenue trends in EAT and excludes refunds/cancellations from revenue", async () => {
  const rows = [booking("2026-11-28T20:59:00Z"), booking("2026-11-28T21:01:00Z"), booking("2026-12-11T21:01:00Z", { status: "REFUNDED", paymentStatus: "REFUNDED" }), booking("2026-12-12T08:00:00Z", { status: "CANCELED" })];
  const db: any = { tourBooking: { groupBy: vi.fn().mockResolvedValue([]), findMany: vi.fn().mockResolvedValue(rows) } };
  const data = await loadOperatorPackagePerformance(db, 42, ["safari"], now), item = data.items[0];
  expect(data.from).toBe("2026-11-29"); expect(data.to).toBe("2026-12-12"); expect(item.previousBookings).toBe(1); expect(item.recentBookings).toBe(3); expect(item.changePercent).toBe(200);
  expect(item.days[0]).toEqual({ date: "2026-11-29", bookings: 1, revenue: [{ currency: "USD", amount: 125 }] });
  expect(item.days[13]).toEqual({ date: "2026-12-12", bookings: 2, revenue: [] }); expect(item.recentRevenue).toEqual([{ currency: "USD", amount: 125 }]);
});
it("does not invent a growth percentage when the prior period has no bookings", async () => {
  const db: any = { tourBooking: { groupBy: vi.fn().mockResolvedValue([]), findMany: vi.fn().mockResolvedValue([booking("2026-12-12T08:00:00Z")]) } };
  expect((await loadOperatorPackagePerformance(db, 42, ["safari"], now)).items[0].changePercent).toBeNull();
});
it("uses actual payment dates for revenue even when the booking was created earlier", async () => {
  const db: any = { tourBooking: { groupBy: vi.fn().mockResolvedValue([]), findMany: vi.fn().mockResolvedValue([booking("2026-01-01T08:00:00Z", { paidAt: new Date("2026-12-12T08:00:00Z") }), booking("2026-12-12T08:00:00Z", { paidAt: null })]) } };
  const item = (await loadOperatorPackagePerformance(db, 42, ["safari"], now)).items[0];
  expect(item.recentBookings).toBe(1); expect(item.days[13].revenue).toEqual([{ currency: "USD", amount: 125 }]);
});
it("does not query other packages when the approved catalogue is empty", async () => { const db: any = { tourBooking: { groupBy: vi.fn(), findMany: vi.fn() } }; expect((await loadOperatorPackagePerformance(db, 42, [], now)).items).toEqual([]); expect(db.tourBooking.groupBy).not.toHaveBeenCalled(); });
it("fails instead of reporting a malformed revenue as zero", async () => { const db: any = { tourBooking: { groupBy: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ packageId: "safari", currency: "USD", _sum: { operatorPayoutAmount: null } }]), findMany: vi.fn().mockResolvedValue([]) } }; await expect(loadOperatorPackagePerformance(db, 42, ["safari"], now)).rejects.toThrow(/incomplete/); });
