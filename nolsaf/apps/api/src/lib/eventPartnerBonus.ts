/**
 * The bonus for a sales partner whose owner hosts a sponsored event
 * (docs/SPONSORED_EVENTS_STRATEGY.md, section 9). One per place and event, after
 * its first paid stay for the event is over. Joining alone earns nothing, so
 * empty sign-ups are worth nothing.
 *
 * It becomes an ordinary partner earning: an admin approves it before it can be
 * withdrawn, and it is taken back when the stay is cancelled or refunded.
 */
import { settingsOf } from "./eventProgramme.js";
import {
  CANCELLED_BOOKING_STATUSES, type CommissionAccrualResult, POST_STAY_BUFFER_DAYS,
  attributionOpen, bookingHasOpenCancellation, bookingWasCancelled, createIdempotently, recordAccrualAudit,
} from "./salesCommission.js";
import { type PartnerIdentity, identityOfUser, loadPartnerIdentity, partnerBookedStayReason, partnerOwnsPropertyReason, payoutAccountKey } from "./salesSelfDealing.js";

export const EVENT_BONUS_TYPE = "EVENT_HOST_BONUS";
export const eventBonusKey = (programmeId: number, propertyId: number) => `EVENT_HOST:${programmeId}:${propertyId}`;

const DAY_MS = 86_400_000;
/** Older events are settled. */
const LOOK_BACK_MS = 365 * DAY_MS;
const PER_RUN = 25;
const HOSTS = ["JOINED", "ENDED"];
const EVENT_OFF = ["DECLINED", "DROPPED", "OFF"];

/** The partner signed this place before its owner joined. A claim made later brought nobody to the event. */
export const broughtBefore = (claim: { attributedAt?: Date | null; reassignedAt?: Date | null }, joinedAt: Date) =>
  [claim.attributedAt, claim.reassignedAt].every((at) => !at || new Date(at) <= new Date(joinedAt));

type Stay = { status: string; checkOut: Date | string; cancellationRequests?: Array<{ status: string }> | null };
/** The guest came, left, and the days for a complaint are over. */
export function stayIsOver(stay: Stay, now = new Date()): boolean {
  return ["CHECKED_IN", "CHECKED_OUT"].includes(stay.status) && new Date(stay.checkOut).getTime() + POST_STAY_BUFFER_DAYS * DAY_MS <= now.getTime()
    && !bookingWasCancelled(stay) && !bookingHasOpenCancellation(stay);
}

const STAY = { id: true, status: true, checkOut: true, userId: true, guestPhone: true, user: { select: { email: true, phone: true } }, cancellationRequests: { select: { status: true } } } as const;

/** The first stay that counts: over, and booked by neither the partner nor the owner. */
async function firstRealStay(tx: any, programmeId: number, propertyId: number, people: PartnerIdentity[], now: Date) {
  const orders: any[] = await tx.eventOrder.findMany({ where: { programmeId, propertyId, state: "PAID" }, select: { bookingId: true } });
  const stays: any[] = orders.length ? await tx.booking.findMany({ where: { id: { in: orders.map((o) => o.bookingId) }, propertyId, status: { notIn: CANCELLED_BOOKING_STATUSES } }, orderBy: [{ checkOut: "asc" }, { id: "asc" }], select: STAY }) : [];
  return stays.find((stay) => stayIsOver(stay, now) && !people.some((who) => partnerBookedStayReason(who, stay))) ?? null;
}

