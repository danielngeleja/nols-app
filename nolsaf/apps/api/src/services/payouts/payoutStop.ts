/**
 * May this payout be sent right now?
 *
 * Pausing an owner or a sales partner, and switching automatic payouts off, are
 * the controls someone reaches for when an account may be compromised. They used
 * to be read only when a batch was formed, so a payout already in a batch still
 * went out. Every stage that moves a payout toward AzamPay asks here instead,
 * the last time immediately before the provider call.
 *
 * A stopped payout keeps its state and goes out once the pause is lifted. A read
 * that fails is thrown, never treated as "not paused".
 */
import { prisma } from "@nolsaf/prisma";
import { heldOwnerIds } from "./ownerPayoutControl.js";

export type StopCheck = { id: number; sourceType: string; releaseLane?: string | null; payeeUserId: number };

export const PAYEE_PAUSED = "Payouts to this payee are paused";
export const AUTOMATIC_OFF = "Automatic payouts are switched off";

/** Payout id to the reason it must wait. A payout that may go is not in the map. */
export async function payoutStops(rows: StopCheck[]): Promise<Map<number, string>> {
  const stops = new Map<number, string>();
  if (!rows.length) return stops;

  const salesUserIds = [...new Set(rows.filter((r) => r.sourceType === "SALES_PAYOUT").map((r) => r.payeeUserId))];
  const [owners, partners, settings] = await Promise.all([
    heldOwnerIds([...new Set(rows.map((r) => r.payeeUserId))]),
    salesUserIds.length
      ? prisma.salesPartnerProfile.findMany({ where: { userId: { in: salesUserIds }, payoutHoldAt: { not: null } }, select: { userId: true } })
      : [],
    rows.some((r) => r.releaseLane === "AUTO")
      ? prisma.systemSetting.findUnique({ where: { id: 1 }, select: { autoPayoutEnabled: true } })
      : null,
  ]);
  const pausedPartners = new Set(partners.map((p) => p.userId));

  for (const row of rows) {
    if (owners.has(row.payeeUserId) || (row.sourceType === "SALES_PAYOUT" && pausedPartners.has(row.payeeUserId))) stops.set(row.id, PAYEE_PAUSED);
    else if (row.releaseLane === "AUTO" && !settings?.autoPayoutEnabled) stops.set(row.id, AUTOMATIC_OFF);
  }
  return stops;
}
