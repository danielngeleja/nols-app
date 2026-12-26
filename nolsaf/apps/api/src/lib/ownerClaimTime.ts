import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { retentionFields } from "./auditRetention.js";
import { notifyAdmins } from "./notifications.js";

/** Owners are told an invoice claim is usually paid within this long. Keep the words on the claim pages in step. */
export const OWNER_CLAIM_TARGET_HOURS = 5;

const HOUR_MS = 3_600_000;
const SENT = "OWNER_CLAIM_SENT";
const ALERTED = "OWNER_CLAIM_OVERDUE_ALERTED";
const OPEN = ["REQUESTED", "VERIFIED", "APPROVED", "PROCESSING"];

/** Records when a claim went to NoLSAF. Runs in the transaction that sends it, so the time is never missing. */
export async function recordOwnerClaimSent(tx: Prisma.TransactionClient, ownerId: number, invoiceId: number, now = new Date()): Promise<void> {
  await tx.auditLog.create({
    data: { actorId: ownerId, actorRole: "OWNER", action: SENT, entity: "Invoice", entityId: invoiceId, createdAt: now, ...retentionFields("FINANCIAL", now) },
  });
}

export type OwnerClaimTime = { sentAt: Date | null; late: boolean; nolsafAlerted: boolean };

/** When the claim was sent, whether it is past the target, and whether NoLSAF was alerted. */
export async function ownerClaimTime(invoiceId: number, status: string, now = new Date()): Promise<OwnerClaimTime> {
  const rows = await prisma.auditLog.findMany({
    where: { entity: "Invoice", entityId: invoiceId, action: { in: [SENT, ALERTED] } },
    select: { action: true, createdAt: true }, orderBy: { id: "asc" },
  });
  const sentAt = rows.find((row) => row.action === SENT)?.createdAt ?? null;
  const late = !!sentAt && OPEN.includes(status) && now.getTime() - sentAt.getTime() >= OWNER_CLAIM_TARGET_HOURS * HOUR_MS;
  return { sentAt, late, nolsafAlerted: late && rows.some((row) => row.action === ALERTED) };
}

/** Alerts the admins once for each claim still unpaid past the target. Claims with no recorded sent time are left out. */
export async function alertOverdueOwnerClaims(now = new Date(), limit = 20): Promise<number> {
  const open = await prisma.invoice.findMany({
    where: { invoiceNumber: { startsWith: "OINV-" }, status: { in: OPEN } },
    select: { id: true },
  });
  if (!open.length) return 0;
  const marks = await prisma.auditLog.findMany({
    where: { entity: "Invoice", entityId: { in: open.map((row) => row.id) }, action: { in: [SENT, ALERTED] } },
    select: { action: true, entityId: true, createdAt: true }, orderBy: { id: "asc" },
  });
  const alerted = new Set(marks.filter((row) => row.action === ALERTED).map((row) => row.entityId));
  const cutoff = now.getTime() - OWNER_CLAIM_TARGET_HOURS * HOUR_MS;
  const due = marks.filter((row) => row.action === SENT && !alerted.has(row.entityId) && row.createdAt.getTime() <= cutoff).slice(0, limit);
  let told = 0;
  for (const mark of due) {
    // Paid or refused a moment ago: nothing to chase.
    const claim = await prisma.invoice.findFirst({
      where: { id: mark.entityId!, status: { in: OPEN } },
      select: { id: true, invoiceNumber: true, status: true, total: true, netPayable: true, owner: { select: { name: true, fullName: true } } },
    });
    if (!claim) continue;
    await prisma.auditLog.create({
      data: { actorId: null, actorRole: "SYSTEM", action: ALERTED, entity: "Invoice", entityId: claim.id, ...retentionFields("FINANCIAL", now) },
    });
    await notifyAdmins("owner_payout_claim_overdue", {
      invoiceId: claim.id,
      invoiceNumber: claim.invoiceNumber,
      ownerName: claim.owner?.fullName || claim.owner?.name || null,
      amountText: `TZS ${Math.round(Number(claim.netPayable ?? claim.total)).toLocaleString("en-US")}`,
      hoursWaiting: Math.floor((now.getTime() - mark.createdAt.getTime()) / HOUR_MS),
      waitingFor: { REQUESTED: "the stay to be checked", VERIFIED: "approval", APPROVED: "the money to be released", PROCESSING: "the money to arrive" }[claim.status] ?? "NoLSAF",
      href: "/admin/revenue",
    }).catch(() => {});
    told++;
  }
  return told;
}
