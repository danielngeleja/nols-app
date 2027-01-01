/**
 * Partner alerts for new and reversed earnings, for every earning type.
 *
 * Earnings are created in many places (stays, Agency Desk, groups, tours, long
 * stays, regional overrides), some outside the commission worker, so instead of
 * hooking each one the worker sweeps recent rows every run. Each alert carries
 * the earning's opaque reference (commissionRef), and a row is skipped once any
 * alert for it exists, so a partner is told once whatever path created it.
 */
import { earningRef } from "./salesReference.js";

/** How far back each run looks. Several worker runs, so a missed run is caught. */
const WINDOW_MS = 6 * 60 * 60 * 1000;
/** Give an admin's own reversal or rejection alert time to land first. */
const ADMIN_GRACE_MS = 2 * 60 * 1000;
const BATCH = 200;

/** Alerts that already told the partner about an earning, by kind. */
const EARNED_COVERED_BY = new Set(["sales_partner_commission_earned", "sales_referral_released"]);
const REVERSED_COVERED_BY = new Set(["sales_partner_commission_reversed", "sales_referral_rejected"]);

const LABELS: Record<string, string> = {
  NRMS_USAGE: "NRMS subscription",
  MARKETPLACE_BOOKING: "Marketplace booking",
  DISTRIBUTION_REFERRAL: "Collection referral",
  DISTRIBUTION_TOUR: "Collection tour",
  DISTRIBUTION_LONG_STAY: "Collection long stay",
  AGENCY_STAY: "Agency Desk booking",
  AGENCY_GROUP: "Agency Desk group stay",
  AGENCY_TOUR: "Agency Desk tour",
  LONG_STAY_INSPECTION: "Long stay inspection",
  LONG_STAY_TENANCY: "Long stay tenancy",
  REGIONAL_OVERRIDE: "Regional override",
  EVENT_HOST_BONUS: "Event host bonus",
  PERFORMANCE_BONUS: "Performance bonus",
};

export function earningLabel(type: string): string {
  return LABELS[String(type || "").toUpperCase()] || "Earning";
}

type Notify = (userId: number, template: string, data: any) => Promise<unknown>;

export async function sendEarningNotices(db: any, notify: Notify, now = new Date()): Promise<{ earned: number; reversed: number }> {
  const since = new Date(now.getTime() - WINDOW_MS);
  const select = {
    id: true, type: true, commissionAmount: true, currency: true, reversalReason: true,
    salesPartner: { select: { userId: true } },
    property: { select: { title: true } },
  };
  const [earnedRows, reversedRows] = await Promise.all([
    db.salesCommission.findMany({
      where: {
        createdAt: { gte: since },
        type: { not: "MANUAL_ADJUSTMENT" },
        commissionAmount: { gt: 0 },
        // Held rows are announced by the admin's release or rejection instead.
        heldForReviewAt: null,
        status: { notIn: ["REVERSED", "CANCELLED"] },
      },
      orderBy: { createdAt: "asc" },
      take: BATCH,
      select,
    }),
    db.salesCommission.findMany({
      where: {
        status: "REVERSED",
        reversedAt: { gte: since, lte: new Date(now.getTime() - ADMIN_GRACE_MS) },
        type: { not: "MANUAL_ADJUSTMENT" },
        commissionAmount: { gt: 0 },
      },
      orderBy: { reversedAt: "asc" },
      take: BATCH,
      select,
    }),
  ]);
  if (!earnedRows.length && !reversedRows.length) return { earned: 0, reversed: 0 };

  const userIds = [...new Set([...earnedRows, ...reversedRows].map((r: any) => Number(r.salesPartner?.userId)).filter((id) => Number.isInteger(id)))];
  const sent = userIds.length ? await db.notification.findMany({
    where: { userId: { in: userIds }, createdAt: { gte: new Date(since.getTime() - WINDOW_MS) } },
    select: { meta: true },
    take: 5_000,
  }) : [];
  const told = new Map<string, Set<string>>();
  for (const row of sent) {
    const ref = row.meta?.commissionRef;
    const kind = row.meta?.notificationKind;
    if (typeof ref !== "string" || typeof kind !== "string") continue;
    if (!told.has(ref)) told.set(ref, new Set());
    told.get(ref)!.add(kind);
  }
  const alreadyTold = (ref: string, covering: Set<string>) => [...(told.get(ref) || [])].some((kind) => covering.has(kind));

  let earned = 0;
  for (const row of earnedRows) {
    const ref = earningRef(row.id);
    if (!row.salesPartner?.userId || alreadyTold(ref, EARNED_COVERED_BY)) continue;
    await notify(row.salesPartner.userId, "sales_partner_commission_earned", {
      commissionRef: ref,
      stream: earningLabel(row.type),
      amount: Number(row.commissionAmount),
      currency: row.currency,
      propertyName: row.property?.title || null,
      href: "/sales/earnings",
    }).then(() => { earned += 1; }).catch(() => undefined);
  }

  let reversed = 0;
  for (const row of reversedRows) {
    const ref = earningRef(row.id);
    if (!row.salesPartner?.userId || alreadyTold(ref, REVERSED_COVERED_BY)) continue;
    await notify(row.salesPartner.userId, "sales_partner_commission_reversed", {
      commissionRef: ref,
      amount: Number(row.commissionAmount),
      currency: row.currency,
      // Automatic reasons name the record ("Booking #123 was cancelled"); partners never see row ids.
      reason: row.reversalReason ? String(row.reversalReason).replace(/\s*#\d+/g, "") : null,
      href: "/sales/earnings",
    }).then(() => { reversed += 1; }).catch(() => undefined);
  }
  return { earned, reversed };
}
