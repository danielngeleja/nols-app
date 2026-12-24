/**
 * What the events really brought, for the graphs on the Event Management
 * overview (docs/SALES_DISTRIBUTION.md, Event stays). People are counted, not
 * clicks: one person is one anonymous visit, so everybody who booked also
 * viewed and visited, and what is lost between two steps is simply the
 * difference. Nothing here names or identifies a guest.
 */
import { bookingOutcome } from "./salesDistribution.js";
import { visitProgress } from "./salesVisitQueue.js";
import { NOLSAF_ITSELF, OWNER_ACTION, isOwnersPage, ownersPageOf } from "./salesEventCredit.js";
import { countryOpen, placesOf } from "./salesEventPlaces.js";
import { propertiesAround } from "./salesEventPlacesWanted.js";
import { addDays, commissionsOf, todayEat } from "./salesEvents.js";

export const INSIGHT_DAYS = [30, 90, 0] as const;
const MAX_ROWS = 60_000, TOP = 8, MAX_CITIES = 60;
const EAT_MS = 3 * 3_600_000, DAY_MS = 86_400_000;

type Money = { currency: string; amount: number };
/** People at each step. Waiting and cancelled are those who booked and have nothing paid. */
export type Steps = { visited: number; viewed: number; booked: number; paid: number; waiting: number; cancelled: number };
export type Split = { key: string; label: string; people: number; paid: number };
export type Insights = {
  days: number; from: string; to: string; /** Days in one point of the line. */ step: number;
  steps: Steps; value: Money[]; earned: Money[]; nights: number; /** Bookings, where steps count people. */ paidStays: number;
  line: Array<{ on: string; own: number; partners: number; paid: number }>;
  events: Split[]; sources: Split[]; partners: Split[]; cities: Split[]; stays: Split[];
  owners: { opened: number; /** Asked for a visit, or began to list a place. */ started: number; asked: number; given: number; /** Visited, or sent the place for approval. */ checked: number; joined: number; /** Approved near a live event since its page opened, however they came. */ newPlaces: number; newOwners: number; invited: number };
  /** The oldest visits were left out: there are more than one reading takes. */
  cut: boolean;
};

export type Open = { eventId: number; visitId: number; partnerId: number; propertyId: number | null; placeId: number | null; source: string | null; openedAt: Date };
export type Booked = { bookingId: number; eventId: number; visitId: number; partnerId: number; propertyId: number; placeId: number | null; createdAt: Date; status: string | null };

const dayOf = (at: Date) => new Date(new Date(at).getTime() + EAT_MS).toISOString().slice(0, 10);
const daysApart = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
const RANK = { cancelled: 1, unfinished: 2, confirmed: 3, completed: 3 } as const;
const outcomeOf = (b: Booked) => (b.status == null ? null : bookingOutcome(b.status));
const isPaid = (b: Booked) => { const o = outcomeOf(b); return o === "confirmed" || o === "completed"; };

export function stepsOf(opens: Open[], booked: Booked[]): Steps {
  const visited = new Set<number>(), viewed = new Set<number>(), best = new Map<number, number>();
  for (const o of opens) { visited.add(o.visitId); if (o.propertyId != null) viewed.add(o.visitId); }
  for (const b of booked) {
    const outcome = outcomeOf(b);
    if (!outcome) continue;
    // Whoever booked had opened the stay, perhaps before this period began.
    visited.add(b.visitId); viewed.add(b.visitId);
    best.set(b.visitId, Math.max(best.get(b.visitId) ?? 0, RANK[outcome]));
  }
  const at = (rank: number) => [...best.values()].filter((r) => r === rank).length;
  return { visited: visited.size, viewed: viewed.size, booked: best.size, paid: at(3), waiting: at(2), cancelled: at(1) };
}

