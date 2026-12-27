import { prisma } from "@nolsaf/prisma";
import { isCustomerRecordReference, matchesCustomerRecordReference } from "./customerBookingReference.js";

/** The guest's own ride by its rd_ reference (or its number, which older app versions send). Null for anyone else's. */
export async function findOwnRide(reference: string, userId: number) {
  let id = /^\d{1,9}$/.test(reference) ? Number(reference) : 0;
  if (!id && isCustomerRecordReference(reference, "ride")) {
    const own = await prisma.transportBooking.findMany({ where: { userId }, select: { id: true } });
    id = own.find((ride) => matchesCustomerRecordReference(reference, "ride", ride.id))?.id ?? 0;
  }
  if (!id) return null;
  const ride = await prisma.transportBooking.findUnique({ where: { id }, select: { id: true, userId: true, status: true, paymentStatus: true, paymentRef: true, amount: true, currency: true, arrivalType: true, scheduledDate: true, updatedAt: true, property: { select: { title: true } } } });
  return ride?.userId === userId ? ride : null;
}
