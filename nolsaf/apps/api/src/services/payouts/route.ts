/**
 * Which account pays which property (docs/SPONSORED_EVENTS_STRATEGY.md, phase 4).
 *
 * An owner who hosts a sponsored event agreed that payouts of that one property
 * go to their own account with the sponsor, until a day in the terms. It is
 * worked out here each time money moves, so a route that is over, sold, called
 * off or not working stops by itself and never needs a job to have run first.
 * Every other property is paid to the owner's usual account, as before.
 */
import { prisma } from "@nolsaf/prisma";
import { destinationChangeAnchor, loadPayoutSafeguards } from "./riskScoring.js";
import { agreedAccounts, eatDay, type PayAccount, PAY_ACCOUNT, quietly } from "./routeAccounts.js";

const HOUR_MS = 3_600_000, DAY_MS = 24 * HOUR_MS;
/** A sponsor's account that fails this long gives way to the owner's own. */
export const FALLBACK_MS = 24 * HOUR_MS;
/** After this long on the owner's own account, the sponsor's is tried again. */
export const TRY_AGAIN_MS = 7 * DAY_MS;
/** Stopping this many times in a row ends the route. */
export const MAX_OUTAGES = 3;

const day = (value: Date | string | null | undefined) => (value ? (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10) : null);

export type RouteEnd = "OVER" | "SOLD" | "CONTRACT" | "OFF" | "FAILING";
export type RouteFacts = {
  row: { state: string; ownerId: number; provider: string; routeStartsOn: Date | string; routeEndsOn: Date | string };
  programme: { calledOffAt: Date | null } | null;
  property: { ownerId: number; status: string } | null;
  /** The sponsor of this programme with the row's bank or wallet, or null: then the row only follows another event's route. */
  sponsor: { signedOn: Date | string | null; contractEndsOn: Date | string | null } | null;
  watch: { routeEndedAt: Date | null; routeEndReason: string | null; failingSince: Date | null } | null;
};

/** Why this agreement no longer decides where money goes, or null while it does. A suspended place waits, it does not end. */
export function routeOver(f: RouteFacts, today: string): RouteEnd | null {
  if (f.watch?.routeEndedAt) return (f.watch.routeEndReason as RouteEnd | null) ?? "OVER";
  if (!f.programme || f.programme.calledOffAt) return "OFF";
  if (!f.property || f.property.ownerId !== f.row.ownerId) return "SOLD";
  if (today > day(f.row.routeEndsOn)!) return "OVER";
  if (!f.sponsor?.signedOn || (day(f.sponsor.contractEndsOn) ?? "") < today) return "CONTRACT";
  return null;
}
export const routeActive = (f: RouteFacts, today: string) => f.row.state === "JOINED" && Boolean(f.sponsor) && today >= day(f.row.routeStartsOn)! && !["SUSPENDED", "REJECTED"].includes(String(f.property?.status)) && !routeOver(f, today);
/** The sponsor's account has not worked for a day: pay the owner's own account until it does. */
export const onFallback = (failingSince: Date | null | undefined, now: Date) => Boolean(failingSince) && now.getTime() - failingSince!.getTime() >= FALLBACK_MS;

export type Route = { joinId: number; programmeId: number; propertyId: number; account: PayAccount; provider: string; sponsor: string; event: string; until: string; fallback: boolean };

/** Everything that decides these agreements, read together. `account` is null when it is no longer the owner's own checked one. */
export async function routeFacts(rows: any[]): Promise<Array<RouteFacts & { row: any; programme: any; account: PayAccount | null }>> {
  if (!rows.length) return [];
  const db = prisma as any, programmeIds = [...new Set(rows.map((r) => r.programmeId))];
  const [programmes, sponsors, properties, watches, accounts] = await Promise.all([
    db.eventProgramme.findMany({ where: { id: { in: programmeIds } }, select: { id: true, publicKey: true, eventId: true, title: true, status: true, calledOffAt: true } }),
    db.eventProgrammeSponsor.findMany({ where: { programmeId: { in: programmeIds } } }),
    prisma.property.findMany({ where: { id: { in: rows.map((r) => r.propertyId) } }, select: { id: true, ownerId: true, status: true, title: true } }),
    db.eventProgrammeWatch ? quietly(() => db.eventProgrammeWatch.findMany({ where: { joinId: { in: rows.map((r) => r.id) } } }), []) : [],
    prisma.payoutAccount.findMany({ where: { id: { in: rows.map((r) => r.payoutAccountId) }, isVerified: true }, select: PAY_ACCOUNT }),
  ]) as any[][];
  return rows.map((row) => ({
    row, programme: programmes.find((p) => p.id === row.programmeId) ?? null, property: properties.find((p) => p.id === row.propertyId) ?? null,
    sponsor: sponsors.find((s) => s.programmeId === row.programmeId && s.provider === row.provider) ?? null, watch: watches.find((w) => w.joinId === row.id) ?? null,
    account: accounts.find((a) => a.id === row.payoutAccountId && a.userId === row.ownerId) ?? null,
  }));
}

