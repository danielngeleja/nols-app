import { customerBookingReference } from "./customerBookingReference.js";
import { extractOwnerPayoutFromAccommodationGross } from "./accommodationPayout.js";

/** The owner's home calendar: 13 days back, today, and 14 days ahead. */
export const LINE_BACK = 13;
export const LINE_DAYS = 28;
/** More than any owner should have in four weeks; the answer says so when it is reached. */
export const LINE_LIMIT = 800;

const DAY = 24 * 60 * 60 * 1000;

/** Fields the calendar reads. Checked against the Prisma model in a test. */
export const LINE_BOOKING_SELECT = {
  id: true, propertyId: true, status: true, checkIn: true, checkOut: true,
  guestName: true, roomCode: true, totalAmount: true, transportFare: true,
  user: { select: { name: true } },
  property: { select: { services: true } },
} as const;

export const LINE_BLOCK_SELECT = { propertyId: true, startDate: true, endDate: true, roomCode: true } as const;

type LineBooking = {
  id: number; propertyId: number; status: string; checkIn: Date; checkOut: Date;
  guestName: string | null; roomCode: string | null; totalAmount: unknown; transportFare: unknown;
  user: { name: string | null } | null;
  property: { services: unknown } | null;
};
type LineBlock = { propertyId: number; startDate: Date; endDate: Date; roomCode: string | null };

export type LineStay = {
  kind: "coming" | "staying" | "left" | "blocked";
  bookingReference: string | null;
  guestName: string | null;
  room: string | null;
  /** Day numbers on the line: 0 is the first day, LINE_BACK is today. May start before or end after it. */
  from: number;
  to: number;
};

/** First moment of the first day and of the day after the last, from today's start in Tanzania time. */
export function lineWindow(todayStart: Date) {
  const start = new Date(todayStart.getTime() - LINE_BACK * DAY);
  return { start, end: new Date(start.getTime() + LINE_DAYS * DAY) };
}

const KIND: Record<string, LineStay["kind"]> = { CONFIRMED: "coming", CHECKED_IN: "staying", CHECKED_OUT: "left" };

export function buildStayLine(input: {
  todayStart: Date;
  properties: Array<{ id: number; title: string }>;
  bookings: LineBooking[];
  blocks: LineBlock[];
  defaultCommissionPercent: number;
  /** Stays NoLSAF moved here, with the payout agreed then. */
  agreed?: Map<number, { ownerNet: number }>;
}) {
  const { start } = lineWindow(input.todayStart);
  const dayOf = (at: Date) => Math.floor((at.getTime() - start.getTime()) / DAY);

  const rows = new Map(input.properties.map((p) => [p.id, { title: p.title, stays: [] as LineStay[] }]));
  // The owner's share, on the day each stay began.
  const earned = Array.from({ length: LINE_BACK + 1 }, () => 0);

  for (const b of input.bookings) {
    const kind = KIND[b.status];
    if (!kind) continue;
    const from = dayOf(b.checkIn);
    rows.get(b.propertyId)?.stays.push({
      kind,
      bookingReference: customerBookingReference(b.id),
      guestName: b.guestName ?? b.user?.name ?? null,
      room: b.roomCode ?? null,
      from,
      to: Math.max(from, dayOf(b.checkOut)),
    });
    if (from >= 0 && from <= LINE_BACK) {
      const own = Number((b.property?.services as { commissionPercent?: unknown } | null)?.commissionPercent ?? NaN);
      const percent = Number.isFinite(own) && own >= 0 ? Math.min(100, own) : input.defaultCommissionPercent;
      const gross = Math.max(0, Number(b.totalAmount ?? 0) - Number(b.transportFare ?? 0));
      earned[from] += input.agreed?.get(b.id)?.ownerNet ?? extractOwnerPayoutFromAccommodationGross(gross, percent).ownerPayout;
    }
  }
  for (const b of input.blocks) {
    const from = dayOf(b.startDate);
    rows.get(b.propertyId)?.stays.push({
      kind: "blocked", bookingReference: null, guestName: null,
      // A hold on one room is saved as "Single 1 King-5".
      room: b.roomCode?.replace(/-(\d+)$/, ", room $1") ?? null,
      from, to: Math.max(from, dayOf(b.endDate)),
    });
  }

  const properties = [...rows.values()].map((row) => ({
    ...row,
    stays: row.stays.sort((a, b) => a.from - b.from || a.to - b.to),
  }));
  // Busiest first, so an empty home never hides one with guests.
  const guests = (row: { stays: LineStay[] }) => row.stays.filter((s) => s.kind !== "blocked").length;
  properties.sort((a, b) => guests(b) - guests(a) || b.stays.length - a.stays.length || a.title.localeCompare(b.title));

  return {
    firstDay: new Date(start.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10),
    today: LINE_BACK,
    days: LINE_DAYS,
    comingCount: input.bookings.filter((b) => b.status === "CONFIRMED" && dayOf(b.checkIn) > LINE_BACK && dayOf(b.checkIn) < LINE_DAYS).length,
    earned: earned.map((n) => Math.round(n)),
    properties,
  };
}
