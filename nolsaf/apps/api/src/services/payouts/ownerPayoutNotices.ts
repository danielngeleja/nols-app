/** In-app notices for a property owner whose payout is slow or did not go through. Paid notices live beside the settlement (ledger.ts). */
import { prisma } from "@nolsaf/prisma";
import type { Disbursement } from "@prisma/client";
import { retentionFields } from "../../lib/auditRetention.js";
import { notifyOwner } from "../../lib/notifications.js";
import { loadOwnerPayoutPolicy } from "./autoLane.js";

/** Payouts that can be owed to a property owner. */
export const OWNER_SOURCES = ["OWNER_INVOICE", "OWNER_WITHDRAWAL", "TENANCY", "EVENT_HIRE"];
const TOLD = "OWNER_PAYOUT_DELAY_TOLD";
const HOUR_MS = 3_600_000;
/** A sent transfer is normally confirmed in minutes. */
const CONFIRM_HOURS = 1;
/** Older open transfers are finance clean-up, not news. */
const LOOK_BACK_MS = 14 * 24 * HOUR_MS;

const money = (amount: unknown, currency: string) => `${currency} ${Math.round(Number(amount)).toLocaleString("en-US")}`;

type Transfer = Pick<Disbursement, "sourceType" | "sourceId" | "amount" | "currency" | "payoutAccountId">;

/** The owner a transfer pays, or null. A hired-event transfer can also be a refund to the client, who is not told here. */
async function ownerPaidBy(transfer: Transfer): Promise<number | null> {
  if (!OWNER_SOURCES.includes(transfer.sourceType)) return null;
  if (transfer.sourceType === "EVENT_HIRE") {
    const event = await prisma.eventHireTransfer.findUnique({ where: { id: transfer.sourceId }, select: { kind: true, payeeUserId: true } });
    return event && ["OWNER_PAYOUT", "DAMAGE_AWARD"].includes(event.kind) ? event.payeeUserId : null;
  }
  return (await prisma.payoutAccount.findUnique({ where: { id: transfer.payoutAccountId }, select: { userId: true } }))?.userId ?? null;
}

/**
 * Tells the owner once per transfer that it is slow: held for a check, waiting
 * past the review target, or sent and not confirmed within the hour. The reason
 * for a check is never shared, only that one is running.
 */
export async function tellOwnersOfDelayedPayouts(now = new Date(), limit = 50): Promise<number> {
  const { reviewAlertHours } = await loadOwnerPayoutPolicy();
  const open = await prisma.disbursement.findMany({
    where: {
      sourceType: { in: OWNER_SOURCES },
      createdAt: { gte: new Date(now.getTime() - LOOK_BACK_MS) },
      OR: [
        { status: "SECURITY_REVIEW" },
        { status: { in: ["REQUESTED", "APPROVED", "BATCHED", "AUTHORIZED"] }, createdAt: { lte: new Date(now.getTime() - reviewAlertHours * HOUR_MS) } },
        { status: { in: ["SUBMITTED", "PROCESSING"] }, submittedAt: { lte: new Date(now.getTime() - CONFIRM_HOURS * HOUR_MS) } },
      ],
    },
    select: { id: true }, orderBy: { id: "asc" },
  });
  if (!open.length) return 0;
  const told = await prisma.auditLog.findMany({
    where: { action: TOLD, entity: "Disbursement", entityId: { in: open.map((row) => row.id) } }, select: { entityId: true },
  });
  const done = new Set(told.map((row) => row.entityId));
  let sent = 0;
  for (const { id } of open.filter((row) => !done.has(row.id)).slice(0, limit)) {
    // Read again: it may have been paid a moment ago.
    const row = await prisma.disbursement.findUnique({
      where: { id }, select: { status: true, amount: true, currency: true, sourceType: true, sourceId: true, payoutAccountId: true },
    });
    if (!row || ["PAID", "FAILED", "RECOVERY_PENDING", "RECOVERED"].includes(row.status)) continue;
    const ownerId = await ownerPaidBy(row);
    // Marked first, so a crash can lose one notice but never repeat it every five minutes.
    await prisma.auditLog.create({
      data: { actorId: null, actorRole: "SYSTEM", action: TOLD, entity: "Disbursement", entityId: id, ...retentionFields("FINANCIAL", now) },
    });
    if (!ownerId) continue;
    await notifyOwner(ownerId, "owner_payout_delayed", {
      amountText: money(row.amount, row.currency), source: row.sourceType,
      stage: ["SUBMITTED", "PROCESSING"].includes(row.status) ? "CONFIRMING" : "CHECKING",
    });
    sent++;
  }
  return sent;
}

/** The transfer failed and finance has to send it again; the owner has nothing to do. */
export async function notifyOwnerPayoutNotSent(transfer: Transfer): Promise<void> {
  const ownerId = await ownerPaidBy(transfer);
  if (ownerId) await notifyOwner(ownerId, "owner_payout_not_sent", { amountText: money(transfer.amount, transfer.currency), source: transfer.sourceType });
}

/** Hired-event money has no receipt flow of its own, so it is announced here. */
export async function notifyEventHirePaid(transfer: Transfer): Promise<void> {
  const ownerId = await ownerPaidBy(transfer);
  if (ownerId) await notifyOwner(ownerId, "owner_payout_event_paid", { amountText: money(transfer.amount, transfer.currency), source: "EVENT_HIRE" });
}
