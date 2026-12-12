import { beforeEach, expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: request }));
import { fetchCodeRequests, recoveryArrivals, requestGuestCode } from "./guestCodeRecovery";
beforeEach(() => { request.mockReset(); });
it("includes a late guest until the Tanzania checkout day ends", () => {
  const row = { bookingReference: "BK-REF", property: "Home", checkIn: "2026-12-01", checkOut: "2026-12-11T12:00:00Z", status: "CONFIRMED" };
  expect(recoveryArrivals([row], new Date("2026-12-11T20:00:00Z"))).toHaveLength(1);
  expect(recoveryArrivals([row], new Date("2026-12-11T21:01:00Z"))).toHaveLength(0);
  expect(recoveryArrivals([{ ...row, status: "CHECKED_IN" }], new Date("2026-12-11T10:00:00Z"))).toHaveLength(0);
});
it.each(["SENT", "NEEDS_REVIEW", "UNREACHABLE"])("retains the server's %s recovery outcome", async status => {
  request.mockResolvedValue({ ok: true, status, message: "Server delivery outcome" });
  expect(await requestGuestCode("session", "BK-REF")).toMatchObject({ status, message: "Server delivery outcome" });
  expect(request).toHaveBeenCalledWith("/api/owner/bookings/BK-REF/request-code", { token: "session", method: "POST" });
});
it("does not invent successful delivery or empty history", async () => {
  request.mockResolvedValue({ ok: true });
  await expect(requestGuestCode("session", "BK-REF")).rejects.toThrow("did not confirm");
  await expect(fetchCodeRequests("session")).rejects.toThrow("unavailable");
});
