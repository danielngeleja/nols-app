// The steps of a visit: which pages someone opened, only if they allowed
// analytics, never what they typed. Kept 30 days, then only daily totals stay.

import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { privilegedIds } from "./privilegedPolicy.js";

export const KEEP_DAYS = 30;
export const PAGES = ["HOME", "SEARCH", "HOUSE", "LONG_STAYS", "TOURS", "TOUR", "EVENTS", "EVENT", "GROUP_STAYS", "DETAILS", "PAY", "SIGN_IN", "ACCOUNT", "HELP", "POLICY", "WORK", "OTHER", "COST"] as const;
/** What happened on a page: they pressed pay, it was paid, they sent a request or got their trip cost, or something stood in the way. */
export const ACTS = ["TRY", "PAID", "TROUBLE", "SENT"] as const;
export type Step = (typeof PAGES)[number] | (typeof ACTS)[number];
/** What can stand in the way. Kept by place in the totals, so only ever add at the end. */
export const TROUBLES = ["NO_ANSWER", "REFUSED", "NOT_SENT", "NOT_BOOKED", "ROOM_GONE", "BROKE", "NOT_OPENED", "ASKED_SIGN_IN", "NOTHING_FOUND", "EXPIRED", "CANCELLED", "WAY_CLOSED", "SERVICE_DOWN", "NO_COST"] as const;
/** In place of a trouble: the visit ended with a request sent or a trip cost shown, so nobody was lost. */
export const SENT = 99;
export type Trouble = (typeof TROUBLES)[number];
/** The roads to a booking, by place in the totals. */
export const LANES = ["AROUND", "STAYS", "LONG_STAYS", "TOURS", "EVENTS", "GROUP_STAYS", "COST"] as const;

/** In production nothing is recorded until it is switched on, after the privacy policy says so. */
export const stepsOn = (): boolean => process.env.VISIT_STEPS ? process.env.VISIT_STEPS === "1" : process.env.NODE_ENV !== "production";
export const visitHash = (key: string): string => createHash("sha256").update(`visit:${key}`).digest("hex").slice(0, 32);

/** Who may open one person's steps: VISIT_TRACK_ADMIN_IDS, or else the privileged admins. */
export function mayOpenTracks(adminId: number): boolean {
  const named = (process.env.VISIT_TRACK_ADMIN_IDS ?? "").split(",").map((id) => Number(id.trim())).filter((id) => Number.isSafeInteger(id) && id > 0);
  const allowed = named.length ? named : privilegedIds();
  return allowed.length ? allowed.includes(adminId) : process.env.NODE_ENV !== "production";
}

export const DAY = 86_400_000;
const EAT = 3 * 3_600_000;
/** The start of a day in East Africa Time, so many days ago. */
export const eatDay = (daysAgo: number, now = new Date()): Date => new Date(Math.floor((now.getTime() + EAT) / DAY) * DAY - EAT - daysAgo * DAY);
/** That day as the calendar names it, for a DATE column. */
export const calendarDay = (start: Date): Date => new Date(start.getTime() + EAT);

/** Visits alike: same road, as far as the same stop, ended by the same thing. */
export type Group = { lane: number; reached: number; trouble: number; visits: number };
/** The same, by the moment they ended. */
export type Ended = Group & { slot: number; here: boolean };
type VisitRow = { lane: number; reached: number; trouble: number; began: number; ended: number };

// One row for each visit. Stops: 0 came in, 1 looked, 2 opened one, 3 gave details, 4 payment, 5 paid.
// Something counts as what stood in the way only if they went no further after it.
const perVisit = (from: Date, to: Date) => Prisma.sql`
  SELECT visit, MAX(userId) AS userId, MIN(createdAt) AS began, MAX(createdAt) AS ended, MAX(device) AS device,
    CASE
      WHEN SUM(step IN ('DETAILS', 'PAY') AND subject = 'Tour') > 0 THEN 3
      WHEN SUM(step IN ('PAY', 'SENT') AND subject = 'Group stay') > 0 THEN 5
      WHEN SUM(step IN ('DETAILS', 'PAY') AND subject = 'Long stay') > 0 THEN 2
      WHEN SUM(step IN ('PAY', 'SENT') AND subject = 'Event venue') > 0 THEN 4
      WHEN SUM(step = 'EVENT') > 0 THEN 4
      WHEN SUM(step IN ('HOUSE', 'DETAILS', 'PAY')) > 0 THEN IF(SUM(step = 'LONG_STAYS') > 0 AND SUM(step = 'SEARCH') = 0, 2, 1)
      WHEN SUM(step = 'TOUR') > 0 THEN 3
      WHEN SUM(step = 'SEARCH') > 0 THEN 1
      WHEN SUM(step = 'LONG_STAYS') > 0 THEN 2
      WHEN SUM(step = 'TOURS') > 0 THEN 3
      WHEN SUM(step = 'EVENTS') > 0 THEN 4
      WHEN SUM(step = 'GROUP_STAYS') > 0 THEN 5
      WHEN SUM(step = 'COST') > 0 THEN 6
      ELSE 0 END AS lane,
    CASE
      WHEN SUM(step = 'PAID') > 0 THEN 5
      WHEN SUM(step = 'PAY') > 0 THEN 4
      WHEN SUM(step IN ('DETAILS', 'SENT')) > 0 THEN 3
      WHEN SUM(step IN ('HOUSE', 'TOUR', 'EVENT')) > 0 THEN 2
      WHEN SUM(step IN ('SEARCH', 'LONG_STAYS', 'TOURS', 'EVENTS', 'GROUP_STAYS', 'COST')) > 0 THEN 1
      ELSE 0 END AS reached,
    IF(COALESCE(MAX(IF(step = 'TROUBLE', id, 0)), 0) > COALESCE(MAX(IF(step IN ('HOUSE', 'TOUR', 'EVENT', 'DETAILS', 'PAY', 'TRY', 'PAID', 'SENT'), id, 0)), 0),
      SUBSTRING_INDEX(GROUP_CONCAT(IF(step = 'TROUBLE', subject, NULL) ORDER BY id DESC SEPARATOR ','), ',', 1),
      IF(COALESCE(MAX(IF(step = 'SENT', id, 0)), 0) > COALESCE(MAX(IF(step IN ('HOUSE', 'TOUR', 'EVENT', 'DETAILS', 'PAY', 'TRY', 'PAID'), id, 0)), 0), 'SENT', NULL)) AS trouble
  FROM visit_step
  WHERE createdAt >= ${from} AND createdAt < ${to} AND role <> 'ADMIN'
  GROUP BY visit
  HAVING SUM(step NOT IN ('WORK', 'SIGN_IN', 'ACCOUNT', 'POLICY', 'OTHER', 'HELP', 'TROUBLE')) > 0`;

