// apps/api/src/routes/admin.drivers.insights.ts
//
// Driver behaviour score and the printable driver statement.
//
//   GET /api/admin/drivers/insights/:id/behaviour  score, signals, recent events
//   GET /api/admin/drivers/insights/:id/statement  everything the printed statement needs
//
// The score only uses what the platform actually records. Punctuality is not
// scored: TransportBooking has no reliable "arrived at pickup" timestamp, and a
// guessed figure on a driver's record would be worse than none.

import { Router } from "express";
import type { RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth as unknown as RequestHandler, requireRole("ADMIN") as unknown as RequestHandler);

const DAY = 86_400_000;
const WINDOW_DAYS = 90;
const db = prisma as any;

type Signal = {
  key: "completion" | "rating" | "offers" | "compliance";
  label: string;
  weight: number;
  score: number | null; // 0..100, null when there is nothing to measure yet
  value: string;
  detail: string;
};

type BehaviourEvent = { at: string; kind: "cancel" | "low_rating" | "reminder" | "revoke" | "restore"; title: string; detail: string | null };

const num = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

function gradeOf(score: number | null) {
  if (score === null) return { grade: "No data", tone: "neutral" as const };
  if (score >= 85) return { grade: "Excellent", tone: "good" as const };
  if (score >= 70) return { grade: "Good", tone: "good" as const };
  if (score >= 50) return { grade: "Watch", tone: "warn" as const };
  return { grade: "At risk", tone: "bad" as const };
}

/** The cancellation reason the driver gave, from the trip notes. */
function cancelReason(notes: string | null | undefined) {
  const m = String(notes ?? "").match(/Driver cancelled:?\s*([^\n]*)/i);
  return m && m[1]?.trim() ? m[1].trim().slice(0, 200) : null;
}

