/**
 * Which rooms of a stay are free for given dates. One answer for every guest
 * surface: the stay page asks about one stay, and the stays list asks about all
 * of them, so a stay listed as free is free when it is opened.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { isCheckInBeforeToday } from "./bookingDateRules.js";
import { applyStayCapacity, roomCount } from "./stayCapacity.js";
import { monthlyPriorityRefusal } from "./longStay/leaseBlock.js";
import { AVAILABILITY_BLOCKING_BOOKING_STATUSES } from "./bookingStatus.js";
import { filterPayableAvailabilityBlocks } from "./groupStayAvailabilityBlocks.js";
import { findRestrictionBlocks, resolveRoomTypeIdForCode } from "./nrmsRestrictions.js";
import { matchingRoomSelectionCodes } from "./roomSelectionCode.js";
import { getNrmsMarketplaceHolds } from "./nrmsAvailability.js";
import { bedsPerSellableUnit } from "./roomSpecBeds.js";

export const STAY_AVAILABILITY_SELECT = {
  id: true,
  roomsSpec: true,
  rentalMode: true,
  longStayListing: { select: { kind: true, addonStatus: true, monthlyPriority: true, roomCode: true, maxLeases: true, addonRooms: true } },
  totalBedrooms: true,
  maxGuests: true,
} satisfies Prisma.PropertySelect;
export type StayForAvailability = Prisma.PropertyGetPayload<{ select: typeof STAY_AVAILABILITY_SELECT }>;

/** Derive room-type key from roomCode (e.g. "Suite-1" -> "Suite", "Suite" -> "Suite") */
function roomCodeToTypeKey(roomCode: string | null | undefined): string {
  const s = String(roomCode ?? "").trim();
  if (!s) return "default";
  return s.replace(/-\d+$/, "") || s;
}

/** Find which availability bucket (room type) a roomCode belongs to. Uses prefix match so "Suite-1" maps to "Suite". */
function findBucketKey(roomCode: string | null | undefined, keys: string[]): string | null {
  const typeKey = roomCodeToTypeKey(roomCode);
  if (keys.includes(typeKey)) return typeKey;
  const rc = String(roomCode ?? "");
  return keys.find((k) => rc === k || (k && rc.startsWith(k + "-"))) || null;
}

function findBucketKeys(
  roomCode: string | null | undefined,
  keys: string[],
  roomsSpec: unknown,
): string[] {
  const compatible = matchingRoomSelectionCodes(roomCode, keys, roomsSpec);
  if (compatible.length) return compatible;
  const legacy = findBucketKey(roomCode, keys);
  return legacy ? [legacy] : [];
}

export function parseAvailabilityDate(value: string): Date {
  const trimmed = String(value || "").trim();
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const [, year, month, day] = dateOnly;
    return new Date(Number(year), Number(month) - 1, Number(day));
  }

  return new Date(trimmed);
}

