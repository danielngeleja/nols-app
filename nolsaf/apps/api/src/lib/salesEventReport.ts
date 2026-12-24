/**
 * The result of one finished event (docs/SALES_DISTRIBUTION.md, Event stays):
 * what it brought, how each city did, when people booked, how it compares with
 * the edition before it, and what to do differently next time. Everything is
 * worked out from the records when it is read, so a later refund is already in
 * it. No guest or owner is named.
 */
import { bookingOutcome } from "./salesDistribution.js";
import { readEventInsights, type Insights } from "./salesEventInsights.js";
import { groupsOfEvents } from "./salesEventNeeds.js";
import { countryOpen, type EventPlace, placesOf } from "./salesEventPlaces.js";
import { PLACES_WANTED, goalsOf, propertiesAround } from "./salesEventPlacesWanted.js";
import { addDays, eventEnded, isoDay, sameEvent, todayEat } from "./salesEvents.js";

/** Guests leave, late payments and refunds settle: the money may still move until then. */
export const SETTLE_DAYS = 7;
const DAY_MS = 86_400_000;

export type ReportCity = { region: string; venue: string | null; wanted: number; /** Approved near the venue when the event ended. */ ready: number; /** Had a paid guest on an event night, however the guest found them. */ hosted: number; stays: number; /** Paid stays that came from the event page. */ fromPage: number };
/** Days before the first day that paid stays were booked. */
export type LeadTimes = { d60: number; d30: number; d14: number; d7: number; last: number; during: number };
export type Lesson =
  | { kind: "NO_PLACES" | "MORE_PLACES" | "EMPTY_PLACES"; region: string; count: number; of: number }
  | { kind: "FEW_VISITS" | "NOT_BOOKED" | "NOT_PAID" | "LATE" | "EARLY" | "ONE_PARTNER" | "GROUPS"; count: number; of: number };
export type EventReport = {
  settled: boolean; settlesOn: string;
  insights: Insights; /** NoLSAF's commission on the paid stays, in shillings, before what partners earn from it. */ commission: number;
  cities: ReportCity[]; lead: LeadTimes; groups: { requests: number; people: number; answered: number; confirmed: number };
  before: { name: string; visited: number; paid: number; nights: number; value: Insights["value"] } | null;
  lessons: Lesson[];
};

/** "AFCON 2027" and "AFCON 2028" are the same event in another year. */
const stands = (status: unknown) => ["confirmed", "completed"].includes(bookingOutcome(String(status)));

export function leadTimes(startsOn: string, bookedOn: string[]): LeadTimes {
  const lead: LeadTimes = { d60: 0, d30: 0, d14: 0, d7: 0, last: 0, during: 0 };
  for (const on of bookedOn) {
    const days = Math.round((Date.parse(startsOn) - Date.parse(on)) / DAY_MS);
    lead[days >= 60 ? "d60" : days >= 30 ? "d30" : days >= 14 ? "d14" : days >= 7 ? "d7" : days >= 1 ? "last" : "during"]++;
  }
  return lead;
}

/** Four at most, the ones that cost most first. A lesson needs enough people behind it to mean something. */
export function lessonsOf({ steps, partners, cities, lead, groups }: { steps: Insights["steps"]; partners: Insights["partners"]; cities: ReportCity[]; lead: LeadTimes; groups: EventReport["groups"] }): Lesson[] {
  const out: Lesson[] = [], city = (kind: "NO_PLACES" | "MORE_PLACES" | "EMPTY_PLACES", c: ReportCity, count: number, of: number) => out.push({ kind, region: c.region, count, of });
  for (const c of cities) if (!c.ready) city("NO_PLACES", c, 0, c.wanted);
  for (const c of cities) if (c.ready && c.ready < c.wanted && c.hosted / c.ready >= 0.7) city("MORE_PLACES", c, c.hosted, c.ready);
  if (steps.visited < 30) out.push({ kind: "FEW_VISITS", count: steps.visited, of: 0 });
  if (steps.viewed >= 20 && steps.booked / steps.viewed < 0.05) out.push({ kind: "NOT_BOOKED", count: steps.booked, of: steps.viewed });
  if (steps.waiting >= 3 && steps.waiting / steps.booked >= 0.25) out.push({ kind: "NOT_PAID", count: steps.waiting, of: steps.booked });
  if (groups.requests > groups.answered) out.push({ kind: "GROUPS", count: groups.requests - groups.answered, of: groups.requests });
  for (const c of cities) if (c.ready >= 5 && c.hosted / c.ready < 0.2) city("EMPTY_PLACES", c, c.hosted, c.ready);
  const all = Object.values(lead).reduce((sum, count) => sum + count, 0), late = lead.d7 + lead.last + lead.during, early = lead.d60 + lead.d30;
  if (all >= 5 && late / all >= 0.5) out.push({ kind: "LATE", count: late, of: all });
  else if (all >= 5 && early / all >= 0.5) out.push({ kind: "EARLY", count: early, of: all });
  const brought = partners.reduce((sum, p) => sum + p.paid, 0), best = Math.max(0, ...partners.map((p) => p.paid));
  if (brought >= 5 && best / brought >= 0.7) out.push({ kind: "ONE_PARTNER", count: best, of: brought });
  return out.slice(0, 4);
}

