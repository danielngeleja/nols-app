/**
 * Selling a sponsored programme: what must be true before tickets open, what a
 * guest reads about it, and the figures staff follow. The orders and entries
 * themselves are in eventEntries.ts.
 */
import { isProgramme, todayEat } from "./salesEvents.js";
import { type ProgrammeSettings, programmesOpen, settingsOf } from "./eventProgramme.js";
import { type SignedSponsor, eventNights, inWords, payingSponsors } from "./eventProgrammeJoin.js";
import { entryDays, notOnSale } from "./eventEntries.js";
import { eventTablesMissing } from "./salesEventCredit.js";
import { MIN_PICK_RATING } from "./salesDistributionReferral.js";
import type { Backer } from "./eventDeals.js";
import { roundMoney } from "./accommodationPayout.js";

/** Entries left are shown to guests only when it is true and useful to know. */
const SHOW_LEFT_UNDER = 100;

/** What must be true before tickets open, each with whether it is. */
export function sellChecks(input: { programme: any; event: any; settings: ProgrammeSettings; sponsors: SignedSponsor[]; joined: number }, today = todayEat()): Array<{ key: string; label: string; done: boolean }> {
  const { programme, event, settings, joined } = input, days = entryDays(event, settings);
  return [
    { key: "signed", label: "The sponsor's contract is recorded", done: payingSponsors(input.sponsors).length > 0 },
    { key: "price", label: "The entry fee and the number of entries are set", done: settings.entryFee != null && settings.entries != null },
    { key: "permits", label: "The permits are attached", done: Boolean(programme.permitsAt) },
    { key: "owners", label: `At least ${settings.ownersToOpen} ${settings.ownersToOpen === 1 ? "place has" : "places have"} joined`, done: joined >= settings.ownersToOpen },
    { key: "page", label: "The event page is live", done: event.status === "LIVE" },
    { key: "time", label: `Entries can be sold until ${settings.nameDays} days before the event`, done: Boolean(days) && today <= days!.nameUntil },
  ];
}

/**
 * Where a programme stands for guests. COMING: a sponsor signed and owners are joining, tickets are
 * not open. SELLING: entries are sold with stays. DONE: it sold, and entries are closed or the event is over.
 * OFF: it is a programme with nothing to offer now. It still never reads as an ordinary event.
 */
export type Stage = "COMING" | "SELLING" | "DONE" | "OFF";
/** Of an event whose kind is PROGRAMME. `signed`: a sponsor's contract is recorded. */
export function stageOf(programme: any, event: any, settings: ProgrammeSettings, signed: boolean, today = todayEat()): Stage {
  const days = entryDays(event, settings);
  if (!programmesOpen() || !signed || !days || !eventNights(event) || programme.calledOffAt || event.status !== "LIVE") return "OFF";
  if (!notOnSale(programme, event, settings, today)) return "SELLING";
  if (programme.status === "JOINING") return today <= days.nameUntil ? "COMING" : "OFF";
  return programme.sellingAt && (programme.status === "SELLING" || programme.status === "CLOSED") ? "DONE" : "OFF";
}

export type OnPage = { stage: Stage; programme: any; settings: ProgrammeSettings; sponsors: any[]; joined: any[] };
/** The programme of this event's page; null for an ordinary event, whatever is being planned for it. */
export async function programmeOnPage(db: any, event: any): Promise<OnPage | null> {
  if (!isProgramme(event)) return null;
  try {
    const programme = await db.eventProgramme.findUnique({ where: { eventId: event.id } });
    if (!programme) return null;
    const settings = settingsOf(programme.settings), sponsors = await db.eventProgrammeSponsor.findMany({ where: { programmeId: programme.id, signedOn: { not: null } }, orderBy: { id: "asc" } });
    const stage = stageOf(programme, event, settings, sponsors.length > 0);
    if (stage === "OFF") return { stage, programme, settings, sponsors: [], joined: [] };
    const joined: any[] = await db.eventProgrammeProperty.findMany({ where: { programmeId: programme.id, state: "JOINED" }, select: { id: true, propertyId: true, percent: true, rooms: true } });
    // A place that no longer keeps its rooms is still listed, but never put first.
    const short: any[] = joined.length && db.eventProgrammeWatch ? await db.eventProgrammeWatch.findMany({ where: { joinId: { in: joined.map((j: any) => j.id) }, roomsShort: { gt: 0 } }, select: { joinId: true } }).catch((error: unknown) => { if (eventTablesMissing(error)) return []; throw error; }) : [];
    return { stage, programme, settings, sponsors, joined: joined.map((j: any) => ({ ...j, percent: short.some((s) => s.joinId === j.id) ? 0 : j.percent })) };
  } catch (error) { if (eventTablesMissing(error)) return null; throw error; }
}

