import { expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: request }));
import { confirmOwnerCheckin } from "./api";
it("confirms with the guest-held code as well as the booking id", async () => {
  await confirmOwnerCheckin({ token: "session", bookingId: 41, code: "ABCD1234" });
  expect(request).toHaveBeenCalledWith("/api/owner/bookings/confirm-checkin", expect.objectContaining({ token: "session", method: "POST", body: expect.objectContaining({ bookingId: 41, code: "ABCD1234", consent: expect.objectContaining({ accepted: true }) }) }));
});
