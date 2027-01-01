/**
 * Monthly add-on: one calendar for nightly and monthly
 * (docs/LONG_STAY_RENTALS.md section 16).
 *
 * A lease on a monthly add-on holds its dates with one
 * PropertyAvailabilityBlock (source LONG_STAY, tenancyId set). Every nightly
 * reader already counts blocks (booking create, availability, NRMS, iCal), so
 * the nightly side needs no change to respect a lease.
 *
 * The other direction lives here too: before a lease takes dates, the same
 * calendar (paid nightly bookings, fresh unpaid ones still at checkout, every
 * block, NRMS holds, other leases) is counted night by night for the room
 * option, under the same property row lock nightly booking takes.
 *
 * Rules:
 *  - the block is DERIVED from the tenancy: syncLeaseBlock() recomputes it from
 *    the tenancy's status and dates and is called after every status move, in
 *    the same transaction, so a lease and its block never disagree;
 *  - OFFERED holds nothing; ACCEPTED onwards holds move-in to end + turnover;
 *    CANCELLED removes the block; ENDED keeps it to the move-out day + turnover;
 *  - a renewal by the same tenant follows straight on, with no turnover gap.
 */
import { assignedUnit, eatDay, peakUse, roomCount, type StayUse } from "../stayCapacity.js";
import { addMonths } from "./lease.js";
import { AVAILABILITY_BLOCKING_BOOKING_STATUSES } from "../bookingStatus.js";
import { filterPayableAvailabilityBlocks } from "../groupStayAvailabilityBlocks.js";
import { getNrmsMarketplaceHolds } from "../nrmsAvailability.js";
import { effectiveRoomSelectionCode, matchingRoomSelectionCodes, roomsSpecEntries, roomTypeNameFor } from "../roomSelectionCode.js";
import { LongStayListingError, todayInEat } from "./listing.js";
import { TENANCY_DATE_HOLD_STATUSES } from "./tenancyState.js";

export const LEASE_BLOCK_SOURCE = "LONG_STAY";
export const MAX_TURNOVER_DAYS = 7;
/** Nightly guests may book at most this far ahead while monthly priority is on. */
export const MONTHLY_PRIORITY_HORIZON_DAYS = 60;
/** An unpaid nightly booking younger than this may still be paid, so a lease treats it as taken. */
export const FRESH_UNPAID_BOOKING_MINUTES = 30;

const DAY_MS = 86_400_000;

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const isoDay = (value: Date | string | null | undefined): string | null => (value ? eatDay(value) : null);
const atMidnight = (day: string) => new Date(`${day}T00:00:00Z`);
const laterOf = (a: string, b: string) => (a > b ? a : b);

export function isAddonListing(listing: { kind?: string | null } | null | undefined): boolean {
  return listing?.kind === "ADDON";
}

/** An add-on that may take reservations now. */
export function addonOnSale(listing: { kind?: string | null; addonStatus?: string | null } | null | undefined): boolean {
  return isAddonListing(listing) && listing?.addonStatus === "APPROVED";
}

/** Prisma filter: properties that take monthly reservations (a LONG_STAY home, or a nightly listing with an approved add-on). */
export const MONTHLY_ON_SALE_WHERE = {
  OR: [
    { rentalMode: "LONG_STAY", longStayListing: { is: { currency: "TZS" } } },
    { rentalMode: "NIGHTLY", longStayListing: { is: { kind: "ADDON", addonStatus: "APPROVED", currency: "TZS" } } },
  ],
};

/** Does this property take monthly reservations right now? */
export function takesMonthly(property: { rentalMode?: string | null; longStayListing?: { kind?: string | null; addonStatus?: string | null } | null } | null | undefined): boolean {
  if (!property?.longStayListing) return false;
  if (property.rentalMode === "LONG_STAY") return !isAddonListing(property.longStayListing);
  return property.rentalMode === "NIGHTLY" && addonOnSale(property.longStayListing);
}

