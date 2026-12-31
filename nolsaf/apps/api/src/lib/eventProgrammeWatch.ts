/**
 * Looks after places that joined a sponsored event (docs/SPONSORED_EVENTS_STRATEGY.md,
 * phase 4): ends payout routes on their day, reminds the owner before, notices a
 * sponsor's account that stopped working, and rooms that are no longer kept.
 *
 * Where money goes is decided in services/payouts/route.ts each time it moves.
 * This writes down what that rule reads (since when an account fails, and that a
 * route has ended) and tells people. If it stops running, no payout goes wrong.
 */
import { prisma } from "@nolsaf/prisma";
import { MAX_OUTAGES, type RouteEnd, type RouteFacts, TRY_AGAIN_MS, onFallback, routeActive, routeFacts, routeOver, routesOf } from "../services/payouts/route.js";
import { eatDay } from "../services/payouts/routeAccounts.js";
import { dateOf, dayOf, inWords } from "./eventProgrammeJoin.js";
import { notifyAdmins, notifyOwner } from "./notifications.js";
import { eventTablesMissing } from "./salesEventCredit.js";
import { roomsLeft } from "./salesEventNeeds.js";
import { addDays } from "./salesEvents.js";
import { STAY_AVAILABILITY_SELECT } from "./stayAvailability.js";

type Db = any;
type Facts = Awaited<ReturnType<typeof routeFacts>>[number];
const shared: Db = prisma;
const DAY_MS = 86_400_000;
/** This many owners failing on one bank or wallet at once is the company, not their accounts. */
const PROVIDER_DOWN = 3;

/** What the owner reads when a route ends. */
export const WHY_ENDED: Record<RouteEnd, string> = {
  OVER: "The months agreed for the event are complete.", SOLD: "This place has another owner now.", CONTRACT: "NoLSAF's contract with the sponsor has ended.",
  OFF: "The event was called off.", FAILING: "The sponsor's account stopped working too many times.",
};

/** The place's own notes, made the first time they are needed. */
async function notesOf(db: Db, joinId: number): Promise<any> {
  const found = await db.eventProgrammeWatch.findUnique({ where: { joinId } });
  if (found) return found;
  try { return await db.eventProgrammeWatch.create({ data: { joinId } }); } catch (error: any) { if (error?.code !== "P2002") throw error; return db.eventProgrammeWatch.findUnique({ where: { joinId } }); }
}
const toldOf = (notes: any) => new Set(String(notes?.told ?? "").split(",").filter(Boolean));
/** Notes a message as sent. False when another run already did. */
async function tellOnce(db: Db, joinId: number, word: string): Promise<boolean> {
  const notes = await notesOf(db, joinId), told = toldOf(notes);
  if (told.has(word)) return false;
  return (await db.eventProgrammeWatch.updateMany({ where: { joinId, told: notes.told ?? null }, data: { told: [...told, word].join(",") } })).count === 1;
}
async function untell(db: Db, joinId: number, word: string) {
  const notes = await notesOf(db, joinId), told = toldOf(notes);
  if (told.delete(word)) await db.eventProgrammeWatch.updateMany({ where: { joinId, told: notes.told ?? null }, data: { told: told.size ? [...told].join(",") : null } });
}

async function endRoute(db: Db, f: Facts, why: RouteEnd, now: Date) {
  const { row } = f;
  await notesOf(db, row.id);
  const ended = await db.eventProgrammeWatch.updateMany({ where: { joinId: row.id, routeEndedAt: null }, data: { routeEndedAt: now, routeEndReason: why } });
  if (!ended.count) return;
  // The place was sold: the new owner agreed to nothing. Otherwise it still hosts until its last day.
  if (why === "SOLD") await db.eventProgrammeProperty.updateMany({ where: { id: row.id, state: "JOINED" }, data: { state: "ENDED", endedAt: now, endReason: WHY_ENDED.SOLD } });
  const words = { eventName: f.programme?.title, propertyTitle: (f.property as any)?.title, sponsor: (f.sponsor as any)?.name, reason: WHY_ENDED[why] };
  // Extended by a later event with the same sponsor: for the owner nothing ended.
  if (why !== "SOLD" && !(await routesOf({ propertyIds: [row.propertyId] }, now)).has(row.propertyId)) await notifyOwner(row.ownerId, "event_route_ended", words);
  if (why === "CONTRACT" || why === "FAILING") await notifyAdmins("event_route_ended", { ...words, programmeKey: f.programme?.publicKey });
}