export async function accrueEventHostBonus(tx: any, joinId: number, now = new Date()): Promise<CommissionAccrualResult> {
  const row = await tx.eventProgrammeProperty.findUnique({ where: { id: joinId } });
  if (!row || !HOSTS.includes(row.state)) return { created: false, skippedReason: "NOT_JOINED" };
  const sourceKey = eventBonusKey(row.programmeId, row.propertyId), before = await tx.salesCommission.findUnique({ where: { sourceKey } });
  if (before) return { created: false, commission: before };
  const programme = await tx.eventProgramme.findUnique({ where: { id: row.programmeId } }), amount = programme ? settingsOf(programme.settings).partnerBonus : null;
  if (!amount) return { created: false, skippedReason: "NO_BONUS" };
  const event = await tx.salesEvent.findUnique({ where: { id: programme.eventId }, select: { status: true } });
  if (!event || programme.calledOffAt || EVENT_OFF.includes(event.status)) return { created: false, skippedReason: "EVENT_OFF" };

  const claim = await tx.propertySalesAttribution.findUnique({ where: { propertyId_productType: { propertyId: row.propertyId, productType: "MARKETPLACE" } }, include: { contract: true, salesPartner: { select: { userId: true } } } });
  if (!attributionOpen(claim, now) || !broughtBefore(claim, row.joinedAt)) return { created: false, skippedReason: "NO_ACTIVE_ATTRIBUTION" };
  const [partner, owner, account] = await Promise.all([
    loadPartnerIdentity(tx, claim.salesPartnerId), tx.user.findUnique({ where: { id: row.ownerId }, select: { id: true, email: true, phone: true } }),
    tx.payoutAccount.findUnique({ where: { id: row.payoutAccountId }, select: { accountNumber: true } }),
  ]);
  if (!partner || !owner) return { created: false, skippedReason: "PARTNER_UNKNOWN" };
  const stay = await firstRealStay(tx, row.programmeId, row.propertyId, [partner, identityOfUser(owner)], now);
  if (!stay) return { created: false, skippedReason: "NO_STAY_YET" };

  // Kept as a refused earning, so an admin can see why the place paid nobody.
  const key = payoutAccountKey(account?.accountNumber);
  const blockedReason = (await partnerOwnsPropertyReason(tx, partner, row.propertyId)) ?? (key && partner.payoutKeys.has(key) ? "The sales partner is paid into the same account as the property owner." : null);
  const result = await createIdempotently(tx, {
    salesPartnerId: claim.salesPartnerId, propertyId: row.propertyId, attributionId: claim.id, contractId: claim.contractId,
    type: EVENT_BONUS_TYPE, status: blockedReason ? "REVERSED" : "VALIDATING", ...(blockedReason ? { reversedAt: now, reversalReason: blockedReason } : {}),
    sourceKey, sourceBookingId: stay.id, grossAmount: amount, eligibleNetRevenue: amount, commissionRate: 100, commissionAmount: amount, currency: "TZS",
    description: `First stay hosted for ${programme.title}`, earnedAt: now, eligibleAt: now,
  });
  if (result.created) await recordAccrualAudit(tx, result.commission, { sourceKey, type: EVENT_BONUS_TYPE, salesPartnerId: claim.salesPartnerId, propertyId: row.propertyId, amount, ...(blockedReason ? { blockedReason } : {}) });
  return { ...result, partnerUserId: claim.salesPartner.userId };
}

