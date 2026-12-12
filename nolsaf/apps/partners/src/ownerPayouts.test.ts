import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: request }));

import { confirmWithdrawal, loadLegacyPayoutClaims, loadOwnerPayouts, loadPayoutStatement, payoutTotals, savePayoutDestination, startWithdrawal, verifyPayoutDestination } from "./ownerPayouts";

const releases = [
  { stage: "READY", amount: 120_000, inProgressAmount: 20_000 },
  { stage: "ON_HOLD", amount: 75_000 },
  { stage: "WAITING", amount: 25_000 },
];

describe("owner payouts", () => {
  beforeEach(() => request.mockReset());

  it("caps a withdrawal to ready funds after recovery and the daily allowance", () => {
    const ledger = { enabled: true, releases, recoveryDue: 15_000, dailyRemaining: 90_000 } as Parameters<typeof payoutTotals>[0];
    expect(payoutTotals(ledger)).toEqual({ ready: 120_000, onHold: 75_000, unlocking: 25_000, inProgress: 20_000, available: 90_000 });
    expect(payoutTotals({ ...ledger, dailyRemaining: 150_000 }).available).toBe(105_000);
    expect(payoutTotals({ ...ledger, dailyRemaining: undefined }).available).toBe(0);
  });

  it("retains only the masked verified destination selected by payout ordering", async () => {
    const account = { type: "BANK", isActive: true, isVerified: true, isDefault: false };
    request.mockResolvedValueOnce({ enabled: true, releases: [] }).mockResolvedValueOnce({
      accounts: [
        { ...account, id: 3, isDefault: true, isVerified: false, provider: "Bank", accountNumber: "987654321" },
        { ...account, id: 2, provider: "Bank", accountNumber: "987654222" },
        { ...account, id: 1, provider: "Bank", accountNumber: "987654111" },
      ],
    });
    const result = await loadOwnerPayouts("session");
    expect(result.destination).toBe("Bank •••111");
    expect(JSON.stringify(result)).not.toContain("987654");
  });

  it("sends the amount and server-bound proof through the existing API", async () => {
    await startWithdrawal("session", 12_000);
    await confirmWithdrawal("session", "challenge-ref", { code: "123456" });
    expect(request.mock.calls).toEqual([
      ["/api/owner/payouts/withdraw/challenge", { token: "session", method: "POST", body: { amount: 12_000 } }],
      ["/api/owner/payouts/withdraw/confirm", { token: "session", method: "POST", body: { challengeRef: "challenge-ref", code: "123456" } }],
    ]);
  });

  it("requires a verified display name and saves only the server-issued confirmation token", async () => {
    const draft = { payoutPreferred: "BANK", bankName: "Sandbox Bank", bankAccountNumber: "000027" } as const;
    request.mockResolvedValueOnce({ data: { challengeToken: "sample" } });
    await expect(verifyPayoutDestination("session", draft)).rejects.toThrow("did not verify");
    const data = { challengeToken: "sample", expiresAt: new Date(Date.now() + 60000).toISOString(), capabilities: { nameLookupVerified: true }, destination: { type: "BANK" as const, provider: "Sandbox Bank", accountName: "Sandbox Owner", accountNumber: "***027" } };
    request.mockResolvedValueOnce({ ok: true, data });
    await expect(verifyPayoutDestination("session", draft)).resolves.toEqual(data);
    const saved = { ...data.destination, id: 9, isVerified: true };
    request.mockResolvedValueOnce({ ok: true, data: { payoutAccount: saved } }).mockResolvedValueOnce({ ok: true, data: { destination: saved } });
    await expect(savePayoutDestination("session", data.challengeToken, data.destination)).resolves.toEqual(saved);
    expect(request).toHaveBeenNthCalledWith(2, "/api/account/payouts/verify", { token: "session", method: "POST", body: draft });
    expect(request).toHaveBeenNthCalledWith(3, "/api/account/payouts", { token: "session", method: "PUT", body: { challengeToken: "sample" } });
    expect(request).toHaveBeenLastCalledWith("/api/account/payouts/destination", { token: "session" });
  });

  it("keeps legacy claims scoped and uses the owner's statement endpoint", async () => {
    const claim = { id: 1, invoiceNumber: "OINV-1" };
    request.mockResolvedValueOnce({ items: [claim, { id: 2, invoiceNumber: "CINV-2" }], hasMore: true, nextBeforeId: 1 });
    await expect(loadLegacyPayoutClaims("session", true, 3)).resolves.toEqual({ items: [claim], next: 1 });
    const url = new URL(request.mock.calls[0][0], "https://example.test");
    expect(url.searchParams.get("scope")).toBe("legacy");
    expect(url.searchParams.get("status")).toBe("PAID,REJECTED");
    expect(url.searchParams.get("beforeId")).toBe("3");
    await loadPayoutStatement("session", "owner-ref");
    expect(request).toHaveBeenLastCalledWith("/api/owner/invoices/owner-ref", { token: "session" });
  });
});

