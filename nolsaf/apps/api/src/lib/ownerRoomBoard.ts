import { AVAILABILITY_BLOCKING_BOOKING_STATUSES } from "./bookingStatus.js";
import { customerBookingReference } from "./customerBookingReference.js";
import { filterPayableAvailabilityBlocks } from "./groupStayAvailabilityBlocks.js";
import { getNrmsMarketplaceHolds, type NrmsMarketplaceHold } from "./nrmsAvailability.js";
import { effectiveRoomSelectionCode, matchingRoomSelectionCodes, roomsSpecEntries, roomTypeNameFor } from "./roomSelectionCode.js";
import { eatDay, roomCount } from "./stayCapacity.js";

/** The owner's room board: one line per room, one square per night. */
export const BOARD_NIGHTS = 14;
const DAY = 24 * 60 * 60 * 1000;

/** "2026-12-26" as it is stored: the hotel day at midnight UTC, the same as every booking. */
export const dayDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
export const addNights = (day: string, nights: number) => new Date(dayDate(day).getTime() + nights * DAY).toISOString().slice(0, 10);
const nightsFrom = (first: string, day: string) => Math.round((dayDate(day).getTime() - dayDate(first).getTime()) / DAY);

export type BoardUnit = {
  /** "Single-5", the same name the floor plan gives the room. */
  code: string;
  name: string;
  type: string;
  floor: number;
  /** The option it is sold as, such as "Single 1 King". */
  pool: string;
  /** What a hold on this one room is saved under. Sales read the option, the board reads the room. */
  holdCode: string;
};
type Pool = { key: string; type: string; total: number };

/** Every room of a home, numbered the way the floor plan numbers them. */
export function boardUnits(roomsSpec: unknown): { units: BoardUnit[]; pools: Pool[] } {
  const units: BoardUnit[] = [], pools = new Map<string, Pool>(), next = new Map<string, number>();
  for (const entry of roomsSpecEntries(roomsSpec) as any[]) {
    const type = roomTypeNameFor(entry) || "Room", key = effectiveRoomSelectionCode(entry), count = roomCount(entry);
    const pool = pools.get(key.toLowerCase()) ?? { key, type, total: 0 };
    pool.total += count;
    pools.set(key.toLowerCase(), pool);
    let spread: any = entry?.floorDistribution;
    if (typeof spread === "string") { try { spread = JSON.parse(spread); } catch { spread = null; } }
    const floors = Object.entries(spread && typeof spread === "object" ? spread : {})
      .map(([floor, n]) => [Math.trunc(Number(floor)), Math.trunc(Number(n))])
      .filter(([floor, n]) => Number.isFinite(floor) && n > 0)
      .sort((a, b) => a[0] - b[0])
      .flatMap(([floor, n]) => Array.from({ length: Math.min(n, count) }, () => Math.max(0, floor)));
    for (let i = 0; i < count; i++) {
      const n = (next.get(type) ?? 0) + 1;
      next.set(type, n);
      const holdCode = `${pool.key}-${n}`;
      units.push({ code: `${type}-${n}`, name: `${type} ${n}`, type, floor: floors[i] ?? 0, pool: pool.key, holdCode: holdCode.length <= 60 ? holdCode : `${type}-${n}`.slice(0, 60) });
    }
  }
  return { units, pools: [...pools.values()] };
}

export type BoardEntry = {
  kind: "booked" | "held";
  start: string;
  end: string;
  rooms: number;
  ref: string | null;
  /** The room itself, when the record names one that is not in `ref`. */
  unitCode?: string | null;
  blockId?: number;
  /** What the owner sees on the line and in its details. */
  show: Record<string, unknown>;
};