export async function computeDriverBehaviour(driverId: number) {
  const since = new Date(Date.now() - WINDOW_DAYS * DAY);
  const hasTb = Boolean(db.transportBooking);

  const [completed, cancelledTrips, rated, offers, reminders, licence, user, kycEvents] = await Promise.all([
    hasTb ? safe(() => db.transportBooking.count({ where: { driverId, status: "COMPLETED", scheduledDate: { gte: since } } }), 0) : 0,
    hasTb
      ? safe(() => db.transportBooking.findMany({
          where: { driverId, status: "CANCELED", updatedAt: { gte: since }, notes: { contains: "Driver cancelled" } },
          select: { updatedAt: true, scheduledDate: true, notes: true, paymentStatus: true },
          orderBy: { updatedAt: "desc" },
          take: 50,
        }), [] as any[])
      : [],
    hasTb
      ? safe(() => db.transportBooking.findMany({
          where: { driverId, scheduledDate: { gte: since }, OR: [{ userRating: { not: null } }, { rating: { not: null } }] },
          select: { scheduledDate: true, userRating: true, rating: true, userReview: true, ratingComment: true },
          orderBy: { scheduledDate: "desc" },
          take: 200,
        }), [] as any[])
      : [],
    db.transportBookingOffer
      ? safe(() => db.transportBookingOffer.groupBy({ by: ["status"], where: { driverId, offeredAt: { gte: since } }, _count: { _all: true } }), [] as any[])
      : [],
    db.driverReminder
      ? safe(() => db.driverReminder.findMany({
          where: { driverId, createdAt: { gte: since }, type: { in: ["POLICY_VIOLATION", "SAFETY", "WARNING", "ALERT"] } },
          select: { type: true, message: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: 30,
        }), [] as any[])
      : [],
    db.userDocument
      ? safe(() => db.userDocument.findFirst({
          where: { userId: driverId, type: { in: ["DRIVER_LICENSE", "DRIVING_LICENSE", "LICENSE"] } },
          orderBy: { id: "desc" },
          select: { metadata: true, status: true },
        }), null)
      : null,
    safe(() => prisma.user.findUnique({ where: { id: driverId }, select: { suspendedAt: true } }), null as any),
    db.kycAuditLog
      ? safe(() => db.kycAuditLog.findMany({
          where: { driverId, createdAt: { gte: since }, action: { in: ["revoke", "unrevoke"] } },
          select: { action: true, note: true, createdAt: true },
          orderBy: { createdAt: "desc" },
        }), [] as any[])
      : [],
  ]);

  // 1. Completion: finished trips against trips the driver dropped.
  const cancelled = (cancelledTrips as any[]).length;
  const paidCancelled = (cancelledTrips as any[]).filter((t) => String(t.paymentStatus ?? "").toUpperCase() === "PAID").length;
  const doneOrDropped = Number(completed) + cancelled;
  const completion: Signal = {
    key: "completion",
    label: "Trip completion",
    weight: 35,
    score: doneOrDropped ? Math.round((Number(completed) / doneOrDropped) * 100) : null,
    value: doneOrDropped ? `${completed} of ${doneOrDropped}` : "No trips",
    detail: cancelled
      ? `${cancelled} accepted trip${cancelled === 1 ? "" : "s"} cancelled by the driver${paidCancelled ? `, ${paidCancelled} already paid by the customer` : ""}.`
      : "No accepted trip was cancelled by the driver.",
  };

  // 2. Customer rating.
  const ratings = (rated as any[]).map((r) => num(r.userRating) ?? num(r.rating)).filter((n): n is number => n !== null);
  const avg = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;
  const low = (rated as any[]).filter((r) => (num(r.userRating) ?? num(r.rating) ?? 5) <= 2);
  const rating: Signal = {
    key: "rating",
    label: "Customer rating",
    weight: 30,
    score: avg !== null ? Math.round(((avg - 1) / 4) * 100) : null,
    value: avg !== null ? `${avg.toFixed(1)} / 5` : "No ratings",
    detail: ratings.length
      ? `${ratings.length} rating${ratings.length === 1 ? "" : "s"}${low.length ? `, ${low.length} of them 2 stars or lower` : ", none below 3 stars"}.`
      : "No customer has rated this driver in the period.",
  };

  // 3. Answering trip offers.
  const byStatus: Record<string, number> = {};
  for (const row of offers as any[]) byStatus[String(row.status).toUpperCase()] = Number(row?._count?._all ?? 0);
  const accepted = byStatus.ACCEPTED ?? 0;
  const declined = byStatus.DECLINED ?? 0;
  const expired = byStatus.EXPIRED ?? 0;
  const answered = accepted + declined + expired;
  const offerSignal: Signal = {
    key: "offers",
    label: "Trip offers taken",
    weight: 20,
    score: answered ? Math.round((accepted / answered) * 100) : null,
    value: answered ? `${accepted} of ${answered}` : "No offers",
    detail: answered ? `${declined} declined, ${expired} left to expire.` : "No trip was offered to this driver in the period.",
  };

  // 4. Compliance: warnings on record, licence validity, revocation.
  const violations = (reminders as any[]).filter((r) => ["POLICY_VIOLATION", "SAFETY"].includes(String(r.type).toUpperCase())).length;
  const warnings = (reminders as any[]).length - violations;
  const expiresOn = String((licence as any)?.metadata?.expiresOn ?? (licence as any)?.metadata?.expiresAt ?? "").split("T")[0];
  const licenceExpired = Boolean(expiresOn) && new Date(`${expiresOn}T23:59:59+03:00`).getTime() < Date.now();
  const revoked = Boolean((user as any)?.suspendedAt);
  const complianceScore = revoked ? 0 : Math.max(0, 100 - violations * 25 - warnings * 5 - (licenceExpired ? 40 : 0));
  const compliance: Signal = {
    key: "compliance",
    label: "Rules and documents",
    weight: 15,
    score: complianceScore,
    value: revoked ? "Revoked" : violations || warnings || licenceExpired ? `${violations + warnings} notice${violations + warnings === 1 ? "" : "s"}` : "Clean",
    detail: [
      revoked ? "Access is revoked." : null,
      violations ? `${violations} policy or safety notice${violations === 1 ? "" : "s"}.` : null,
      warnings ? `${warnings} warning${warnings === 1 ? "" : "s"}.` : null,
      licenceExpired ? `Driving licence expired on ${expiresOn}.` : null,
    ].filter(Boolean).join(" ") || "No warnings, licence valid.",
  };

  const signals = [completion, rating, offerSignal, compliance];
  const measured = signals.filter((s) => s.score !== null);
  const tripBased = measured.some((s) => s.key !== "compliance");
  const weightSum = measured.reduce((a, s) => a + s.weight, 0);
  const score = tripBased && weightSum ? Math.round(measured.reduce((a, s) => a + (s.score as number) * s.weight, 0) / weightSum) : null;

  const events: BehaviourEvent[] = [
    ...(cancelledTrips as any[]).map((t) => ({
      at: new Date(t.updatedAt).toISOString(),
      kind: "cancel" as const,
      title: String(t.paymentStatus ?? "").toUpperCase() === "PAID" ? "Cancelled a paid trip" : "Cancelled an accepted trip",
      detail: cancelReason(t.notes),
    })),
    ...low.map((r: any) => ({
      at: new Date(r.scheduledDate).toISOString(),
      kind: "low_rating" as const,
      title: `Rated ${(num(r.userRating) ?? num(r.rating) ?? 0).toFixed(0)} of 5`,
      detail: String(r.userReview ?? r.ratingComment ?? "").trim().slice(0, 200) || null,
    })),
    ...(reminders as any[]).map((r) => ({
      at: new Date(r.createdAt).toISOString(),
      kind: "reminder" as const,
      title: String(r.type).toUpperCase() === "POLICY_VIOLATION" ? "Policy notice" : String(r.type).toUpperCase() === "SAFETY" ? "Safety notice" : "Warning sent",
      detail: String(r.message ?? "").slice(0, 200) || null,
    })),
    ...(kycEvents as any[]).map((k) => ({
      at: new Date(k.createdAt).toISOString(),
      kind: (k.action === "revoke" ? "revoke" : "restore") as BehaviourEvent["kind"],
      title: k.action === "revoke" ? "Access revoked" : "Access restored",
      detail: k.note ? String(k.note).slice(0, 200) : null,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);

  return {
    windowDays: WINDOW_DAYS,
    score,
    ...gradeOf(score),
    signals,
    events,
    counts: { completed: Number(completed), cancelled, paidCancelled, ratings: ratings.length, lowRatings: low.length, offersAccepted: accepted, offersDeclined: declined, offersExpired: expired, violations, warnings },
  };
}

router.get("/:id(\\d+)/behaviour", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const exists = await prisma.user.findFirst({ where: { id, role: "DRIVER" }, select: { id: true } });
    if (!exists) return res.status(404).json({ error: "Driver not found" });
    return res.json(await computeDriverBehaviour(id));
  } catch (err) {
    console.error("GET /admin/drivers/insights/:id/behaviour", err);
    return res.status(500).json({ error: "Could not work out this driver's behaviour" });
  }
});

/**
 * GET /:id/assignments
 * The full trip-assignment history for one driver, from the driver's point of view.
 * Reads AuditLog (every assignment path writes there: driver accepts, admin awards,
 * reassigns and unassigns), not AdminAudit, which only holds admin actions and is
 * filed against the new driver, so a driver who lost a trip never saw it.
 * Driver cancellations are not audited, so they come from the trip itself.
 */
type AssignmentKind = "took" | "offer" | "awarded" | "reassigned_to" | "moved_away" | "removed" | "cancelled";

router.get("/:id(\\d+)/assignments", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const exists = await prisma.user.findFirst({ where: { id, role: "DRIVER" }, select: { id: true } });
    if (!exists) return res.status(404).json({ error: "Driver not found" });

    const logs: any[] = db.auditLog
      ? await safe(() => db.auditLog.findMany({
          where: {
            entity: "TRANSPORT_BOOKING",
            action: "TRANSPORT_ASSIGN_DRIVER",
            OR: [
              { afterJson: { path: "$.driverId", equals: id } },
              { afterJson: { path: "$.unassignedDriverId", equals: id } },
              { afterJson: { path: "$.reassignedFromDriverId", equals: id } },
            ],
          },
          select: { actorId: true, actorRole: true, entityId: true, afterJson: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: 300,
        }), [] as any[])
      : [];

    const cancelled: any[] = db.transportBooking
      ? await safe(() => db.transportBooking.findMany({
          where: { driverId: id, status: "CANCELED", notes: { contains: "Driver cancelled" } },
          select: { id: true, updatedAt: true, notes: true },
          orderBy: { updatedAt: "desc" },
          take: 100,
        }), [] as any[])
      : [];

    const bookingIds = [...new Set([...logs.map((l) => Number(l.entityId)), ...cancelled.map((c) => Number(c.id))].filter((n) => n > 0))];
    const [bookings, offers, actors] = await Promise.all([
      bookingIds.length && db.transportBooking
        ? safe(() => db.transportBooking.findMany({
            where: { id: { in: bookingIds } },
            select: { id: true, tripCode: true, status: true, scheduledDate: true, fromDistrict: true, fromRegion: true, toDistrict: true, toRegion: true, amount: true, driverId: true },
          }), [] as any[])
        : [],
      bookingIds.length && db.transportBookingOffer
        ? safe(() => db.transportBookingOffer.findMany({ where: { driverId: id, bookingId: { in: bookingIds }, status: "ACCEPTED" }, select: { bookingId: true } }), [] as any[])
        : [],
      safe(() => prisma.user.findMany({
        where: { id: { in: [...new Set(logs.map((l) => Number(l.actorId)).filter((n) => n > 0))] } },
        select: { id: true, name: true, email: true },
      }), [] as any[]),
    ]);
    const bookingById = new Map((bookings as any[]).map((b) => [Number(b.id), b]));
    const offerTrips = new Set((offers as any[]).map((o) => Number(o.bookingId)));
    const actorName = (aid: number | null) => {
      const a = (actors as any[]).find((x) => x.id === aid);
      return a ? (a.name || a.email || "Administrator") : "Administrator";
    };

    const trip = (bookingId: number) => {
      const b = bookingById.get(bookingId);
      if (!b) return null;
      return {
        tripCode: b.tripCode ?? null,
        status: b.status,
        scheduledDate: b.scheduledDate,
        from: [b.fromDistrict, b.fromRegion].filter(Boolean).join(", ") || null,
        to: [b.toDistrict, b.toRegion].filter(Boolean).join(", ") || null,
        amount: Number(b.amount ?? 0),
        stillTheirs: Number(b.driverId) === id,
      };
    };

    const events = [
      ...logs.map((l) => {
        const a = (l.afterJson && typeof l.afterJson === "object" ? l.afterJson : {}) as any;
        const bookingId = Number(l.entityId);
        const byAdmin = String(l.actorRole ?? "").toUpperCase() === "ADMIN";
        let kind: AssignmentKind;
        if (a.kind === "UNASSIGN") kind = "removed";
        else if (a.kind === "REASSIGN") kind = Number(a.reassignedFromDriverId) === id ? "moved_away" : "reassigned_to";
        else if (a.kind === "DRIVER_ACCEPT" || !byAdmin) kind = offerTrips.has(bookingId) ? "offer" : "took";
        else kind = "awarded";
        return {
          at: new Date(l.createdAt).toISOString(),
          kind,
          by: byAdmin ? actorName(Number(l.actorId)) : null,
          reason: typeof a.reason === "string" && a.reason.trim() ? a.reason.trim().slice(0, 300) : null,
          trip: trip(bookingId),
        };
      }),
      ...cancelled.map((c) => {
        const m = String(c.notes ?? "").match(/Driver cancelled:?\s*([^\n]*)/i);
        return {
          at: new Date(c.updatedAt).toISOString(),
          kind: "cancelled" as AssignmentKind,
          by: null,
          reason: m && m[1]?.trim() ? m[1].trim().slice(0, 300) : null,
          trip: trip(Number(c.id)),
        };
      }),
    ].sort((x, y) => y.at.localeCompare(x.at));

    const count = (k: AssignmentKind[]) => events.filter((e) => k.includes(e.kind)).length;
    return res.json({
      events,
      counts: {
        tookThemselves: count(["took", "offer"]),
        byAdmin: count(["awarded", "reassigned_to"]),
        lost: count(["removed", "moved_away"]),
        cancelled: count(["cancelled"]),
      },
      admins: new Set(events.map((e) => e.by).filter(Boolean)).size,
    });
  } catch (err) {
    console.error("GET /admin/drivers/insights/:id/assignments", err);
    return res.status(500).json({ error: "Could not load this driver's assignment history" });
  }
});

router.get("/:id(\\d+)/statement", async (req: any, res) => {
  try {
    const id = Number(req.params.id);
    const driver: any = await prisma.user.findFirst({
      where: { id, role: "DRIVER" },
      select: {
        id: true, name: true, email: true, phone: true, createdAt: true, suspendedAt: true,
        kycStatus: true, vehicleType: true, plateNumber: true, licenseNumber: true, isVipDriver: true,
        region: true, district: true, operationArea: true,
      } as any,
    });
    if (!driver) return res.status(404).json({ error: "Driver not found" });

    const hasTb = Boolean(db.transportBooking);
    const [behaviour, trips, lifetime, offers, reminders, kycLogs, audits, me] = await Promise.all([
      computeDriverBehaviour(id),
      hasTb
        ? safe(() => db.transportBooking.findMany({
            where: { driverId: id },
            select: {
              tripCode: true, status: true, scheduledDate: true, fromRegion: true, fromDistrict: true, toRegion: true, toDistrict: true,
              amount: true, currency: true, paymentStatus: true, userRating: true, rating: true, notes: true,
            },
            orderBy: { scheduledDate: "desc" },
            take: 200,
          }), [] as any[])
        : [],
      hasTb
        ? safe(async () => {
            const [all, done, cancelled, earned] = await Promise.all([
              db.transportBooking.count({ where: { driverId: id } }),
              db.transportBooking.count({ where: { driverId: id, status: "COMPLETED" } }),
              db.transportBooking.count({ where: { driverId: id, status: "CANCELED", notes: { contains: "Driver cancelled" } } }),
              db.transportBooking.aggregate({ where: { driverId: id, status: "COMPLETED" }, _sum: { amount: true } }),
            ]);
            return { trips: all, completed: done, driverCancelled: cancelled, tripValue: Number(earned?._sum?.amount ?? 0) };
          }, { trips: 0, completed: 0, driverCancelled: 0, tripValue: 0 })
        : { trips: 0, completed: 0, driverCancelled: 0, tripValue: 0 },
      db.transportBookingOffer
        ? safe(() => db.transportBookingOffer.groupBy({ by: ["status"], where: { driverId: id }, _count: { _all: true } }), [] as any[])
        : [],
      db.driverReminder
        ? safe(() => db.driverReminder.findMany({ where: { driverId: id }, select: { type: true, message: true, createdAt: true, read: true }, orderBy: { createdAt: "desc" }, take: 60 }), [] as any[])
        : [],
      db.kycAuditLog
        ? safe(() => db.kycAuditLog.findMany({ where: { driverId: id, NOT: { action: "field_review" } }, select: { action: true, note: true, createdAt: true, adminId: true }, orderBy: { createdAt: "desc" }, take: 60 }), [] as any[])
        : [],
      safe(() => prisma.adminAudit.findMany({ where: { targetUserId: id }, select: { action: true, createdAt: true, adminId: true }, orderBy: { createdAt: "desc" }, take: 60 }), [] as any[]),
      safe(() => prisma.user.findUnique({ where: { id: Number(req.user?.id) }, select: { name: true, email: true } }), null as any),
    ]);

    const adminIds = [...new Set([...(kycLogs as any[]), ...(audits as any[])].map((l) => l.adminId).filter(Boolean))] as number[];
    const admins = adminIds.length
      ? await safe(() => prisma.user.findMany({ where: { id: { in: adminIds } }, select: { id: true, name: true, email: true } }), [] as any[])
      : [];
    const adminName = (aid: number | null) => (aid ? (admins as any[]).find((a) => a.id === aid)?.name ?? (admins as any[]).find((a) => a.id === aid)?.email ?? "Administrator" : null);

    const offerCounts: Record<string, number> = {};
    for (const row of offers as any[]) offerCounts[String(row.status).toUpperCase()] = Number(row?._count?._all ?? 0);

    return res.json({
      generatedAt: new Date().toISOString(),
      generatedBy: { name: (me as any)?.name ?? null, email: (me as any)?.email ?? null },
      driver,
      lifetime,
      offers: offerCounts,
      behaviour,
      trips: (trips as any[]).map((t) => ({
        tripCode: t.tripCode ?? null,
        status: t.status,
        scheduledDate: t.scheduledDate,
        from: [t.fromDistrict, t.fromRegion].filter(Boolean).join(", ") || null,
        to: [t.toDistrict, t.toRegion].filter(Boolean).join(", ") || null,
        amount: Number(t.amount ?? 0),
        currency: t.currency || "TZS",
        paymentStatus: t.paymentStatus ?? null,
        rating: num(t.userRating) ?? num(t.rating),
        cancelReason: String(t.status).toUpperCase() === "CANCELED" ? cancelReason(t.notes) : null,
      })),
      reminders,
      reviewHistory: (kycLogs as any[]).map((l) => ({ action: l.action, note: l.note, createdAt: l.createdAt, adminName: adminName(l.adminId) })),
      adminActions: (audits as any[]).map((a) => ({ action: a.action, createdAt: a.createdAt, adminName: adminName(a.adminId) })),
    });
  } catch (err) {
    console.error("GET /admin/drivers/insights/:id/statement", err);
    return res.status(500).json({ error: "Could not build this driver's statement" });
  }
});

export default router;
