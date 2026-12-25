import { prisma } from "@nolsaf/prisma";
import { nolscopeEstimateReference } from "../lib/nolscopeEstimateReference.js";
import { checkBookings } from "./bookingHealth.js";
import { CHARGE_CATEGORY } from "../lib/nolscopeCharges.js";

/** The newest estimates one reading holds. */
const LIMIT = 5000;
const KEEP_MS = 30_000, DAY = 86_400_000, EAT = 3 * 3_600_000;
/** A paid booking counts for the estimate made in the 90 days before it. */
const BOOKED_WITHIN = 90 * DAY;
/** A rate nobody has looked at for this long needs a check. */
const OLD_AFTER = 180 * DAY;
const PER_PAGE = 10;
const EAST_AFRICA = new Set(["KE", "UG", "RW", "BI"]);

export type Estimate = {
  id: number; at: Date; who: string | null; userId: number | null; country: string; seenFrom: string | null; from: "web" | "app" | null;
  stops: Array<{ code: string; days: number | null }>; start: Date; people: number; children: number; tier: string; transport: string | null; activities: string[];
  total: number; opened: number; booked: boolean; missing: Array<{ from: string; to: string }>;
};
export type Reading = {
  checkedAt: Date; capped: boolean; estimates: Estimate[]; places: Record<string, string>; activities: Record<string, string>;
  /** Passports with a visa price, and how many rates were last checked long ago. */
  visas: string[]; old: Record<string, number>;
};

const parsed = (value: unknown): any => { if (typeof value !== "string") return value ?? null; try { return JSON.parse(value); } catch { return null; } };
const list = (value: unknown): any[] => { const read = parsed(value); return Array.isArray(read) ? read : []; };

/** One paid booking belongs to one estimate: the last this person made before it. */
export function markBooked(estimates: Estimate[], bookings: Array<{ userId: number | null; createdAt: Date; paid: boolean }>) {
  const byUser = new Map<number, Estimate[]>();
  for (const one of estimates) if (one.userId) byUser.set(one.userId, [...(byUser.get(one.userId) ?? []), one]);
  for (const booking of bookings) {
    if (!booking.paid || !booking.userId) continue;
    const before = (byUser.get(booking.userId) ?? []).filter((one) => one.at <= booking.createdAt && booking.createdAt.getTime() - one.at.getTime() <= BOOKED_WITHIN);
    const last = before.sort((a, b) => b.at.getTime() - a.at.getTime())[0];
    if (last) last.booked = true;
  }
}

type Extra = { id: number | bigint; route: unknown; travelers: unknown; visit: unknown; legs: unknown };