/** Which options, and which one room, a stored room code means. */
export function boardTarget(ref: string | null, home: { units: BoardUnit[]; pools: Pool[] }, roomsSpec: unknown, unitCode?: string | null) {
  const same = (code: string) => (u: BoardUnit) => u.holdCode.toLowerCase() === code || u.code.toLowerCase() === code;
  for (const code of [unitCode, ref]) {
    const unit = code ? home.units.find(same(code.trim().toLowerCase())) : undefined;
    if (unit) return { unit, pools: [unit.pool] };
  }
  const keys = home.pools.map((p) => p.key);
  return { unit: null, pools: ref ? matchingRoomSelectionCodes(ref, keys, roomsSpec) : keys };
}

export type BoardStay = { from: number; to: number; roomSet: boolean } & Pick<BoardEntry, "kind" | "show">;

/** Puts every stay on a room. One that names only its kind of room takes the first room free for all its nights. */
export function buildBoard(roomsSpec: unknown, entries: BoardEntry[], first: string, nights: number) {
  const home = boardUnits(roomsSpec);
  // A home that lists no rooms is still one line, held whole.
  if (!home.units.length) home.units.push({ code: "home", name: "Whole home", type: "Home", floor: 0, pool: "", holdCode: "" });
  const alone = home.units.length === 1;
  const rows = new Map(home.units.map((u) => [u.code, [] as Array<BoardEntry & { roomSet: boolean }>]));
  const clash = (code: string, e: BoardEntry) => rows.get(code)!.some((x) => x.start < e.end && x.end > e.start);
  const waiting: Array<{ entry: BoardEntry; rooms: number }> = [];
  const placed = entries.map((entry) => ({ entry, ...(alone ? { unit: null, pools: [home.units[0].pool] } : boardTarget(entry.ref, home, roomsSpec, entry.unitCode)) }))
    .sort((a, b) => Number(!a.unit) - Number(!b.unit) || a.entry.start.localeCompare(b.entry.start) || b.entry.end.localeCompare(a.entry.end));
  for (const { entry, unit, pools } of placed) {
    if (unit) { rows.get(unit.code)!.push({ ...entry, roomSet: true }); continue; }
    // A stay with no room at all is only put on a line when the home sells one kind of room.
    const can = !entry.ref && home.pools.length > 1 ? [] : home.units.filter((u) => pools.includes(u.pool) && !clash(u.code, entry)).slice(0, entry.rooms);
    for (const u of can) rows.get(u.code)!.push({ ...entry, roomSet: alone });
    if (can.length < entry.rooms) waiting.push({ entry, rooms: entry.rooms - can.length });
  }
  const last = addNights(first, nights);
  const seen = (e: BoardEntry) => e.start < last && e.end > first;
  const line = (e: BoardEntry) => ({ kind: e.kind, from: nightsFrom(first, e.start), to: nightsFrom(first, e.end), show: e.show });
  return {
    rooms: home.units.map((u) => ({
      name: alone ? "Whole home" : u.name, type: u.type, floor: u.floor, holdCode: u.holdCode || null, planName: u.name,
      stays: rows.get(u.code)!.filter(seen).sort((a, b) => a.start.localeCompare(b.start)).map((e): BoardStay => ({ ...line(e), roomSet: e.roomSet })),
    })),
    waiting: waiting.filter((w) => seen(w.entry)).map((w) => ({ ...line(w.entry), rooms: w.rooms })),
  };
}

/** Rooms with nobody in them that night. */
export function freeOn(roomsSpec: unknown, entries: BoardEntry[], day: string) {
  const total = boardUnits(roomsSpec).units.length || 1;
  const used = entries.filter((e) => e.start <= day && e.end > day).reduce((n, e) => n + e.rooms, 0);
  return { rooms: total, free: Math.max(0, total - used) };
}

export type HoldRefusal = { status: number; body: Record<string, unknown> };