/**
 * One unit type let by the month: how many of it may be let at once, and its
 * own rent (null = the add-on's rent). Sold on demand up to maxLeases.
 */
export type AddonLine = { roomCode: string; maxLeases: number; monthlyRent: number | null; maxOccupants?: number };

type AddonLinesSource = { roomCode?: string | null; maxLeases?: number | null; addonRooms?: unknown } | null | undefined;

/**
 * The unit types an add-on lets by the month, or null for the whole place.
 * addonRooms holds them; an add-on saved before it existed has one roomCode.
 */
export function addonLines(listing: AddonLinesSource): AddonLine[] | null {
  const raw = Array.isArray(listing?.addonRooms) ? (listing!.addonRooms as any[]) : [];
  const lines: AddonLine[] = [];
  for (const r of raw) {
    const code = typeof r?.roomCode === "string" ? r.roomCode.trim() : "";
    if (!code || lines.some((l) => l.roomCode.toLowerCase() === code.toLowerCase())) continue;
    const rent = Number(r?.monthlyRent);
    const maxOccupants = Number(r?.maxOccupants);
    lines.push({ roomCode: code, maxLeases: Math.max(1, Math.trunc(Number(r?.maxLeases)) || 1), monthlyRent: Number.isFinite(rent) && rent > 0 ? rent : null,
      ...(Number.isSafeInteger(maxOccupants) && maxOccupants >= 1 ? { maxOccupants } : {}) });
  }
  if (lines.length) return lines;
  if (listing?.roomCode) return [{ roomCode: listing.roomCode, maxLeases: Math.max(1, Number(listing.maxLeases) || 1), monthlyRent: null }];
  return null;
}

/** The line for a unit type, matched case-insensitively. */
export function addonLineFor(listing: AddonLinesSource, roomCode: string | null | undefined): AddonLine | null {
  if (!roomCode) return null;
  return addonLines(listing)?.find((l) => l.roomCode.toLowerCase() === roomCode.toLowerCase()) ?? null;
}

/**
 * The add-on context of a property's listing for one unit type, or null for a
 * LONG_STAY home. With several types, pass the tenancy's or the visitor's
 * roomCode; one not let by the month gets maxLeases 0, which refuses every lease.
 * Without a roomCode the first type is used (a listing of one type).
 */
export function addonContext(
  property: { id: number; rentalMode?: string | null; longStayListing?: ({ kind?: string | null } & NonNullable<AddonLinesSource>) | null },
  roomCode?: string | null,
): AddonContext | null {
  const lines = addonLines(property.longStayListing);
  if (property.rentalMode === "LONG_STAY") {
    if (!lines) return null;
  } else if (property.rentalMode !== "NIGHTLY" || !isAddonListing(property.longStayListing)) return null;
  if (!lines) return { propertyId: property.id, roomCode: null, maxLeases: 1 };
  const line = roomCode === undefined ? lines[0] : addonLineFor(property.longStayListing, roomCode);
  if (!line) return { propertyId: property.id, roomCode: roomCode ?? null, maxLeases: 0 };
  return { propertyId: property.id, roomCode: line.roomCode, maxLeases: line.maxLeases };
}

/** The terms a unit type is let on: the add-on's, with the type's own rent. */
export function termsForLine<T extends { monthlyRent: number; residencyRules?: { maxOccupants: number } | null }>(terms: T, line: AddonLine | null | undefined): T {
  if (!line) return terms;
  return {
    ...terms,
    monthlyRent: line.monthlyRent ?? terms.monthlyRent,
    ...(line.maxOccupants && terms.residencyRules ? {
      residencyRules: { ...terms.residencyRules, maxOccupants: line.maxOccupants },
    } : {}),
  };
}

/** The lowest monthly rent among the unit types let by the month, or the home's one rent. */
export function lowestMonthlyRent(listing: AddonLinesSource & { monthlyRent?: unknown }): number | null {
  const base = Number(listing?.monthlyRent);
  const rents = (addonLines(listing) ?? [{ monthlyRent: null }]).map((line) => line.monthlyRent ?? base).filter((rent) => Number.isFinite(rent) && rent > 0);
  return rents.length ? Math.min(...rents) : null;
}

