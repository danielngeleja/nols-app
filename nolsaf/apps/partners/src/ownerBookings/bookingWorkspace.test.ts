import { beforeEach, expect, it, vi } from "vitest";
const fetchLane = vi.hoisted(() => vi.fn());
vi.mock("./api", () => ({ fetchOwnerBookingsForLane: fetchLane }));
import { bookingStayLabel, loadBookingWorkspace, recordedOwnerAmount } from "./bookingWorkspace";
beforeEach(() => { fetchLane.mockReset(); });
it("loads each lane once and preserves a partial failure as unavailable", async () => {
  fetchLane.mockImplementation((lane: string) => lane === "checkoutDue" ? Promise.reject(new Error("Departures offline")) : Promise.resolve(lane === "recent" ? [{ id: 1 }] : []));
  const result = await loadBookingWorkspace("session");
  expect(fetchLane).toHaveBeenCalledTimes(5);
  expect(result.lanes.recent).toEqual([{ id: 1 }]);
  expect(result.lanes.checkedIn).toEqual([]);
  expect(result.lanes.checkoutDue).toBeNull();
  expect(result.errors.checkoutDue).toBe("Departures offline");
});
it("preserves zero owner earnings without substituting the gross charge", () => {
  expect(recordedOwnerAmount({ id: 1, totalAmount: 1000, ownerBaseAmount: 0 })).toBe(0);
  expect(recordedOwnerAmount({ id: 1, totalAmount: 1000 })).toBeNull();
  expect(recordedOwnerAmount({ id: 1, ownerBaseAmount: "2,400" })).toBe(2400);
});
it("formats actual stay dates in Tanzania and does not invent missing dates", () => {
  expect(bookingStayLabel(undefined)).toBe("Not recorded");
  expect(bookingStayLabel("2026-12-10T22:00:00Z")).toContain("11 Dec");
});