/** People and paid bookings by whatever the key says, most people first. */
export function splitBy(opens: Open[], booked: Booked[], keyOf: (row: Open | Booked) => string | null, top = TOP): Array<Omit<Split, "label">> {
  const people = new Map<string, Set<number>>(), paid = new Map<string, number>();
  const add = (row: Open | Booked) => { const key = keyOf(row); if (key == null) return null; if (!people.has(key)) people.set(key, new Set()); people.get(key)!.add(row.visitId); return key; };
  opens.forEach(add);
  for (const b of booked) { const key = add(b); if (key != null && isPaid(b)) paid.set(key, (paid.get(key) ?? 0) + 1); }
  return [...people].map(([key, visits]) => ({ key, people: visits.size, paid: paid.get(key) ?? 0 })).sort((a, b) => b.people - a.people || b.paid - a.paid).slice(0, top);
}

/** Daily up to six weeks, weekly up to seven months, then by 30 days. The last point always ends today. */
export function lineOf(opens: Open[], booked: Booked[], from: string, to: string) {
  const length = daysApart(from, to) + 1, step = length <= 45 ? 1 : length <= 210 ? 7 : 30, points = Math.ceil(length / step);
  const first = addDays(to, 1 - points * step);
  const line = Array.from({ length: points }, (_, i) => ({ on: addDays(first, i * step), own: new Set<number>(), partners: new Set<number>(), paid: 0 }));
  const at = (when: Date) => line[Math.floor(daysApart(first, dayOf(when)) / step)];
  for (const o of opens) if (o.propertyId == null) at(o.openedAt)?.[o.partnerId === NOLSAF_ITSELF ? "own" : "partners"].add(o.visitId);
  for (const b of booked) { const point = isPaid(b) ? at(b.createdAt) : null; if (point) point.paid++; }
  return { step, line: line.map((p) => ({ on: p.on, own: p.own.size, partners: p.partners.size, paid: p.paid })) };
}

function addMoney(into: Money[], currency: string, amount: number) {
  if (!Number.isFinite(amount) || !amount) return;
  const line = into.find((m) => m.currency === currency);
  if (line) line.amount += amount; else into.push({ currency, amount });
}

/** Owners who asked for a visit from these events' owner pages, and how far each has come. */
async function ownersFrom(db: any, eventIds: number[], since: Date | null, now: Date, partnerId?: number) {
  const when = since ? { createdAt: { gte: since } } : {};
  const notes = await db.auditLog.findMany({ where: { action: OWNER_ACTION, entity: "SALES_EVENT", entityId: { in: eventIds }, ...when }, select: { afterJson: true }, orderBy: { id: "desc" }, take: 5000 });
  const mine = notes.map((n: any) => n.afterJson ?? {}).filter((n: any) => partnerId === undefined || n.partnerId === partnerId);
  const ids = [...new Set<number>(mine.map((n: any) => Number(n.visitRequestId)).filter(Boolean))], listed = [...new Set<number>(mine.map((n: any) => Number(n.propertyId)).filter(Boolean))];
  const [rows, homes] = await Promise.all([
    ids.length ? db.salesVisitRequest.findMany({ where: { id: { in: ids } }, select: { leadId: true, assignedAt: true, contactPhone: true } }) : [],
    listed.length ? db.property.findMany({ where: { id: { in: listed } }, select: { ownerId: true, status: true, owner: { select: { phone: true } } } }) : [],
  ]);
  const progress = await visitProgress(db, rows, now);
  // One owner is counted once, at their furthest step, also when they asked for a visit and then listed alone.
  const owners = new Map<string, { asked: boolean; given: boolean; checked: boolean; joined: boolean }>();
  const add = (key: string, step: { asked?: boolean; given?: boolean; checked?: boolean; joined?: boolean }) => {
    const had = owners.get(key);
    owners.set(key, { asked: Boolean(had?.asked || step.asked), given: Boolean(had?.given || step.given), checked: Boolean(had?.checked || step.checked || step.joined), joined: Boolean(had?.joined || step.joined) });
  };
  const numberOf = (phone: unknown) => String(phone ?? "").replace(/\D/g, "").slice(-9);
  rows.forEach((r: any, i: number) => {
    const at = r.leadId == null ? null : progress.get(r.leadId);
    add(numberOf(r.contactPhone) || `request:${i}`, { asked: true, given: r.leadId != null, checked: Boolean(at?.visitedAt), joined: at?.stage === "JOINED" });
  });
  for (const home of homes) add(numberOf(home.owner?.phone) || `owner:${home.ownerId}`, { checked: home.status !== "DRAFT", joined: home.status === "APPROVED" });
  const all = [...owners.values()], count = (step: "asked" | "given" | "checked" | "joined") => all.filter((o) => o[step]).length;
  return { started: all.length, asked: count("asked"), given: count("given"), checked: count("checked"), joined: count("joined") };
}