/** Places near one venue when the event ended, and how many had a paid guest on its nights. */
async function cityResult(db: any, event: any, place: EventPlace, wanted: number, fromPage: number): Promise<ReportCity> {
  const from = new Date(event.startsOn), until = new Date(new Date(event.endsOn).getTime() + DAY_MS);
  const near = await propertiesAround(db, place, { status: "APPROVED", createdAt: { lt: until } });
  const nights = near.length ? await db.booking.findMany({ where: { propertyId: { in: near.map((p) => p.id) }, checkIn: { lt: until }, checkOut: { gt: from } }, select: { propertyId: true, status: true }, take: 20_000 }) : [];
  const paid = nights.filter((b: any) => stands(b.status));
  return { region: place.region, venue: place.venue ?? null, wanted, ready: near.length, hosted: new Set(paid.map((b: any) => b.propertyId)).size, stays: paid.length, fromPage };
}

/** What NoLSAF kept from these bookings: one guest invoice each, never the owner's payout claim. */
async function commissionFrom(db: any, bookingIds: number[]): Promise<number> {
  if (!bookingIds.length) return 0;
  const invoices = await db.invoice.findMany({
    where: { bookingId: { in: bookingIds }, OR: [{ invoiceNumber: null }, { NOT: { invoiceNumber: { startsWith: "OINV-" } } }] },
    select: { bookingId: true, commissionAmount: true }, orderBy: { id: "asc" },
  });
  const first = new Map<number, number>();
  for (const invoice of invoices) if (!first.has(invoice.bookingId)) first.set(invoice.bookingId, Number(invoice.commissionAmount) || 0);
  return [...first.values()].reduce((sum, amount) => sum + amount, 0);
}

/** The latest edition that finished before this one began. */
async function editionBefore(db: any, event: any) {
  const others = await db.salesEvent.findMany({ where: { status: "LIVE", id: { not: event.id }, endsOn: { lt: event.startsOn } }, orderBy: { endsOn: "desc" }, take: 300 });
  return others.find((e: any) => sameEvent(e.name) === sameEvent(event.name)) ?? null;
}

export async function readEventReport(db: any, event: any, names: (partnerIds: number[]) => Promise<Map<number, { name: string }>>, now = new Date()): Promise<EventReport> {
  if (!eventEnded(event, now) || event.startsOn == null) throw new Error("EVENT_NOT_OVER");
  const startsOn = isoDay(event.startsOn), endsOn = isoDay(event.endsOn), settlesOn = addDays(endsOn, SETTLE_DAYS);
  // The graphs stop the day after the event: a year of silence behind it says nothing.
  const close = new Date(`${addDays(endsOn, 1)}T12:00:00+03:00`), until = close < now ? close : now;
  const [insights, places, goals, asked, sold, earlier] = await Promise.all([
    readEventInsights(db, [event], 0, names, until), placesOf(db, [event.id]).then((all) => all.get(event.id) ?? []), goalsOf(db, [event.id]),
    groupsOfEvents(db, [event.id], now).then((all) => all.get(event.id) ?? []),
    db.salesEventBooking.findMany({ where: { eventId: event.id, partnerId: { gte: 0 } }, select: { bookingId: true, placeId: true, createdAt: true }, take: 20_000 }),
    editionBefore(db, event),
  ]);
  const states = sold.length ? await db.booking.findMany({ where: { id: { in: sold.map((b: any) => b.bookingId) } }, select: { id: true, status: true } }) : [];
  const standing = new Set(states.filter((b: any) => stands(b.status)).map((b: any) => b.id)), paid = sold.filter((b: any) => standing.has(b.bookingId));
  const open = places.filter((p) => countryOpen(p.country) && p.latitude != null && p.longitude != null), cities: ReportCity[] = [];
  for (let i = 0; i < open.length; i += 3) {
    cities.push(...await Promise.all(open.slice(i, i + 3).map((place) => cityResult(db, event, place, goals.get(place.id) ?? PLACES_WANTED.default, paid.filter((b: any) => b.placeId === place.id).length))));
  }
  const [commission, last] = await Promise.all([
    commissionFrom(db, paid.map((b: any) => b.bookingId)),
    earlier ? readEventInsights(db, [earlier], 0, async () => new Map(), new Date(`${addDays(isoDay(earlier.endsOn), 1)}T12:00:00+03:00`)) : null,
  ]);
  const lead = leadTimes(startsOn, paid.map((b: any) => todayEat(new Date(b.createdAt))));
  const groups = { requests: asked.length, people: asked.reduce((sum, g) => sum + g.people, 0), answered: asked.filter((g) => g.offers || g.status !== "PENDING").length, confirmed: asked.filter((g) => ["CONFIRMED", "COMPLETED"].includes(g.status)).length };
  return {
    settled: todayEat(now) > settlesOn, settlesOn, insights, commission, cities, lead, groups,
    before: earlier && last ? { name: earlier.name, visited: last.steps.visited, paid: last.paidStays, nights: last.nights, value: last.value } : null,
    lessons: lessonsOf({ steps: insights.steps, partners: insights.partners, cities, lead, groups }),
  };
}

const inWords = (list: Insights["value"]) => list.map((m) => `${m.currency === "TZS" ? "TSh" : m.currency} ${Math.round(m.amount).toLocaleString("en-US")}`).join(" and ") || "TSh 0";
/** The figures a printed copy is sealed with. */
export const reportFigures = (report: EventReport) => [
  { label: "People who opened the event", value: String(report.insights.steps.visited) }, { label: "Paid stays", value: String(report.insights.paidStays) },
  { label: "Nights", value: String(report.insights.nights) }, { label: "Paid by guests", value: inWords(report.insights.value) },
  { label: "NoLSAF commission", value: inWords(report.commission ? [{ currency: "TZS", amount: report.commission }] : []) }, { label: "Earned by partners", value: inWords(report.insights.earned) },
  { label: "Owners who joined", value: String(report.insights.owners.joined) }, { label: "Money final", value: report.settled ? "Yes" : `After ${report.settlesOn}` },
];
