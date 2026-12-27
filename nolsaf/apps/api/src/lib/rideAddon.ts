/**
 * A ride added to a stay that is already booked and paid. Its price is the same as at
 * booking, it is paid on its own, and no driver is asked before that payment.
 *
 * The rules that keep the money safe:
 *  - the price is worked out here and frozen on the ride; the app's amount is never read
 *  - each try to pay has its own random reference, written down before the provider is asked
 *  - only the provider's own notice settles a ride, and only for the frozen amount
 *  - money for a ride that is already paid or closed is never kept in silence
 */
import { randomBytes } from "node:crypto";
import { prisma } from "@nolsaf/prisma";
import { z } from "zod";
import { isPaymentAmountWithinTolerance } from "./paymentAmount.js";
import { calculateDistance, MAX_RIDE_KM, rideFareAt } from "./rideFare.js";
import { startPaidRidesNow } from "./rideNow.js";

const MINUTE = 60_000, DAY = 86_400_000, EAT = 3 * 3_600_000;
export const RIDE_PAYMENT_REF = /^RDE-[0-9a-f]{16}$/;
/** Links an unpaid ride to its stay. Not the "BOOKING:" of a ride paid inside the stay's bill. */
export const addedRideRef = (bookingId: number) => `ADDRIDE:${bookingId}`;
const paidAlone = (ref: string | null) => String(ref ?? "").startsWith("ADDRIDE:");

export class RideAddonError extends Error {
  constructor(message: string, public readonly status = 409, public readonly code = "ride_not_possible") { super(message); }
}

export const addedRideSchema = z.object({
  booking: z.string().min(1).max(80),
  transportPickupMode: z.enum(["current", "arrival"]),
  transportVehicleType: z.enum(["BODA", "BAJAJI", "CAR", "XL", "PREMIUM"]),
  transportOriginLat: z.number().min(-90).max(90),
  transportOriginLng: z.number().min(-180).max(180),
  transportOriginAddress: z.string().trim().min(1).max(255),
  arrivalType: z.enum(["FLIGHT", "BUS", "TRAIN", "FERRY", "OTHER"]).nullish(),
  arrivalNumber: z.string().trim().max(40).nullish(),
  arrivalTime: z.string().datetime().nullish(),
  pickupLocation: z.string().trim().max(255).nullish(),
}).refine((data) => data.transportPickupMode === "current" || Boolean(data.arrivalType && data.arrivalTime && data.pickupLocation), "An arrival needs its place, its time and where to meet.");
export type AddedRide = z.infer<typeof addedRideSchema>;

type Stay = { status: string; checkIn: Date; checkOut: Date; property: { latitude: unknown; longitude: unknown } | null };

/** The price and pickup time of the ride, or the reason there can be none. */
export function planAddedRide(stay: Stay, ask: AddedRide, now = new Date()): { amount: number; at: Date } {
  if (!["CONFIRMED", "PENDING_CHECKIN", "CHECKED_IN"].includes(stay.status)) throw new RideAddonError("A ride can be added once your stay is paid and until you check out.");
  const lat = Number(stay.property?.latitude), lng = Number(stay.property?.longitude);
  if (stay.property?.latitude == null || stay.property.longitude == null || !Number.isFinite(lat) || !Number.isFinite(lng)) throw new RideAddonError("This stay has no spot on the map yet, so we cannot plan a ride to it.");

  const planned = ask.transportPickupMode === "arrival";
  const at = planned ? new Date(ask.arrivalTime!) : now;
  const firstDay = Math.floor((stay.checkIn.getTime() + EAT) / DAY) * DAY - EAT;
  if (at.getTime() >= stay.checkOut.getTime() + DAY) throw new RideAddonError("That is after your stay ends.", 400, "ride_time");
  if (at.getTime() < firstDay) throw new RideAddonError(planned ? "Choose a day from your check-in day on." : "A ride now is possible from your check-in day on.", 400, "ride_time");
  if (planned && at.getTime() < now.getTime() + 20 * MINUTE) throw new RideAddonError("Choose a later time, so a driver can still get there.", 400, "ride_time");

  const km = calculateDistance({ latitude: ask.transportOriginLat, longitude: ask.transportOriginLng }, { latitude: lat, longitude: lng });
  if (km > MAX_RIDE_KM) throw new RideAddonError(`That place is too far from your stay. We drive up to ${MAX_RIDE_KM} km.`, 400, "ride_too_far");
  return { amount: rideFareAt(km, ask.transportVehicleType, at), at };
}

type Ride = { id: number; status: string; paymentStatus: string | null; paymentRef: string | null; amount: unknown; arrivalType: string | null; scheduledDate: Date; updatedAt: Date };

/** The frozen amount, when the ride may still be paid. */
export function payableRide(ride: Ride, now = new Date()): number {
  if (ride.paymentStatus === "PAID") throw new RideAddonError("This ride is already paid.", 409, "already_paid");
  if (ride.status !== "PAYMENT_PENDING") throw new RideAddonError("This ride is not waiting for a payment.");
  if (!paidAlone(ride.paymentRef)) throw new RideAddonError("This ride is paid together with your stay. Pay for the stay in My Bookings.");
  // The price of a ride now follows the clock, and the guest may have moved since.
  const old = ride.arrivalType ? ride.scheduledDate.getTime() < now.getTime() + 10 * MINUTE : ride.updatedAt.getTime() < now.getTime() - 30 * MINUTE;
  if (old) throw new RideAddonError("The time for this ride has passed. Choose the ride again.", 409, "ride_expired");
  const amount = Math.round(Number(ride.amount));
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new RideAddonError("This ride has no price. Choose it again.");
  return amount;
}

type Try = { provider: "AZAMPAY" | "CORALCOMMERCE"; channel: "MNO" | "CARD"; phone?: string; client?: "app" };

