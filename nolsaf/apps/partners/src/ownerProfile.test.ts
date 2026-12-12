import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: request, apiUploadFile: vi.fn() }));

import { authorizeOwnerContact, confirmOwnerContact, normalizeOwnerContact, ownerDocumentStatus, ownerLicenceExpiry, requestOwnerContact, saveOwnerDocument, updateOwnerProfile } from "./ownerProfile";

describe("owner profile sync", () => {
  beforeEach(() => request.mockReset());

  it("normalizes contacts without changing an international number's country code", () => {
    expect(normalizeOwnerContact("phone", "0712 345 678")).toBe("+255712345678");
    expect(normalizeOwnerContact("phone", "+44 7911 123456")).toBe("+447911123456");
    expect(normalizeOwnerContact("phone", "00000")).toBeNull();
    expect(normalizeOwnerContact("email", "  OWNER@EXAMPLE.TEST ")).toBe("owner@example.test");
  });

  it("keeps licence expiry dates consistent with the web and rejects invalid dates", () => {
    const now = new Date("2026-12-09T22:00:00Z");
    expect(ownerLicenceExpiry("10/12/2026", now)).toEqual({ expiresOn: "2026-12-10", expiresAt: "2026-12-10T23:59:59.999Z" });
    expect(ownerLicenceExpiry("09/12/2026", now)).toBeNull();
    expect(ownerLicenceExpiry("31/02/2027", now)).toBeNull();
    const doc = { id: 7, type: "BUSINESS_LICENCE", url: "https://example.test/licence.pdf", status: "APPROVED", metadata: { expiresOn: "2026-12-09" } };
    expect(ownerDocumentStatus(doc, true, now).label).toBe("Expired");
    expect(ownerDocumentStatus({ ...doc, status: "REJECTED" }, true, now).label).toBe("Needs replacement");
    expect(ownerDocumentStatus({ ...doc, type: "TIN_CERTIFICATE" }, false, now).label).toBe("Approved");
  });

  it("sends contact authorization and verification through the shared protected endpoints", async () => {
    request.mockResolvedValueOnce({ data: { stage: "AUTHORIZE_EXISTING", sentTo: "***019" } })
      .mockResolvedValueOnce({ data: { stage: "VERIFY_NEW", sentTo: "o***@example.test" } })
      .mockResolvedValueOnce({ data: { securityCooldownUntil: null } });
    expect((await requestOwnerContact("session", "email", "owner@example.test")).stage).toBe("AUTHORIZE_EXISTING");
    expect((await authorizeOwnerContact("session", "email", "123456")).stage).toBe("VERIFY_NEW");
    await confirmOwnerContact("session", "email", "654321");
    expect(request.mock.calls.map(([path]) => path)).toEqual([
      "/api/account/contact/request-change", "/api/account/contact/authorize-change", "/api/account/contact/confirm-change",
    ]);
  });

  it("writes only edited profile fields and uses the same document record as web", async () => {
    await updateOwnerProfile("session", { tin: "123" });
    await saveOwnerDocument("session", "TIN_CERTIFICATE", "https://example.test/tin.pdf", { uri: "file:///tin.pdf", name: "tin.pdf", type: "application/pdf" });
    expect(request).toHaveBeenNthCalledWith(1, "/api/account/profile", { token: "session", method: "PUT", body: { tin: "123" } });
    expect(request).toHaveBeenNthCalledWith(2, "/api/account/documents", expect.objectContaining({
      method: "PUT", body: expect.objectContaining({ type: "TIN_CERTIFICATE", metadata: expect.not.objectContaining({ expiresOn: expect.anything() }) }),
    }));
  });
});
