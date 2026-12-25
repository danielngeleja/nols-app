// apps/api/src/lib/bookingPulse.ts
//
// The small figures over the admin bookings list. Days are days in Tanzania.

const DAY = 86_400_000, EAT = 3 * 3_600_000;
export const DAYS = 14;
const ARRIVED = ["CHECKED_IN", "CHECKED_OUT"], IN_ROOM = ["CHECKED_IN", "PENDING_CHECKIN"], STAYS = ["CONFIRMED", "CHECKED_IN", "PENDING_CHECKIN", "CHECKED_OUT", "CANCELED"];
export const today = (now = Date.now()) => new Date(Math.floor((now + EAT) / DAY) * DAY - EAT);
const window = (from: number, days: number) => ({ gte: new Date(from), lt: new Date(from + days * DAY) });

export const MOMENTS = ["arriving", "leaving", "week"] as const;
export type Moment = (typeof MOMENTS)[number];
/** The bookings behind one figure, so touching it lists exactly those. */
export function momentWhere(moment: Moment, now = Date.now()) {
  const start = +today(now);
  return moment === "leaving" ? { status: { in: IN_ROOM }, checkOut: window(start, 1) } : { status: "CONFIRMED", checkIn: window(start, moment === "week" ? 7 : 1) };
}

export async function bookingPulse(db: any, now = Date.now()) {
  const start = +today(now), first = start - (DAYS - 1) * DAY, count = (where: object) => db.booking.count({ where });
  const [made, before, arriving, leaving, week, came, missed] = await Promise.all([
    db.booking.findMany({ where: { status: { in: STAYS }, createdAt: { gte: new Date(first) } }, select: { createdAt: true } }),
    count({ status: { in: STAYS }, createdAt: window(first - DAYS * DAY, DAYS) }),
    ...MOMENTS.map((moment) => count(momentWhere(moment, now))),
    // Of the guests whose stay began in the last 90 days: who checked in, and who never did before it ended.
    count({ status: { in: ARRIVED }, checkIn: { gte: new Date(start - 90 * DAY) } }),
    count({ status: "CONFIRMED", checkIn: { gte: new Date(start - 90 * DAY) }, checkOut: { lt: new Date(start) } }),
  ]);
  const days = Array.from({ length: DAYS }, (_, i) => ({ day: new Date(first + i * DAY + EAT).toISOString().slice(0, 10), made: 0 }));
  for (const row of made) { const at = Math.floor((+row.createdAt - first) / DAY); if (days[at]) days[at].made += 1; }
  return { days, made: days.reduce((sum, one) => sum + one.made, 0), before, arriving, leaving, week, came, due: came + missed };
}
