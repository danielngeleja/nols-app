import { beforeEach, expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: request }));
import { fetchOperatorDashboard, fetchOperatorTours, parseOperatorDashboard } from "./operatorHome";
beforeEach(() => request.mockReset());
const counts = { total: 0, active: 0, completed: 0, awaiting: 0, cancelled: 0 };
const dashboard = { counts, completion: null, days: Array.from({ length: 14 }, (_, i) => ({ ...counts, date: `2026-12-${String(i + 1).padStart(2, "0")}` })), from: "2026-12-01", to: "2026-12-14", timezone: "Africa/Dar_es_Salaam" };
it("uses authenticated real API routes and preserves empty-data state", async () => {
  request.mockResolvedValueOnce({ ok: true, dashboard }); expect((await fetchOperatorDashboard("session")).completion).toBeNull();
  expect(request).toHaveBeenCalledWith("/api/agent/home-summary", { token: "session" });
  request.mockResolvedValueOnce({ ok: true, total: 0, items: [] }); expect((await fetchOperatorTours("session", 2)).total).toBe(0);
  expect(request).toHaveBeenLastCalledWith("/api/agent/tour-bookings?page=2&pageSize=20", { token: "session" });
});
it("rejects malformed totals and an invented percentage", () => {
  expect(() => parseOperatorDashboard({ ...dashboard, completion: 70 })).toThrow();
  expect(() => parseOperatorDashboard({ ...dashboard, counts: { ...counts, total: 10 } })).toThrow();
  expect(() => parseOperatorDashboard({ ...dashboard, days: [] })).toThrow();
});
