/**
 * Approved payouts waiting for a person to form a batch.
 *
 * Admin-lane payouts stop at APPROVED until someone presses "Form batch". That
 * step used to be silent: nothing told finance that approved money was
 * waiting. This keeps exactly one open admin alert while any are waiting,
 * refreshes its totals as more arrive, and resolves it once none are left.
 * Automatic-lane payouts are batched by the release worker, so they are not
 * counted here.
 */
import { prisma } from "@nolsaf/prisma";
import type { Prisma } from "@prisma/client";
import { notifyAdmins } from "../../lib/notifications.js";

export const READY_TO_BATCH_KIND = "payout_ready_to_batch";
const BATCHES_HREF = "/admin/disbursements/batches";

/** Approved, unbatched, waiting for a person (not the automatic lane). */
export const READY_TO_BATCH_WHERE: Prisma.DisbursementWhereInput = {
  status: "APPROVED",
  batchId: null,
  OR: [{ releaseLane: null }, { releaseLane: { not: "AUTO" } }],
};

export type ReadyToBatchSummary = {
  count: number;
  amount: number;
  oldestApprovedAt: Date | null;
};

export async function readyToBatchSummary(): Promise<ReadyToBatchSummary> {
  const row = await prisma.disbursement.aggregate({
    where: READY_TO_BATCH_WHERE,
    _count: { _all: true },
    _sum: { amount: true },
    _min: { approvedAt: true },
  });
  return { count: row._count._all, amount: Number(row._sum.amount ?? 0), oldestApprovedAt: row._min.approvedAt ?? null };
}

export function readyToBatchText(summary: { count: number; amount: number }) {
  const many = summary.count === 1 ? "1 approved payout is" : `${summary.count} approved payouts are`;
  return {
    title: summary.count === 1 ? "Approved payout waiting for a batch" : `${summary.count} approved payouts waiting for a batch`,
    body: `${many} waiting to be batched (TZS ${summary.amount.toLocaleString("en-US")}). Nothing is sent until a batch is formed and released. Form a batch in Disbursements, Batches.`,
  };
}

/**
 * Brings the admin alert in line with what is waiting. Never throws: the
 * payout change that triggered it is already committed.
 */
export async function syncReadyToBatchAlert(actorId: number | null = null): Promise<void> {
  try {
    const summary = await readyToBatchSummary();
    const open = await prisma.notification.findFirst({
      where: {
        userId: null,
        ownerId: null,
        resolvedAt: null,
        meta: { path: "$.notificationKind", equals: READY_TO_BATCH_KIND },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, meta: true },
    });

    if (summary.count === 0) {
      if (open) {
        await prisma.notification.updateMany({
          where: { id: open.id, resolvedAt: null },
          data: { resolvedAt: new Date(), resolvedById: actorId, unread: false, readAt: new Date() },
        });
      }
      return;
    }

    const text = readyToBatchText(summary);
    const data = { count: summary.count, amount: summary.amount, currency: "TZS", href: BATCHES_HREF };
    if (open) {
      const meta = open.meta && typeof open.meta === "object" && !Array.isArray(open.meta) ? (open.meta as Record<string, unknown>) : {};
      // Same alert, current totals, back to unread so the new arrival is seen.
      await prisma.notification.update({
        where: { id: open.id },
        data: { title: text.title, body: text.body, unread: true, readAt: null, meta: { ...meta, ...data } as Prisma.InputJsonValue },
      });
      return;
    }
    await notifyAdmins(READY_TO_BATCH_KIND, data);
  } catch (err) {
    console.error("[payouts] ready-to-batch alert sync failed", err);
  }
}