/** Writes the try down before the provider is asked, so even a very quick notice finds its ride. */
export async function startRidePayment(rideId: number, amount: number, how: Try): Promise<string> {
  const paymentRef = `RDE-${randomBytes(8).toString("hex")}`;
  await prisma.paymentEvent.create({ data: {
    provider: how.provider, eventId: `${paymentRef}-INIT`, amount, currency: "TZS", status: "PENDING", paymentChannel: how.channel, phone: how.phone,
    payload: { paymentRef, rideId, ...(how.client ? { client: how.client } : {}) },
  } });
  return paymentRef;
}

export async function failRidePayment(paymentRef: string): Promise<void> {
  await prisma.paymentEvent.updateMany({ where: { eventId: `${paymentRef}-INIT`, status: "PENDING" }, data: { status: "FAILED" } });
}

const RIDE_SELECT = { id: true, amount: true, status: true, paymentStatus: true, paymentRef: true } as const;
export type RidePayment = { id: number; paymentRef: string; paymentStatus: string | null; expected: number };

/** The ride a provider's notice is about: by our reference, or by the ride written on a payment we already know. */
export async function rideOfPayment(paymentRef: unknown, known?: unknown): Promise<RidePayment | null> {
  const told = known && typeof known === "object" ? known as { rideId?: unknown; paymentRef?: unknown } : null;
  const ref = [paymentRef, told?.paymentRef].map((value) => String(value ?? "")).find((value) => RIDE_PAYMENT_REF.test(value));
  if (!ref) return null;
  const start = await prisma.paymentEvent.findUnique({ where: { eventId: `${ref}-INIT` }, select: { payload: true, amount: true } });
  const rideId = Number((start?.payload as { rideId?: unknown } | null)?.rideId);
  if (!start || !Number.isSafeInteger(rideId) || rideId <= 0) return null;
  const ride = await prisma.transportBooking.findUnique({ where: { id: rideId }, select: RIDE_SELECT });
  return ride ? { id: ride.id, paymentRef: ref, paymentStatus: ride.paymentStatus, expected: Math.round(Number(start.amount)) } : null;
}

/** `expected` is what we could take: nothing at all for a ride that is already paid or closed. */
export type RideSettled = { ok: true; first: boolean } | { ok: false; expected: number };

export async function settleRidePayment(input: { rideId: number; paymentRef: string; amount: number; method: string }): Promise<RideSettled> {
  for (let look = 0; look < 2; look++) {
    const ride = await prisma.transportBooking.findUnique({ where: { id: input.rideId }, select: RIDE_SELECT });
    if (!ride) return { ok: false, expected: 0 };
    if (ride.paymentStatus === "PAID" && ride.paymentRef === input.paymentRef) {
      await startPaidRidesNow([ride.id]);
      return { ok: true, first: false };
    }
    if (ride.status !== "PAYMENT_PENDING" || ride.paymentStatus === "PAID" || !paidAlone(ride.paymentRef)) return { ok: false, expected: 0 };
    const expected = Math.round(Number(ride.amount));
    if (!isPaymentAmountWithinTolerance(Math.round(input.amount), expected)) return { ok: false, expected };
    const done = await prisma.transportBooking.updateMany({
      where: { id: ride.id, status: "PAYMENT_PENDING", paymentRef: ride.paymentRef, amount: ride.amount },
      data: { status: "PENDING_ASSIGNMENT", paymentStatus: "PAID", paymentMethod: input.method, paymentRef: input.paymentRef },
    });
    if (done.count) {
      await startPaidRidesNow([ride.id]);
      return { ok: true, first: true };
    }
    // Another notice moved it between our look and our write: look once more.
  }
  throw new Error("ride_payment_changed");
}

const tries = (since: Date) => prisma.paymentEvent.findMany({
  where: { eventId: { startsWith: "RDE-", endsWith: "-INIT" }, createdAt: { gte: since } }, select: { status: true, payload: true, createdAt: true }, orderBy: { id: "desc" }, take: 500,
});

/** Where the last try to pay this ride stands. */
export async function lastRideTry(rideId: number, now = new Date()): Promise<{ status: string; createdAt: Date } | null> {
  const rows = await tries(new Date(now.getTime() - DAY));
  return rows.find((row) => (row.payload as { rideId?: unknown } | null)?.rideId === rideId) ?? null;
}

/** Paid, but the ride never heard of it: the server stopped between writing the payment and settling it. */
export async function settleStrandedRides(now = new Date()): Promise<{ checked: number; settled: number }> {
  const rows = await prisma.paymentEvent.findMany({
    where: { status: "SUCCESS", invoiceId: null, tourBookingId: null, groupBookingId: null, createdAt: { gte: new Date(now.getTime() - 2 * DAY), lt: new Date(now.getTime() - 5 * MINUTE) } },
    select: { id: true, provider: true, amount: true, payload: true }, orderBy: { id: "desc" }, take: 500,
  });
  let checked = 0, settled = 0;
  for (const row of rows) {
    const payload = row.payload as Record<string, any> | null;
    // A payment with a wrong amount already waits for a person.
    if (!payload?.rideId || payload.variance || (row.provider === "AZAMPAY" && payload.webhookVerified !== true)) continue;
    const ride = await rideOfPayment(payload.paymentRef, payload);
    if (!ride || ride.paymentStatus === "PAID") continue;
    checked += 1;
    const done = await settleRidePayment({ rideId: ride.id, paymentRef: ride.paymentRef, amount: Number(row.amount), method: row.provider });
    if (done.ok) settled += 1;
    else console.error(`[payment-reconciliation] Payment ${row.id} does not fit its ride ${ride.id}.`);
  }
  return { checked, settled };
}
