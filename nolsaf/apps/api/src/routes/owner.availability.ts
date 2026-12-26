// apps/api/src/routes/owner.availability.ts
// Owner endpoints to manage property availability blocks
import { Router, type Request, type Response } from "express";
import type { RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth.js";
import { sanitizeText } from "../lib/sanitize.js";
import { calculateAvailability } from "../lib/availabilityCalculator.js";
import { AVAILABILITY_BLOCKING_BOOKING_STATUSES } from "../lib/bookingStatus.js";
import { matchingRoomSelectionCodes } from "../lib/roomSelectionCode.js";
import { addNights, BOARD_NIGHTS, buildBoard, dayDate, freeOn, holdKeeper, holdRefusal, loadBoardEntries } from "../lib/ownerRoomBoard.js";
import { customerRecordReference } from "../lib/customerBookingReference.js";
import { eatDay } from "../lib/stayCapacity.js";
import { getNrmsMarketplaceHolds, lockPropertyInventory } from "../lib/nrmsAvailability.js";

function roomReferencesOverlap(
  requested: string | null | undefined,
  existing: string | null | undefined,
  roomsSpec: unknown,
): boolean {
  if (!requested || !existing) return true;
  return (
    matchingRoomSelectionCodes(existing, [requested], roomsSpec).length > 0 ||
    matchingRoomSelectionCodes(requested, [existing], roomsSpec).length > 0
  );
}

// Helper to emit availability updates via Socket.IO
function emitAvailabilityUpdate(req: Request, propertyId: number, event: 'block_created' | 'block_updated' | 'block_deleted', data: any) {
  const io = (req as any).app?.get('io');
  if (!io) return;
  
  // Emit to property-specific room (owners/admins)
  io.to(`property:${propertyId}:availability`).emit('availability:update', {
    event,
    propertyId,
    data,
    timestamp: new Date().toISOString(),
  });
  
  // Emit to public room (for real-time availability checking)
  io.to(`property:${propertyId}:availability:public`).emit('availability:update', {
    event,
    propertyId,
    data,
    timestamp: new Date().toISOString(),
  });
}

export const router = Router();

router.use(requireAuth as RequestHandler, requireRole("OWNER") as RequestHandler);

// Validation schemas
const createBlockSchema = z.object({
  propertyId: z.number().int().positive(),
  startDate: z.string().min(1).refine((val) => {
    const date = new Date(val);
    return !isNaN(date.getTime());
  }, {
    message: "Invalid start date format",
  }),
  endDate: z.string().min(1).refine((val) => {
    const date = new Date(val);
    return !isNaN(date.getTime());
  }, {
    message: "Invalid end date format",
  }),
  roomCode: z.string().max(60).optional().nullable(),
  source: z.string().max(50).optional().nullable(),
  guestName: z.string().max(160).optional().nullable(),
  guestPhone: z.string().max(40).optional().nullable(),
  nationality: z.string().max(80).optional().nullable(),
  roomRate: z.number().nonnegative().optional().nullable(),
  calculatedAmount: z.number().nonnegative().optional().nullable(),
  amountPaid: z.number().nonnegative().optional().nullable(),
  paidVia: z.enum(["CASH", "MOBILE"]).optional().nullable(),
  currency: z.string().max(8).optional().nullable(),
  bedsBlocked: z.number().int().positive().optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

const updateBlockSchema = z.object({
  startDate: z.string().min(1).refine((val) => {
    const date = new Date(val);
    return !isNaN(date.getTime());
  }, {
    message: "Invalid start date format",
  }).optional(),
  endDate: z.string().min(1).refine((val) => {
    const date = new Date(val);
    return !isNaN(date.getTime());
  }, {
    message: "Invalid end date format",
  }).optional(),
  roomCode: z.string().max(60).optional().nullable(),
  source: z.string().max(50).optional().nullable(),
  guestName: z.string().max(160).optional().nullable(),
  guestPhone: z.string().max(40).optional().nullable(),
  nationality: z.string().max(80).optional().nullable(),
  roomRate: z.number().nonnegative().optional().nullable(),
  calculatedAmount: z.number().nonnegative().optional().nullable(),
  amountPaid: z.number().nonnegative().optional().nullable(),
  paidVia: z.enum(["CASH", "MOBILE"]).optional().nullable(),
  currency: z.string().max(8).optional().nullable(),
  bedsBlocked: z.number().int().positive().optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

const availabilityBlockExtraSelect: any = {
  guestName: true,
  guestPhone: true,
  nationality: true,
  roomRate: true,
  calculatedAmount: true,
  amountPaid: true,
  paidVia: true,
  currency: true,
};

function decimalToNumber(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function formatAvailabilityBlock(block: any) {
  return {
    id: block.id,
    propertyId: block.propertyId,
    propertyTitle: block.property?.title,
    startDate: block.startDate,
    endDate: block.endDate,
    roomCode: block.roomCode,
    source: block.source,
    guestName: block.guestName ?? null,
    guestPhone: block.guestPhone ?? null,
    nationality: block.nationality ?? null,
    roomRate: decimalToNumber(block.roomRate),
    calculatedAmount: decimalToNumber(block.calculatedAmount),
    amountPaid: decimalToNumber(block.amountPaid),
    paidVia: block.paidVia ?? null,
    currency: block.currency ?? null,
    bedsBlocked: block.bedsBlocked,
    notes: block.notes,
    createdAt: block.createdAt,
    updatedAt: block.updatedAt,
  };
}

/** The nights of a hold, as Tanzanian hotel days, whichever way a browser or phone wrote them. */
const holdDays = (start: string, end: string) => ({ start: eatDay(start), end: eatDay(end) });

/** Names only NoLSAF writes. A hold carrying one would be read as a lease or a paid group. */
const reservedSource = (source: string | null | undefined) => ["GROUP_STAY", "LONG_STAY", "NRMS"].includes(String(source ?? "").trim().toUpperCase());

/** Rooms kept for a NoLSAF group are released by the group request, never by hand. */
function refuseGroupHold(block: any, res: Response): boolean {
  if (holdKeeper(block) !== "group") return false;
  res.status(409).json({ error: "GROUP_HOLD", message: "These rooms are kept for a NoLSAF group. Open Group stays to change them." });
  return true;
}

function cleanExternalBookingFields(data: z.infer<typeof createBlockSchema> | z.infer<typeof updateBlockSchema>) {
  return {
    guestName: data.guestName ? sanitizeText(data.guestName) : null,
    guestPhone: data.guestPhone ? sanitizeText(data.guestPhone) : null,
    nationality: data.nationality ? sanitizeText(data.nationality) : null,
    roomRate: data.roomRate != null ? data.roomRate : null,
    calculatedAmount: data.calculatedAmount != null ? data.calculatedAmount : null,
    amountPaid: data.amountPaid != null ? data.amountPaid : null,
    paidVia: data.paidVia ? sanitizeText(data.paidVia).toUpperCase() : null,
    currency: data.currency ? sanitizeText(data.currency).toUpperCase() : null,
  };
}

/**
 * GET /api/owner/availability/blocks
 * List all availability blocks for owner's properties
 * Query: propertyId?, startDate?, endDate?
 */
router.get("/blocks", (async (req: AuthedRequest, res: Response) => {
  try {
    const ownerId = req.user!.id;
    const { propertyId, startDate, endDate } = req.query;

    const where: any = {
      ownerId,
    };

    if (propertyId) {
      where.propertyId = Number(propertyId);
    }

    if (startDate || endDate) {
      where.AND = [];
      if (startDate) {
        where.AND.push({ endDate: { gte: new Date(String(startDate)) } });
      }
      if (endDate) {
        where.AND.push({ startDate: { lte: new Date(String(endDate)) } });
      }
    }

    const blocks = await prisma.propertyAvailabilityBlock.findMany({
      where,
      include: {
        property: {
          select: {
            id: true,
            title: true,
          },
        },
      },
      orderBy: {
        startDate: "asc",
      },
    });

    res.json({
      ok: true,
      blocks: blocks.map(formatAvailabilityBlock),
    });
  } catch (error: any) {
    console.error("GET /api/owner/availability/blocks error:", error);
    res.status(500).json({ error: "Failed to fetch availability blocks" });
  }
}) as RequestHandler);

/**
 * POST /api/owner/availability/blocks
 * Create a new availability block
 */
router.post("/blocks", (async (req: AuthedRequest, res: Response) => {
  try {
    const ownerId = req.user!.id;
    const validationResult = createBlockSchema.safeParse(req.body);

    if (!validationResult.success) {
      res.status(400).json({
        error: "Invalid request data",
        details: validationResult.error.issues,
      });
      return;
    }

    const data = validationResult.data;

    // Verify property belongs to owner
    const property = await prisma.property.findFirst({
      where: {
        id: data.propertyId,
        ownerId,
      },
    });

    if (!property) {
      res.status(404).json({ error: "Property not found or access denied" });
      return;
    }

    const days = holdDays(data.startDate, data.endDate);
    if (days.end <= days.start) {
      res.status(400).json({ error: "The guest must leave on a later day than they arrive." });
      return;
    }
    if (days.start < eatDay(new Date())) {
      res.status(400).json({ error: "Those nights have passed. Choose today or later." });
      return;
    }
    if (reservedSource(data.source)) {
      res.status(400).json({ error: "Choose where the guest is from." });
      return;
    }

    const roomCode = data.roomCode ? sanitizeText(data.roomCode) : null;
    // The room is checked and held under one lock, so a guest paying at the same moment cannot take it too.
    const made = await prisma.$transaction(async (tx: any) => {
      await lockPropertyInventory(tx, data.propertyId);
      const taken = (await loadBoardEntries(tx, [property], days.start, days.end)).get(property.id) ?? [];
      const refusal = holdRefusal(property.roomsSpec, taken, { ref: roomCode, ...days, rooms: data.bedsBlocked || 1 });
      if (refusal) return { refusal };
      return { block: await tx.propertyAvailabilityBlock.create({
        data: {
          propertyId: data.propertyId,
          ownerId,
          startDate: dayDate(days.start),
          endDate: dayDate(days.end),
          roomCode,
          source: data.source ? sanitizeText(data.source) : null,
          ...cleanExternalBookingFields(data),
          bedsBlocked: data.bedsBlocked || 1,
          notes: data.notes ? sanitizeText(data.notes) : null,
        },
        include: { property: { select: { id: true, title: true } } },
      }) };
    }, { timeout: 15_000 });
    if ("refusal" in made && made.refusal) {
      res.status(made.refusal.status).json(made.refusal.body);
      return;
    }
    const block = (made as { block: any }).block;

    const blockData = formatAvailabilityBlock(block);

    // Emit Socket.IO event for real-time updates
    emitAvailabilityUpdate(req, data.propertyId, 'block_created', blockData);

    res.status(201).json({
      ok: true,
      block: blockData,
    });
  } catch (error: any) {
    console.error("POST /api/owner/availability/blocks error:", error);
    res.status(500).json({ error: "Failed to create availability block" });
  }
}) as RequestHandler);

/**
 * PUT /api/owner/availability/blocks/:id
 * Update an availability block
 */
router.put("/blocks/:id", (async (req: AuthedRequest, res: Response) => {
  try {
    const ownerId = req.user!.id;
    const blockId = Number(req.params.id);

    if (!blockId || isNaN(blockId)) {
      res.status(400).json({ error: "Invalid block ID" });
      return;
    }

    const validationResult = updateBlockSchema.safeParse(req.body);

    if (!validationResult.success) {
      res.status(400).json({
        error: "Invalid request data",
        details: validationResult.error.issues,
      });
      return;
    }

    const data = validationResult.data;

    // Verify block belongs to owner
    const existingBlock = await prisma.propertyAvailabilityBlock.findFirst({
      where: {
        id: blockId,
        ownerId,
      },
    });

    if (!existingBlock) {
      res.status(404).json({ error: "Availability block not found or access denied" });
      return;
    }
    // A lease's hold follows the tenancy (docs/LONG_STAY_RENTALS.md 16.4); it is never edited by hand.
    if ((existingBlock as any).tenancyId != null) {
      res.status(409).json({ error: "LEASE_HOLD", message: "These dates are held by a monthly lease. They change only through the lease (notice, renewal or move-out)." });
      return;
    }

    if (refuseGroupHold(existingBlock, res)) return;

    // Prepare update data
    const updateData: any = {};

    const days = {
      start: eatDay(data.startDate ?? existingBlock.startDate),
      end: eatDay(data.endDate ?? existingBlock.endDate),
    };
    if (days.end <= days.start) {
      res.status(400).json({ error: "The guest must leave on a later day than they arrive." });
      return;
    }
    if (reservedSource(data.source)) {
      res.status(400).json({ error: "Choose where the guest is from." });
      return;
    }
    updateData.startDate = dayDate(days.start);
    updateData.endDate = dayDate(days.end);

    if (data.roomCode !== undefined) {
      updateData.roomCode = data.roomCode ? sanitizeText(data.roomCode) : null;
    }
    if (data.source !== undefined) {
      updateData.source = data.source ? sanitizeText(data.source) : null;
    }
    if (data.guestName !== undefined) updateData.guestName = data.guestName ? sanitizeText(data.guestName) : null;
    if (data.guestPhone !== undefined) updateData.guestPhone = data.guestPhone ? sanitizeText(data.guestPhone) : null;
    if (data.nationality !== undefined) updateData.nationality = data.nationality ? sanitizeText(data.nationality) : null;
    if (data.roomRate !== undefined) updateData.roomRate = data.roomRate;
    if (data.calculatedAmount !== undefined) updateData.calculatedAmount = data.calculatedAmount;
    if (data.amountPaid !== undefined) updateData.amountPaid = data.amountPaid;
    if (data.paidVia !== undefined) updateData.paidVia = data.paidVia ? sanitizeText(data.paidVia).toUpperCase() : null;
    if (data.currency !== undefined) updateData.currency = data.currency ? sanitizeText(data.currency).toUpperCase() : null;
    if (data.bedsBlocked !== undefined) {
      updateData.bedsBlocked = data.bedsBlocked;
    }
    if (data.notes !== undefined) {
      updateData.notes = data.notes ? sanitizeText(data.notes) : null;
    }

    const property = await prisma.property.findFirst({ where: { id: existingBlock.propertyId, ownerId }, select: { id: true, roomsSpec: true } });
    if (!property) {
      res.status(404).json({ error: "Property not found or access denied" });
      return;
    }
    const roomCode = data.roomCode !== undefined ? updateData.roomCode : existingBlock.roomCode;
    const rooms = data.bedsBlocked ?? existingBlock.bedsBlocked ?? 1;
    // Changing a name or a note must always work, so only a hold that takes more is checked.
    const more = days.start < eatDay(existingBlock.startDate) || days.end > eatDay(existingBlock.endDate) || roomCode !== existingBlock.roomCode || rooms > (existingBlock.bedsBlocked ?? 1);
    const saved = await prisma.$transaction(async (tx: any) => {
      await lockPropertyInventory(tx, property.id);
      if (more) {
        const taken = (await loadBoardEntries(tx, [property], days.start, days.end, blockId)).get(property.id) ?? [];
        const refusal = holdRefusal(property.roomsSpec, taken, { ref: roomCode, ...days, rooms });
        if (refusal) return { refusal };
      }
      return { block: await tx.propertyAvailabilityBlock.update({
        where: { id: blockId },
        data: updateData,
        include: { property: { select: { id: true, title: true } } },
      }) };
    }, { timeout: 15_000 });
    if ("refusal" in saved && saved.refusal) {
      res.status(saved.refusal.status).json(saved.refusal.body);
      return;
    }
    const block = (saved as { block: any }).block;

    const blockData = formatAvailabilityBlock(block);

    // Emit Socket.IO event for real-time updates
    emitAvailabilityUpdate(req, existingBlock.propertyId, 'block_updated', blockData);

    res.json({
      ok: true,
      block: blockData,
    });
  } catch (error: any) {
    console.error("PUT /api/owner/availability/blocks/:id error:", error);
    res.status(500).json({ error: "Failed to update availability block" });
  }
}) as RequestHandler);

/**
 * DELETE /api/owner/availability/blocks/:id
 * Delete an availability block
 */
router.delete("/blocks/:id", (async (req: AuthedRequest, res: Response) => {
  try {
    const ownerId = req.user!.id;
    const blockId = Number(req.params.id);

    if (!blockId || isNaN(blockId)) {
      res.status(400).json({ error: "Invalid block ID" });
      return;
    }

    // Verify block belongs to owner
    const block = await prisma.propertyAvailabilityBlock.findFirst({
      where: {
        id: blockId,
        ownerId,
      },
    });

    if (!block) {
      res.status(404).json({ error: "Availability block not found or access denied" });
      return;
    }
    if ((block as any).tenancyId != null) {
      res.status(409).json({ error: "LEASE_HOLD", message: "These dates are held by a monthly lease. They change only through the lease (notice, renewal or move-out)." });
      return;
    }
    if (refuseGroupHold(block, res)) return;

    // Delete block
    await prisma.propertyAvailabilityBlock.delete({
      where: { id: blockId },
    });

    // Emit Socket.IO event for real-time updates
    emitAvailabilityUpdate(req, block.propertyId, 'block_deleted', { id: blockId });

    res.json({
      ok: true,
      message: "Availability block deleted successfully",
    });
  } catch (error: any) {
    console.error("DELETE /api/owner/availability/blocks/:id error:", error);
    res.status(500).json({ error: "Failed to delete availability block" });
  }
}) as RequestHandler);

/**
 * GET /api/owner/availability/board?home=<pp_ reference or id>&from=YYYY-MM-DD
 * Every home with its free rooms tonight, and one home's rooms for 14 nights.
 */
router.get("/board", (async (req: AuthedRequest, res: Response) => {
  try {
    const ownerId = req.user!.id;
    const all = await prisma.property.findMany({
      where: { ownerId, status: { not: "DRAFT" } },
      select: { id: true, title: true, status: true, roomsSpec: true, currency: true, district: true, regionName: true },
      orderBy: { id: "asc" },
      take: 300,
    });
    const refOf = (id: number) => customerRecordReference("property", id);
    const asked = String(req.query.home ?? "").trim();
    const live = all.filter((p) => p.status === "APPROVED");
    const home = asked ? all.find((p) => refOf(p.id) === asked || String(p.id) === asked) : live[0];
    if (asked && !home) {
      res.status(404).json({ error: "Property not found or access denied" });
      return;
    }

    const today = eatDay(new Date());
    const wanted = String(req.query.from ?? "");
    const furthest = addNights(today, 730);
    const from = /^\d{4}-\d{2}-\d{2}$/.test(wanted) && !Number.isNaN(dayDate(wanted).getTime()) && wanted > today ? (wanted > furthest ? furthest : wanted) : today;
    const shown = home && !live.includes(home) ? [...live, home] : live;
    const [tonight, stays] = await Promise.all([
      loadBoardEntries(prisma, shown, today, addNights(today, 1)),
      // From today, not from the first night shown, so a stay keeps its line when the owner moves along.
      home ? loadBoardEntries(prisma, [home], today, addNights(from, BOARD_NIGHTS)) : null,
    ]);

    res.setHeader("Cache-Control", "private, no-store");
    res.json({
      today,
      from,
      nights: BOARD_NIGHTS,
      homes: shown.map((p) => ({ ref: refOf(p.id), title: p.title, place: [...new Set([p.district, p.regionName].filter(Boolean))].join(", "), ...freeOn(p.roomsSpec, tonight.get(p.id) ?? [], today) })),
      home: home ? { id: home.id, ref: refOf(home.id), title: home.title, currency: home.currency || "TZS", ...buildBoard(home.roomsSpec, stays!.get(home.id) ?? [], from, BOARD_NIGHTS) } : null,
    });
  } catch (error: any) {
    console.error("GET /api/owner/availability/board error:", error);
    res.status(500).json({ error: "Your rooms did not load" });
  }
}) as RequestHandler);

/**
 * GET /api/owner/availability/calendar
 * Get availability calendar view for a property with bookings and blocks
 * Query: propertyId, startDate, endDate, roomCode?
 */
router.get("/calendar", (async (req: AuthedRequest, res: Response) => {
  try {
    const ownerId = req.user?.id;
    if (!ownerId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const { propertyId, startDate, endDate, roomCode } = req.query;

    if (!propertyId) {
      res.status(400).json({ error: "propertyId is required" });
      return;
    }

    const propertyIdNum = Number(propertyId);
    if (isNaN(propertyIdNum)) {
      res.status(400).json({ error: "Invalid propertyId" });
      return;
    }

    // Verify property belongs to owner
    const property = await prisma.property.findFirst({
      where: {
        id: propertyIdNum,
        ownerId,
      },
      select: {
        id: true,
        title: true,
        currency: true,
        basePrice: true,
        roomsSpec: true,
      },
    });

    if (!property) {
      res.status(404).json({ error: "Property not found or access denied" });
      return;
    }

    // Parse date range (default to next 90 days if not provided)
    const start = startDate ? new Date(String(startDate)) : new Date();
    const end = endDate ? new Date(String(endDate)) : new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      res.status(400).json({ error: "Invalid date format" });
      return;
    }

    // Get all bookings in date range
    const allBookings = await prisma.booking.findMany({
      where: {
        propertyId: propertyIdNum,
        status: { in: [...AVAILABILITY_BLOCKING_BOOKING_STATUSES] },
        AND: [
          { checkIn: { lt: end } },
          { checkOut: { gt: start } },
        ],
      },
      select: {
        id: true,
        checkIn: true,
        checkOut: true,
        status: true,
        guestName: true,
        guestPhone: true,
        roomCode: true,
      },
      orderBy: { checkIn: "asc" },
    });
    const bookings = roomCode
      ? allBookings.filter((booking) =>
          roomReferencesOverlap(String(roomCode), booking.roomCode, property.roomsSpec),
        )
      : allBookings;

    // Get all availability blocks in date range
    const allBlocks = await prisma.propertyAvailabilityBlock.findMany({
      where: {
        propertyId: propertyIdNum,
        ownerId,
        // Migrated blocks appear once, as the NRMS reservation they became.
        migratedReservationId: null,
        AND: [
          { startDate: { lt: end } },
          { endDate: { gt: start } },
        ],
      },
      select: {
        id: true,
        startDate: true,
        endDate: true,
        roomCode: true,
        source: true,
        ...availabilityBlockExtraSelect,
        bedsBlocked: true,
        notes: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { startDate: "asc" },
    });
    const blocks = roomCode
      ? allBlocks.filter((block) =>
          roomReferencesOverlap(String(roomCode), block.roomCode, property.roomsSpec),
        )
      : allBlocks;

    // NRMS reservations and group blocks, shown read-only: they are changed in
    // NRMS, where cancel/edit keep folios and room assignments consistent.
    const allNrmsHolds = await getNrmsMarketplaceHolds(prisma, propertyIdNum, start, end);
    const nrmsHolds = roomCode
      ? allNrmsHolds.filter((hold) =>
          roomReferencesOverlap(String(roomCode), hold.roomCode, property.roomsSpec),
        )
      : allNrmsHolds;

    // Parse roomsSpec to get room types
    const roomsSpec = property.roomsSpec as any;
    const roomTypes = Array.isArray(roomsSpec) ? roomsSpec : [];

    res.json({
      ok: true,
      property: {
        id: property.id,
        title: property.title,
        roomTypes: roomTypes.map((r: any) => ({
          roomType: r.roomType || r.name || "Unknown",
          roomCode: r.code || r.roomCode || null,
          roomsCount: r.roomsCount || r.count || 0,
          basePrice: Number(r.pricePerNight ?? r.price ?? property.basePrice ?? 0) || null,
          currency: r.currency || property.currency || "TZS",
        })),
      },
      dateRange: {
        start: start.toISOString(),
        end: end.toISOString(),
      },
      bookings: bookings.map((b) => ({
        id: b.id,
        checkIn: b.checkIn.toISOString(),
        checkOut: b.checkOut.toISOString(),
        status: b.status,
        guestName: b.guestName,
        guestPhone: b.guestPhone,
        roomCode: b.roomCode,
      })),
      blocks: blocks.map((b: any) => ({
        ...formatAvailabilityBlock(b),
        propertyTitle: property.title,
        startDate: b.startDate.toISOString(),
        endDate: b.endDate.toISOString(),
        createdAt: b.createdAt.toISOString(),
        updatedAt: b.updatedAt.toISOString(),
      })).concat(nrmsHolds.map((hold) => ({
        id: hold.id,
        propertyId: property.id,
        propertyTitle: property.title,
        startDate: hold.startDate.toISOString(),
        endDate: hold.endDate.toISOString(),
        roomCode: hold.roomCode,
        source: "NRMS",
        guestName: hold.label,
        bedsBlocked: hold.bedsBlocked,
        notes: null,
        createdAt: null,
        updatedAt: null,
        readOnly: true,
        nrmsKind: hold.nrmsKind,
        nrmsRefId: hold.nrmsRefId,
        nrmsStatus: hold.reservationStatus,
      }) as any)),
    });
  } catch (error: any) {
    console.error("GET /api/owner/availability/calendar error:", error);
    res.status(500).json({ error: "Failed to fetch availability calendar" });
  }
}) as RequestHandler);

/**
 * GET /api/owner/availability/check-conflicts
 * Check for conflicts before creating/updating a block
 * Uses conflict avoidance principles:
 * - Date overlap detection (existingStart < requestedEnd AND existingEnd > requestedStart)
 * - Room type specificity (roomCode matching)
 * - Active booking status filtering (payment-confirmed/arrival-active bookings only)
 * - External booking blocks (all blocks are active)
 * 
 * Query: propertyId, startDate, endDate, roomCode?, excludeBlockId?
 */
router.get("/check-conflicts", (async (req: AuthedRequest, res: Response) => {
  try {
    const ownerId = req.user!.id;
    const { propertyId, startDate, endDate, roomCode, excludeBlockId } = req.query;

    if (!propertyId || !startDate || !endDate) {
      res.status(400).json({ error: "propertyId, startDate, and endDate are required" });
      return;
    }

    const propertyIdNum = Number(propertyId);
    const start = new Date(String(startDate));
    const end = new Date(String(endDate));

    if (isNaN(propertyIdNum) || isNaN(start.getTime()) || isNaN(end.getTime())) {
      res.status(400).json({ error: "Invalid propertyId or date format" });
      return;
    }

    if (end <= start) {
      res.status(400).json({ error: "End date must be after start date" });
      return;
    }

    // Verify property belongs to owner
    const property = await prisma.property.findFirst({
      where: {
        id: propertyIdNum,
        ownerId,
      },
    });

    if (!property) {
      res.status(404).json({ error: "Property not found or access denied" });
      return;
    }

    // Check for conflicting bookings
    const overlappingBookings = await prisma.booking.findMany({
      where: {
        propertyId: propertyIdNum,
        status: { in: [...AVAILABILITY_BLOCKING_BOOKING_STATUSES] },
        AND: [
          { checkIn: { lt: end } },
          { checkOut: { gt: start } },
        ],
      },
      select: {
        id: true,
        checkIn: true,
        checkOut: true,
        status: true,
        guestName: true,
        roomCode: true,
        totalAmount: true,
      },
    });
    const conflictingBookings = roomCode
      ? overlappingBookings.filter((booking) =>
          roomReferencesOverlap(String(roomCode), booking.roomCode, property.roomsSpec),
        )
      : overlappingBookings;

    // Check for conflicting blocks
    const overlappingBlocks = await prisma.propertyAvailabilityBlock.findMany({
      where: {
        propertyId: propertyIdNum,
        AND: [
          { startDate: { lt: end } },
          { endDate: { gt: start } },
        ],
        ...(excludeBlockId && { id: { not: Number(excludeBlockId) } }),
      },
      select: {
        id: true,
        startDate: true,
        endDate: true,
        roomCode: true,
        source: true,
        bedsBlocked: true,
      },
    });
    const conflictingBlocks = roomCode
      ? overlappingBlocks.filter((block) =>
          roomReferencesOverlap(String(roomCode), block.roomCode, property.roomsSpec),
        )
      : overlappingBlocks;

    const hasConflicts = conflictingBookings.length > 0 || conflictingBlocks.length > 0;

    res.json({
      ok: true,
      hasConflicts,
      conflictingBookings: conflictingBookings.map((b) => ({
        id: b.id,
        checkIn: b.checkIn.toISOString(),
        checkOut: b.checkOut.toISOString(),
        status: b.status,
        guestName: b.guestName,
        roomCode: b.roomCode,
        totalAmount: b.totalAmount ? Number(b.totalAmount) : 0,
      })),
      conflictingBlocks: conflictingBlocks.map((b) => ({
        id: b.id,
        startDate: b.startDate.toISOString(),
        endDate: b.endDate.toISOString(),
        roomCode: b.roomCode,
        source: b.source,
        bedsBlocked: b.bedsBlocked,
      })),
    });
  } catch (error: any) {
    console.error("GET /api/owner/availability/check-conflicts error:", error);
    res.status(500).json({ error: "Failed to check conflicts" });
  }
}) as RequestHandler);

/**
 * GET /api/owner/availability/summary
 * Get availability summary for a property (available/booked/blocked counts)
 * Query: propertyId, startDate?, endDate?, roomCode?, roomType?
 * Uses comprehensive availability calculator with conflict avoidance principles
 */
router.get("/summary", (async (req: AuthedRequest, res: Response) => {
  try {
    const ownerId = req.user!.id;
    const { propertyId, startDate, endDate, roomCode, roomType } = req.query;

    if (!propertyId) {
      res.status(400).json({ error: "propertyId is required" });
      return;
    }

    const propertyIdNum = Number(propertyId);
    if (isNaN(propertyIdNum)) {
      res.status(400).json({ error: "Invalid propertyId" });
      return;
    }

    // Verify property belongs to owner
    const property = await prisma.property.findFirst({
      where: {
        id: propertyIdNum,
        ownerId,
      },
      select: {
        id: true,
        title: true,
      },
    });

    if (!property) {
      res.status(404).json({ error: "Property not found or access denied" });
      return;
    }

    // Parse date range (default to next 30 days if not provided)
    const start = startDate ? new Date(String(startDate)) : new Date();
    const end = endDate ? new Date(String(endDate)) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    // Use comprehensive availability calculator
    const calculation = await calculateAvailability(
      propertyIdNum,
      start,
      end,
      roomCode ? String(roomCode) : null,
      roomType ? String(roomType) : undefined
    );

    res.json({
      ok: true,
      property: {
        id: property.id,
        title: property.title,
      },
      dateRange: {
        start: calculation.dateRange.startDate.toISOString(),
        end: calculation.dateRange.endDate.toISOString(),
        nights: calculation.dateRange.nights,
      },
      summary: calculation.summary,
      byRoomType: calculation.byRoomType,
      hasConflicts: calculation.hasConflicts,
    });
  } catch (error: any) {
    console.error("GET /api/owner/availability/summary error:", error);
    res.status(500).json({ error: error.message || "Failed to fetch availability summary" });
  }
}) as RequestHandler);

/**
 * GET /api/owner/availability/calculate
 * Get detailed availability calculation with all bookings and blocks
 * Query: propertyId, startDate, endDate, roomCode?, roomType?, excludeBlockId?
 * Returns comprehensive breakdown by room type with all conflicts
 */
router.get("/calculate", (async (req: AuthedRequest, res: Response) => {
  try {
    const ownerId = req.user!.id;
    const { propertyId, startDate, endDate, roomCode, roomType, excludeBlockId } = req.query;

    if (!propertyId || !startDate || !endDate) {
      res.status(400).json({ error: "propertyId, startDate, and endDate are required" });
      return;
    }

    const propertyIdNum = Number(propertyId);
    const excludeBlockIdNum = excludeBlockId ? Number(excludeBlockId) : undefined;
    const start = new Date(String(startDate));
    const end = new Date(String(endDate));

    if (isNaN(propertyIdNum) || isNaN(start.getTime()) || isNaN(end.getTime()) || (excludeBlockId !== undefined && isNaN(Number(excludeBlockIdNum)))) {
      res.status(400).json({ error: "Invalid propertyId or date format" });
      return;
    }

    // Verify property belongs to owner
    const property = await prisma.property.findFirst({
      where: {
        id: propertyIdNum,
        ownerId,
      },
      select: {
        id: true,
        title: true,
      },
    });

    if (!property) {
      res.status(404).json({ error: "Property not found or access denied" });
      return;
    }

    // Use comprehensive availability calculator
    const calculation = await calculateAvailability(
      propertyIdNum,
      start,
      end,
      roomCode ? String(roomCode) : null,
      roomType ? String(roomType) : undefined,
      { marketplace: true, ...(excludeBlockIdNum ? { excludeBlockId: excludeBlockIdNum } : {}) }
    );

    // Convert dates to ISO strings for JSON response
    const response = {
      ok: true,
      property: {
        id: property.id,
        title: property.title,
      },
      dateRange: {
        startDate: calculation.dateRange.startDate.toISOString(),
        endDate: calculation.dateRange.endDate.toISOString(),
        nights: calculation.dateRange.nights,
      },
      byRoomType: Object.fromEntries(
        Object.entries(calculation.byRoomType).map(([key, value]) => [
          key,
          {
            ...value,
            bookings: value.bookings.map(b => ({
              ...b,
              checkIn: b.checkIn.toISOString(),
              checkOut: b.checkOut.toISOString(),
            })),
          },
        ])
      ),
      summary: calculation.summary,
      conflicts: calculation.conflicts.map(c => ({
        ...c,
        startDate: c.startDate.toISOString(),
        endDate: c.endDate.toISOString(),
      })),
      hasConflicts: calculation.hasConflicts,
    };

    res.json(response);
  } catch (error: any) {
    console.error("GET /api/owner/availability/calculate error:", error);
    res.status(500).json({ error: error.message || "Failed to calculate availability" });
  }
}) as RequestHandler);

export default router;


