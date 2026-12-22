// apps/api/src/routes/public.availability.ts
// Public endpoint to check property availability for specific dates
import { Router, type Request, type Response } from "express";
import type { RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { isCheckInBeforeToday } from "../lib/bookingDateRules.js";
import { checkStayAvailability, parseAvailabilityDate, STAY_AVAILABILITY_SELECT } from "../lib/stayAvailability.js";

export const router = Router();

const availabilityCache = new Map<string, { expiresAt: number; payload: any }>();
const availabilityCacheTtlMs = 0;
const maxAvailabilityCacheEntries = 500;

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
      select: { ...STAY_AVAILABILITY_SELECT, status: true, title: true },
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

    const payload = await checkStayAvailability(property, checkIn, checkOut, requestedRoomCode);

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