/** The room type a monthly add-on lets, as the lease names it (falls back to its code). */
export function addonRoomLabel(roomsSpec: unknown, roomCode: string): string {
  const entry = roomsSpecEntries(roomsSpec).find((e: any) => effectiveRoomSelectionCode(e) === roomCode);
  const name = entry ? String(roomTypeNameFor(entry) || "").trim() : "";
  return name || roomCode;
}

export function clampTurnover(days: unknown): number {
  const n = Math.trunc(Number(days));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(MAX_TURNOVER_DAYS, n);
}

// ---------- The block a lease holds ----------

type TenancyForBlock = {
  status: string;
  moveInDate: Date | string | null;
  endDate: Date | string | null;
  endedAt?: Date | string | null;
};

/**
 * The [start, end) days a lease holds on the nightly calendar, or null when it
 * holds nothing. `followedByRenewal` drops the turnover gap when the same
 * tenant's next lease starts on the end date.
 */
export function leaseBlockRange(
  tenancy: TenancyForBlock,
  turnoverDays: number,
  opts: { followedByRenewal?: boolean; today?: string } = {},
): { start: string; end: string } | null {
  const start = isoDay(tenancy.moveInDate);
  const end = isoDay(tenancy.endDate);
  if (!start || !end) return null;
  const today = opts.today ?? todayInEat();
  const gap = opts.followedByRenewal ? 0 : clampTurnover(turnoverDays);

  if (tenancy.status === "ENDED") {
    // The home is free from the move-out day, after the turnover days.
    const left = isoDay(tenancy.endedAt) ?? end;
    const until = addDays(left < end ? left : end, gap);
    return until > start ? { start, end: until } : null;
  }
  if (!TENANCY_DATE_HOLD_STATUSES.includes(tenancy.status)) return null;
  // Past the end with nobody confirming move-out: still occupied, held day by day.
  const occupiedTo = tenancy.status === "OVERDUE" ? laterOf(end, addDays(today, 1)) : end;
  return { start, end: addDays(occupiedTo, gap) };
}

/**
 * Recomputes the block a tenancy holds and writes it (create, move or delete).
 * Safe to call any number of times. Does nothing for a lease that is not on a
 * monthly add-on of a nightly listing.
 */
/** A client that can read and write lease holds (callers in tests pass narrow fakes). */
function canSync(db: any): boolean {
  return typeof db?.tenancy?.findUnique === "function"
    && typeof db?.tenancy?.findFirst === "function"
    && typeof db?.property?.findUnique === "function"
    && typeof db?.propertyAvailabilityBlock?.findUnique === "function";
}

