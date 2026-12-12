import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: vi.fn() }));
import { apiRequest } from "@nolsaf/native-ui";
import { advanceMaximum, claimAmount, claimProblem, fetchOperatorDestination, fetchOperatorTrackingSnapshot, submitOperatorClaim, type OperatorDestination, type OperatorEarning } from "./operatorPayouts";
const request = vi.mocked(apiRequest);
const destination: OperatorDestination = { id: 7, type: "BANK", provider: "Bank", accountName: "Operator", accountNumber: "***123", isVerified: true };
const item = (): OperatorEarning => ({ id: "tb-1", bookingCode: "TOUR123", title: "Safari", currency: "TZS", status: "COMPLETED", payoutStatus: null, agentEarning: 900, budget: 1000, commissionAmount: 100, commissionPercent: 10, balanceAmount: 900, balanceToYou: 900, recoveryDeduction: 0, recoveryDeductionExact: true, payoutRequestedAt: null, payoutApprovedAt: null, payoutPaidAt: null, claimEligibility: { ok: true, reason: null, availableAt: null }, advance: { paid: 0, inFlight: 0, claims: [], offer: { ok: true, reason: null, opensAt: null, fullWindowAt: null, inFullWindow: false, percentWithoutEvidence: 20, availableWithoutEvidence: 180, availableWithEvidence: 600, alreadyAdvanced: 0 } } });
beforeEach(() => request.mockReset());
function preflight(row = item(), payee = destination) { request.mockResolvedValueOnce({ ok: true, summary: {}, items: [row] }).mockResolvedValueOnce({ ok: true, data: { destination: payee } }); }
describe("native operator claims", () => {
  it("accepts only explicit decimal amounts", () => { expect(claimAmount("21.25")).toBe(21.25); for (const bad of ["1e3", "1,000", "1.123", "", "-1"]) expect(claimAmount(bad)).toBeNull(); });
  it("uses server allowance and evidence coverage without a local percentage", () => { const offer = item().advance.offer!; expect(advanceMaximum(offer, [{ description: "Supplier", amount: 90, evidenceUrl: "" }])).toBe(270); expect(advanceMaximum({ ...offer, inFullWindow: true }, [])).toBe(180); });
  it("blocks unpaid eligibility, in-flight advances, missing payees and missing consent before any request", async () => {
    expect(claimProblem(item(), "balance", 900, [], true, null)).toMatch(/verify/);
    expect(claimProblem(item(), "balance", 900, [], false, destination)).toMatch(/policy/);
    const row = item(); row.claimEligibility.ok = false;
    await expect(submitOperatorClaim("token", row, "balance", 900, [], destination, true)).rejects.toThrow(/eligible/); expect(request).not.toHaveBeenCalled();
    row.claimEligibility.ok = true; row.advance.inFlight = 50; expect(claimProblem(row, "advance", 50, [], true, destination)).toMatch(/processed/);
  });
  it("rejects outside receipt links, incomplete evidence and excessive amounts", () => { expect(claimProblem(item(), "advance", 200, [], true, destination)).toMatch(/exceeds/); expect(claimProblem(item(), "advance", 200, [{ description: "Supplier", amount: 100, evidenceUrl: "https://other.test/receipt" }], true, destination)).toMatch(/receipt/); expect(claimProblem(item(), "advance", 1.234, [], true, destination)).toMatch(/decimal/); });
  it("sends the exact strict web balance body after rechecking the account and trip", async () => { preflight(); request.mockResolvedValueOnce({ ok: true, bookingCode: "TOUR123", payoutStatus: "CLAIMED", claimedAt: "2026-12-12T10:00:00Z" }); await submitOperatorClaim("token", item(), "balance", 900, [], destination, true); expect(request).toHaveBeenLastCalledWith("/api/agent/revenues/claim-by-tour-code", { token: "token", method: "POST", body: { tourCode: "TOUR123" } }); });
  it("sends supplier evidence through the same advance endpoint", async () => { const evidence = [{ description: "Supplier receipt", amount: 60, evidenceUrl: "https://res.cloudinary.com/demo/file.pdf" }]; preflight(); request.mockResolvedValueOnce({ ok: true, advance: { id: 33, amount: 200, status: "CLAIMED", createdAt: "2026-12-12T10:00:00Z" } }); await submitOperatorClaim("token", item(), "advance", 200, evidence, destination, true); expect(request).toHaveBeenLastCalledWith("/api/agent/revenues/claim-advance", { token: "token", method: "POST", body: { tourCode: "TOUR123", amount: 200, evidence } }); });
  it("requires a fresh review when the payee or net amount changes", async () => { const changed = item(); changed.balanceToYou = 850; preflight(changed); await expect(submitOperatorClaim("token", item(), "balance", 900, [], destination, true)).rejects.toMatchObject({ requiresRefresh: true }); expect(request).toHaveBeenCalledTimes(2); request.mockReset(); preflight(item(), { ...destination, id: 8 }); await expect(submitOperatorClaim("token", item(), "balance", 900, [], destination, true)).rejects.toMatchObject({ requiresRefresh: true }); expect(request).toHaveBeenCalledTimes(2); });
  it("never retries an ambiguous submission or invents success", async () => { preflight(); request.mockRejectedValueOnce(new Error("Connection lost")); await expect(submitOperatorClaim("token", item(), "balance", 900, [], destination, true)).rejects.toMatchObject({ requiresRefresh: true }); expect(request).toHaveBeenCalledTimes(3); });
  it("treats a failed payee read as unavailable rather than no account", async () => { request.mockResolvedValueOnce({ ok: false }); await expect(fetchOperatorDestination("token")).rejects.toThrow(/verified/); });
});

it("refreshes an approved claim even if the payout account read fails", async () => {
  const approved = item(); approved.payoutStatus = "APPROVED";
  request.mockResolvedValueOnce({ ok: true, summary: {}, items: [approved] }).mockRejectedValueOnce(new Error("Payee read unavailable"));
  const snapshot = await fetchOperatorTrackingSnapshot("token");
  expect(snapshot.data.items[0].payoutStatus).toBe("APPROVED");
  expect(snapshot.destination).toBeNull(); expect(snapshot.destinationError).toMatch(/tracking is current/);
});
it("never replaces a failed tracking read with an empty claims list", async () => {
  request.mockRejectedValueOnce(new Error("Tracker unavailable")).mockResolvedValueOnce({ ok: true, data: { destination } });
  await expect(fetchOperatorTrackingSnapshot("token")).rejects.toThrow("Tracker unavailable");
});
it("reads later rejected and paid decisions from successive real API responses", async () => {
  for (const status of ["CLAIMED", "APPROVED", "REJECTED", "DISBURSED"]) {
    const row = item(); row.payoutStatus = status;
    request.mockResolvedValueOnce({ ok: true, summary: {}, items: [row] }).mockResolvedValueOnce({ ok: true, data: { destination } });
    expect((await fetchOperatorTrackingSnapshot("token")).data.items[0].payoutStatus).toBe(status);
  }
  expect(request.mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
});
