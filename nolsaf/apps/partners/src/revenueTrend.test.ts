import { beforeEach, describe, expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: request }));
import { buildRevenueTrend, fetchRevenueTrend, revenueTrendWindow } from "./revenueTrend";
import type { OwnerRevenueInvoice } from "./ownerRevenue/types";
const now = new Date("2026-12-11T09:00:00Z");
function invoice(id: number, issuedAt: string, netPayable: number | string, total = 999999): OwnerRevenueInvoice {
  return { id, invoiceNumber: `INV-${id}`, status: "PAID", issuedAt, netPayable, total };
}
beforeEach(() => request.mockReset());
describe("Real owner revenue trend", () => {
  it("uses 28 Tanzania calendar days, including today, regardless of host timezone", () => {
    const window = revenueTrendWindow(new Date("2026-12-10T22:30:00Z"));
    expect(window.days).toHaveLength(28); expect(window.days[27]).toBe("2026-12-11");
    expect(window.from).toBe("2026-11-13T21:00:00.000Z");
    expect(window.to).toBe("2026-12-10T22:30:00.000Z");
  });
  it("buckets real owner net amounts and compares full 14-day totals", () => {
    const trend = buildRevenueTrend([
      invoice(1, "2026-11-20T10:00:00Z", 100),
      invoice(2, "2026-12-01T10:00:00Z", "60"),
      invoice(3, "2026-12-11T08:00:00Z", 90)
    ], now);
    expect(trend.values).toHaveLength(14); expect(trend.values[3]).toBe(60); expect(trend.values[13]).toBe(90);
    expect(trend.total).toBe(150); expect(trend.previousTotal).toBe(100); expect(trend.change).toBe("+50%");
    expect(trend.from).toBe("2026-11-28"); expect(trend.to).toBe("2026-12-11");
  });
  it("treats midnight in Tanzania correctly and fills missing days with zero", () => {
    const trend = buildRevenueTrend([invoice(1, "2026-12-10T21:00:00Z", 80)], now);
    expect(trend.values[13]).toBe(80); expect(trend.values.slice(0, 13)).toEqual(Array(13).fill(0));
  });
  it("does not invent a percentage when the previous period is zero", () => {
    expect(buildRevenueTrend([], now).change).toBe("0%");
    expect(buildRevenueTrend([invoice(1, "2026-12-10T10:00:00Z", 40)], now).change).toBe("New revenue");
    expect(buildRevenueTrend([invoice(2, "2026-11-20T10:00:00Z", 40)], now).change).toBe("-100%");
  });
  it("keeps a genuine zero owner payout rather than substituting the gross invoice amount", () => {
    const trend = buildRevenueTrend([invoice(1, "2026-12-10T10:00:00Z", 0, 100000)], now);
    expect(trend.total).toBe(0);
  });
  it("ignores duplicate records and out-of-window or future invoices", () => {
    const item = invoice(1, "2026-12-10T10:00:00Z", 70);
    const trend = buildRevenueTrend([item, item, invoice(2, "2026-10-10T10:00:00Z", 500), invoice(3, "2026-12-11T20:00:00Z", 500)], now);
    expect(trend.total).toBe(70); expect(trend.previousTotal).toBe(0);
  });
  it("fetches every ledger page with authenticated date filters", async () => {
    request.mockResolvedValueOnce({ items: [invoice(400, "2026-11-20T10:00:00Z", 100)], hasMore: true, nextBeforeId: 400 })
      .mockResolvedValueOnce({ items: [invoice(300, "2026-12-10T10:00:00Z", 120)], hasMore: false });
    const trend = await fetchRevenueTrend("owner-session", now);
    expect(trend.change).toBe("+20%"); expect(request).toHaveBeenCalledTimes(2);
    const first = new URL(request.mock.calls[0][0], "http://localhost");
    expect(first.pathname).toBe("/api/owner/revenue/invoices"); expect(first.searchParams.get("date_from")).toBe("2026-11-13T21:00:00.000Z");
    expect(first.searchParams.get("date_to")).toBe(now.toISOString()); expect(first.searchParams.get("take")).toBe("200");
    expect(request.mock.calls[0][1]).toEqual({ token: "owner-session" });
    expect(new URL(request.mock.calls[1][0], "http://localhost").searchParams.get("beforeId")).toBe("400");
  });
  it("fails instead of plotting partial data when a later page cannot load", async () => {
    request.mockResolvedValueOnce({ items: [invoice(400, "2026-12-10T10:00:00Z", 100)], hasMore: true, nextBeforeId: 400 }).mockRejectedValueOnce(new Error("Offline"));
    await expect(fetchRevenueTrend("session", now)).rejects.toThrow("Offline");
  });
  it("fails safely on broken pagination, malformed payloads, or invalid amounts", async () => {
    request.mockResolvedValueOnce({ items: [], hasMore: true });
    await expect(fetchRevenueTrend("session", now)).rejects.toThrow("completely");
    request.mockResolvedValueOnce({}); await expect(fetchRevenueTrend("session", now)).rejects.toThrow("unavailable");
    expect(() => buildRevenueTrend([invoice(1, "2026-12-10T10:00:00Z", "invalid")], now)).toThrow("invalid payout");
  });
});