export async function syncLeaseBlock(db: any, tenancyId: number, today = todayInEat(), checkExtension = false): Promise<void> {
  if (!canSync(db)) return;
  const tenancy = await db.tenancy.findUnique({
    where: { id: tenancyId },
    select: { id: true, publicRef: true, propertyId: true, landlordId: true, tenantId: true, status: true, moveInDate: true, endDate: true, endedAt: true, roomCode: true },
  });
  if (!tenancy) return;
  const property = await db.property.findUnique({
    where: { id: tenancy.propertyId },
    select: { rentalMode: true, longStayListing: { select: { kind: true, turnoverDays: true } } },
  });
  const existing = await db.propertyAvailabilityBlock.findUnique({ where: { tenancyId: tenancy.id }, select: { id: true, endDate: true } });
  const onAddon = property?.rentalMode === "NIGHTLY" && isAddonListing(property?.longStayListing);
  if (!onAddon && !(property?.rentalMode === "LONG_STAY" && tenancy.roomCode)) {
    if (existing) await db.propertyAvailabilityBlock.delete({ where: { id: existing.id } });
    return;
  }

  const end = isoDay(tenancy.endDate);
  const renewal = end
    ? await db.tenancy.findFirst({
        where: { propertyId: tenancy.propertyId, tenantId: tenancy.tenantId, roomCode: tenancy.roomCode ?? null, id: { not: tenancy.id }, moveInDate: atMidnight(end), status: { in: TENANCY_DATE_HOLD_STATUSES } },
        select: { id: true },
      })
    : null;
  const range = leaseBlockRange(tenancy, property!.longStayListing!.turnoverDays, { followedByRenewal: Boolean(renewal), today });
  if (!range) {
    if (existing) await db.propertyAvailabilityBlock.delete({ where: { id: existing.id } });
    return;
  }
  if (checkExtension) {
    const start = [today, range.start, isoDay(existing?.endDate) ?? range.start].sort().pop()!;
    if (start < range.end) {
      const refusal = await leaseCalendarRefusal(db, {
        propertyId: tenancy.propertyId, roomCode: tenancy.roomCode ?? null, maxLeases: Number.MAX_SAFE_INTEGER,
      }, { start, end: range.end }, { tenancyId: tenancy.id });
      if (refusal) throw new LongStayListingError("The longer turnover conflicts with an existing stay or hold. Keep the current turnover or choose fewer days.", 409);
    }
  }
  const data = {
    propertyId: tenancy.propertyId,
    ownerId: tenancy.landlordId,
    startDate: atMidnight(range.start),
    endDate: atMidnight(range.end),
    roomCode: tenancy.roomCode ?? null,
    bedsBlocked: 1,
    source: LEASE_BLOCK_SOURCE,
    // Never billable through NRMS: the rent is the tenancy's.
    kind: "OPERATIONAL",
    // No tenant name or contact on the calendar.
    notes: `Let by the month (lease ${tenancy.publicRef})`,
  };
  if (existing) await db.propertyAvailabilityBlock.update({ where: { id: existing.id }, data });
  else await db.propertyAvailabilityBlock.create({ data: { ...data, tenancyId: tenancy.id } });
}

/** After a status move: this lease's block, and the previous lease of the same tenant (a renewal closes its turnover gap). */
export async function syncLeaseBlocksAfterMove(db: any, tenancyId: number): Promise<void> {
  if (!canSync(db)) return;
  await syncLeaseBlock(db, tenancyId);
  const t = await db.tenancy.findUnique({ where: { id: tenancyId }, select: { propertyId: true, tenantId: true, roomCode: true, moveInDate: true } });
  if (!t?.moveInDate) return;
  const previous = await db.tenancy.findFirst({
    where: { propertyId: t.propertyId, tenantId: t.tenantId, roomCode: t.roomCode ?? null, id: { not: tenancyId }, endDate: t.moveInDate },
    select: { id: true },
  });
  if (previous) await syncLeaseBlock(db, previous.id);
}

/**
 * Worker safety net: re-derives the block of every lease on a monthly add-on
 * that still holds or recently held dates, and removes blocks whose lease no
 * longer holds any. Also extends OVERDUE leases day by day. Returns how many
 * leases were checked.
 */
export async function reconcileLeaseBlocks(db: any, today = todayInEat()): Promise<number> {
  const addonPropertyIds: number[] = (await db.longStayListing.findMany({ where: { OR: [{ kind: "ADDON" }, { roomCode: { not: null } }] }, select: { propertyId: true }, take: 2000 }))
    .map((r: { propertyId: number }) => r.propertyId);
  const strayBlocks: Array<{ tenancyId: number }> = await db.propertyAvailabilityBlock.findMany({
    where: { source: LEASE_BLOCK_SOURCE, tenancyId: { not: null }, endDate: { gt: atMidnight(addDays(today, -1)) } },
    select: { tenancyId: true },
    take: 2000,
  });
  const ids = new Set<number>(strayBlocks.map((b) => b.tenancyId));
  if (addonPropertyIds.length) {
    const held: Array<{ id: number }> = await db.tenancy.findMany({
      where: { propertyId: { in: addonPropertyIds }, status: { in: [...TENANCY_DATE_HOLD_STATUSES, "ENDED", "CANCELLED"] }, updatedAt: { gt: new Date(Date.now() - 30 * DAY_MS) } },
      select: { id: true },
      take: 2000,
    });
    for (const t of held) ids.add(t.id);
    const live: Array<{ id: number }> = await db.tenancy.findMany({ where: { propertyId: { in: addonPropertyIds }, status: { in: TENANCY_DATE_HOLD_STATUSES } }, select: { id: true }, take: 2000 });
    for (const t of live) ids.add(t.id);
  }
  for (const id of ids) {
    await syncLeaseBlock(db, id, today).catch((err: any) => console.error("[leaseBlock] reconcile failed", id, err?.message));
  }
  return ids.size;
}