type Seen = { payoutAccountId: number; status: string; paidAt: Date | null; failedAt: Date | null };
/** Since when payouts to this account fail with none arriving, or null. Only failures the payment company itself reported count. */
export function failingSince(seen: Seen[], accountId: number, retryAt: Date | null): Date | null {
  const mine = seen.filter((d) => d.payoutAccountId === accountId), last = Math.max(retryAt?.getTime() ?? 0, ...mine.map((d) => (d.status === "PAID" ? d.paidAt?.getTime() ?? 0 : 0)));
  const fails = mine.filter((d) => d.status === "FAILED" && d.failedAt && d.failedAt.getTime() > last).map((d) => d.failedAt!.getTime());
  return fails.length ? new Date(Math.min(...fails)) : null;
}

async function watchAccounts(db: Db, live: Facts[], now: Date) {
  if (!live.length) return;
  const ids = [...new Set(live.map((f) => f.account!.id))];
  const seen: Seen[] = await db.disbursement.findMany({
    where: { payoutAccountId: { in: ids }, pgReferenceId: { not: null }, OR: [{ status: "PAID", paidAt: { not: null } }, { status: "FAILED", failedAt: { gte: new Date(now.getTime() - 60 * DAY_MS) } }] },
    select: { payoutAccountId: true, status: true, paidAt: true, failedAt: true }, orderBy: { id: "desc" }, take: 5_000,
  });
  const own = new Map(live.map((f) => [f.row.id, failingSince(seen, f.account!.id, (f.watch as any)?.retryAt ?? null)] as const)), down = new Map<string, Date>();
  for (const provider of new Set(live.map((f) => f.row.provider as string))) {
    const mine = live.filter((f) => f.row.provider === provider), bad = new Map(mine.flatMap((f) => { const since = own.get(f.row.id); return since ? [[f.account!.id, since.getTime()] as const] : []; }));
    if (bad.size < PROVIDER_DOWN) continue;
    const since = Math.min(...bad.values()), paid = seen.some((d) => d.status === "PAID" && d.paidAt && d.paidAt.getTime() > since && mine.some((f) => f.account!.id === d.payoutAccountId));
    if (!paid) down.set(provider, new Date(since));
  }
  for (const f of live) {
    const was: Date | null = f.watch?.failingSince ?? null, joinId = f.row.id, since = own.get(joinId) ?? down.get(f.row.provider) ?? null;
    const words = { eventName: f.programme.title, propertyTitle: (f.property as any)?.title, sponsor: (f.sponsor as any).name, programmeKey: f.programme.publicKey };
    if (!since) {
      if (!was) continue;
      const paid = seen.some((d) => d.status === "PAID" && d.payoutAccountId === f.account!.id && d.paidAt && d.paidAt > was);
      await db.eventProgrammeWatch.updateMany({ where: { joinId }, data: { failingSince: null, ...(paid ? { outages: 0 } : {}) } });
      await untell(db, joinId, "down");
      continue;
    }
    if (!was || was.getTime() !== since.getTime()) { await notesOf(db, joinId); await db.eventProgrammeWatch.updateMany({ where: { joinId }, data: { failingSince: since } }); }
    if (!onFallback(since, now)) continue;
    if (await tellOnce(db, joinId, "down")) {
      const outages = Number((f.watch as any)?.outages ?? 0) + 1;
      await db.eventProgrammeWatch.updateMany({ where: { joinId }, data: { outages } });
      if (outages >= MAX_OUTAGES) { await endRoute(db, f, "FAILING", now); continue; }
      const other = await db.payoutAccount.findFirst({ where: { userId: f.row.ownerId, isVerified: true, isActive: true, id: { not: f.account!.id } }, select: { id: true } });
      await Promise.allSettled([notifyOwner(f.row.ownerId, "event_route_fallback", { ...words, hasOther: Boolean(other) }), notifyAdmins("event_route_down", { ...words, hasOther: Boolean(other) })]);
    } else if (now.getTime() - since.getTime() >= TRY_AGAIN_MS) await tryAgain(db, joinId, now);
  }
}
/** Payouts go to the sponsor's account again; what failed before no longer counts. */
export async function tryAgain(db: Db, joinId: number, now = new Date()): Promise<boolean> {
  const done = await db.eventProgrammeWatch.updateMany({ where: { joinId, failingSince: { not: null }, routeEndedAt: null }, data: { failingSince: null, retryAt: now } });
  if (done.count) await untell(db, joinId, "down");
  return done.count > 0;
}

