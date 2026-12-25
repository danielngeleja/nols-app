// apps/api/src/lib/customersSheet.ts
//
// One rule for what "verified", "booked" and "paid" mean for a customer, shared
// by the customers list, its filters and the figures on the dashboard.
import type { PrismaClient } from "@prisma/client";
import { DELETED, HERE, lastMonths } from "./ownersSheet.js";

/** A stay the guest paid for. NEW is an attempt; cancelled is not a stay. The Travellers page counts the same. */
export const PAID_STAY = ["CONFIRMED", "PENDING_CHECKIN", "CHECKED_IN", "CHECKED_OUT"];
/** Any service counts, not only stays, and an unpaid try is still a booking made. */
const SERVICES = ["bookings", "tourBookings", "groupBookings", "transportBookingsAsCustomer"] as const;
const BOOKED = { OR: SERVICES.map((name) => ({ [name]: { some: {} } })) }, NOT_BOOKED = { AND: SERVICES.map((name) => ({ [name]: { none: {} } })) };
const VERIFIED = { OR: [{ emailVerifiedAt: { not: null } }, { phoneVerifiedAt: { not: null } }] }, NOT_VERIFIED = { emailVerifiedAt: null, phoneVerifiedAt: null };
const PAID = { bookings: { some: { status: { in: PAID_STAY } } } };
/** Every customer is in exactly one: paid for a stay, booked something without a paid stay, or never booked. */
export const STAGES = ["PAID", "TRIED", "NEVER"] as const;
export type CustomerStage = (typeof STAGES)[number];
const STAGE: Record<CustomerStage, object> = { PAID, TRIED: { AND: [BOOKED, { NOT: PAID }] }, NEVER: NOT_BOOKED };
export const stageWhere = (stage: CustomerStage) => STAGE[stage];
/** Which part of each stage one page shows, when the stages follow each other. */
export function stagePages(counts: Record<CustomerStage, number>, skip: number, take: number) {
  const parts: Array<{ stage: CustomerStage; skip: number; take: number }> = [];
  for (const stage of STAGES) {
    const here = Math.min(take, Math.max(0, counts[stage] - skip));
    if (here > 0) parts.push({ stage, skip, take: here });
    skip = Math.max(0, skip - counts[stage]); take -= here;
  }
  return parts;
}
const STOPPED = { OR: [{ suspendedAt: { not: null } }, { isDisabled: true }] };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const dayStart = (value: unknown) => { const day = text(value), at = /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T00:00:00+03:00`) : null; return at && !Number.isNaN(+at) ? at : null; };

/** The extra conditions a customer filter adds. An unknown value adds none. */
export function customerFilters(query: Record<string, unknown>): object[] {
  const all: object[] = [], verified = text(query.verified), booked = text(query.booked), from = dayStart(query.from), to = dayStart(query.to);
  if (verified === "yes") all.push(VERIFIED); else if (verified === "no") all.push(NOT_VERIFIED);
  if (booked === "yes") all.push(BOOKED); else if (booked === "no") all.push(NOT_BOOKED);
  const stage = STAGES.find((key) => key === text(query.stage));
  if (stage) all.push(STAGE[stage]);
  if (from) all.push({ createdAt: { gte: from } });
  if (to) all.push({ createdAt: { lt: new Date(+to + 86_400_000) } });
  return all;
}

export function customersOrder(query: Record<string, unknown>) {
  const dir = text(query.sortDir) === "asc" ? "asc" as const : "desc" as const, last = { id: "desc" as const };
  switch (text(query.sortBy)) {
    case "name": return [{ name: dir }, last];
    case "bookings": return [{ bookings: { _count: dir } }, last];
    default: return [{ createdAt: dir }, last];
  }
}

/** Typed on the real tables, so a question the database would refuse does not compile. */
type Db = Pick<PrismaClient, "user" | "booking" | "tourBooking" | "groupBooking" | "transportBooking">;
/** Every figure on the customers dashboard. One that cannot be read is an error, never a zero. */
export async function customersPicture(db: Db, now = new Date()) {
  const count = (...more: object[]) => db.user.count({ where: { AND: [{ role: "CUSTOMER" }, ...more] } });
  const since = (days: number) => ({ createdAt: { gte: new Date(+now - days * 86_400_000) } }), theirs = { user: { is: { role: "CUSTOMER" } } };
  const [totalCustomers, verified, incomplete, suspended, deleted, booked, email, phone, twoStep, newCustomersLast7Days, newCustomersLast30Days] = await Promise.all([
    count(), count(VERIFIED), count({ registrationStatus: "INCOMPLETE" }), count(STOPPED, HERE), count(DELETED), count(BOOKED), count({ emailVerifiedAt: { not: null } }), count({ phoneVerifiedAt: { not: null } }), count({ twoFactorEnabled: true }), count(since(7)), count(since(30)),
  ]);
  const [byStatus, travellers, tours, groups, rides, recent, months] = await Promise.all([
    db.booking.groupBy({ by: ["status"], where: theirs, _count: { _all: true }, _sum: { totalAmount: true } }),
    db.booking.groupBy({ by: ["userId"], where: { ...theirs, status: { in: PAID_STAY } }, _count: { _all: true } }),
    db.tourBooking.count({ where: { customerId: { not: null } } }), db.groupBooking.count(), db.transportBooking.count(),
    db.user.findMany({ where: { AND: [{ role: "CUSTOMER" }, HERE] }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, name: true, email: true, phone: true, createdAt: true, emailVerifiedAt: true, phoneVerifiedAt: true } }),
    Promise.all(lastMonths(now).map(async (month) => ({ ...month, count: await count(...customerFilters(month)) }))),
  ]);
  const stays: Record<string, number> = {};
  let staysTotal = 0, paidForStays = 0;
  for (const row of byStatus) {
    stays[row.status] = row._count._all; staysTotal += row._count._all;
    if (PAID_STAY.includes(row.status)) paidForStays += Number(row._sum.totalAmount ?? 0);
  }
  return {
    totalCustomers, verified, incomplete, suspended, deleted, booked, email, phone, twoStep, newCustomersLast7Days, newCustomersLast30Days,
    paid: travellers.length, repeat: travellers.filter((row) => row._count._all > 1).length, paidForStays, stays, services: { stays: staysTotal, tours, groups, rides }, recent, months,
  };
}