/** Whether guests can do anything with this programme now. */
export const onShow = (programme: { stage: Stage } | null | undefined) => programme?.stage !== "OFF";
/** What the list of events, the assistant and a partner's message say of each programme, by event. Fee only while entries are sold. */
export type InShort = { key: string; stage: Stage; fee: number | null; organiser: string | null; sponsors: string[]; /** Places that joined. */ places: number; backers: Array<{ name: string; provider: string | null }> };
export async function programmesOn(db: any, events: any[]): Promise<Map<number, InShort>> {
  const own = events.filter(isProgramme);
  if (!own.length) return new Map();
  try {
    const rows: any[] = await db.eventProgramme.findMany({ where: { eventId: { in: own.map((e) => e.id) } } });
    const signed: any[] = rows.length ? await db.eventProgrammeSponsor.findMany({ where: { programmeId: { in: rows.map((p) => p.id) }, signedOn: { not: null } }, orderBy: { id: "asc" } }) : [];
    const joined: any[] = rows.length ? await db.eventProgrammeProperty.findMany({ where: { programmeId: { in: rows.map((p) => p.id) }, state: "JOINED" }, select: { programmeId: true } }) : [];
    return new Map(rows.flatMap((p) => {
      const settings = settingsOf(p.settings), event = own.find((e) => e.id === p.eventId), by = signed.filter((s) => s.programmeId === p.id), names = [...new Set(by.map((s) => s.name as string))];
      const stage = stageOf(p, event, settings, names.length > 0), off = stage === "OFF";
      return [[p.eventId, { key: p.publicKey, stage, fee: stage === "SELLING" ? settings.entryFee : null, organiser: off ? null : organiserOf(settings), sponsors: off ? [] : names,
        places: off ? 0 : joined.filter((j) => j.programmeId === p.id).length, backers: off ? [] : names.map((name) => ({ name, provider: by.find((s) => s.name === name && s.provider)?.provider ?? null })) }] as [number, InShort]];
    }));
  } catch (error) { if (eventTablesMissing(error)) return new Map(); throw error; }
}
const organiserOf = (settings: ProgrammeSettings) => (settings.organiser.kind === "NOLSAF" ? "NoLSAF" : settings.organiser.name);

/** What a guest reads: who organises and sponsors it, the entry, and the last days. Never an owner's percent. */
export function programmeForGuests(selling: { stage?: Stage; joined?: any[]; programme: any; settings: ProgrammeSettings; sponsors: any[]; backers?: Backer[] }, event: any) {
  const { stage = "SELLING", programme, settings, sponsors, backers = [] } = selling, open = stage === "SELLING", nights = eventNights(event), days = entryDays(event, settings);
  const left = Math.max(0, (settings.entries ?? 0) - Number(programme.entriesTaken ?? 0));
  return {
    key: programme.publicKey as string, title: programme.title as string, stage, calledOff: Boolean(programme.calledOffAt),
    // Before tickets open the fee can still change, so it is not said.
    fee: open ? settings.entryFee! : 0, soldOut: open && left === 0, left: open && left > 0 && left < SHOW_LEFT_UNDER ? left : null, places: selling.joined?.length ?? 0,
    organiser: stage === "OFF" ? null : organiserOf(settings), sponsors: backers.length ? backers.filter((b) => b.partner || b.rank === "PLATINUM" || b.rank === "GOLD").map((b) => b.name) : [...new Set(sponsors.map((s) => s.name as string))],
    /** Everyone who signed, highest first. */
    backers: backers.map(({ name, rank, provider, logo }) => ({ name, rank, provider, logo })),
    gives: settings.contributionTo,
    firstNight: nights?.first ?? "", lastNight: nights?.last ?? "", refundUntil: days?.refundUntil ?? "", refundWords: days ? inWords(days.refundUntil) : "", nameUntil: days?.nameUntil ?? "", nameWords: days ? inWords(days.nameUntil) : "",
  };
}

const RING_KM = 3;
/** What an owner's percent makes their place in the event. Guests read the rank, never the percent. */
export type HostRank = "LEAD" | "KEY" | "HOST";
export const hostRank = (percent: number, levels: number[]): HostRank => (levels.length > 1 && percent >= levels[levels.length - 1] ? "LEAD" : levels.length > 2 && percent >= levels[1] ? "KEY" : "HOST");