/** The payout route of each of these properties today. Several agreements: the newest one, until the last day of them all. */
export async function routesOf(where: { ownerId: number } | { propertyIds: number[]; notIn?: number }, now = new Date()): Promise<Map<number, Route>> {
  const db = prisma as any, out = new Map<number, Route>(), today = eatDay(now);
  if (!db.eventProgrammeProperty) return out;
  const asked = "ownerId" in where ? { ownerId: where.ownerId } : { propertyId: { in: where.propertyIds }, ...(where.notIn ? { programmeId: { not: where.notIn } } : {}) };
  const rows: any[] = await quietly(() => db.eventProgrammeProperty.findMany({ where: { state: "JOINED", ...asked }, orderBy: [{ joinedAt: "desc" }, { id: "desc" }] }), []);
  for (const f of await routeFacts(rows)) {
    const { row, account } = f;
    if (!account || !routeActive(f, today)) continue;
    const until = day(row.routeEndsOn)!, first = out.get(row.propertyId);
    if (first) { if (first.provider === row.provider && until > first.until) first.until = until; continue; }
    out.set(row.propertyId, { joinId: row.id, programmeId: row.programmeId, propertyId: row.propertyId, account, provider: row.provider, sponsor: (f.sponsor as any).name, event: f.programme.title, until, fallback: onFallback(f.watch?.failingSince, now) });
  }
  return out;
}

export type PayoutTargets = {
  usual: PayAccount | null; routes: Map<number, Route>;
  /** The account a payout of this property goes to now. */
  of: (propertyId: number | null | undefined) => PayAccount | null;
};
/** Where the owner's money goes now, property by property. `usual` is their own account, the one payouts go to first. */
export async function payoutTargets(ownerId: number, usual: PayAccount | null | undefined, now = new Date()): Promise<PayoutTargets> {
  const routes = await routesOf({ ownerId }, now);
  return { usual: usual ?? null, routes, of: (propertyId) => {
    const route = propertyId == null ? undefined : routes.get(propertyId);
    // With no other account of their own, waiting for the sponsor's is better than paying nobody.
    return route && !(route.fallback && usual) ? route.account : usual ?? null;
  } };
}

/** The property of each booking, asked only when a route makes it matter. */
export async function propertiesOf(bookingIds: number[], targets: PayoutTargets): Promise<Map<number, number>> {
  if (!targets.routes.size || !bookingIds.length) return new Map();
  const rows = await prisma.booking.findMany({ where: { id: { in: bookingIds } }, select: { id: true, propertyId: true } });
  return new Map(rows.map((b) => [b.id, b.propertyId]));
}

/** The ready stays of each account: a property hosting a sponsored event has its own account, the rest share the usual one. */
export async function readyByAccount<R extends { bookingId: number }>(balances: R[], targets: PayoutTargets): Promise<Map<number, R[]>> {
  const placeOf = await propertiesOf(balances.map((row) => row.bookingId), targets), out = new Map<number, R[]>();
  for (const row of balances) {
    const account = targets.of(placeOf.get(row.bookingId));
    if (account) out.set(account.id, [...(out.get(account.id) ?? []), row]);
  }
  return out;
}

/** When this account may first receive money, or null when it may now. A changed account waits; an owner's first never does. */
export async function accountWaitsUntil(account: PayAccount, now: Date): Promise<Date | null> {
  const { recentChangeHours } = await loadPayoutSafeguards(), changed = account.destinationChangedAt ?? account.createdAt;
  if (!changed || now.getTime() >= changed.getTime() + recentChangeHours * HOUR_MS) return null;
  const anchor = await destinationChangeAnchor(account);
  const until = anchor ? new Date(anchor.getTime() + recentChangeHours * HOUR_MS) : null;
  return until && until > now ? until : null;
}

/** One of the owner's own accounts that a confirmed withdrawal may still use: agreed for an event, in use or just over. */
export async function agreedAccount(ownerId: number, accountId: number | null | undefined): Promise<PayAccount | null> {
  if (!accountId || !(await agreedAccounts(ownerId)).has(accountId)) return null;
  return prisma.payoutAccount.findFirst({ where: { id: accountId, userId: ownerId, isVerified: true }, select: PAY_ACCOUNT });
}

/** For payouts staff prepare by hand: the event account this claim or hire must go to, or null when it follows no route. */
export async function routeOfSource(sourceType: string, sourceId: number, now = new Date()): Promise<Route | null> {
  const db = prisma as any;
  if (!db.eventProgrammeProperty || !["OWNER_INVOICE", "EVENT_HIRE"].includes(sourceType)) return null;
  const propertyId = sourceType === "OWNER_INVOICE"
    ? (await prisma.invoice.findUnique({ where: { id: sourceId }, select: { booking: { select: { propertyId: true } } } }))?.booking?.propertyId
    : (await db.eventHireTransfer.findUnique({ where: { id: sourceId }, select: { payeeUserId: true, booking: { select: { ownerId: true, request: { select: { propertyId: true } } } } } }).then((t: any) => (t && t.payeeUserId === t.booking?.ownerId ? t.booking.request?.propertyId : null)));
  if (!propertyId) return null;
  const route = (await routesOf({ propertyIds: [propertyId] }, now)).get(propertyId);
  return route && !route.fallback ? route : null;
}