async function read(): Promise<Reading> {
  const now = new Date(), old = { lt: new Date(now.getTime() - OLD_AFTER) }, on = { isActive: true };
  const [rows, extras, places, activities, visas, parks, fares, oldVisas, oldActivities, oldPlaces, check] = await Promise.all([
    prisma.tripEstimate.findMany({
      // Staff trying the estimator are not travellers.
      where: { OR: [{ userId: null }, { user: { role: { not: "ADMIN" } } }] }, orderBy: { id: "desc" }, take: LIMIT,
      select: { id: true, createdAt: true, userId: true, sessionId: true, ipAddress: true, nationality: true, destination: true, startDate: true, travelers: true, accommodationLevel: true, transportPreference: true, requestedActivities: true, totalCost: true, viewCount: true },
    }),
    // Only the small parts of the saved price list: whole ones would be many megabytes.
    prisma.$queryRaw<Extra[]>`
      SELECT id, JSON_EXTRACT(breakdown, '$.report.route') AS route, JSON_EXTRACT(breakdown, '$.report.travelers') AS travelers, JSON_EXTRACT(breakdown, '$.report.visit') AS visit,
        CASE WHEN confidence < 0.9 THEN JSON_EXTRACT(breakdown, '$.transport.detail') END AS legs
      FROM trip_estimates ORDER BY id DESC LIMIT ${LIMIT * 2}`,
    prisma.tripDestination.findMany({ select: { destinationCode: true, destinationName: true } }),
    prisma.activityCost.findMany({ select: { activityCode: true, activityName: true } }),
    prisma.visaFee.findMany({ where: { ...on, visaType: "tourist" }, select: { nationality: true } }),
    prisma.parkFee.count({ where: { ...on, category: { not: CHARGE_CATEGORY }, lastVerified: old } }),
    prisma.transportCostAverage.count({ where: { ...on, lastUpdated: old } }),
    prisma.visaFee.count({ where: { ...on, lastVerified: old } }),
    prisma.activityCost.count({ where: { ...on, updatedAt: old } }),
    prisma.tripDestination.count({ where: { ...on, updatedAt: old } }),
    checkBookings(),
  ]);
  const more = new Map<number, Extra>(extras.map((extra): [number, Extra] => [Number(extra.id), extra]));
  const estimates = rows.map((row): Estimate => {
    const extra = more.get(row.id), travelers = parsed(extra?.travelers), visit = parsed(extra?.visit), route = list(extra?.route);
    return {
      id: row.id, at: row.createdAt, userId: row.userId, country: row.nationality, seenFrom: visit?.country ?? null, from: visit?.from === "app" || visit?.from === "web" ? visit.from : null,
      // Estimates from before the visitor digest fall back to the shortened network address they were saved with.
      who: row.userId ? `u${row.userId}` : row.sessionId ? `v${row.sessionId}` : row.ipAddress ? `n${row.ipAddress}${row.nationality}` : null,
      stops: route.length ? route.map((stop) => ({ code: String(stop.code), days: Number(stop.days) || null })) : row.destination.split(",").map((code) => ({ code: code.trim(), days: null })).filter((stop) => stop.code),
      start: row.startDate, people: row.travelers, children: Number(travelers?.children) || 0, tier: row.accommodationLevel, transport: row.transportPreference, activities: list(row.requestedActivities).map(String),
      total: Number(row.totalCost), opened: Math.max(0, row.viewCount - 1), booked: false,
      missing: list(extra?.legs).filter((leg) => leg?.status === "no-data").map((leg) => ({ from: String(leg.from), to: String(leg.to) })),
    };
  });
  markBooked(estimates, check.bookings.map((booking) => ({ userId: booking.userId, createdAt: booking.createdAt, paid: booking.steps.paid.state === "done" })));
  return {
    checkedAt: now, capped: rows.length >= LIMIT, estimates,
    places: Object.fromEntries(places.map((place) => [place.destinationCode, place.destinationName])), activities: Object.fromEntries(activities.map((one) => [one.activityCode, one.activityName])),
    visas: visas.map((visa) => visa.nationality), old: { visas: oldVisas, parks, fares, activities: oldActivities, places: oldPlaces },
  };
}

let kept: { at: number; reading: Promise<Reading> } | null = null;
/** Two askers within half a minute share one reading. */
export function readUsage(fresh = false): Promise<Reading> {
  if (!fresh && kept && Date.now() - kept.at < KEEP_MS) return kept.reading;
  const reading = read(), mine = { at: Date.now(), reading };
  kept = mine;
  reading.catch(() => { if (kept === mine) kept = null; });
  return reading;
}

