/**
 * closeUnpaidPastGroupStays — background worker
 *
 * expireGroupBookingDeposits only catches offers that carry a depositDueAt.
 * Requests that were never priced, or were assigned without a deadline, stay
 * PENDING or AWAITING_DEPOSIT forever once their dates pass, still holding
 * the owner's rooms and still showing as live on every screen.
 *
 * Once the whole arrival day (East Africa Time) has passed with no deposit,
 * this worker cancels the request, frees the held dates, closes any open
 * owner offers and tells the guest and the assigned owner.
 */
import { prisma } from "@nolsaf/prisma";
import { notifyUser } from "../lib/notifications.js";
import { groupStayHoldNotes } from "../lib/groupStayAvailabilityBlocks.js";
import { groupStayCustomerStatus, recentGroupStayPayment, startOfEatDay, UNPAID_GROUP_STAY_STATUSES } from "../lib/groupStayExpiry.js";
export { startOfEatDay } from "../lib/groupStayExpiry.js";

const DEFAULT_INTERVAL_MS = 30 * 60 * 1000;
const CLOSABLE_STATUSES = UNPAID_GROUP_STAY_STATUSES;
export const CANCEL_REASON = "Closed automatically: the arrival date passed and the deposit was never paid.";

type Candidate = {
  status: string;
  depositPaid: boolean;
  checkIn: Date | null;
  depositDueAt?: Date | null;
  paymentRef: string | null;
  checkoutSessionId: string | null;
  updatedAt: Date;
};

/** True when the stay's arrival day is over, nothing was paid and no payment is still confirming. */
export function shouldCloseUnpaidStay(stay: Candidate, now: Date): boolean {
  if (!CLOSABLE_STATUSES.includes(String(stay.status).toUpperCase())) return false;
  return groupStayCustomerStatus(stay, now) === "CANCELED" && !recentGroupStayPayment(stay, now);
}

export async function closeUnpaidPastGroupStays(now = new Date()): Promise<number> {
  const candidates = await prisma.groupBooking.findMany({
    where: {
      status: { in: CLOSABLE_STATUSES },
      depositPaid: false,
      checkIn: { lt: startOfEatDay(now) },
      OR: [{ status: "PENDING" }, { depositDueAt: null }, { depositDueAt: { gt: now } }],
    },
    select: {
      id: true,
      status: true,
      depositPaid: true,
      checkIn: true,
      depositDueAt: true,
      paymentRef: true,
      checkoutSessionId: true,
      updatedAt: true,
      userId: true,
      assignedOwnerId: true,
      confirmedPropertyId: true,
      toRegion: true,
      toDistrict: true,
    },
    take: 200,
  });

  let closed = 0;
  for (const stay of candidates) {
    if (!shouldCloseUnpaidStay(stay, now)) continue;
    try {
      const closedThisStay = await prisma.$transaction(async (tx) => {
        const result = await tx.groupBooking.updateMany({
          where: { id: stay.id, status: stay.status, depositPaid: false, updatedAt: stay.updatedAt },
          data: { status: "CANCELED", cancelReason: CANCEL_REASON, canceledAt: now, isOpenForClaims: false },
        });
        if (!result.count) return false;
        if (stay.confirmedPropertyId) {
          await tx.propertyAvailabilityBlock.deleteMany({
            where: { propertyId: stay.confirmedPropertyId, source: "GROUP_STAY", notes: groupStayHoldNotes(stay.id) },
          });
        }
        await tx.groupBookingClaim.updateMany({
          where: { groupBookingId: stay.id, status: { in: ["PENDING", "REVIEWING"] } },
          data: { status: "REJECTED", reviewedAt: now },
        });
        return true;
      });
      if (!closedThisStay) continue;
      closed += 1;

      await prisma.groupBookingMessage.create({
        data: {
          groupBookingId: stay.id,
          senderRole: "SYSTEM",
          senderName: "System",
          messageType: "Auto-Closed",
          body: CANCEL_REASON,
          isInternal: true,
        },
      }).catch(() => {});

      const destination = [stay.toDistrict, stay.toRegion].filter(Boolean).join(", ");
      await notifyUser(stay.userId, "group_stay_update", {
        title: "Group stay request closed",
        body: `Your group stay${destination ? ` to ${destination}` : ""} was closed because the arrival date passed and the deposit was not paid. You can send a new request any time.`,
        groupBookingId: stay.id,
      }).catch(() => {});

      if (stay.assignedOwnerId) {
        await notifyUser(stay.assignedOwnerId, "group_stay_update", {
          title: "Group stay closed, dates released",
          body: `A group stay${destination ? ` in ${destination}` : ""} was closed because the guest never paid the deposit and the arrival date has passed. Any rooms held for it are free again.`,
          groupBookingId: stay.id,
        }).catch(() => {});
      }

      console.log(`[closeUnpaidPastGroupStays] Closed group booking #${stay.id}`);
    } catch (err: any) {
      console.error(`[closeUnpaidPastGroupStays] Failed on #${stay.id}:`, err?.message || err);
    }
  }
  return closed;
}

export function startCloseUnpaidPastGroupStays({ intervalMs = DEFAULT_INTERVAL_MS }: { intervalMs?: number } = {}): void {
  void closeUnpaidPastGroupStays().catch((err) => console.error("[closeUnpaidPastGroupStays] Startup run failed:", err?.message));
  setInterval(() => {
    void closeUnpaidPastGroupStays().catch((err) => console.error("[closeUnpaidPastGroupStays] Run failed:", err?.message));
  }, intervalMs);
  console.log(`[closeUnpaidPastGroupStays] Started, every ${intervalMs / 60000} min`);
}