// ---------- The shared calendar, counted night by night ----------

export type AddonContext = {
  propertyId: number;
  roomCode: string | null;
  maxLeases: number;
};

type Occupant = StayUse;

/** Rooms of the add-on's option: 1 for the whole place. */
export function optionCapacity(roomsSpec: unknown, roomCode: string | null): number {
  if (!roomCode) return 1;
  const entry = roomsSpecEntries(roomsSpec).find((e) => effectiveRoomSelectionCode(e).toLowerCase() === roomCode.toLowerCase()) as any;
  if (!entry) return 0;
  return roomCount(entry);
}

function optionTypeName(roomsSpec: unknown, roomCode: string | null): string | null {
  if (!roomCode) return null;
  const entry = roomsSpecEntries(roomsSpec).find((e) => effectiveRoomSelectionCode(e).toLowerCase() === roomCode.toLowerCase());
  return entry ? roomTypeNameFor(entry) || null : null;
}

/** Does a stored booking or block room code take a room of the add-on's option? */
function touchesOption(stored: string | null | undefined, roomCode: string | null, roomsSpec: unknown): boolean {
  // Whole place: anything on the property takes it. A booking or block with no
  // room code on a multi-room home is counted too: it cannot be shown to be elsewhere.
  if (!roomCode || !stored) return true;
  return matchingRoomSelectionCodes(stored, [roomCode], roomsSpec).length > 0;
}

/**
 * Everything that takes a room of the add-on's option between `from` and `to`,
 * read the way nightly booking reads it. `exclude` leaves out one tenancy's
 * own block (the lease being checked).
 */