/** Places that hosted and whose partner has not been credited yet. Safe to run again at any time. */
export async function runEventHostBonuses(db: any, options: any, now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - LOOK_BACK_MS);
  const programmes: any[] = (await db.eventProgramme.findMany({ where: { sellingAt: { gte: since }, calledOffAt: null }, select: { id: true, settings: true } })).filter((p: any) => settingsOf(p.settings).partnerBonus);
  if (!programmes.length) return 0;
  const joins: any[] = await db.eventProgrammeProperty.findMany({ where: { programmeId: { in: programmes.map((p) => p.id) }, state: { in: HOSTS } }, select: { id: true, programmeId: true, propertyId: true } });
  if (!joins.length) return 0;
  const keyOf = (j: any) => eventBonusKey(j.programmeId, j.propertyId);
  const [done, orders] = await Promise.all([
    db.salesCommission.findMany({ where: { sourceKey: { in: joins.map(keyOf) } }, select: { sourceKey: true } }),
    db.eventOrder.findMany({ where: { programmeId: { in: programmes.map((p) => p.id) }, propertyId: { in: joins.map((j) => j.propertyId) }, state: "PAID" }, select: { programmeId: true, propertyId: true, bookingId: true } }),
  ]);
  const over: any[] = orders.length ? await db.booking.findMany({ where: { id: { in: orders.map((o: any) => o.bookingId) }, status: { in: ["CHECKED_IN", "CHECKED_OUT"] }, checkOut: { lte: new Date(now.getTime() - POST_STAY_BUFFER_DAYS * DAY_MS) } }, select: { id: true } }) : [];
  const finished = new Set(over.map((b) => b.id)), hosted = new Set(orders.filter((o: any) => finished.has(o.bookingId)).map(keyOf)), credited = new Set(done.map((d: any) => d.sourceKey));
  let made = 0, tried = 0;
  // Places signed by nobody stay in this list, so the starting point moves with the hour and none waits for ever.
  const waiting = joins.filter((j) => hosted.has(keyOf(j)) && !credited.has(keyOf(j))), from = waiting.length ? Math.floor(now.getTime() / 600_000) * PER_RUN % waiting.length : 0;
  for (const join of [...waiting.slice(from), ...waiting.slice(0, from)]) {
    if (tried++ >= PER_RUN) break;
    if ((await db.$transaction((tx: any) => accrueEventHostBonus(tx, join.id, now), options)).created) made += 1;
  }
  return made;
}

export type PartnerPlaceProgress = { stay: "BOOKED" | "DONE" | null; bonus: "CHECKING" | "READY" | "PAID" | "REFUSED" | null; earns: boolean };
/** How far each joined place got, for the partner who signed it. Never how many guests, or what they paid. */
export async function progressOf(db: any, partnerId: number, joins: any[], claims: any[], now = new Date()): Promise<Map<string, PartnerPlaceProgress>> {
  const out = new Map<string, PartnerPlaceProgress>();
  if (!joins.length) return out;
  const keyOf = (j: any) => eventBonusKey(j.programmeId, j.propertyId);
  const [orders, earned] = await Promise.all([
    db.eventOrder.findMany({ where: { programmeId: { in: joins.map((j) => j.programmeId) }, propertyId: { in: joins.map((j) => j.propertyId) }, state: "PAID" }, select: { programmeId: true, propertyId: true, bookingId: true } }),
    db.salesCommission.findMany({ where: { salesPartnerId: partnerId, sourceKey: { in: joins.map(keyOf) } }, select: { sourceKey: true, status: true } }),
  ]);
  const stays: any[] = orders.length ? await db.booking.findMany({ where: { id: { in: orders.map((o: any) => o.bookingId) } }, select: { id: true, status: true, checkOut: true, cancellationRequests: { select: { status: true } } } }) : [];
  const byId = new Map(stays.filter((s) => !bookingWasCancelled(s)).map((s) => [s.id, s]));
  for (const join of joins) {
    const mine = orders.filter((o: any) => keyOf(o) === keyOf(join) && byId.has(o.bookingId)).map((o: any) => byId.get(o.bookingId)!), row = earned.find((e: any) => e.sourceKey === keyOf(join));
    const claim = claims.find((c) => c.propertyId === join.propertyId && c.productType === "MARKETPLACE");
    out.set(keyOf(join), {
      stay: mine.some((s: any) => stayIsOver(s, now)) ? "DONE" : mine.length ? "BOOKED" : null,
      bonus: !row ? null : row.status === "PAID" ? "PAID" : row.status === "AVAILABLE" ? "READY" : ["REVERSED", "CANCELLED"].includes(row.status) ? "REFUSED" : "CHECKING",
      earns: Boolean(claim && broughtBefore(claim, join.joinedAt)),
    });
  }
  return out;
}
