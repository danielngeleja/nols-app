import { prisma } from "@nolsaf/prisma";
import { NOW_RIDE_PICKUP_MS } from "./transportPolicy.js";

const ENTITY = "TRANSPORT_BOOKING";
export const RIDE_NOW_PAID = "TRANSPORT_RIDE_NOW_PAID";

/**
 * A guest who wants a ride "now" gets a pickup time when the booking is made, but
 * drivers are only asked once it is paid. Paying takes minutes, so that time has
 * passed by then and the driver search, which looks at coming rides only, skipped
 * the ride without telling anyone. Its clock starts here, at the payment.
 *
 * Planned rides (with an arrival) and rides whose time is still far enough away
 * keep their time. Safe to call twice: a ride starts only once.
 */
export async function startPaidRidesNow(rideIds: number[], now = new Date()): Promise<number[]> {
  if (!rideIds.length) return [];
  const pickupAt = new Date(now.getTime() + NOW_RIDE_PICKUP_MS);
  const rides = await prisma.transportBooking.findMany({
    where: { id: { in: rideIds }, status: "PENDING_ASSIGNMENT", paymentStatus: "PAID", driverId: null, arrivalType: null, arrivalTime: null, scheduledDate: { lt: pickupAt } },
    select: { id: true, scheduledDate: true },
  });
  if (!rides.length) return [];
  const started = new Set((await prisma.auditLog.findMany({ where: { entity: ENTITY, action: RIDE_NOW_PAID, entityId: { in: rides.map((ride) => ride.id) } }, select: { entityId: true } })).map((row) => row.entityId));
  const waiting = rides.filter((ride) => !started.has(ride.id));
  for (const ride of waiting) {
    // The time and its record go together: the search reads the record to know when it began.
    await prisma.$transaction([
      prisma.transportBooking.update({ where: { id: ride.id }, data: { scheduledDate: pickupAt } }),
      prisma.auditLog.create({ data: { actorRole: "SYSTEM", action: RIDE_NOW_PAID, entity: ENTITY, entityId: ride.id, beforeJson: { scheduledDate: ride.scheduledDate.toISOString() }, afterJson: { scheduledDate: pickupAt.toISOString() }, createdAt: now } }),
    ]);
  }
  return waiting.map((ride) => ride.id);
}

/** When the driver search began for paid "now" rides. Rides not listed began when they were made. */
export async function rideSearchStarts(where: { rideIds?: number[]; since?: Date }): Promise<Map<number, Date>> {
  const rows = await prisma.auditLog.findMany({
    where: { entity: ENTITY, action: RIDE_NOW_PAID, ...(where.rideIds ? { entityId: { in: where.rideIds } } : {}), ...(where.since ? { createdAt: { gte: where.since } } : {}) },
    select: { entityId: true, createdAt: true },
  });
  return new Map(rows.flatMap((row) => row.entityId == null ? [] : [[row.entityId, row.createdAt] as const]));
}