async function loadOccupants(db: any, ctx: AddonContext, roomsSpec: unknown, from: string, to: string, exclude: { tenancyId?: number; tenantId?: number; moveIn?: string } = {}, now = new Date()): Promise<Occupant[]> {
  const start = atMidnight(from);
  const end = atMidnight(to);
  const fresh = new Date(now.getTime() - FRESH_UNPAID_BOOKING_MINUTES * 60_000);
  const [bookings, rawBlocks] = await Promise.all([
    db.booking.findMany({
      where: {
        propertyId: ctx.propertyId,
        checkIn: { lt: end },
        checkOut: { gt: start },
        OR: [{ status: { in: [...AVAILABILITY_BLOCKING_BOOKING_STATUSES] } }, { status: "NEW", createdAt: { gte: fresh } }],
      },
      select: { checkIn: true, checkOut: true, roomCode: true, roomsQty: true },
    }),
    db.propertyAvailabilityBlock.findMany({
      where: { propertyId: ctx.propertyId, migratedReservationId: null, startDate: { lt: end }, endDate: { gt: start } },
      select: { id: true, startDate: true, endDate: true, roomCode: true, bedsBlocked: true, source: true, notes: true, tenancyId: true },
    }),
  ]);
  const blocks = await filterPayableAvailabilityBlocks(rawBlocks, db);
  const nrms = db.nrmsGroupBlock ? await getNrmsMarketplaceHolds(db, ctx.propertyId, start, end) : [];

  // The tenant's own previous lease ends on this move-in: no turnover gap between them.
  const leaseIds = blocks.map((b: any) => b.tenancyId).filter((id: unknown): id is number => typeof id === "number");
  const predecessors = new Map<number, string>();
  if (exclude.tenantId && exclude.moveIn && leaseIds.length) {
    const rows = await db.tenancy.findMany({ where: { id: { in: leaseIds }, tenantId: exclude.tenantId, roomCode: ctx.roomCode }, select: { id: true, endDate: true } });
    for (const r of rows) if (isoDay(r.endDate) === exclude.moveIn) predecessors.set(r.id, exclude.moveIn);
  }

  const out: Occupant[] = [];
  for (const b of bookings) {
    if (!touchesOption(b.roomCode, ctx.roomCode, roomsSpec)) continue;
    out.push({ unit: assignedUnit(b.roomCode, ctx.roomCode ?? ""), start: isoDay(b.checkIn)!, end: isoDay(b.checkOut)!, weight: Math.max(1, Number(b.roomsQty) || 1), lease: false });
  }
  for (const b of blocks as any[]) {
    if (exclude.tenancyId && b.tenancyId === exclude.tenancyId) continue;
    if (!touchesOption(b.roomCode, ctx.roomCode, roomsSpec)) continue;
    const trimmedEnd = b.tenancyId != null ? predecessors.get(b.tenancyId) : undefined;
    out.push({ unit: assignedUnit(b.roomCode, ctx.roomCode ?? ""), start: isoDay(b.startDate)!, end: trimmedEnd ?? isoDay(b.endDate)!, weight: Math.max(1, Number(b.bedsBlocked) || 1), lease: b.tenancyId != null });
  }
  const typeName = optionTypeName(roomsSpec, ctx.roomCode)?.toLowerCase() ?? null;
  for (const h of nrms as any[]) {
    if (ctx.roomCode && typeName && String(h.roomTypeName ?? "").trim().toLowerCase() !== typeName) continue;
    out.push({ unit: h.roomUnitCode?.trim().toLowerCase() || undefined, start: isoDay(h.startDate)!, end: isoDay(h.endDate)!, weight: Math.max(1, Number(h.bedsBlocked) || 1), lease: false });
  }
  return out;
}

/** Rooms taken and leases running on each night of [from, to). */
function nightly(occupants: Occupant[], from: string, to: string): Array<{ day: string; used: number; leases: number }> {
  const nights: Array<{ day: string; used: number; leases: number }> = [];
  for (let day = from; day < to; day = addDays(day, 1)) {
    let used = 0;
    let leases = 0;
    for (const o of occupants) {
      if (o.start <= day && day < o.end) {
        used += o.weight;
        if (o.lease) leases += 1;
      }
    }
    nights.push({ day, used, leases });
  }
  return nights;
}

/**
 * Why a lease cannot hold [start, end) on the add-on's option, or null when it
 * can. Call inside the transaction that writes the lease, after
 * lockPropertyCalendar().
 */
export async function leaseCalendarRefusal(
  db: any,
  ctx: AddonContext,
  range: { start: string; end: string },
  exclude: { tenancyId?: number; tenantId?: number; moveIn?: string } = {},
  now = new Date(),
): Promise<string | null> {
  const property = await db.property.findUnique({ where: { id: ctx.propertyId }, select: { roomsSpec: true } });
  if (ctx.maxLeases < 1) return "This unit is no longer available.";
  const capacity = optionCapacity(property?.roomsSpec, ctx.roomCode);
  if (capacity < 1) return "The room offered by the month is no longer on this listing.";
  const occupants = await loadOccupants(db, ctx, property?.roomsSpec, range.start, range.end, exclude, now);
  const night = peakUse(occupants, range.start, range.end);
  if (night.leases + 1 > Math.max(1, ctx.maxLeases)) return `Every room offered by the month is let on ${night.day}. Choose a later move-in.`;
  if (night.used + 1 > capacity) return `Nightly guests or another booking hold this home on ${night.day}. Choose another move-in date.`;
  return null;
}

