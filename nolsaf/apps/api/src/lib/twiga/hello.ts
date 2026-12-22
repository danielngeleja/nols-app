import { prisma } from "@nolsaf/prisma";
import { customerBookingReference } from "../customerBookingReference";
import { placeName } from "./placeAnswers";
import { fromDay, toDay, todayInEat } from "./stayDates";

/*
 * What Twiga says first to someone it knows.
 *
 * Read from the caller's own bookings only, by their own id. It shows over the
 * page, where another person may see the screen, so it names the stay and the
 * day and nothing else: no code, amount, or person.
 */

/** [shown, asked]. One that starts with "/" is a page to open instead. */
export type Hello = { ask: string; picks: Array<[string, string]> };

const DAY_MS = 24 * 60 * 60 * 1000;
/** Same window as the bookings list: an unpaid booking can be paid for 12 hours. */
const PAY_WITHIN_MS = 12 * 60 * 60 * 1000;
const SOON_DAYS = 7, RATE_WITHIN_DAYS = 14;

const short = (title: string | null | undefined) => {
  const name = String(title ?? "").trim() || "your stay";
  return name.length > 24 ? `${name.slice(0, 23).trimEnd()}…` : name;
};
/** Whole days from today to a stored date, both read in East Africa Time. */
const daysTo = (date: Date, now: Date) => Math.round((todayInEat(date).getTime() - fromDay(toDay(todayInEat(now))).getTime()) / DAY_MS);

export async function personalHello(userId: number, role: string | null, now: Date = new Date()): Promise<Hello | null> {
  if (role === "OWNER") {
    const today = todayInEat(now);
    const arriving = await prisma.booking.count({
      // A day stored as midnight in East Africa Time is 21:00 the day before in UTC.
      where: { property: { ownerId: userId }, status: "CONFIRMED", checkIn: { gte: new Date(today.getTime() - 3 * 60 * 60 * 1000), lt: new Date(today.getTime() + 21 * 60 * 60 * 1000) } },
    });
    return arriving ? { ask: `${arriving} ${arriving === 1 ? "booking arrives" : "bookings arrive"} today`, picks: [["See bookings", "/owner/bookings"], ["Check guests in", "How do I check a guest in?"]] } : null;
  }

  const rows = await prisma.booking.findMany({
    where: {
      userId,
      OR: [
        { status: "CHECKED_IN", checkOut: { gte: new Date(now.getTime() - DAY_MS) } },
        { status: "CONFIRMED", checkIn: { gte: new Date(now.getTime() - DAY_MS), lte: new Date(now.getTime() + (SOON_DAYS + 1) * DAY_MS) } },
        // Never nudge someone to pay while a payment is in progress or being looked into.
        { status: "NEW", createdAt: { gte: new Date(now.getTime() - PAY_WITHIN_MS) }, checkIn: { gte: new Date(now.getTime() - DAY_MS) }, paymentReconciliationCase: { is: null }, invoices: { some: {}, none: { status: { in: ["PAID", "CUSTOMER_PAID", "PROCESSING"] } } } },
        { status: "CHECKED_OUT", checkOut: { gte: new Date(now.getTime() - RATE_WITHIN_DAYS * DAY_MS) }, reviews: { none: {} } },
      ],
    },
    orderBy: { checkIn: "asc" }, take: 20,
    select: { id: true, status: true, checkIn: true, checkOut: true, property: { select: { title: true } } },
  });
  const first = (status: string, fits: (row: (typeof rows)[number]) => boolean) => rows.find((row) => row.status === status && fits(row));
  const page = (row: { id: number }) => `/account/bookings/${customerBookingReference(row.id)}`;

  const staying = first("CHECKED_IN", (row) => daysTo(row.checkOut, now) >= 0);
  if (staying) return { ask: `Enjoying ${short(staying.property?.title)}?`, picks: [["Find a tour", "/public/tour-packages"], ["Check-out", "What time is check-out?"], ["Get help", "I would like to talk to a person"]] };

  const unpaid = first("NEW", (row) => daysTo(row.checkIn, now) >= 0);
  if (unpaid) return { ask: `Still want ${short(unpaid.property?.title)}?`, picks: [["Finish booking", "/account/bookings"], ["Ways to pay", "What payment methods do you accept?"]] };

  const coming = first("CONFIRMED", (row) => daysTo(row.checkIn, now) >= 0 && daysTo(row.checkIn, now) <= SOON_DAYS);
  if (coming) {
    const days = daysTo(coming.checkIn, now);
    return { ask: `${short(coming.property?.title)} is ${days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}`, picks: [["My booking", page(coming)], ["Get a ride", "How do I get an airport pickup?"], ["Check-in time", "What time is check-in?"]] };
  }

  const done = rows.filter((row) => row.status === "CHECKED_OUT").pop();
  return done ? { ask: `How was ${short(done.property?.title)}?`, picks: [["Rate your stay", page(done)], ["Plan the next one", "Find me a place to stay"]] } : null;
}

const PLACES_FOR_MS = 10 * 60 * 1000;
let known: { until: number; names: string[] } | null = null;

/** The regions with the most nightly stays right now. */
export async function helloPlaces(): Promise<string[]> {
  if (known && known.until > Date.now()) return known.names;
  const rows = await prisma.property.groupBy({
    by: ["regionName"], where: { status: "APPROVED", rentalMode: "NIGHTLY", regionName: { not: null } },
    _count: { regionName: true }, orderBy: { _count: { regionName: "desc" } }, take: 3,
  });
  const names = rows.map((row) => placeName(String(row.regionName ?? ""))).filter(Boolean);
  known = { until: Date.now() + PLACES_FOR_MS, names };
  return names;
}