export async function checkStayAvailability(property: StayForAvailability, checkIn: Date, checkOut: Date, requestedRoomCode: string | null = null) {
  const propertyId = property.id;
  const requestedIsSpecificRoom = !!(requestedRoomCode && /-\d+$/.test(requestedRoomCode));
  const requestedTypeKey = requestedRoomCode ? roomCodeToTypeKey(requestedRoomCode) : null;

  // Get all bookings that overlap with the requested dates
  // Count pooled reservations before checking an individual unit.
  // For a type-level request (e.g. "Suite"), we bucket by prefix so "Suite-1" counts toward "Suite".
  const conflictingBookings = await prisma.booking.findMany({
    where: {
      propertyId,
      status: { in: [...AVAILABILITY_BLOCKING_BOOKING_STATUSES] },
      AND: [
        {
          checkIn: { lt: checkOut },
        },
        {
          checkOut: { gt: checkIn },
        },
      ],

    },
    select: {
      id: true,
      checkIn: true,
      checkOut: true,
      roomsQty: true,
      status: true,
      roomCode: true,
    },
  });

  // Get all availability blocks that overlap with the requested dates
  const rawAvailabilityBlocks = await prisma.propertyAvailabilityBlock.findMany({
    where: {
      migratedReservationId: null,
      propertyId,
      AND: [
        {
          startDate: { lt: checkOut },
        },
        {
          endDate: { gt: checkIn },
        },
      ],

    },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      roomCode: true,
      bedsBlocked: true,
      source: true,
      notes: true,
    },
  });
  const availabilityBlocks = await filterPayableAvailabilityBlocks(rawAvailabilityBlocks);
  // NRMS reservations and group blocks hold rooms without a Booking row.
  // Booking creation counts them; the displayed counts must too.
  availabilityBlocks.push(...(await getNrmsMarketplaceHolds(prisma, propertyId, checkIn, checkOut)) as any[]);

  // Parse roomsSpec to get room types and their capacities.
  // Supports multiple shapes across the app: {code, rooms, beds} or {roomType, roomsCount, beds} etc.
  let roomTypes: Array<any> = [];
  if (property.roomsSpec && typeof property.roomsSpec === "object") {
    const spec = property.roomsSpec as any;
    if (Array.isArray(spec)) roomTypes = spec;
    else if (spec.rooms && Array.isArray(spec.rooms)) roomTypes = spec.rooms;
  }

  // Build type buckets: key = room type key (e.g., "Suite")
  const buckets: Record<string, { totalRooms: number; totalBeds: number }> = {};
  if (roomTypes.length > 0) {
    for (const rt of roomTypes) {
      const rawKey = String(rt?.code ?? rt?.roomCode ?? rt?.roomType ?? rt?.type ?? rt?.name ?? rt?.label ?? "").trim();
      const key = roomCodeToTypeKey(rawKey) || "default";
      const bedsPerRoom = bedsPerSellableUnit(rt);

      const effectiveRooms = roomCount(rt);
      const effectiveBedsPerRoom = bedsPerRoom > 0 ? bedsPerRoom : 1;

      if (!buckets[key]) buckets[key] = { totalRooms: 0, totalBeds: 0 };
      buckets[key].totalRooms += effectiveRooms;
      buckets[key].totalBeds += effectiveRooms * effectiveBedsPerRoom;
    }
  }

  if (Object.keys(buckets).length === 0) {
    // Safe fallback
    const totalRooms = property.totalBedrooms || 1;
    const bedsPerRoom = 2;
    buckets["default"] = { totalRooms, totalBeds: totalRooms * bedsPerRoom };
  }

  // Calculate availability per room type
  const availabilityByRoomType: Record<string, {
    totalRooms: number;
    totalBeds: number;
    bookedRooms: number;
    bookedBeds: number;
    blockedRooms: number;
    blockedBeds: number;
    availableRooms: number;
    availableBeds: number;
  }> = {};

  // Initialize buckets
  Object.entries(buckets).forEach(([key, b]) => {
    availabilityByRoomType[key] = {
      totalRooms: b.totalRooms,
      totalBeds: b.totalBeds,
      bookedRooms: 0,
      bookedBeds: 0,
      blockedRooms: 0,
      blockedBeds: 0,
      availableRooms: b.totalRooms,
      availableBeds: b.totalBeds,
    };
  });

  const keys = Object.keys(availabilityByRoomType);
  applyStayCapacity(availabilityByRoomType, conflictingBookings, availabilityBlocks, checkIn, checkOut,
    code => findBucketKeys(code, keys, property.roomsSpec));
  if (requestedRoomCode && requestedTypeKey) {
    const matched = findBucketKeys(requestedRoomCode, keys, property.roomsSpec);
    for (const key of keys) if (!matched.includes(key)) delete availabilityByRoomType[key];
    if (requestedIsSpecificRoom) {
      const bucket = availabilityByRoomType[matched[0]];
      const occupied = conflictingBookings.some(b => b.roomCode === requestedRoomCode);
      const held = availabilityBlocks.some((b: any) => (b.roomUnitCode ?? b.roomCode) === requestedRoomCode);
      const free = !!bucket?.availableRooms && !occupied && !held;
      const beds = Math.max(1, Math.round((bucket?.totalBeds || 1) / (bucket?.totalRooms || 1)));
      for (const key of matched) delete availabilityByRoomType[key];
      availabilityByRoomType[requestedRoomCode] = { totalRooms: 1, totalBeds: beds,
        availableRooms: +free, availableBeds: free ? beds : 0, bookedRooms: +occupied,
        bookedBeds: occupied ? beds : 0, blockedRooms: +(!free && !occupied), blockedBeds: !free && !occupied ? beds : 0 };
    }
  }

  // Overall availability
  const totalAvailableRooms = Object.values(availabilityByRoomType).reduce(
    (sum, a) => sum + a.availableRooms,
    0
  );
  const totalAvailableBeds = Object.values(availabilityByRoomType).reduce(
    (sum, a) => sum + a.availableBeds,
    0
  );

  // An owner who closed these dates in NRMS closes them here too. Without
  // this the funnel reported free rooms and the guest was only stopped at
  // invoice creation, after filling the whole form.
  const restrictionBlocks = await findRestrictionBlocks(prisma, {
    propertyId,
    roomTypeId: await resolveRoomTypeIdForCode(prisma, propertyId, requestedRoomCode),
    checkIn,
    checkOut,
    channelCode: "NOLSAF",
  });
  const priority = monthlyPriorityRefusal(property.longStayListing, { checkOut, roomCode: requestedRoomCode }, property.roomsSpec);
  const closed = property.rentalMode === "LONG_STAY" ? { code: "MONTHLY_ONLY", message: "This property is offered only by the month." }
    : priority ? { code: "MONTHLY_PRIORITY", message: priority } : restrictionBlocks[0] ?? null;

  const isAvailable = !closed && (totalAvailableRooms > 0 || totalAvailableBeds > 0);

  return {
    available: isAvailable,
    // Present only when a control closed the dates, so the funnel can say why
    // rather than showing a bare "no availability" over empty rooms.
    closed: closed ? { reason: closed.code, message: closed.message } : null,
    propertyId,
    checkIn: checkIn.toISOString(),
    checkOut: checkOut.toISOString(),
    roomCode: requestedRoomCode || null,
    summary: {
      totalAvailableRooms,
      totalAvailableBeds,
      totalBookedRooms: Object.values(availabilityByRoomType).reduce((sum, a) => sum + a.bookedRooms, 0),
      totalBlockedRooms: Object.values(availabilityByRoomType).reduce((sum, a) => sum + a.blockedRooms, 0),
    },
    byRoomType: availabilityByRoomType,
    conflictingBookings: conflictingBookings.length,
    availabilityBlocks: availabilityBlocks.length,
  };
}
export type StayAvailability = Awaited<ReturnType<typeof checkStayAvailability>>;