/** Rooms sold for the event at each place: paid, or held while somebody pays. */
export async function eventRoomsSold(db: any, programmeId: number, now = new Date()): Promise<Map<number, number>> {
  const orders: any[] = await db.eventOrder.findMany({ where: { programmeId, OR: [{ state: { in: ["PAID", "FULL"] } }, { state: "HELD", heldUntil: { gt: now } }] }, select: { bookingId: true } });
  const stays: any[] = orders.length ? await db.booking.findMany({ where: { id: { in: orders.map((o) => o.bookingId) }, status: { not: "CANCELED" } }, select: { propertyId: true, roomsQty: true } }) : [], sold = new Map<number, number>();
  for (const s of stays) sold.set(s.propertyId, (sold.get(s.propertyId) ?? 0) + Number(s.roomsQty ?? 1));
  return sold;
}
/** Rooms of the event still to book: never more than are free on the nights asked. Once the promised ones are gone, what else is free is said without a total. */
export function eventRooms(kept: number, sold: number, free: number): { left: number; of: number | null } {
  return kept > sold ? { left: Math.min(kept - sold, free), of: kept } : { left: free, of: null };
}

/**
 * The order of the joined places. The highest percent stands first and is labelled,
 * unless its guests rate it below the pick rating; a middle percent comes before a
 * lower one at about the same distance; everything else is by distance.
 */
export function rankJoined<R extends { property: { id: number }; km: number }>(rows: R[], joined: Array<{ propertyId: number; percent: unknown }>, levels: number[], lowRated: Set<number>): Array<{ row: R; rank: HostRank }> {
  const percent = new Map(joined.map((j) => [j.propertyId, Number(j.percent)])), lead = (r: { rank: HostRank }) => Number(r.rank === "LEAD");
  return rows.filter((row) => percent.has(row.property.id))
    .map((row) => ({ row, rank: lowRated.has(row.property.id) ? "HOST" as const : hostRank(percent.get(row.property.id)!, levels) }))
    .sort((a, b) => lead(b) - lead(a) || Math.floor(a.row.km / RING_KM) - Math.floor(b.row.km / RING_KM) || percent.get(b.row.property.id)! - percent.get(a.row.property.id)! || a.row.km - b.row.km);
}
export async function ratedLow(db: any, ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const rows = await db.propertyReview.groupBy({ by: ["propertyId"], where: { propertyId: { in: ids }, isPublished: true, isHidden: false }, _avg: { rating: true }, _count: { _all: true } });
  return new Set(rows.filter((r: any) => r._count?._all > 0 && Number(r._avg?.rating) < MIN_PICK_RATING).map((r: any) => r.propertyId));
}

/** Every kind of money on its own line. They are never added into one figure. */
export async function salesFigures(db: any, programme: any, now = new Date()) {
  const settings = settingsOf(programme.settings), orders: any[] = await db.eventOrder.findMany({ where: { programmeId: programme.id, state: { not: "LAPSED" } } });
  const paid = orders.filter((o) => o.state === "PAID" || o.state === "FULL");
  const [entries, bookings] = await Promise.all([
    db.eventEntry.findMany({ where: { programmeId: programme.id, state: { in: ["VALID", "OWED", "REFUNDED"] } }, select: { state: true, fee: true, refundReason: true } }) as Promise<any[]>,
    paid.length ? db.booking.findMany({ where: { id: { in: paid.map((o) => o.bookingId) } }, select: { id: true, status: true, totalAmount: true, transportFare: true } }) as Promise<any[]> : [],
  ]);
  const bookingOf = new Map<number, any>((bookings as any[]).map((b) => [b.id, b] as const)), count = (state: string) => entries.filter((e) => e.state === state).length, sum = (state: string) => roundMoney(entries.filter((e) => e.state === state).reduce((all, e) => all + Number(e.fee), 0));
  // A cancelled stay goes by the stay's own refund rule, so it is not counted as money that stays.
  const staying = paid.filter((o) => { const b = bookingOf.get(o.bookingId); return b && b.status !== "CANCELED"; });
  const add = (value: (o: any) => number) => roundMoney(staying.reduce((all, o) => all + value(o), 0));
  const waiting = orders.filter((o) => o.state === "HELD" && o.heldUntil > now).reduce((all, o) => all + o.entries, 0), sold = count("VALID");
  return {
    entries: { all: settings.entries, sold, waiting, left: settings.entries == null ? null : Math.max(0, settings.entries - Number(programme.entriesTaken ?? 0)), owed: count("OWED"), refunded: count("REFUNDED") },
    stays: { booked: staying.length, supporters: staying.filter((o) => !o.entries).length, nights: staying.reduce((all, o) => all + o.eventNights, 0), cancelled: paid.length - staying.length },
    money: {
      entries: sum("VALID"), owed: sum("OWED"), refunded: sum("REFUNDED"), contribution: add((o) => Number(o.contribution)), owners: add((o) => Number(o.ownerNet)),
      commission: add((o) => { const b = bookingOf.get(o.bookingId)!; return Number(b.totalAmount) - Number(b.transportFare ?? 0) - Number(o.stayNet); }),
      transport: add((o) => Number(bookingOf.get(o.bookingId)!.transportFare ?? 0)),
    },
    goesTo: { entries: settings.organiser.kind === "NOLSAF" ? "NoLSAF" : settings.organiser.name, contribution: settings.contributionTo },
  };
}