const HERE_MS = 15 * 60_000;
const place = (trouble: string | null) => trouble === "SENT" ? SENT : TROUBLES.indexOf(trouble as Trouble) + 1;

/** One day's visits, counted by the way they went. The team's own visits are left out. */
export async function groups(from: Date, to: Date): Promise<Group[]> {
  const rows: Array<{ lane: number | bigint; reached: number | bigint; trouble: string | null; visits: number | bigint }> = await prisma.$queryRaw(Prisma.sql`
    SELECT lane, reached, trouble, COUNT(*) AS visits FROM (${perVisit(from, to)}) AS per_visit GROUP BY lane, reached, trouble`);
  return rows.map((row) => ({ lane: Number(row.lane), reached: Number(row.reached), trouble: place(row.trouble), visits: Number(row.visits) }));
}

export async function visitsBetween(from: Date, to: Date): Promise<VisitRow[]> {
  const rows: Array<{ lane: number | bigint; reached: number | bigint; trouble: string | null; began: Date; ended: Date }> = await prisma.$queryRaw(Prisma.sql`
    SELECT lane, reached, trouble, began, ended FROM (${perVisit(from, to)}) AS per_visit`);
  return rows.map((row) => ({ lane: Number(row.lane), reached: Number(row.reached), trouble: place(row.trouble), began: new Date(row.began).getTime(), ended: new Date(row.ended).getTime() }));
}

const MINUTE = 60_000, SIZES = [5, 15, 30, 60, 180, 360, 720].map((minutes) => minutes * MINUTE);
/** How long one candle lasts, so that about sixty fill the chart. */
export const candleSize = (span: number): number => SIZES.find((size) => span / size <= 72) ?? DAY;
/** The start of the candle a moment falls in, on East Africa Time. */
export const slotOf = (time: number, size: number): number => Math.floor((time + EAT) / size) * size - EAT;
/** People at the start of a candle, the most, the fewest, and at its end. */
export type Candle = [time: number, start: number, high: number, low: number, end: number];

/** People are taken as here for two minutes after their last step, and those still here until now. */
export function candles(visits: VisitRow[], from: number, to: number, size: number, now: number): Candle[] {
  const moves = visits.flatMap(({ began, ended, reached }) => [{ at: began, by: 1 }, ...(reached < 5 && ended >= now - HERE_MS ? [] : [{ at: ended + 2 * MINUTE, by: -1 }])]).sort((a, b) => a.at - b.at || b.by - a.by);
  const out: Candle[] = [], end = Math.min(to, now);
  let here = 0, next = 0;
  for (let time = slotOf(from, size); time < end; time += size) {
    const start = here;
    let high = here, low = here;
    for (; next < moves.length && moves[next].at < Math.min(time + size, end); next += 1) { here += moves[next].by; high = Math.max(high, here); low = Math.min(low, here); }
    out.push([time, start, high, low, here]);
  }
  return out;
}

/** Visits alike, by the candle they ended in. */
export function endings(visits: VisitRow[], size: number, now: number): Ended[] {
  const all = new Map<string, Ended>();
  for (const { lane, reached, trouble, ended } of visits) {
    const here = reached < 5 && ended >= now - HERE_MS, slot = slotOf(here ? now : ended, size), key = [slot, lane, reached, trouble, here].join();
    const one = all.get(key);
    if (one) one.visits += 1; else all.set(key, { slot, lane, reached, trouble, here, visits: 1 });
  }
  return [...all.values()];
}

/** The latest visits that ended at one stop. */
export async function leftAt(reached: number, lane: number, from: Date, to: Date, most: number, now = new Date()) {
  const rows: Array<{ visit: string; userId: number | null; ended: Date; device: string; lane: number | bigint; trouble: string | null }> = await prisma.$queryRaw(Prisma.sql`
    SELECT visit, userId, ended, device, lane, trouble FROM (${perVisit(from, to)}) AS per_visit
    WHERE reached = ${reached} AND COALESCE(trouble, '') <> 'SENT' AND (${lane} = 0 OR lane = ${lane}) AND ended < ${new Date(now.getTime() - HERE_MS)} ORDER BY ended DESC LIMIT ${most}`);
  return rows.map((row) => ({ ...row, lane: Number(row.lane) }));
}

/** One whole number for a kind of visit, as the daily totals keep it: road, stop, what stood in the way. */
export const totalKey = (one: Pick<Group, "lane" | "reached" | "trouble">): number => one.lane * 1_000 + one.reached * 100 + one.trouble;
export const fromTotal = (key: number): Pick<Group, "lane" | "reached" | "trouble"> => ({ lane: Math.floor(key / 1_000), reached: Math.floor(key / 100) % 10, trouble: key % 100 });