export type StayDates = { checkIn: Date; checkOut: Date };
const MAX_NIGHTS = 365;

/** Dates from a search: null when none were given, "invalid" when they cannot be a stay. */
export function parseStayDates(checkIn: unknown, checkOut: unknown, now = new Date()): StayDates | null | "invalid" {
  if (!checkIn && !checkOut) return null;
  const day = (value: unknown) => {
    const text = String(value ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
    const date = parseAvailabilityDate(text);
    return date.getDate() === Number(text.slice(8)) ? date : null;
  };
  const from = day(checkIn), to = day(checkOut);
  if (!from || !to || to <= from || isCheckInBeforeToday(from, now)) return "invalid";
  return (to.getTime() - from.getTime()) / 86_400_000 > MAX_NIGHTS + 1 ? "invalid" : { checkIn: from, checkOut: to };
}

const specRooms = (spec: any): any[] => (Array.isArray(spec) ? spec : Array.isArray(spec?.rooms) ? spec.rooms : []);
const specCode = (room: any) => String(room?.code ?? room?.roomCode ?? room?.roomType ?? room?.type ?? room?.name ?? room?.label ?? "").trim();

/** Rooms free of one kind; null when the code belongs to no known kind of room. */
export function freeRoomsOf(answer: StayAvailability, code: string | null | undefined, roomsSpec: unknown): number | null {
  if (!code) return null;
  const keys = findBucketKeys(code, Object.keys(answer.byRoomType), roomsSpec);
  return keys.length ? keys.reduce((sum, key) => sum + answer.byRoomType[key].availableRooms, 0) : null;
}

/**
 * Whether the rooms still free sleep this many people together. When a room does
 * not say how many it sleeps, the limit for the whole stay decides, as it does at booking.
 */
export function freeRoomsSleep(answer: StayAvailability, stay: Pick<StayForAvailability, "roomsSpec" | "maxGuests">, guests: number): boolean {
  if (stay.maxGuests && guests > stay.maxGuests) return false;
  const rooms = specRooms(stay.roomsSpec);
  let sleeps = 0;
  const counted = new Set<string>();
  for (const room of rooms) {
    const each = Number(room?.maxGuestsPerUnit);
    if (!(each > 0)) return true;
    const key = findBucketKeys(specCode(room), Object.keys(answer.byRoomType), stay.roomsSpec)[0];
    if (!key || counted.has(key)) return true;
    counted.add(key);
    sleeps += each * answer.byRoomType[key].availableRooms;
  }
  return !rooms.length || sleeps >= guests;
}

// The list and the counts on its tabs ask about the same stays within moments of
// each other. Short, because the stay page always checks again.
const RECENT_MS = 20_000, RECENT_MAX = 2_000, AT_ONCE = 6;
const recent = new Map<string, { until: number; answer: Promise<StayAvailability> }>();

function recentAnswer(stay: StayForAvailability, { checkIn, checkOut }: StayDates) {
  const key = [stay.id, checkIn.getTime(), checkOut.getTime()].join("|");
  const known = recent.get(key);
  if (known && known.until > Date.now()) return known.answer;
  const answer = checkStayAvailability(stay, checkIn, checkOut);
  recent.delete(key);
  recent.set(key, { until: Date.now() + RECENT_MS, answer });
  answer.catch(() => recent.delete(key));
  if (recent.size > RECENT_MAX) recent.delete(recent.keys().next().value!);
  return answer;
}

/** The stays free for these dates (and people), each with its answer. */
export async function freeStays(stays: StayForAvailability[], dates: StayDates, guests?: number): Promise<Map<number, StayAvailability>> {
  const free = await stayAnswers(stays, dates);
  for (const stay of stays) {
    const answer = free.get(stay.id);
    if (answer && (!answer.available || (guests && !freeRoomsSleep(answer, stay, guests)))) free.delete(stay.id);
  }
  return free;
}

/** What each stay answers for these dates, full ones too. */
export async function stayAnswers(stays: StayForAvailability[], dates: StayDates): Promise<Map<number, StayAvailability>> {
  const answers = new Map<number, StayAvailability>();
  let next = 0, failed: unknown;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, stays.length) }, async () => {
    while (next < stays.length) {
      const stay = stays[next++];
      try {
        answers.set(stay.id, await recentAnswer(stay, dates));
      } catch (error) {
        // One stay that cannot be read must not hide the others.
        failed = error;
        console.error("[stayAvailability] stay could not be checked", stay.id, error);
      }
    }
  }));
  // Nothing could be read: an error, never "everything is full".
  if (failed && !answers.size) throw failed;
  return answers;
}
