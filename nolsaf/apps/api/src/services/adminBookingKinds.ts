import { prisma } from "@nolsaf/prisma";
import { dayEdge } from "./adminStats.js";

/** One booking on the management Bookings report. No database id and no phone number leaves here. */
export type KindBooking = { ref: string | null; who: string | null; what: string; when: Date | null; amount: number | null; currency: string; status: string; createdAt: Date };

const amount = (value: unknown) => (value == null ? null : Number(value));

/** Transport, long stays and event hire booked in a period (EAT days, both included), newest first. */
export async function getBookingKinds(from: string, to: string) {
  const createdAt = { gte: dayEdge(from, "start"), lte: dayEdge(to, "end") }, orderBy = { createdAt: "desc" as const };
  const [trips, tenancies, events] = await Promise.all([
    prisma.transportBooking.findMany({ where: { createdAt }, orderBy, select: { fromDistrict: true, fromRegion: true, toDistrict: true, toRegion: true, vehicleType: true, scheduledDate: true, amount: true, currency: true, status: true, createdAt: true, user: { select: { name: true } }, property: { select: { title: true } } } }),
    prisma.tenancy.findMany({ where: { createdAt }, orderBy, select: { publicRef: true, moveInDate: true, monthlyRent: true, currency: true, status: true, createdAt: true, tenant: { select: { name: true } }, property: { select: { title: true } } } }),
    prisma.eventHireRequest
      .findMany({ where: { createdAt }, orderBy, select: { reference: true, startsAt: true, status: true, createdAt: true, client: { select: { name: true } }, property: { select: { title: true } }, booking: { select: { reference: true, status: true, total: true, currency: true } } } })
      // Event hire may not be migrated on this database yet: then nothing was booked.
      .catch((err: any) => { if (["P2021", "P2022"].includes(err?.code)) return []; throw err; }),
  ]);
  return {
    transport: trips.map((row): KindBooking => ({
      ref: null, who: row.user?.name ?? null, when: row.scheduledDate, amount: amount(row.amount), currency: row.currency || "TZS", status: row.status, createdAt: row.createdAt,
      what: `${row.fromDistrict || row.fromRegion || "Pick-up"} to ${row.property?.title || row.toDistrict || row.toRegion || "drop-off"}`,
    })),
    longStays: tenancies.map((row): KindBooking => ({ ref: row.publicRef, who: row.tenant?.name ?? null, what: row.property.title, when: row.moveInDate, amount: amount(row.monthlyRent), currency: row.currency, status: row.status, createdAt: row.createdAt })),
    // A request becomes a booking once the client goes to pay; from then on the booking tells the step.
    eventHire: events.map((row): KindBooking => {
      const status = row.booking?.status ?? row.status;
      return { ref: row.booking?.reference ?? row.reference, who: row.client?.name ?? null, what: row.property.title, when: row.startsAt, amount: amount(row.booking?.total), currency: row.booking?.currency ?? "TZS", status: status === "AWAITING_PAYMENT" ? "PAYMENT_PENDING" : status, createdAt: row.createdAt };
    }),
  };
}