/** Places approved near live events since each page opened, until the event is over. One place near two events is counted once. */
async function newNear(db: any, events: any[], places: Map<number, any[]>, since: Date | null) {
  const cities = events.filter((e) => e.status === "LIVE" && e.liveAt).flatMap((e) => (places.get(e.id) ?? []).filter((p) => countryOpen(p.country)).map((place) => ({ place, from: since && since > e.liveAt ? since : e.liveAt, until: e.endsOn ? new Date(new Date(e.endsOn).getTime() + DAY_MS) : null }))).slice(0, MAX_CITIES);
  const found = new Map<number, number>();
  for (let i = 0; i < cities.length; i += 3) {
    const rows = await Promise.all(cities.slice(i, i + 3).map(({ place, from, until }) => propertiesAround(db, place, { status: "APPROVED", createdAt: { gte: from, ...(until ? { lt: until } : {}) } })));
    for (const p of rows.flat()) found.set(p.id, p.ownerId);
  }
  return { newPlaces: found.size, newOwners: new Set(found.values()).size };
}

export async function readEventInsights(db: any, events: any[], days: number, names: (partnerIds: number[]) => Promise<Map<number, { name: string }>>, now = new Date(), /** Only what this partner brought. */ partnerId?: number): Promise<Insights> {
  const ids = events.map((e) => e.id), today = todayEat(now);
  const since = days ? new Date(`${addDays(today, 1 - days)}T00:00:00+03:00`) : null;
  const where = { eventId: { in: ids } }, mine = partnerId === undefined ? {} : { partnerId };
  const [rows, bookedRows, asks, places] = await Promise.all([
    db.salesEventOpen.findMany({ where: { ...where, ...(partnerId === undefined ? {} : { partnerId: { in: [partnerId, ownersPageOf(partnerId)] } }), ...(since ? { openedAt: { gte: since } } : {}) }, orderBy: { id: "desc" }, take: MAX_ROWS, select: { eventId: true, visitId: true, partnerId: true, propertyId: true, placeId: true, source: true, openedAt: true } }),
    db.salesEventBooking.findMany({ where: { ...where, ...mine, ...(since ? { createdAt: { gte: since } } : {}) }, orderBy: { id: "desc" }, take: 20_000, select: { bookingId: true, eventId: true, visitId: true, partnerId: true, propertyId: true, placeId: true, createdAt: true } }),
    partnerId !== undefined ? [] : db.auditLog.findMany({ where: { action: "SALES_EVENT_ASK", entity: "SALES_EVENT", entityId: { in: ids }, ...(since ? { createdAt: { gte: since } } : {}) }, select: { afterJson: true }, take: 2000 }),
    placesOf(db, ids),
  ]);
  const opens: Open[] = rows.filter((r: Open) => !isOwnersPage(r.partnerId));
  const bookingIds = bookedRows.map((b: any) => b.bookingId);
  const [bookings, commissions, ownerRoad, near] = await Promise.all([
    bookingIds.length ? db.booking.findMany({ where: { id: { in: bookingIds } }, select: { id: true, status: true, totalAmount: true, checkIn: true, checkOut: true, property: { select: { currency: true } } } }) : [],
    bookingIds.length ? commissionsOf(db, bookingIds) : [],
    ownersFrom(db, ids, since, now, partnerId), partnerId === undefined ? newNear(db, events, places, since) : { newPlaces: 0, newOwners: 0 },
  ]);
  const byId = new Map<number, any>(bookings.map((b: any) => [b.id, b]));
  const booked: Booked[] = bookedRows.map((b: any) => ({ ...b, status: byId.has(b.bookingId) ? String(byId.get(b.bookingId).status) : null }));
  const value: Money[] = [], earned: Money[] = [], sharer = new Map(booked.map((b) => [b.bookingId, b.partnerId]));
  let nights = 0;
  for (const b of booked.filter(isPaid)) {
    const row = byId.get(b.bookingId);
    addMoney(value, row.property?.currency || "TZS", Number(row.totalAmount));
    nights += Math.max(0, daysApart(dayOf(row.checkIn), dayOf(row.checkOut))) || 0;
  }
  for (const c of commissions) if (sharer.get(c.sourceBookingId) === c.salesPartnerId) addMoney(earned, c.currency, Number(c.commissionAmount));

  const cityOf = new Map<number, string>([...places.values()].flat().map((p: any) => [p.id, p.region]));
  const stays = splitBy(opens, booked, (r) => (r.propertyId == null ? null : String(r.propertyId)));
  const partners = splitBy(opens, booked, (r) => (r.partnerId > 0 ? String(r.partnerId) : null));
  const visitSource = new Map<number, string>();
  for (const o of [...opens].reverse()) if (o.source && !visitSource.has(o.visitId)) visitSource.set(o.visitId, o.source);
  const [titles, called] = await Promise.all([
    stays.length ? db.property.findMany({ where: { id: { in: stays.map((s) => Number(s.key)) } }, select: { id: true, title: true } }) : [],
    names(partners.map((p) => Number(p.key))),
  ]);
  const title = new Map<string, string>(titles.map((t: any) => [String(t.id), String(t.title || "Stay")]));
  const event = new Map<string, any>(events.map((e) => [String(e.id), e]));
  // Our row numbers stay here: the page gets a plain position as its key.
  const say = (list: Array<Omit<Split, "label">>, label: (key: string) => string): Split[] => list.map((row, i) => ({ ...row, label: label(row.key), key: String(i) }));

  const firstDay = [...opens.map((o) => o.openedAt), ...booked.map((b) => b.createdAt)].reduce<string>((first, at) => { const day = dayOf(at); return day < first ? day : first; }, today);
  const from = since ? dayOf(since) : [firstDay, addDays(today, -29)].sort()[0];
  return {
    days, from, to: today, ...lineOf(opens, booked, from, today), steps: stepsOf(opens, booked), value, earned, nights, paidStays: booked.filter(isPaid).length,
    events: say(splitBy(opens, booked, (r) => String(r.eventId)), (key) => event.get(key)?.name ?? "Event"),
    sources: say(splitBy(opens, booked, (r) => visitSource.get(r.visitId) ?? "direct"), (key) => key),
    partners: say(partners, (key) => called.get(Number(key))?.name ?? "Partner"),
    cities: say(splitBy(opens, booked, (r) => (r.placeId == null ? null : cityOf.get(r.placeId) ?? null)), (key) => key),
    stays: say(stays, (key) => title.get(key) ?? "Stay"),
    owners: {
      opened: new Set(rows.filter((r: Open) => isOwnersPage(r.partnerId)).map((r: Open) => r.visitId)).size, ...ownerRoad, ...near,
      invited: new Set(asks.flatMap((a: any) => (Array.isArray(a.afterJson?.ownerIds) ? a.afterJson.ownerIds : []))).size,
    },
    cut: rows.length >= MAX_ROWS,
  };
}