describe("mobile-money API verification and save readback", () => {
  beforeEach(() => request.mockReset());
  const draft = { payoutPreferred: "MOBILE_MONEY", mobileMoneyProvider: "vodacom", mobileMoneyNumber: "255712345678" } as const;
  const destination = { type: "MOBILE_MONEY", provider: "vodacom", accountName: "PROVIDER RETURNED HOLDER", accountNumber: "********5678" } as const;
  const verified = () => ({ ok: true, data: { challengeToken: "one-use-challenge", expiresAt: new Date(Date.now() + 60000).toISOString(), destination, capabilities: { nameLookupVerified: true } } });
  const saved = { ...destination, id: 12, isVerified: true };
  it("uses only the API holder name, sends the web draft and never sends a typed name on save", async () => {
    request.mockResolvedValueOnce(verified()); const preview = await verifyPayoutDestination("session", draft);
    expect(preview.destination.accountName).toBe(destination.accountName);
    expect(request).toHaveBeenLastCalledWith("/api/account/payouts/verify", { token: "session", method: "POST", body: draft });
    request.mockResolvedValueOnce({ ok: true, data: { payoutAccount: saved } }).mockResolvedValueOnce({ ok: true, data: { destination: saved } });
    await expect(savePayoutDestination("session", preview.challengeToken, preview.destination)).resolves.toEqual(saved);
    expect(request).toHaveBeenNthCalledWith(2, "/api/account/payouts", { token: "session", method: "PUT", body: { challengeToken: "one-use-challenge" } });
  });
  it("rejects missing verification, empty names and malformed or expired challenges", async () => {
    for (const failure of [{ ...verified(), ok: false }, { ok: true, data: { ...verified().data, capabilities: { nameLookupVerified: false } } }, { ok: true, data: { ...verified().data, destination: { ...destination, accountName: " " } } }, { ok: true, data: { ...verified().data, expiresAt: "bad-date" } }, { ok: true, data: { ...verified().data, expiresAt: "2020-01-01T00:00:00Z" } }]) {
      request.mockResolvedValueOnce(failure); await expect(verifyPayoutDestination("session", draft)).rejects.toThrow();
    }
    expect(request.mock.calls.every(([, options]) => options.method === "POST")).toBe(true);
  });
  it("does not claim success for a bare acknowledgement or an unverified account", async () => {
    for (const response of [{ ok: true }, { ok: true, data: { payoutAccount: { ...saved, isVerified: false } } }]) { request.mockResolvedValueOnce(response); await expect(savePayoutDestination("session", "challenge", destination)).rejects.toThrow(/did not confirm/); }
  });
  it("refuses to confirm a saved account that differs from the holder preview", async () => {
    request.mockResolvedValueOnce({ ok: true, data: { payoutAccount: { ...saved, accountName: "DIFFERENT HOLDER" } } }); await expect(savePayoutDestination("session", "challenge", destination)).rejects.toThrow(/does not match/); expect(request).toHaveBeenCalledTimes(1);
  });
  it("requires the active saved record to match the returned account after PUT", async () => {
    request.mockResolvedValueOnce({ ok: true, data: { payoutAccount: saved } }).mockResolvedValueOnce({ ok: true, data: { destination: { ...saved, id: 99 } } }); await expect(savePayoutDestination("session", "challenge", destination)).rejects.toThrow(/could not be confirmed/);
  });
  it("does not retry a save when readback is unavailable", async () => {
    request.mockResolvedValueOnce({ ok: true, data: { payoutAccount: saved } }).mockRejectedValueOnce(new Error("Read unavailable")); await expect(savePayoutDestination("session", "challenge", destination)).rejects.toThrow("Read unavailable"); expect(request.mock.calls.filter(([, options]) => options.method === "PUT")).toHaveLength(1);
  });
});
