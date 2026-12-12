import type { OperatorEarning } from "./operatorPayouts";
export type ClaimStage = "NEW" | "REQUESTED" | "VERIFIED" | "APPROVED" | "REJECTED" | "PAID" | "OTHER";
type BalanceStatus = { payoutStatus?: string | null; paymentStatus?: string | null; invoiceStatus?: string | null; invoiceNumber?: string | null; payoutRequestedAt?: string | null; payoutApprovedAt?: string | null; payoutPaidAt?: string | null };
const raw = (v: unknown) => typeof v === "string" ? v.trim().toUpperCase() : "";
/** Web tracker precedence: customer PAID is never an operator payout. */
export function balanceClaimStage(item: BalanceStatus): ClaimStage {
  const payout = raw(item.payoutStatus), payment = raw(item.paymentStatus), invoice = raw(item.invoiceStatus);
  if ([payout, payment, invoice].includes("REJECTED")) return "REJECTED";
  if (item.payoutPaidAt || payment === "DISBURSED" || ["PAID", "DISBURSED"].includes(payout)) return "PAID";
  if (item.payoutApprovedAt || [payout, payment, invoice].includes("APPROVED")) return "APPROVED";
  if ([payout, payment, invoice].includes("VERIFIED")) return "VERIFIED";
  if (item.payoutRequestedAt || item.invoiceNumber || item.invoiceStatus || ["CLAIMED", "REQUESTED"].includes(payout)) return "REQUESTED";
  return payout && payout !== "NEW" ? "OTHER" : "NEW";
}
export function advanceClaimStage(status: string): ClaimStage {
  const value = raw(status);
  if (["CLAIMED", "REQUESTED"].includes(value)) return "REQUESTED";
  if (["PAID", "DISBURSED"].includes(value)) return "PAID";
  return ["VERIFIED", "APPROVED", "REJECTED"].includes(value) ? value as ClaimStage : "OTHER";
}
export const claimStageLabel = (stage: ClaimStage, serverStatus?: string | null) => ({ NEW: "Not requested", REQUESTED: "Requested", VERIFIED: "Verified", APPROVED: "Approved", REJECTED: "Rejected", PAID: "Paid", OTHER: serverStatus?.trim().replace(/_/g, " ") || "Status unavailable" })[stage];
export function tripMatchesClaimStage(item: OperatorEarning, stage: ClaimStage) { return balanceClaimStage(item) === stage || item.advance?.claims?.some(claim => advanceClaimStage(claim.status) === stage) === true; }
