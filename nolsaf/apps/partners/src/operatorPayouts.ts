import { apiRequest } from "@nolsaf/native-ui";
export type AdvanceOffer = { ok: boolean; reason: string | null; opensAt: string | null; fullWindowAt: string | null; inFullWindow: boolean; percentWithoutEvidence: number; availableWithoutEvidence: number; availableWithEvidence: number; alreadyAdvanced: number };
export type Evidence = { description: string; amount: number; evidenceUrl: string };
export type OperatorEarning = { id: string | number; bookingCode: string | null; title: string; currency: string; status: string; payoutStatus: string | null; paymentStatus?: string | null; invoiceStatus?: string | null; invoiceNumber?: string | null; agentEarning: number; budget: number; commissionAmount: number; commissionPercent: number; balanceAmount: number; balanceToYou: number; recoveryDeduction: number; recoveryDeductionExact: boolean; payoutRequestedAt: string | null; payoutApprovedAt: string | null; payoutPaidAt: string | null; claimEligibility: { ok: boolean; reason: string | null; availableAt: string | null }; advance: { offer: AdvanceOffer | null; paid: number; inFlight: number; claims: { id: number; status: string; amount: number; createdAt: string; reason: string | null }[] } };
export type PayoutData = { summary: Record<string, unknown>; items: OperatorEarning[]; payoutPolicy?: { version?: string; standing?: Record<string, unknown> } };
export type OperatorDestination = { id: number; type: "BANK" | "MOBILE_MONEY"; provider: string; accountName: string; accountNumber: string; isVerified: true };
export type ClaimKind = "balance" | "advance";
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const hostedReceipt = (value: string) => { try { const u = new URL(value); return u.protocol === "https:" && u.hostname === "res.cloudinary.com" && !u.username && !u.password; } catch { return false; } };
export function claimAmount(value: string) { return /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value.trim()) && Number.isSafeInteger(Math.round(Number(value) * 100)) ? Number(value) : null; }
export function advanceMaximum(offer: AdvanceOffer, evidence: Evidence[]) { return Math.min(offer.availableWithEvidence, offer.availableWithoutEvidence + evidence.reduce((sum, row) => sum + row.amount, 0)); }
export function claimProblem(item: OperatorEarning, kind: ClaimKind, amount: number | null, evidence: Evidence[], consent: boolean, destination: OperatorDestination | null): string | null {
  if (!destination?.isVerified) return "Add and verify a payout destination first.";
  if (!item.bookingCode?.trim() || !/^[A-Z]{3}$/.test(item.currency)) return "Refresh this trip before submitting a claim.";
  if (!consent) return "Confirm the payout policy and your destination before continuing.";
  if (!item.advance || !finite(item.advance.inFlight)) return "Advance status could not be verified. Refresh the tracker.";
  if (item.advance.inFlight > 0) return "An advance is already being processed for this trip.";
  if (kind === "balance") {
    if (item.claimEligibility?.ok !== true) return "This balance is not eligible yet. Refresh to see the current reason.";
    if (item.payoutRequestedAt || item.payoutApprovedAt || item.payoutPaidAt || ["REQUESTED", "CLAIMED", "VERIFIED", "APPROVED", "PAID", "DISBURSED", "REJECTED"].includes(String(item.payoutStatus).toUpperCase())) return "A balance claim has already been submitted for this trip.";
    if (!finite(item.balanceToYou) || item.balanceToYou < 0) return "The server did not return the claim amount. Refresh first.";
    return null;
  }
  const offer = item.advance.offer;
  if (!offer || offer.ok !== true || !finite(offer.availableWithEvidence) || !finite(offer.availableWithoutEvidence)) return "This trip is not currently eligible for an advance.";
  if (amount == null || !finite(amount) || amount <= 0 || (!Number.isSafeInteger(Math.round(amount * 100)) || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.00001)) return "Enter a positive amount with up to two decimal places.";
  if (evidence.length > 10 || evidence.some(row => row.description.trim().length < 3 || row.description.trim().length > 200 || !finite(row.amount) || row.amount <= 0 || !hostedReceipt(row.evidenceUrl) || row.evidenceUrl.length > 600)) return "Complete every supplier receipt: description, amount and uploaded file.";
  if (amount > advanceMaximum(offer, evidence) + 0.001) return "The amount exceeds the current allowance. Add supplier receipts or reduce the request.";
  return null;
}
export async function fetchOperatorPayouts(token: string): Promise<PayoutData> {
  const r = await apiRequest<{ ok: boolean } & PayoutData>("/api/agent/revenues", { token });
  if (r?.ok !== true || !r.summary || !Array.isArray(r.items) || r.items.some(item => !item || typeof item.title !== "string" || typeof item.currency !== "string" || !item.id)) throw new Error("The payout tracker could not be verified. Refresh before making a claim.");
  return r;
}
export async function fetchOperatorDestination(token: string): Promise<OperatorDestination | null> {
  const r = await apiRequest<{ ok: boolean; data?: { destination?: OperatorDestination | null } }>("/api/account/payouts/destination", { token });
  if (r?.ok !== true || !r.data || !("destination" in r.data)) throw new Error("Your payout destination could not be verified. Refresh before making a claim.");
  const d = r.data.destination;
  if (d == null) return null;
  if (!Number.isSafeInteger(d.id) || d.id <= 0 || d.isVerified !== true || !["BANK", "MOBILE_MONEY"].includes(d.type) || !d.provider || !d.accountNumber || !d.accountName) throw new Error("The server returned incomplete payout details.");
  return d;
}
export function destinationFingerprint(d: OperatorDestination | null) { return d ? [d.id, d.type, d.provider, d.accountName, d.accountNumber].join("|") : ""; }
export function claimFingerprint(item: OperatorEarning, kind: ClaimKind) {
  return JSON.stringify(kind === "balance" ? [item.bookingCode, item.currency, item.balanceToYou, item.balanceAmount, item.recoveryDeduction, item.claimEligibility, item.payoutStatus, item.payoutRequestedAt, item.advance?.inFlight, item.advance?.paid] : [item.bookingCode, item.currency, item.advance]);
}
/** Same POST bodies as web; no automatic retry or fabricated tracker rows. */
export async function submitOperatorClaim(token: string, item: OperatorEarning, kind: ClaimKind, amount: number | null, evidence: Evidence[], destination: OperatorDestination, consent: boolean) {
  const initialProblem = claimProblem(item, kind, amount, evidence, consent, destination);
  if (initialProblem) throw new Error(initialProblem);
  const [fresh, payee] = await Promise.all([fetchOperatorPayouts(token), fetchOperatorDestination(token)]);
  const current = fresh.items.find(row => row.bookingCode?.toUpperCase() === item.bookingCode!.toUpperCase());
  if (!current || destinationFingerprint(destination) !== destinationFingerprint(payee) || claimFingerprint(current, kind) !== claimFingerprint(item, kind)) throw Object.assign(new Error("The trip or payout destination changed. Refresh and review the current details before confirming again."), { requiresRefresh: true });
  const problem = claimProblem(current, kind, amount, evidence, consent, payee);
  if (problem) throw Object.assign(new Error(problem), { requiresRefresh: true });
  try {
    const result = await apiRequest<{ ok?: boolean; bookingCode?: string; payoutStatus?: string; claimedAt?: string; advance?: { id?: number; amount?: number; status?: string; createdAt?: string } }>(kind === "balance" ? "/api/agent/revenues/claim-by-tour-code" : "/api/agent/revenues/claim-advance", { token, method: "POST", body: kind === "balance" ? { tourCode: item.bookingCode!.trim() } : { tourCode: item.bookingCode!.trim(), amount, evidence: evidence.map(row => ({ description: row.description.trim(), amount: row.amount, evidenceUrl: row.evidenceUrl.trim() })) } });
    if (result?.ok !== true || (kind === "balance" ? result.bookingCode?.toUpperCase() !== item.bookingCode!.toUpperCase() || !result.payoutStatus || !result.claimedAt : !Number.isSafeInteger(result.advance?.id) || result.advance?.amount !== amount || !result.advance?.status || !result.advance?.createdAt)) throw new Error("The server did not confirm the claim. Refresh the tracker before trying again.");
    return result;
  } catch (failure) { throw Object.assign(failure instanceof Error ? failure : new Error("Claim submission could not be confirmed. Refresh before trying again."), { requiresRefresh: true }); }
}

/** A payee-provider/read failure must never hide a newer claim decision. */
export async function fetchOperatorTrackingSnapshot(token: string) {
  const [tracking, payee] = await Promise.allSettled([fetchOperatorPayouts(token), fetchOperatorDestination(token)]);
  if (tracking.status === "rejected") throw tracking.reason;
  return { data: tracking.value, destination: payee.status === "fulfilled" ? payee.value : null, destinationError: payee.status === "rejected" ? "Claim tracking is current, but your payout destination could not be checked. Refresh before making another claim." : null };
}
