// apps/api/src/routes/public.availability.ts
// Public endpoint to check property availability for specific dates
import { applyStayCapacity, roomCount } from "../lib/stayCapacity.js";
import { monthlyPriorityRefusal } from "../lib/longStay/leaseBlock.js";
import { Router, type Request, type Response } from "express";
import type { RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { AVAILABILITY_BLOCKING_BOOKING_STATUSES } from "../lib/bookingStatus.js";
import { filterPayableAvailabilityBlocks } from "../lib/groupStayAvailabilityBlocks.js";
import { isCheckInBeforeToday } from "../lib/bookingDateRules.js";
import { findRestrictionBlocks, resolveRoomTypeIdForCode } from "../lib/nrmsRestrictions.js";
import { matchingRoomSelectionCodes } from "../lib/roomSelectionCode.js";
import { getNrmsMarketplaceHolds } from "../lib/nrmsAvailability.js";
import { bedsPerSellableUnit } from "../lib/roomSpecBeds.js";

export const router = Router();

const availabilityCache = new Map<string, { expiresAt: number; payload: any }>();
const availabilityCacheTtlMs = 0;
const maxAvailabilityCacheEntries = 500;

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

function parseAvailabilityDate(value: string): Date {
  const trimmed = String(value || "").trim();
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const [, year, month, day] = dateOnly;
    return new Date(Number(year), Number(month) - 1, Number(day));
  }

  return new Date(trimmed);
}

// Rate limiter for availability checks
const availabilityLimiter = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: process.env.NODE_ENV === "production" ? 300 : 10_000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many availability requests. Please wait a moment." },
  // In local dev (or same-machine setups), we don't want rate limiting to block testing.
  skip: (req) => {
    if (process.env.NODE_ENV !== "production") return true;
    const ip = String((req as any).ip || "");
    return ip === "127.0.0.1" || ip === "::1";
  },
});

// Validation schema
const checkAvailabilitySchema = z.object({
  propertyId: z.number().int().positive(),
  checkIn: z.string().min(1), // YYYY-MM-DD or ISO 8601 format
  checkOut: z.string().min(1),
  roomCode: z.string().max(60).optional().nullable(), // Optional: check specific room
});

/**
 * POST /api/public/availability/check
 * Check property availability for specific dates
 * Returns available rooms/beds count and detailed availability info
 */
router.post("/check", availabilityLimiter, (async (req: Request, res: Response) => {
  try {
    const validationResult = checkAvailabilitySchema.safeParse(req.body);
    if (!validationResult.success) {
      res.status(400).json({
        error: "Invalid request data",
        details: validationResult.error.issues,
      });
      return;
    }

    const { propertyId, checkIn: checkInStr, checkOut: checkOutStr, roomCode } = validationResult.data;
    const requestedRoomCode = roomCode ? String(roomCode).trim() : null;
    const requestedIsSpecificRoom = !!(requestedRoomCode && /-\d+$/.test(requestedRoomCode));
    const requestedTypeKey = requestedRoomCode ? roomCodeToTypeKey(requestedRoomCode) : null;

    // Validate dates
    const checkIn = parseAvailabilityDate(checkInStr);
    const checkOut = parseAvailabilityDate(checkOutStr);
    const now = new Date();

    if (isNaN(checkIn.getTime()) || isNaN(checkOut.getTime())) {
      res.status(400).json({ error: "Invalid date format" });
      return;
    }

    if (isCheckInBeforeToday(checkIn, now)) {
      res.status(400).json({ error: "Check-in date cannot be in the past" });
      return;
    }

    if (checkOut <= checkIn) {
      res.status(400).json({ error: "Check-out date must be after check-in date" });
      return;
    }

    const cacheKey = [
      propertyId,
      checkIn.toISOString(),
      checkOut.toISOString(),
      requestedRoomCode || "",
    ].join("|");
    const cached = availabilityCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    // Fetch property
    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: {
        id: true,
        status: true,
        title: true,
        roomsSpec: true,
        layout: true,
        rentalMode: true,
        longStayListing: { select: { kind: true, addonStatus: true, monthlyPriority: true, roomCode: true, maxLeases: true, addonRooms: true } },
        totalBedrooms: true,
        maxGuests: true,
      },
    });

    if (!property) {
      res.status(404).json({ error: "Property not found" });
      return;
    }

    if (property.status !== "APPROVED") {
      res.status(400).json({
        error: "Property is not available for booking",
        reason: `Property status is ${property.status}`,
      });
      return;
    }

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

    const payload = {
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

    availabilityCache.set(cacheKey, { expiresAt: Date.now() + availabilityCacheTtlMs, payload });
    if (availabilityCache.size > maxAvailabilityCacheEntries) {
      const firstKey = availabilityCache.keys().next().value;
      if (firstKey) availabilityCache.delete(firstKey);
    }

    res.json(payload);
  } catch (error: any) {
    console.error("POST /api/public/availability/check error:", error);
    res.status(500).json({ error: "Failed to check availability" });
  }
}) as RequestHandler);

export default router;


