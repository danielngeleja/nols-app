import { beforeEach, expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: request }));
import { finishPasswordRecovery, sendRecoveryCode, verifyRecoveryCode } from "./passwordRecovery";
beforeEach(() => { request.mockReset(); });
it("requests recovery for Partners accounts with a normalized email", async () => {
  await sendRecoveryCode(" OWNER@example.com ");
  expect(request).toHaveBeenCalledWith("/api/auth/send-otp", { method: "POST", body: { email: "owner@example.com", role: "RESET", resetApp: "PARTNERS" } });
});
it("uses the verified reset grant instead of a login session", async () => {
  request.mockResolvedValueOnce({ resetToken: "reset-grant", user: { id: 9 } });
  const grant = await verifyRecoveryCode("owner@example.com", "123456");
  expect(grant).toEqual({ userId: 9, token: "reset-grant" });
  expect(request).toHaveBeenCalledWith("/api/auth/verify-otp", { method: "POST", body: { email: "owner@example.com", otp: "123456", role: "RESET", resetApp: "PARTNERS" } });
  request.mockResolvedValueOnce({ ok: true });
  await finishPasswordRecovery(grant.userId, grant.token, "NewPass1!");
  expect(request).toHaveBeenLastCalledWith("/api/auth/reset-password", { method: "POST", body: { userId: 9, token: "reset-grant", password: "NewPass1!" } });
});
it("rejects verification without a reset grant", async () => {
  request.mockResolvedValueOnce({ token: "login-session", user: { id: 9 } });
  await expect(verifyRecoveryCode("owner@example.com", "123456")).rejects.toThrow("Could not verify");
});
it("does not report success when the reset was not accepted", async () => {
  request.mockResolvedValueOnce({ ok: false });
  await expect(finishPasswordRecovery(9, "reset-grant", "NewPass1!")).rejects.toThrow("Could not update");
});
