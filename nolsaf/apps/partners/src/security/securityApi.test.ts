import { beforeEach, describe, expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: request }));
import { sendAccountSms2fa, updateAccountSms2fa, changeAccountPassword, fetchAccount2faStatus, provisionAccountTotp, updateAccount2fa, regenerateBackupCodes, fetchAccountSessions, revokeAccountSession, revokeOtherAccountSessions, fetchLoginHistory } from "./securityApi";
beforeEach(() => request.mockReset());
describe("Partners security API contracts", () => {
  it("uses the actual password-change route and preserves forced sign-out", async () => {
    request.mockResolvedValue({ ok: true, data: { forceLogout: true } });
    const result = await changeAccountPassword("session", { currentPassword: "old", newPassword: "new" });
    expect(request).toHaveBeenCalledWith("/api/account/password/change", { method: "POST", token: "session", body: { currentPassword: "old", newPassword: "new" } });
    expect(result.data?.forceLogout).toBe(true);
  });
  it("keeps the new MFA session and one-time recovery codes from enable", async () => {
    request.mockResolvedValue({ token: "rotated-session", backupCodes: ["backup-1"] });
    const result = await updateAccount2fa("old-session", { action: "enable", code: "123456", secret: "test-secret" });
    expect(request).toHaveBeenCalledWith("/api/account/security/2fa", { method: "POST", token: "old-session", body: { type: "totp", action: "enable", code: "123456", secret: "test-secret" } });
    expect(result.token).toBe("rotated-session");
    expect(result.backupCodes).toEqual(["backup-1"]);
  });
  it("uses authenticated status and provisioning routes", async () => {
    request.mockResolvedValue({ totpEnabled: false, smsEnabled: true });
    await fetchAccount2faStatus("session"); await provisionAccountTotp("session");
    expect(request.mock.calls).toEqual([
      ["/api/account/security/2fa", { token: "session" }],
      ["/api/account/security/2fa/provision?type=totp", { token: "session" }]
    ]);
  });
  it("accepts both API recovery-code response formats", async () => {
    request.mockResolvedValueOnce({ data: { backupCodes: ["first"] } }).mockResolvedValueOnce({ backupCodes: ["second"] });
    expect(await regenerateBackupCodes("session", "123456")).toEqual(["first"]);
    expect(await regenerateBackupCodes("session", "123456")).toEqual(["second"]);
    expect(request.mock.calls[0]).toEqual(["/api/account/2fa/codes/regenerate", { token: "session", method: "POST", body: { code: "123456" } }]);
  });
  it("unwraps device and login lists and revokes through the account routes", async () => {
    request.mockResolvedValueOnce({ data: { sessions: [{ id: "device" }] } });
    expect(await fetchAccountSessions("session")).toEqual([{ id: "device" }]);
    request.mockResolvedValueOnce({ records: [{ id: "event" }] });
    expect(await fetchLoginHistory("session")).toEqual([{ id: "event" }]);
    await revokeAccountSession("session", "device"); await revokeOtherAccountSessions("session");
    expect(request).toHaveBeenCalledWith("/api/account/sessions/revoke", { token: "session", method: "POST", body: { sessionId: "device" } });
    expect(request).toHaveBeenCalledWith("/api/account/sessions/revoke-others", { token: "session", method: "POST", body: {} });
  });
});

it("uses the web SMS endpoints and actual delivery timing", async () => {
  request.mockResolvedValueOnce({ ok: true, data: { phoneMasked: "•••123", cooldownUntil: 12345, expiresAt: 34567 } });
  expect(await sendAccountSms2fa("session")).toEqual({ destination: "•••123", cooldownUntil: 12345, expiresAt: 34567 });
  request.mockResolvedValue({ ok: true });
  await updateAccountSms2fa("session", "enable", "123456"); await updateAccountSms2fa("session", "disable", "654321");
  expect(request).toHaveBeenCalledWith("/api/account/2fa/sms/send", { token: "session", method: "POST", body: {} });
  expect(request).toHaveBeenCalledWith("/api/account/2fa/sms/verify", { token: "session", method: "POST", body: { code: "123456" } });
  expect(request).toHaveBeenCalledWith("/api/account/2fa/sms/disable", { token: "session", method: "POST", body: { code: "654321" } });
});
it("rejects malformed status, false acknowledgments and invalid SMS input", async () => {
  request.mockResolvedValue({}); await expect(fetchAccount2faStatus("session")).rejects.toThrow();
  await expect(sendAccountSms2fa("session")).rejects.toThrow();
  await expect(updateAccountSms2fa("session", "enable", "123456")).rejects.toThrow();
  request.mockClear(); await expect(updateAccountSms2fa("session", "disable", "abc")).rejects.toThrow(); expect(request).not.toHaveBeenCalled();
});