/** Null when these rooms are free on every night. Otherwise says which night is full. */
export function holdRefusal(roomsSpec: unknown, entries: BoardEntry[], ask: { ref: string | null; start: string; end: string; rooms: number }): HoldRefusal | null {
  const home = boardUnits(roomsSpec);
  const live = entries.filter((e) => e.start < ask.end && e.end > ask.start);
  const full = (message: string, extra: object = {}) => ({ status: 400, body: { error: "ROOMS_AT_CAPACITY", message, bedsRequested: ask.rooms, roomsLeft: 0, otherRoomTypes: [], ...extra } });
  if (!home.units.length) return live.length ? full("Someone already has this home on those nights.") : null;
  const want = boardTarget(ask.ref, home, roomsSpec);
  if (!want.pools.length) return { status: 400, body: { error: "ROOM_NOT_FOUND", message: "That room is no longer in this home. Refresh and choose again." } };
  const targets = live.map((e) => ({ e, ...boardTarget(e.ref, home, roomsSpec, e.unitCode) }));
  if (want.unit && targets.some((t) => t.unit === want.unit)) return full(`${want.unit.name} is already taken on one of those nights.`, { roomType: want.unit.type });

  // The fewest rooms left on any one night, so stays that follow each other never count together.
  const left = (key: string) => {
    const mine = targets.filter((t) => t.pools.includes(key)).map((t) => t.e);
    let used = 0, on = ask.start;
    for (const day of [ask.start, ...mine.map((e) => e.start).filter((d) => d > ask.start)]) {
      const n = mine.filter((e) => e.start <= day && e.end > day).reduce((sum, e) => sum + e.rooms, 0);
      if (n > used) { used = n; on = day; }
    }
    return { rooms: Math.max(0, home.pools.find((p) => p.key === key)!.total - used), used, on };
  };
  // An old name that covers several options fits when one of them has the rooms. No name at all means every option.
  const checked = want.pools.map((key) => ({ key, ...left(key) }));
  const fits = ask.ref ? checked.some((c) => c.rooms >= ask.rooms) : checked.every((c) => c.rooms >= ask.rooms);
  if (fits) return null;
  const worst = ask.ref ? checked.reduce((a, b) => (b.rooms > a.rooms ? b : a)) : checked.reduce((a, b) => (b.rooms < a.rooms ? b : a));
  const pool = home.pools.find((p) => p.key === worst.key)!;
  const night = dayDate(worst.on).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
  return full(worst.rooms ? `Only ${worst.rooms} ${pool.type} ${worst.rooms === 1 ? "room is" : "rooms are"} free on ${night}.` : `Every ${pool.type} room is taken on ${night}.`, {
    roomType: pool.type, roomsLeft: worst.rooms, totalRooms: pool.total, bookedRooms: worst.used, blockedRooms: 0,
    otherRoomTypes: home.pools.filter((p) => !want.pools.includes(p.key)).map((p) => ({ type: p.key, roomsLeft: left(p.key).rooms })).filter((p) => p.roomsLeft > 0),
  });
}

export const BOARD_BOOKING_SELECT = { id: true, propertyId: true, status: true, checkIn: true, checkOut: true, guestName: true, roomCode: true, roomsQty: true, user: { select: { name: true } } } as const;
export const BOARD_BLOCK_SELECT = {
  id: true, propertyId: true, startDate: true, endDate: true, roomCode: true, source: true, kind: true, tenancyId: true, bedsBlocked: true,
  guestName: true, guestPhone: true, nationality: true, amountPaid: true, currency: true, paidVia: true, notes: true,
} as const;

/** Who looks after a hold. Only the owner's own ones can be changed here. */
export function holdKeeper(block: { source?: string | null; kind?: string | null; tenancyId?: number | null }) {
  if (block.tenancyId != null) return "lease";
  if (block.kind === "CHANNEL_CALENDAR") return "calendar";
  return String(block.source ?? "").toUpperCase() === "GROUP_STAY" ? "group" : "you";
}