/**
 * The first move-in day from `from` (within `searchDays`) with a free run of
 * `runDays` plus turnover, or null. Used for "earliest move-in" on the listing.
 */
export async function earliestLeaseStart(
  db: any,
  ctx: AddonContext,
  input: { from: string; searchDays: number; runDays: number; turnoverDays: number },
  now = new Date(),
): Promise<string | null> {
  const property = await db.property.findUnique({ where: { id: ctx.propertyId }, select: { roomsSpec: true } });
  const capacity = optionCapacity(property?.roomsSpec, ctx.roomCode);
  if (capacity < 1) return null;
  const span = input.runDays + clampTurnover(input.turnoverDays);
  const to = addDays(input.from, input.searchDays + span);
  const nights = nightly(await loadOccupants(db, ctx, property?.roomsSpec, input.from, to, {}, now), input.from, to);
  const fits = nights.map((n) => n.used + 1 <= capacity && n.leases + 1 <= Math.max(1, ctx.maxLeases));
  for (let i = 0; i <= input.searchDays; i += 1) {
    let ok = true;
    for (let j = i; j < i + span; j += 1) {
      if (!fits[j]) { ok = false; i = j; break; }
    }
    if (ok) return nights[i]?.day ?? null;
  }
  return null;
}

// Match the exact lease end (including short months), with one inventory
// read across all candidate terms. The confirmation transaction checks again.
export async function leaseStartsByTerm(db: any, ctx: AddonContext, roomsSpec: unknown,
  from: string, latest: string, terms: readonly number[], turnover: number) {
  const result: Record<number, string[]> = Object.fromEntries(terms.map(t => [t, []]));
  const capacity = optionCapacity(roomsSpec, ctx.roomCode);
  if (!terms.length || capacity < 1 || from > latest) return result;
  const gap = clampTurnover(turnover);
  const to = addDays(addMonths(latest, Math.max(...terms)), gap);
  const rows = await loadOccupants(db, ctx, roomsSpec, from, to);
  for (let day = from; day <= latest; day = addDays(day, 1)) {
    for (const months of terms) {
      const peak = peakUse(rows, day, addDays(addMonths(day, months), gap));
      if (peak.used < capacity && peak.leases < ctx.maxLeases) result[months].push(day);
    }
  }
  return result;
}

/** The same row lock nightly booking takes, so a lease and a nightly guest can never both win. */
export async function lockPropertyCalendar(db: any, propertyId: number): Promise<void> {
  if (typeof db?.$executeRaw !== "function") return;
  await db.$executeRaw`SELECT id FROM \`property\` WHERE id = ${propertyId} FOR UPDATE`;
}

// ---------- Monthly priority on the nightly side ----------

/**
 * Why a nightly booking is refused by the add-on's monthly priority, or null.
 * While on, the add-on's option can be booked by the night at most 60 days ahead.
 */
export function monthlyPriorityRefusal(
  listing: { kind?: string | null; addonStatus?: string | null; monthlyPriority?: boolean | null; roomCode?: string | null; maxLeases?: number | null; addonRooms?: unknown } | null | undefined,
  booking: { checkOut: Date; roomCode: string | null },
  roomsSpec: unknown,
  today = todayInEat(),
): string | null {
  if (!addonOnSale(listing) || !listing?.monthlyPriority) return null;
  const codes = (addonLines(listing) ?? []).map((l) => l.roomCode);
  if (codes.length && booking.roomCode && matchingRoomSelectionCodes(booking.roomCode, codes, roomsSpec).length === 0) return null;
  const limit = addDays(today, MONTHLY_PRIORITY_HORIZON_DAYS);
  // checkOut is exclusive: the last night is the day before.
  const lastNight = isoDay(new Date(booking.checkOut.getTime() - DAY_MS))!;
  if (lastNight <= limit) return null;
  return `This room can be booked by the night up to ${limit}. Later dates are kept for monthly tenants.`;
}
