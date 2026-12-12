import type { OperatorEarning } from "./operatorPayouts";
export type OperatorClaimTarget = { kind: "balance" | "advance"; tourBookingId?: number; bookingCode?: string; advanceId?: number };
const positiveId = (value: unknown) => (typeof value === "number" || typeof value === "string" && /^[1-9]\d*$/.test(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined;
export function operatorClaimNoticeTarget(meta: Record<string, unknown>): OperatorClaimTarget | null {
  const kind = String(meta.notificationKind || meta.kind || "");
  if (!["agent_payout_verified", "agent_payout_approved", "agent_payout_rejected", "agent_payout_disbursed", "agent_advance_approved", "agent_advance_rejected", "agent_balance_claimable"].includes(kind)) return null;
  const advance = kind.startsWith("agent_advance_") || kind === "agent_payout_disbursed" && meta.tranche === "ADVANCE";
  const code = typeof meta.bookingCode === "string" ? meta.bookingCode.trim() : "";
  return { kind: advance ? "advance" : "balance", tourBookingId: positiveId(meta.tourBookingId), bookingCode: code.length >= 2 && code.length <= 80 && !/[\x00-\x1F\x7F]/.test(code) ? code : undefined, ...(advance ? { advanceId: positiveId(meta.advanceId) } : {}) };
}
/** Only resolve against the authenticated operator's API rows; never trust notice amounts/status. */
export function resolveOperatorClaim(items: OperatorEarning[], target: OperatorClaimTarget) {
  if (!target.bookingCode && !target.tourBookingId) return null;
  const matches = items.filter(row => (!target.tourBookingId || String(row.id) === `tb-${target.tourBookingId}`) && (!target.bookingCode || row.bookingCode?.toUpperCase() === target.bookingCode.toUpperCase()));
  if (matches.length !== 1) return null;
  const item = matches[0];
  if (target.kind === "advance" && target.advanceId && !item.advance?.claims.some(row => row.id === target.advanceId)) return null;
  return { item, claims: target.kind === "advance" ? item.advance?.claims.filter(row => !target.advanceId || row.id === target.advanceId) ?? [] : [] };
}