const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
  return Math.round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
};
function tally<T extends string>(keys: T[]) {
  const counts = new Map<T, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return [...counts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}
const eatDay = (at: Date) => new Date(at.getTime() + EAT).toISOString().slice(0, 10);
const party = (one: Estimate) => (one.children > 0 ? "family" : one.people === 1 ? "alone" : one.people === 2 ? "two" : one.people >= 6 ? "group" : "few");
const PARTIES = ["alone", "two", "few", "family", "group"] as const;
const ahead = (one: Estimate) => { const days = (one.start.getTime() - one.at.getTime()) / DAY; return days < 30 ? "month" : days < 90 ? "quarter" : days < 180 ? "half" : "later"; };
const AHEAD = ["month", "quarter", "half", "later"] as const;
const people = (rows: Estimate[]) => new Set(rows.map((one) => one.who).filter(Boolean)).size;

/** Estimates over time in at most about 30 steps, so the line reads the same for a week and for a year. */
function overTime(rows: Estimate[], from: Date, to: Date) {
  const days = Math.max(1, Math.ceil((to.getTime() - from.getTime()) / DAY)), step = Math.max(1, Math.ceil(days / 30)), last = Date.parse(eatDay(to)), size = Math.ceil(days / step);
  const line = Array.from({ length: size }, (_, i) => ({ day: new Date(last - (size - i) * step * DAY + DAY).toISOString().slice(0, 10), days: step, count: 0 }));
  for (const row of rows) {
    const back = Math.floor((last - Date.parse(eatDay(row.at))) / DAY / step);
    if (back >= 0 && back < size) line[size - 1 - back].count += 1;
  }
  return line;
}

export type UsageAsk = { days: number; country?: string; place?: string; page: number };
/** Everything the page shows. A chosen country or place narrows all of it; the two lists themselves keep every choice. */
export function usagePage(read: Reading, ask: UsageAsk, now = new Date()) {
  const days = [30, 90, 365].includes(ask.days) ? ask.days : 0;
  const edge = days ? new Date(now.getTime() - days * DAY) : null;
  const goes = (one: Estimate, code: string) => one.stops.some((stop) => stop.code === code);
  const fits = (one: Estimate) => (!ask.country || one.country === ask.country) && (!ask.place || goes(one, ask.place));
  const period = edge ? read.estimates.filter((one) => one.at >= edge) : read.estimates;
  const rows = period.filter(fits);
  const earlier = edge ? read.estimates.filter((one) => one.at < edge && one.at >= new Date(edge.getTime() - days * DAY) && fits(one)).length : null;

  const forCountries = ask.place ? period.filter((one) => goes(one, ask.place!)) : period, forPlaces = ask.country ? period.filter((one) => one.country === ask.country) : period;
  const countries = tally(forCountries.map((one) => one.country)).map(({ key, count }) => {
    const own = forCountries.filter((one) => one.country === key);
    return { code: key, count, people: people(own), trip: median(own.map((one) => one.total)), booked: own.filter((one) => one.booked).length, top: tally(own.flatMap((one) => [...new Set(one.stops.map((stop) => stop.code))]))[0]?.key ?? null };
  });
  const places = tally(forPlaces.flatMap((one) => [...new Set(one.stops.map((stop) => stop.code))])).map(({ key, count }) => {
    const nights = forPlaces.flatMap((one) => one.stops.filter((stop) => stop.code === key && stop.days).map((stop) => stop.days!));
    return { code: key, name: read.places[key] ?? null, count, nights: median(nights) };
  });
  const roads = new Map<string, number>();
  for (const one of period) for (const code of new Set(one.stops.map((stop) => stop.code))) roads.set(`${one.country}|${code}`, (roads.get(`${one.country}|${code}`) ?? 0) + 1);

  const count = <K extends string>(keys: readonly K[], of: (one: Estimate) => string) => keys.map((key) => ({ key, count: rows.filter((one) => of(one) === key).length }));
  const months = Array.from({ length: 12 }, (_, month) => rows.filter((one) => one.start.getUTCMonth() === month).length);
  const priced = new Set(read.visas);
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE)), page = Math.min(Math.max(1, Math.floor(ask.page)), pages);
  return {
    checkedAt: read.checkedAt, days, capped: read.capped,
    steps: { estimates: rows.length, earlier, people: people(rows), countries: new Set(rows.map((one) => one.country).filter((code) => code !== "XX")).size, opened: rows.filter((one) => one.opened > 0).length, account: rows.filter((one) => one.userId).length, booked: rows.filter((one) => one.booked).length, trip: median(rows.map((one) => one.total)) },
    line: overTime(rows, edge ?? read.estimates.at(-1)?.at ?? now, now),
    countries, places, roads: [...roads].map(([key, count]) => ({ country: key.split("|")[0], place: key.split("|")[1], count })),
    homes: count(["TZ", "EA", "ABROAD", "XX"], (one) => (one.country === "TZ" || one.country === "XX" ? one.country : EAST_AFRICA.has(one.country) ? "EA" : "ABROAD")),
    seenFrom: tally(rows.map((one) => one.seenFrom).filter((code): code is string => Boolean(code))).slice(0, 6),
    from: { web: rows.filter((one) => one.from === "web").length, app: rows.filter((one) => one.from === "app").length },
    months, parties: count(PARTIES, party), tiers: count(["budget", "standard", "luxury"], (one) => one.tier), ahead: count(AHEAD, ahead),
    activities: tally(rows.flatMap((one) => one.activities)).slice(0, 5).map(({ key, count }) => ({ name: read.activities[key] ?? key, count })),
    needs: {
      fares: tally(period.flatMap((one) => one.missing.map((leg) => [leg.from, leg.to].sort().join("|")))).slice(0, 6).map(({ key, count }) => { const [from, to] = key.split("|"); return { from: read.places[from] ?? from, to: read.places[to] ?? to, count }; }),
      visas: tally(period.map((one) => one.country).filter((code) => code !== "XX" && !priced.has(code))).slice(0, 6).map(({ key, count }) => ({ code: key, count })),
      old: read.old,
    },
    found: rows.length, page,
    recent: rows.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((one) => ({
      reference: nolscopeEstimateReference(one.id), at: one.at, country: one.country, from: one.from, account: Boolean(one.userId), stops: one.stops.map((stop) => ({ name: read.places[stop.code] ?? stop.code, days: stop.days })),
      start: one.start, people: one.people, children: one.children, tier: one.tier, transport: one.transport, total: one.total, opened: one.opened, booked: one.booked,
    })),
  };
}