export function boardEntries(bookings: any[], blocks: any[], nrms: NrmsMarketplaceHold[], roomsInHome: number): BoardEntry[] {
  return [
    ...bookings.map((b): BoardEntry => ({
      kind: "booked", start: eatDay(b.checkIn), end: eatDay(b.checkOut), rooms: Math.max(1, Number(b.roomsQty) || 1), ref: b.roomCode || null,
      show: { by: "nolsaf", who: b.guestName ?? b.user?.name ?? null, here: b.status === "CHECKED_IN", bookingReference: customerBookingReference(b.id) },
    })),
    ...blocks.map((b): BoardEntry => {
      const by = holdKeeper(b);
      return {
        kind: "held", start: eatDay(b.startDate), end: eatDay(b.endDate), ref: b.roomCode || null, blockId: b.id,
        rooms: by === "lease" && !b.roomCode ? Math.max(1, roomsInHome) : Math.max(1, Number(b.bedsBlocked) || 1),
        show: by === "you" || by === "calendar"
          ? { by, who: b.guestName ?? null, source: b.source ?? null, ...(by === "you" ? { id: b.id, holdCode: b.roomCode ?? null, rooms: Math.max(1, Number(b.bedsBlocked) || 1), phone: b.guestPhone ?? null, country: b.nationality ?? null,
            paid: b.amountPaid == null ? null : Number(b.amountPaid), currency: b.currency ?? null, paidVia: b.paidVia ?? null, note: b.notes ?? null, start: eatDay(b.startDate), end: eatDay(b.endDate) } : {}) }
          : { by, who: null },
      };
    }),
    ...nrms.map((h): BoardEntry => ({
      kind: h.nrmsKind === "RESERVATION" ? "booked" : "held", start: eatDay(h.startDate), end: eatDay(h.endDate), rooms: Math.max(1, h.bedsBlocked || 1),
      ref: h.roomTypeName || h.roomCode, unitCode: h.roomUnitCode, show: { by: "nrms", who: h.label, here: h.reservationStatus === "CHECKED_IN" },
    })),
  ];
}

/** Everything that takes a room in these homes on these nights, by home. */
export async function loadBoardEntries(db: any, homes: Array<{ id: number; roomsSpec: unknown }>, first: string, last: string, skipBlockId?: number): Promise<Map<number, BoardEntry[]>> {
  const ids = homes.map((h) => h.id);
  if (!ids.length) return new Map();
  // Old holds start at 9 pm the evening before, so ask one day wider and let the day keys decide.
  const from = dayDate(addNights(first, -1)), to = dayDate(addNights(last, 1));
  const [bookings, held, linked] = await Promise.all([
    db.booking.findMany({ where: { propertyId: { in: ids }, status: { in: [...AVAILABILITY_BLOCKING_BOOKING_STATUSES] }, checkIn: { lt: to }, checkOut: { gt: from } }, select: BOARD_BOOKING_SELECT }),
    db.propertyAvailabilityBlock.findMany({ where: { propertyId: { in: ids }, migratedReservationId: null, startDate: { lt: to }, endDate: { gt: from }, ...(skipBlockId ? { id: { not: skipBlockId } } : {}) }, select: BOARD_BLOCK_SELECT }),
    // Only homes with rooms in NRMS can have NRMS stays.
    db.roomType.findMany({ where: { propertyId: { in: ids } }, select: { propertyId: true }, distinct: ["propertyId"] }),
  ]);
  // An unpaid group takes no room from guests, so it takes none here either.
  const blocks = await filterPayableAvailabilityBlocks(held as any[], db);
  const nrms = new Map<number, NrmsMarketplaceHold[]>(await Promise.all((linked as Array<{ propertyId: number }>).map(async ({ propertyId }) => [propertyId, await getNrmsMarketplaceHolds(db, propertyId, from, to)] as const)));
  return new Map(homes.map((h) => [h.id, boardEntries(
    bookings.filter((b: any) => b.propertyId === h.id), blocks.filter((b: any) => b.propertyId === h.id), nrms.get(h.id) ?? [], boardUnits(h.roomsSpec).units.length,
  ).filter((e) => e.start < last && e.end > first)]));
}