/** Rooms sold for the event, or still open on NoLSAF, against the rooms the owner promised. */
export async function roomsShort(db: Db, rows: any[], now = new Date()): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (!rows.length) return out;
  const homes: any[] = await db.property.findMany({ where: { id: { in: rows.map((r) => r.propertyId) } }, select: { ...STAY_AVAILABILITY_SELECT, status: true } });
  const orders: any[] = await db.eventOrder.findMany({ where: { programmeId: rows[0].programmeId, OR: [{ state: { in: ["PAID", "FULL"] } }, { state: "HELD", heldUntil: { gt: now } }] }, select: { bookingId: true, propertyId: true } });
  const stays: any[] = orders.length ? await db.booking.findMany({ where: { id: { in: orders.map((o) => o.bookingId) }, status: { not: "CANCELED" } }, select: { propertyId: true, roomsQty: true } }) : [];
  // Nights already gone cannot be kept any more, so only what is ahead is asked.
  const first = [dayOf(rows[0].firstNight)!, eatDay(now)].sort()[1], after = addDays(dayOf(rows[0].lastNight)!, 1);
  if (first >= after) return out;
  const left = await roomsLeft(homes, { checkIn: dateOf(first), checkOut: dateOf(after) } as any);
  for (const row of rows) {
    const home = homes.find((h) => h.id === row.propertyId), sold = stays.filter((s) => s.propertyId === row.propertyId).reduce((all, s) => all + Number(s.roomsQty ?? 1), 0);
    // A place that could not be read says nothing about its owner.
    if (home?.status === "APPROVED" && !left.has(row.propertyId)) continue;
    out.set(row.id, Math.max(0, row.rooms - sold - (home?.status === "APPROVED" ? left.get(row.propertyId)!.free : 0)));
  }
  return out;
}

async function watchRooms(db: Db, facts: Facts[], now: Date) {
  for (const programmeId of new Set(facts.filter((f) => f.programme?.status === "SELLING").map((f) => f.row.programmeId as number))) {
    const mine = facts.filter((f) => f.row.programmeId === programmeId);
    // One set of nights is read together; a place on older dates is read with its own.
    for (const nights of new Set(mine.map((f) => `${dayOf(f.row.firstNight)}:${dayOf(f.row.lastNight)}`))) {
      const same = mine.filter((f) => `${dayOf(f.row.firstNight)}:${dayOf(f.row.lastNight)}` === nights);
      for (const [joinId, short] of await roomsShort(db, same.map((f) => f.row), now)) {
        const f = same.find((x) => x.row.id === joinId)!, was = Number((f.watch as any)?.roomsShort ?? 0);
        if (was === short) continue;
        await notesOf(db, joinId);
        const saved = await db.eventProgrammeWatch.updateMany({ where: { joinId, roomsShort: was }, data: { roomsShort: short, roomsShortAt: short ? (was ? undefined : now) : null } });
        if (!saved.count || was || !short) continue;
        const words = { eventName: f.programme.title, propertyTitle: (f.property as any)?.title, promised: f.row.rooms, missing: short, programmeKey: f.programme.publicKey };
        await Promise.allSettled([notifyOwner(f.row.ownerId, "event_rooms_short", words), notifyAdmins("event_rooms_short", words)]);
      }
    }
  }
}

/** One look at every place that is in an event. */
export async function watchProgrammes(now = new Date(), db: Db = shared): Promise<void> {
  if (!db.eventProgrammeWatch) return;
  try {
    const today = eatDay(now), facts = await routeFacts(await db.eventProgrammeProperty.findMany({ where: { state: "JOINED" }, orderBy: { id: "asc" } }));
    const live: Facts[] = [];
    for (const f of facts) try {
      const { row } = f, done = [dayOf(row.routeEndsOn)!, dayOf(row.lastNight)!].sort()[1] < today, why = f.sponsor ? routeOver(f as RouteFacts, today) : null;
      if (why && !f.watch?.routeEndedAt) await endRoute(db, f, why, now);
      if (done) await db.eventProgrammeProperty.updateMany({ where: { id: row.id, state: "JOINED" }, data: { state: "ENDED", endedAt: now, endReason: WHY_ENDED.OVER } });
      else if (!why && f.account && routeActive(f, today)) live.push(f);
    } catch (error: any) { console.error("[event-routes] one place was not checked:", f.row.id, error?.message); }

    // The last day an owner is reminded of is the day this place really stops, whichever event set it.
    const routes = await routesOf({ propertyIds: [...new Set(live.map((f) => f.row.propertyId as number))] }, now);
    for (const f of live) {
      const route = routes.get(f.row.propertyId);
      if (route?.joinId !== f.row.id) continue;
      const left = Math.round((Date.parse(route!.until) - Date.parse(today)) / DAY_MS), word = left <= 7 ? "7" : left <= 30 ? "30" : null;
      if (word && (await tellOnce(db, f.row.id, word))) await notifyOwner(f.row.ownerId, "event_route_ending", { eventName: f.programme.title, propertyTitle: (f.property as any)?.title, sponsor: route!.sponsor, until: inWords(route!.until) });
    }
    await watchAccounts(db, live, now);
    await watchRooms(db, facts.filter((f) => f.property && f.property.ownerId === f.row.ownerId), now);
  } catch (error) { if (!eventTablesMissing(error)) throw error; }
}
