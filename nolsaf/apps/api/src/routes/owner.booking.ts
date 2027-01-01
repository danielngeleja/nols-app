// apps/api/src/routes/owner.bookings.ts
import { agreedStay, agreedStays, eventBookingIds, eventShareOf } from "../lib/agreedStay.js";
import { auditOrThrow } from "../lib/audit.js";
import { answerBy, OWNER_SAYS, ownerWords } from "../lib/moveGuards.js";
import { Router } from "express";
import type { RequestHandler, Response } from 'express';
import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { AuthedRequest, blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { hideOwnerCheckinCode, redactOwnerCheckinCode } from "../lib/ownerCheckinCodePrivacy.js";
import { presentedCheckinCode } from "../lib/ownerCheckinProof.js";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { invalidateOwnerReports } from "../lib/cache.js";
import { getEffectiveCommissionPercent, resolveOwnerPayoutAmount, extractOwnerPayoutFromAccommodationGross } from "../lib/accommodationPayout.js";
import { notifyAdmins } from "../lib/notifications.js";
import { validateBookingCode, markBookingCodeAsUsed } from "../lib/bookingCodeService.js";
import { saveCodeTry, windowTry } from "../lib/bookingDoor.js";
import { getBookingValidationWindowStatus } from "../lib/bookingValidationWindow.js";
import { recordOwnerClaimSent } from "../lib/ownerClaimTime.js";
import { claimRequiresWithdrawal, USE_WITHDRAW_RESPONSE } from "../services/payouts/release.js";
import {
  clearBookingCodeFailures,
  getBookingCodeLockoutStatus,
  recordBookingCodeFailure,
} from "../lib/bookingCodeAttemptTracker.js";
import { syncNoLsafBookingToNrms, updateNoLsafBookingStatus } from "../lib/nolsafMarketplaceNrms.js";
import { buildStayLine, LINE_BLOCK_SELECT, LINE_BOOKING_SELECT, LINE_LIMIT, lineWindow } from "../lib/ownerStayLine.js";
import { BOOKING_STAGES, bookingSegments, CANCELLED, pageOver, payoutStep, SHOWN, type BookingStage } from "../lib/ownerBookingList.js";
import { checkoutRecords, departuresUntil, lastMonths, monthBounds, monthOf } from "../lib/ownerCheckouts.js";
import { askGuestToReview } from "../lib/stayReviews.js";
import { deliverGuestCheckinCode, recordGuestCodeRequest } from "../lib/guestCodeRequests.js";
import {
  customerBookingReference,
  isCustomerBookingReference,
  matchesCustomerBookingReference,
  nrmsReservationReference,
} from "../lib/customerBookingReference.js";

import { answerGuest, newOwnerAnswers, offerToOwner, ownerCannotHost, ownerNo } from "../lib/selfMove.js";
import { askGuest, publishTold, type Told } from "../lib/bookingRelocationNotices.js";
import { refusalOf } from "../lib/bookingRelocation.js";

export const router = Router();
router.use(
  requireAuth as RequestHandler,
  requireRole("OWNER") as RequestHandler,
  hideOwnerCheckinCode,
);

function differenceInCalendarDays(end: Date | string, start: Date | string) {
  const e = new Date(end);
  const s = new Date(start);
  // normalize to calendar days (ignore time)
  e.setHours(0, 0, 0, 0);
  s.setHours(0, 0, 0, 0);
  return Math.round((e.getTime() - s.getTime()) / 86400000);
}

const bookingUserSelect = {
  id: true,
  name: true,
  fullName: true,
  email: true,
  phone: true,
} as const;

/** A move this owner's guest is part of. Theirs only, and only while the answer still matters. */
async function moveToCheck(ownerId: number, reference: string) {
  if (!isCustomerBookingReference(reference)) return null;
  const rows = await prisma.bookingRelocation.findMany({
    where: { fromOwnerId: ownerId, createdAt: { gte: new Date(Date.now() - 90 * 86400000) } }, orderBy: { id: "desc" }, take: 200,
    select: { id: true, bookingId: true, fromTitle: true, createdAt: true, active: true, refusal: { select: { finding: true } }, booking: { select: { guestName: true, checkIn: true, checkOut: true, roomsQty: true } } },
  });
  const row = rows.find((one) => matchesCustomerBookingReference(reference, one.bookingId));
  if (!row) return null;
  const word = (await ownerWords(prisma, row.bookingId)).get(row.id);
  return { row, view: {
    place: row.fromTitle, guest: row.booking.guestName, checkIn: row.booking.checkIn, checkOut: row.booking.checkOut, rooms: row.booking.roomsQty,
    until: row.active ? answerBy(row.createdAt, row.booking.checkIn) : null, said: word?.said ?? null, at: word?.at ?? null,
    open: !word?.said && Boolean(row.active || row.refusal?.finding === "REPORTED"),
  } };
}

router.get("/move-check/:reference", (async (req: AuthedRequest, res: Response) => {
  try {
    const reference = String(req.params.reference || ""), found = (await moveToCheck(req.user!.id, reference)) ?? (await offerToOwner(req.user!.id, reference));
    return found ? res.json(found.view) : res.status(404).json({ error: "This question is no longer open." });
  } catch (error: any) {
    console.error("GET /owner/bookings/move-check error:", error?.message || error);
    return res.status(500).json({ error: "Could not load the question" });
  }
}) as RequestHandler);

/** The first owner's own word on a move. Given once, kept in the audit log. */
router.post("/move-check/:reference", blockImpersonated as RequestHandler, (async (req: AuthedRequest, res: Response) => {
  const canHost = req.body?.canHost;
  if (typeof canHost !== "boolean") return res.status(400).json({ error: "Say whether you can host the guest." });
  try {
    const found = await moveToCheck(req.user!.id, String(req.params.reference || ""));
    if (!found) {
      // Not a guest leaving them: a paid guest who chose their place.
      const offer = await offerToOwner(req.user!.id, String(req.params.reference || ""));
      if (!offer) return res.status(404).json({ error: "This question is no longer open." });
      if (!offer.view.open) return res.status(409).json({ error: "You already answered, or the guest went elsewhere." });
      await newOwnerAnswers(req as any, offer.bookingId, offer.offerId, canHost);
      return res.json({ ok: true });
    }
    const { id: caseId, bookingId, fromTitle } = found.row;
    const told: Told = [];
    let choosing = false;
    const saved = await prisma.$transaction(async (tx) => {
      // One answer, also when two phones send it together.
      await tx.$queryRaw`SELECT id FROM booking_relocation WHERE id = ${caseId} FOR UPDATE`;
      const now = await tx.bookingRelocation.findUnique({ where: { id: caseId }, select: { active: true, refusal: { select: { finding: true } } } });
      if ((!now?.active && now?.refusal?.finding !== "REPORTED") || (await ownerWords(tx, bookingId)).get(caseId)?.said) return false;
      await auditOrThrow(tx, req as any, OWNER_SAYS, "BOOKING", null, { caseId, canHost }, bookingId);
      choosing = await answerGuest(tx as any, told, bookingId, canHost);
      return true;
    });
    if (!saved) return res.status(409).json({ error: "You already answered, or the move is over." });
    publishTold(told);
    if (!canHost && choosing) void askGuest(bookingId);
    if (canHost) {
      const owner = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
      void notifyAdmins("stay_move_disputed", { ownerName: owner?.name, propertyTitle: fromTitle });
    }
    return res.json({ ok: true });
  } catch (error: any) {
    const no = refusalOf(error);
    if (no) return res.status(no.status).json({ error: no.error });
    console.error("POST /owner/bookings/move-check error:", error?.message || error);
    return res.status(500).json({ error: "Your answer was not saved. Try again." });
  }
}) as RequestHandler);

/** "I cannot host this guest": the owner says it first, and the guest chooses another place at once. */
router.post("/cannot-host/:reference", blockImpersonated as RequestHandler, (async (req: AuthedRequest, res: Response) => {
  const said = ownerNo.safeParse(req.body), reference = String(req.params.reference || "");
  if (!said.success) return res.status(400).json({ error: "Choose a reason, and say what happened if it is another one." });
  try {
    if (!isCustomerBookingReference(reference)) return res.status(404).json({ error: "Booking not found" });
    const mine = await prisma.booking.findMany({ where: { property: { ownerId: req.user!.id }, status: { in: ["CONFIRMED", "PENDING_CHECKIN"] }, checkOut: { gte: new Date() } }, select: { id: true } });
    const booking = mine.find((one) => matchesCustomerBookingReference(reference, one.id));
    if (!booking) return res.status(404).json({ error: "Booking not found" });
    if (await prisma.bookingRelocation.findFirst({ where: { bookingId: booking.id, active: true }, select: { id: true } })) return res.status(409).json({ error: "NoLSAF is already looking at this stay. Answer the question in your notifications." });
    await ownerCannotHost(req as any, booking.id, said.data);
    return res.json({ ok: true });
  } catch (error: any) {
    const no = refusalOf(error);
    if (no) return res.status(no.status).json({ error: `${no.error} Please call NoLSAF.` });
    console.error("POST /owner/bookings/cannot-host error:", error?.message || error);
    return res.status(500).json({ error: "This was not saved. Try again." });
  }
}) as RequestHandler);

router.get("/handoff/:reference", (async (req: AuthedRequest, res: Response) => {
  const reference = String(req.params.reference || "").trim();
  if (!isCustomerBookingReference(reference)) {
    return res.status(400).json({ error: "Invalid check-in handoff" });
  }

  const candidates = await prisma.booking.findMany({
    where: {
      property: { ownerId: req.user!.id },
      status: { notIn: ["CANCELED"] },
      code: { isNot: null },
      checkOut: { gte: new Date(Date.now() - 7 * 86400000) },
    },
    select: {
      id: true,
      guestName: true,
      checkIn: true,
      property: { select: { title: true } },
      user: { select: { name: true, fullName: true } },
    },
  });
  const booking = candidates.find((candidate) => matchesCustomerBookingReference(reference, candidate.id));
  if (!booking) return res.status(404).json({ error: "Check-in handoff not found" });

  return res.json({
    reference: customerBookingReference(booking.id),
    guestName: booking.guestName || booking.user?.fullName || booking.user?.name || "Guest",
    propertyName: booking.property?.title || "Property",
    checkIn: booking.checkIn,
  });
}) as RequestHandler);

const requestCodeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: any) => String(req.user?.id ?? req.ip),
  message: { error: "Too many guest code requests. Please try later." },
});

/** Accepts the opaque bk_ reference or a legacy numeric id, scoped to this owner's bookings. */
async function resolveOwnerBookingId(ownerId: number, raw: unknown): Promise<number | null> {
  const value = String(raw ?? "").trim();
  if (/^\d+$/.test(value)) return Number(value);
  if (!isCustomerBookingReference(value)) return null;
  const candidates = await prisma.booking.findMany({ where: { property: { ownerId } }, select: { id: true } });
  return candidates.find((candidate) => matchesCustomerBookingReference(value, candidate.id))?.id ?? null;
}

/**
 * Recover a lost code only to the booking's guest contact. The owner never
 * receives it. Every request is recorded; the cases the system must not decide
 * on its own (owner and guest contacts overlap, or no guest contact works) go
 * to NoLSAF's guest code queue instead of ending in a dead end.
 */
router.post("/:id/request-code", blockImpersonated as RequestHandler, requestCodeLimiter, (async (req: AuthedRequest, res: Response) => {
  const ownerId = req.user!.id;
  const id = await resolveOwnerBookingId(ownerId, req.params.id);
  if (!id || !Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: "Invalid booking" });
  const booking = await prisma.booking.findFirst({
    where: { id, property: { ownerId } },
    select: {
      id: true, status: true, guestPhone: true, guestName: true, userId: true, checkIn: true, checkOut: true,
      user: { select: { phone: true, email: true } },
      property: { select: { title: true } },
      code: { select: { status: true, code: true } },
    },
  });
  if (!booking) return res.status(404).json({ error: "Booking not found" });
  if (!booking.code || booking.code.status !== "ACTIVE" || !["CONFIRMED", "PENDING_CHECKIN"].includes(booking.status)) {
    return res.status(409).json({ error: "This booking is not awaiting check-in" });
  }
  // A late guest can still check in up to the check-out day; after that the
  // code no longer validates, so sending it would only confuse the guest.
  if (getBookingValidationWindowStatus(new Date(booking.checkIn), new Date(booking.checkOut), new Date()).status === "AFTER_CHECKOUT") {
    return res.status(409).json({ error: "This stay has already ended, so the code can no longer be used." });
  }
  const recent = await prisma.auditLog.findFirst({
    where: { entity: "BOOKING", entityId: id, action: "OWNER_REQUESTED_GUEST_CHECKIN_CODE", createdAt: { gte: new Date(Date.now() - 10 * 60_000) } },
    select: { id: true },
  });
  if (recent) return res.status(429).json({ error: "A request was sent recently. Please wait 10 minutes." });

  const audit = (afterJson: Record<string, unknown>) =>
    prisma.auditLog.create({ data: { actorId: ownerId, actorRole: "OWNER", action: "OWNER_REQUESTED_GUEST_CHECKIN_CODE", entity: "BOOKING", entityId: id, afterJson: { ...afterJson, codeShared: false } as any } });
  const reference = customerBookingReference(id);

  const [owner, destinations] = await Promise.all([
    prisma.user.findUnique({ where: { id: ownerId }, select: { phone: true, email: true } }),
    prisma.payoutAccount.findMany({ where: { userId: ownerId }, select: { accountNumber: true } }),
  ]);
  const phoneKey = (phone: string | null | undefined) => String(phone || "").replace(/\D/g, "").slice(-9);
  const ownerPhones = new Set([owner?.phone, ...destinations.map((d) => d.accountNumber)].map(phoneKey).filter(Boolean));
  const guestPhones = [booking.guestPhone, booking.user?.phone].map(phoneKey).filter(Boolean);
  const ownerEmail = String(owner?.email || "").trim().toLowerCase();
  const guestEmails = [booking.user?.email].map((e) => String(e || "").trim().toLowerCase()).filter(Boolean);
  if (booking.userId === ownerId || guestPhones.some((p) => ownerPhones.has(p)) || (ownerEmail && guestEmails.includes(ownerEmail))) {
    const request = await recordGuestCodeRequest({ bookingId: id, ownerId, status: "NEEDS_REVIEW", reason: "The guest's contact matches the owner's own contact" });
    await audit({ outcome: "NEEDS_REVIEW", requestId: request?.id ?? null });
    void notifyAdmins("booking_guest_code_review", { bookingId: id, bookingReference: reference, propertyTitle: booking.property?.title ?? null, reason: "contacts overlap" });
    return res.status(202).json({
      ok: true,
      status: "NEEDS_REVIEW",
      message: "Sent to NoLSAF for checking. The guest's contact matches yours, so our team confirms the guest before resending the code. You will be notified.",
    });
  }

  const delivered = await deliverGuestCheckinCode({ id, userId: booking.userId, guestPhone: booking.guestPhone, code: { code: booking.code.code } });
  if (!delivered.channel) {
    const request = await recordGuestCodeRequest({ bookingId: id, ownerId, status: "UNREACHABLE", reason: booking.guestPhone ? "The guest's phone could not be reached" : "The booking has no guest phone or NoLSAF account" });
    await audit({ outcome: "UNREACHABLE", requestId: request?.id ?? null });
    void notifyAdmins("booking_guest_code_review", { bookingId: id, bookingReference: reference, propertyTitle: booking.property?.title ?? null, reason: "guest unreachable" });
    return res.status(202).json({
      ok: true,
      status: "UNREACHABLE",
      message: "The guest could not be reached, so NoLSAF will contact them and resend the code. You will be notified.",
    });
  }

  const request = await recordGuestCodeRequest({ bookingId: id, ownerId, status: "SENT", channel: delivered.channel, destinationMasked: delivered.destinationMasked });
  await audit({ outcome: "SENT", channel: delivered.channel, requestId: request?.id ?? null });
  return res.json({
    ok: true,
    status: "SENT",
    channel: delivered.channel,
    destinationMasked: delivered.destinationMasked,
    message: delivered.channel === "SMS"
      ? `The code was sent to the guest by SMS (${delivered.destinationMasked}). Ask them to show it at the desk.`
      : "The guest was told in their NoLSAF inbox to show the code from My Bookings.",
  });
}) as RequestHandler);

/** The owner's recent guest code requests and how each ended. Never includes a code. */
router.get("/code-requests", (async (req: AuthedRequest, res: Response) => {
  try {
    const rows = await (prisma as any).guestCodeRequest.findMany({
      where: { ownerId: req.user!.id, createdAt: { gte: new Date(Date.now() - 60 * 86_400_000) } },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: {
        id: true, status: true, channel: true, destinationMasked: true, reason: true, resolution: true, adminNote: true, createdAt: true, resolvedAt: true,
        booking: { select: { id: true, guestName: true, checkIn: true, property: { select: { title: true } } } },
      },
    });
    return res.json({
      requests: rows.map((row: any) => ({
        id: row.id,
        status: row.status,
        channel: row.channel,
        destinationMasked: row.destinationMasked,
        reason: row.reason,
        resolution: row.resolution,
        adminNote: row.adminNote,
        createdAt: row.createdAt,
        resolvedAt: row.resolvedAt,
        booking: {
          reference: customerBookingReference(row.booking.id),
          guestName: row.booking.guestName,
          checkIn: row.booking.checkIn,
          propertyTitle: row.booking.property?.title ?? null,
        },
      })),
    });
  } catch {
    // Before the migration is applied there is simply no history to show.
    return res.json({ requests: [] });
  }
}) as RequestHandler);

/** PREVIEW: validate code and return all details (no state change) */
const validateBooking: RequestHandler = async (req, res) => {
  const r = req as AuthedRequest;
  const { code } = req.body as { code: string };
  if (!code) return (res as Response).status(400).json({ error: "Code is required" });

  const raw = String(code).trim();
  const ownerId = r.user!.id;

  // Brute-force protection: lock validation after 3 consecutive invalid codes.
  const lockStatus = await getBookingCodeLockoutStatus(ownerId);
  if (lockStatus.locked) {
    const retryAfterSeconds = Math.max(1, Math.ceil((lockStatus.remainingMs ?? 0) / 1000));
    return (res as Response).status(429).json({
      error: `Too many invalid booking code attempts. Please wait ${retryAfterSeconds} seconds before trying again.`,
      lockedUntil: lockStatus.lockedUntil,
      retryAfterSeconds,
      remainingAttempts: 0,
    });
  }

  // A receipt QR with only a booking ID is payment evidence, not possession of
  // the guest-held check-in code. A code-bearing QR is equivalent to entry.
  let booking: any | null = null;
  let validationError: string | null = null;
  let closedBookingId: number | null = null;
  let mode: "CODE" | "QR" = "CODE";

  if (raw.startsWith("{")) {
    mode = "QR";
    try {
      const parsed = JSON.parse(raw);
      const presented = presentedCheckinCode(raw);
      const validation = presented ? await validateBookingCode(presented, ownerId, true) : null;
      closedBookingId = validation?.closedBookingId ?? null;
      if (validation?.valid && validation.booking &&
          (!parsed?.bookingId || Number(parsed.bookingId) === validation.booking.id)) booking = validation.booking;
      else validationError = "This QR does not contain a valid guest check-in code. Ask the guest to present their code.";
    } catch (e: any) {
      validationError = "Invalid QR payload";
    }
  } else {
    // Normalize the code (trim and uppercase) before validation
    const normalizedCode = presentedCheckinCode(raw);
    // Use the booking code service to validate
    // Allow USED codes so owners can still preview details (button will be disabled).
    const validation = normalizedCode ? await validateBookingCode(normalizedCode, ownerId, true) : { valid: false, error: "Invalid booking code" };
    closedBookingId = validation.closedBookingId ?? null;
    if (!validation.valid || !validation.booking) {
      validationError = validation.error || "Invalid or expired code";
    } else {
      booking = validation.booking as any;
    }
  }

  if (!booking) {
    const attempt = await recordBookingCodeFailure(ownerId);
    saveCodeTry(req, closedBookingId ? "CLOSED" : attempt.locked ? "LOCKED" : "WRONG", closedBookingId);
    if (attempt.locked) {
      const retryAfterSeconds = Math.max(1, Math.ceil((attempt.remainingMs ?? 0) / 1000));
      return (res as Response).status(429).json({
        error: "Too many invalid booking code attempts. Validation is locked for 5 minutes.",
        lockedUntil: attempt.lockedUntil,
        retryAfterSeconds,
        remainingAttempts: 0,
      });
    }

    return (res as Response).status(400).json({
      error: validationError || "Invalid code",
      remainingAttempts: attempt.remainingAttempts,
    });
  }

  // Successful validation resets the consecutive failure streak.
  await clearBookingCodeFailures(ownerId);

  const codeRecord = booking.code;

  // Compute derived fields
  const nights = differenceInCalendarDays(booking.checkOut, booking.checkIn);

  const moved = await agreedStay(booking.id);
  const totalAmount = moved?.worth ?? Number(booking.totalAmount || 0);
  const transportFare = Number((booking as any).transportFare || 0);
  const accommodationGross = Math.max(0, totalAmount - transportFare);
  const commissionPercent = await getEffectiveCommissionPercent((booking as any).property?.services);
  const ownerBaseAmount = moved?.ownerNet ?? extractOwnerPayoutFromAccommodationGross(accommodationGross, commissionPercent).ownerPayout;

  // Map details with all booking information
  const details = {
    bookingId: booking.id,
    bookingReference: customerBookingReference(booking.id),
    // Prefer visible code if present; fallback to legacy code fields.
    code: codeRecord?.codeVisible || codeRecord?.code || null,
    property: {
      id: booking.propertyId,
      title: booking.property?.title ?? "-",
      type: booking.property?.type ?? "-"
    },
    personal: {
      fullName: booking.guestName || booking.user?.name || "-",
      phone: booking.guestPhone || booking.user?.phone || "-",
      nationality: booking.nationality || "-",
      sex: booking.sex || "-",
      ageGroup: booking.ageGroup || (booking.user ? "Adult" : "-")
    },
    booking: {
      roomType: booking.roomType || booking.roomCode || "-",
      rooms: booking.rooms || 1,
      nights,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      status: booking.status,
      totalAmount: totalAmount.toFixed(2),
      transportFare: transportFare.toFixed(2),
      ownerBaseAmount: ownerBaseAmount.toFixed(2),
      includeTransport: Boolean((booking as any).includeTransport),
    }
  };

  const windowStatus = getBookingValidationWindowStatus(new Date(booking.checkIn), new Date(booking.checkOut), new Date());
  const codeStatus = String(codeRecord?.status || "");
  const eligibility =
    windowStatus.canValidate && codeStatus && codeStatus !== "ACTIVE"
      ? {
          canValidate: false as const,
          status: "CODE_NOT_ACTIVE" as const,
          reason:
            codeStatus === "USED"
              ? "This booking code has already been validated and cannot be used again."
              : "This booking code is not active.",
        }
      : windowStatus;

  // Tell the pass up front when an NRMS property still needs a room assigned,
  // so the owner is not sent to Confirm only to be stopped there.
  let nrms: { roomAssignmentRequired: boolean; reservationReference: string | null } | null = null;
  if (eligibility.canValidate) {
    try {
      const property = await prisma.property.findUnique({ where: { id: booking.propertyId }, select: { nrmsActivatedAt: true } });
      if (property?.nrmsActivatedAt) {
        const room = await nrmsRoomAssignment(booking.id);
        nrms = { roomAssignmentRequired: room.required, reservationReference: room.reservationReference };
      }
    } catch (err) {
      // Confirm still enforces the room check; the preview just shows less.
      console.warn("[owner.booking] NRMS room check failed during preview", err);
    }
  }

  saveCodeTry(req, windowTry(booking.checkIn, booking.checkOut) ?? (codeStatus === "USED" ? "USED" : nrms?.roomAssignmentRequired ? "NO_ROOM" : "READY"), booking.id);

  return (res as Response).json({ ok: true, details, eligibility, nrms });
};
router.post("/validate", validateBooking);

/**
 * NRMS properties need a physical room on every booked room before arrival is
 * committed. Projects the booking into NRMS (idempotent) and reports whether a
 * room is still missing, with the opaque reservation reference for the link.
 */
async function nrmsRoomAssignment(bookingId: number) {
  await syncNoLsafBookingToNrms(prisma, bookingId);
  const stay = await prisma.reservation.findUnique({
    where: { bookingId },
    select: { id: true, allocations: { where: { status: "ACTIVE" }, select: { roomUnitId: true } } },
  });
  const required = !stay || stay.allocations.length === 0 || stay.allocations.some((allocation) => allocation.roomUnitId == null);
  return { required, reservationId: stay?.id ?? null, reservationReference: stay ? nrmsReservationReference(stay.id) : null };
}

/** CONFIRM: mark as CHECKED_IN after preview */
const confirmCheckin: RequestHandler = async (req, res) => {
  const r = req as AuthedRequest;
  const { bookingId, code, consent, clientSnapshot } = req.body as { bookingId: number; code?: string; consent?: any; clientSnapshot?: any };
  if (!Number.isSafeInteger(Number(bookingId)) || Number(bookingId) <= 0) {
    return (res as Response).status(400).json({ error: "bookingId is required" });
  }
  const presentedCode = presentedCheckinCode(code, Number(bookingId));
  if (!presentedCode) return (res as Response).status(400).json({ error: "Ask the guest to present the check-in code." });

  // ensure this booking belongs to one of the owner's properties
  const booking = await prisma.booking.findFirst({
    where: { id: bookingId, property: { ownerId: r.user!.id } },
    include: {
      property: { select: { id: true, title: true, type: true, basePrice: true, currency: true, nrmsActivatedAt: true } },
      code: true,
    },
  });
  if (!booking) return (res as Response).status(404).json({ error: "Booking not found" });

  if (!booking.code) {
    return (res as Response).status(400).json({ error: "No booking code found for this booking" });
  }

  // Confirm takes a code too, so it shares the preview's lockout. Without this,
  // repeated confirm calls could guess codes with no limit.
  const lockStatus = await getBookingCodeLockoutStatus(r.user!.id);
  if (lockStatus.locked) {
    const retryAfterSeconds = Math.max(1, Math.ceil((lockStatus.remainingMs ?? 0) / 1000));
    return (res as Response).status(429).json({
      error: `Too many invalid booking code attempts. Please wait ${retryAfterSeconds} seconds before trying again.`,
      lockedUntil: lockStatus.lockedUntil,
      retryAfterSeconds,
      remainingAttempts: 0,
    });
  }

  const proof = await validateBookingCode(presentedCode, r.user!.id, true);
  if (!proof.valid || proof.booking?.id !== booking.id) {
    const attempt = await recordBookingCodeFailure(r.user!.id);
    saveCodeTry(req, attempt.locked ? "LOCKED" : "WRONG", booking.id);
    return (res as Response).status(attempt.locked ? 429 : 400).json({
      error: attempt.locked
        ? "Too many invalid booking code attempts. Validation is locked for 5 minutes."
        : "The guest check-in code does not match this booking.",
      remainingAttempts: attempt.remainingAttempts,
    });
  }

  // Enforce policy: validation only allowed within check-in/check-out date window.
  const windowStatus = getBookingValidationWindowStatus(new Date(booking.checkIn), new Date(booking.checkOut), new Date());
  if (!windowStatus.canValidate) {
    const refused = windowTry(booking.checkIn, booking.checkOut);
    if (refused) saveCodeTry(req, refused, booking.id);
    return (res as Response).status(400).json({ error: windowStatus.reason });
  }

  // Idempotent: if already checked-in and code used, do not attempt to mark again.
  if (booking.status === "CHECKED_IN" && booking.code.status === "USED") {
    await invalidateOwnerReports(r.user!.id);
    return (res as Response).json({ ok: true, bookingId: booking.id, status: booking.status, alreadyConfirmed: true, invoiceId: null });
  }

  // An NRMS property must finish the same operational preparation for every
  // source before arrival is committed: restore the paid category, assign a
  // physical room, then consume the guest's one-time code.
  if (booking.property.nrmsActivatedAt) {
    const room = await nrmsRoomAssignment(booking.id);
    if (room.required) {
      saveCodeTry(req, "NO_ROOM", booking.id);
      return (res as Response).status(409).json({
        error: "Assign a specific room to every booked room before validating check-in.",
        code: "ROOM_ASSIGNMENT_REQUIRED",
        reservationId: room.reservationId,
        // Opaque link target for the NRMS reservation, so the owner can assign the room in one tap.
        reservationReference: room.reservationReference,
      });
    }
  }

  // Mark code as used and update booking status using the service
  const result = await markBookingCodeAsUsed(booking.code.id, r.user!.id, presentedCode);
  
  if (!result.success) {
    return (res as Response).status(400).json({ error: result.error || "Failed to confirm check-in" });
  }

  // Fetch updated booking
  const updated = await prisma.booking.findUnique({
    where: { id: booking.id }
  });

  // Enforce one-time flow: check-in does NOT auto-create/submit owner invoice.
  // Invoice creation is done once via /api/owner/invoices/from-booking (DRAFT), then submitted once via /api/owner/invoices/:id/submit.
  const invoiceId: number | null = null;

  // persist to AuditLog (preferred)
  try {
    const ip = (req as any).ip || req.headers['x-forwarded-for'] || null;
    const ua = req.get('user-agent') || null;
    await prisma.auditLog.create({
      data: {
        actorId: r.user!.id,
        actorRole: 'OWNER',
        action: 'BOOKING_CHECKIN_CONFIRMED',
        entity: 'BOOKING',
        entityId: booking.id,
        beforeJson: { status: booking.status, checkIn: booking.checkIn, checkOut: booking.checkOut },
        afterJson: {
          status: updated?.status ?? 'CHECKED_IN',
          consent: consent ?? null,
          clientSnapshot: redactOwnerCheckinCode(clientSnapshot ?? null),
        },
        ip: ip ? String(ip).slice(0, 64) : null,
        ua: ua ? String(ua).slice(0, 255) : null,
      } as any,
    });
  } catch (err) {
    console.warn('Could not persist AuditLog for check-in', err);
  }

  await invalidateOwnerReports(r.user!.id);

  return (res as Response).json({ ok: true, bookingId: updated.id, status: updated.status, invoiceId, alreadyConfirmed: false });
};
router.post("/confirm-checkin", confirmCheckin);

/** GET /owner/bookings/sidebar-counts - lightweight counts for owner navigation badges */
const getSidebarBookingCounts: RequestHandler = async (req, res) => {
  const r = req as AuthedRequest;
  try {
    const ownerId = r.user?.id;
    if (!ownerId) return res.status(401).json({ error: "Unauthorized" });

    const cutoff = departuresUntil();
    const ownerCheckedInWhere = {
      property: { ownerId },
      status: "CHECKED_IN",
    };
    const [checkedIn, checkoutDue] = await Promise.all([
      prisma.booking.count({
        where: ownerCheckedInWhere,
      }),
      prisma.booking.count({
        where: {
          ...ownerCheckedInWhere,
          checkOut: { lte: cutoff },
        },
      }),
    ]);

    return res.json({ checkedIn, checkoutDue });
  } catch (err: any) {
    console.error("GET /owner/bookings/sidebar-counts error:", err);
    return res.status(500).json({ error: "Failed to load booking counts" });
  }
};
router.get("/sidebar-counts", getSidebarBookingCounts);

/** Fields the workspace header reads for each guest. Checked against the Prisma model in a test. */
export const OWNER_TODAY_BOOKING_SELECT = {
  id: true, guestName: true, checkIn: true, checkOut: true, roomCode: true,
  property: { select: { title: true } },
  user: { select: { name: true } },
} as const;

/** Start and end of "today" in Tanzania time (UTC+3, no DST). */
export function eatDayBounds(now = new Date()) {
  const eatNow = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const start = new Date(Date.UTC(eatNow.getUTCFullYear(), eatNow.getUTCMonth(), eatNow.getUTCDate()) - 3 * 60 * 60 * 1000);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

/**
 * GET /owner/bookings/today - the owner's day in Tanzania time: who arrives
 * (paid, not checked in yet) and who checks out today, how many are staying,
 * and on a quiet day the next guest and the week ahead. Feeds the workspace
 * header. Only this owner's own properties.
 */
const getOwnerToday: RequestHandler = async (req, res) => {
  const r = req as AuthedRequest;
  try {
    const ownerId = r.user?.id;
    if (!ownerId) return res.status(401).json({ error: "Unauthorized" });

    const { start, end } = eatDayBounds();
    const weekEnd = new Date(end.getTime() + 7 * 24 * 60 * 60 * 1000);
    const select = OWNER_TODAY_BOOKING_SELECT;
    const mine = { property: { ownerId } };

    const [arrivingCount, departingCount, stayingCount, weekArrivals, arrivals, departures, next] = await Promise.all([
      prisma.booking.count({ where: { ...mine, status: "CONFIRMED", checkIn: { gte: start, lt: end } } }),
      prisma.booking.count({ where: { ...mine, status: "CHECKED_IN", checkOut: { lt: end } } }),
      prisma.booking.count({ where: { ...mine, status: "CHECKED_IN" } }),
      prisma.booking.count({ where: { ...mine, status: "CONFIRMED", checkIn: { gte: end, lt: weekEnd } } }),
      prisma.booking.findMany({
        where: { ...mine, status: "CONFIRMED", checkIn: { gte: start, lt: end } },
        select, orderBy: { checkIn: "asc" }, take: 6,
      }),
      prisma.booking.findMany({
        where: { ...mine, status: "CHECKED_IN", checkOut: { lt: end } },
        select, orderBy: { checkOut: "asc" }, take: 6,
      }),
      // The next paid guest after today, so a quiet day still says what is coming.
      prisma.booking.findFirst({
        where: { ...mine, status: "CONFIRMED", checkIn: { gte: end } },
        select, orderBy: { checkIn: "asc" },
      }),
    ]);

    const row = (b: NonNullable<typeof next>, when: Date) => ({
      bookingReference: customerBookingReference(b.id),
      guestName: b.guestName ?? b.user?.name ?? null,
      propertyTitle: b.property?.title ?? null,
      room: b.roomCode ?? null,
      at: when,
    });

    return res.json({
      arrivingCount,
      departingCount,
      stayingCount,
      weekArrivals,
      arrivals: arrivals.map((b) => row(b, b.checkIn)),
      // A check-out already past is overdue, not just "today".
      departures: departures.map((b) => ({ ...row(b, b.checkOut), overdue: b.checkOut.getTime() < Date.now() })),
      nextArrival: next ? row(next, next.checkIn) : null,
    });
  } catch (err: any) {
    console.error("GET /owner/bookings/today error:", err);
    return res.status(500).json({ error: "Failed to load today's bookings" });
  }
};
router.get("/today", getOwnerToday);

/**
 * GET /owner/bookings/line - the owner's calendar line: 13 days back, today and
 * 14 days ahead, for each of their homes. Guests, dates they blocked, and their
 * share of each stay on the day it began. Only this owner's own properties.
 */
const getOwnerStayLine: RequestHandler = async (req, res) => {
  const ownerId = (req as AuthedRequest).user?.id;
  if (!ownerId) return res.status(401).json({ error: "Unauthorized" });
  try {
    const todayStart = eatDayBounds().start;
    const { start, end } = lineWindow(todayStart);
    const [properties, bookings, blocks, defaultCommissionPercent] = await Promise.all([
      prisma.property.findMany({
        where: {
          ownerId,
          OR: [{ status: "APPROVED" }, { bookings: { some: { status: { in: ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"] }, checkIn: { lt: end }, checkOut: { gte: start } } } }],
        },
        select: { id: true, title: true }, take: 200,
      }),
      prisma.booking.findMany({
        where: { property: { ownerId }, status: { in: ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"] }, checkIn: { lt: end }, checkOut: { gte: start } },
        select: LINE_BOOKING_SELECT, orderBy: { checkIn: "desc" }, take: LINE_LIMIT,
      }),
      prisma.propertyAvailabilityBlock.findMany({
        // A block turned into a reception reservation is kept only as a record.
        where: { property: { ownerId }, migratedReservationId: null, startDate: { lt: end }, endDate: { gte: start } },
        select: LINE_BLOCK_SELECT, orderBy: { startDate: "desc" }, take: LINE_LIMIT,
      }),
      getEffectiveCommissionPercent(null),
    ]);
    return res.json({
      ...buildStayLine({ todayStart, properties, bookings, blocks, defaultCommissionPercent, agreed: await agreedStays(bookings.map((b) => b.id)) }),
      cut: bookings.length === LINE_LIMIT || blocks.length === LINE_LIMIT,
    });
  } catch (err: any) {
    console.error("GET /owner/bookings/line error:", err);
    return res.status(500).json({ error: "Failed to load the calendar" });
  }
};
router.get("/line", getOwnerStayLine);

const LIST_SIZES = [12, 24, 48];

/**
 * GET /owner/bookings/list - all of this owner's bookings, a page at a time, in
 * the order the day needs them. Finds by guest, home or booking reference and
 * says how far each stay and its money have come. No limit on how far back.
 */
const getOwnerBookingList: RequestHandler = async (req, res) => {
  const ownerId = (req as AuthedRequest).user?.id;
  if (!ownerId) return res.status(401).json({ error: "Unauthorized" });
  try {
    const text = (value: unknown, most: number) => (typeof value === "string" ? value.trim().slice(0, most) : "");
    const asked = text(req.query.stage, 20) as BookingStage;
    const stage: BookingStage = BOOKING_STAGES.includes(asked) ? asked : "all";
    const q = text(req.query.q, 80);
    const home = text(req.query.home, 200);
    const month = monthBounds(text(req.query.month, 10));
    const size = LIST_SIZES.includes(Number(req.query.size)) ? Number(req.query.size) : LIST_SIZES[0];
    const page = Math.min(100_000, Math.max(1, Math.floor(Number(req.query.page)) || 1));

    const mine: Prisma.BookingWhereInput = { property: { ownerId }, status: { in: SHOWN } };
    const narrow: Prisma.BookingWhereInput[] = [mine];
    if (home) narrow.push({ property: { title: home } });
    // The month a stay ended, in Tanzania.
    if (month) narrow.push({ checkOut: { gte: month.start, lt: month.end } });
    if (isCustomerBookingReference(q)) narrow.push({ id: (await resolveOwnerBookingId(ownerId, q)) ?? -1 });
    else if (q) narrow.push({ OR: [
      { guestName: { contains: q } },
      { user: { name: { contains: q } } },
      { property: { title: { contains: q } } },
    ] });

    const segments = bookingSegments(eatDayBounds());
    const countAll = (base: Prisma.BookingWhereInput[]) =>
      Promise.all(segments.map((s) => prisma.booking.count({ where: { AND: [...base, s.where] } })));
    const inStage = segments.map((s) => stage === "all" || s.stage === stage);
    const forEvents = stage === "cancelled" ? [] : await eventBookingIds(ownerId);

    const [counts, homes, sums, defaultCommissionPercent, movedHere] = await Promise.all([
      countAll(narrow),
      prisma.property.findMany({
        where: { ownerId, bookings: { some: { status: { in: SHOWN } } } },
        select: { title: true }, orderBy: { title: "asc" }, take: 500,
      }),
      // The owner's share depends on each home's commission, so it is added up home by home.
      stage === "cancelled" ? [] : prisma.booking.groupBy({
        by: ["propertyId"],
        where: { AND: [...narrow, { status: { notIn: CANCELLED } }, { OR: segments.filter((_, i) => inStage[i]).map((s) => s.where) }] },
        _sum: { totalAmount: true, transportFare: true },
      }),
      getEffectiveCommissionPercent(null),
      // Guests moved here by NoLSAF, and stays for a sponsored event: their payout was agreed.
      stage === "cancelled" ? [] : prisma.booking.findMany({
        where: { AND: [...narrow, { status: { notIn: CANCELLED }, OR: [{ relocations: { some: { status: "RELOCATED" } } }, ...(forEvents.length ? [{ id: { in: forEvents } }] : [])] }, { OR: segments.filter((_, i) => inStage[i]).map((s) => s.where) }] },
        select: { id: true, propertyId: true, totalAmount: true, transportFare: true },
      }),
    ]);
    // The day itself, whatever the owner is searching for.
    const day = narrow.length === 1 ? counts : await countAll([mine]);

    const total = counts.reduce((sum, n, i) => sum + (inStage[i] ? n : 0), 0);
    const pages = Math.max(1, Math.ceil(total / size));
    const at = Math.min(page, pages);
    const parts = pageOver(counts.map((n, i) => (inStage[i] ? n : 0)), (at - 1) * size, size);

    const [found, commissions] = await Promise.all([
      Promise.all(parts.map(async (part) => {
        const segment = segments[part.index];
        const rows = await prisma.booking.findMany({
          where: { AND: [...narrow, segment.where] },
          orderBy: segment.orderBy, skip: part.skip, take: part.take,
          select: {
            id: true, guestName: true, checkIn: true, checkOut: true, createdAt: true, roomCode: true, roomsQty: true,
            totalAmount: true, transportFare: true,
            property: { select: { title: true, services: true } },
            user: { select: { name: true } },
            code: { select: { usedAt: true } },
            invoices: { select: { id: true, invoiceNumber: true, status: true, netPayable: true, paidAt: true } },
            payoutReleases: {
              orderBy: { id: "desc" }, take: 1,
              select: { id: true, sourceId: true, status: true, lane: true, holdReason: true, releaseAt: true, withdrawalJobs: { orderBy: { id: "desc" }, take: 1, select: { status: true } } },
            },
          },
        });
        return rows.map((row) => ({ ...row, group: segment.group }));
      })).then((all) => all.flat()),
      sums.length ? prisma.property.findMany({ where: { id: { in: sums.map((s) => s.propertyId) } }, select: { id: true, services: true } }) : [],
    ]);

    const left = await checkoutRecords(found.filter((b) => b.group === "left").map((b) => b.id));
    const releaseIds = found.flatMap((b) => b.payoutReleases.map((r) => r.id));
    const portions = releaseIds.length ? await prisma.payoutWithdrawalAllocation.findMany({
      where: { releaseId: { in: releaseIds }, cancelledAt: null },
      select: { releaseId: true, grossAmount: true, challengeId: true },
    }) : [];
    const transfers = portions.length ? await prisma.disbursement.findMany({
      where: { sourceType: "OWNER_WITHDRAWAL", sourceId: { in: [...new Set(portions.map((p) => p.challengeId))] } },
      select: { sourceId: true, status: true, paidAt: true },
    }) : [];

    const percentOf = (services: unknown) => {
      const own = Number((services as { commissionPercent?: unknown } | null)?.commissionPercent ?? NaN);
      return Number.isFinite(own) && own >= 0 ? Math.min(100, own) : defaultCommissionPercent;
    };
    const share = (gross: number, services: unknown) =>
      Math.round(extractOwnerPayoutFromAccommodationGross(Math.max(0, gross), percentOf(services)).ownerPayout);
    const agreed = await agreedStays([...new Set([...movedHere, ...found].map((b) => b.id))]);
    const servicesOf = (propertyId: number) => commissions.find((home) => home.id === propertyId)?.services;
    const movedMore = movedHere.reduce((sum, b) => {
      const deal = agreed.get(b.id);
      return deal ? sum + Math.round(deal.ownerNet) - share(Number(b.totalAmount ?? 0) - Number(b.transportFare ?? 0), servicesOf(b.propertyId)) : sum;
    }, 0);
    const byStage = (key: BookingStage) => counts.reduce((sum, n, i) => sum + (key === "all" || segments[i].stage === key ? n : 0), 0);
    const today = (group: string) => day[segments.findIndex((s) => s.group === group)];

    return res.json({
      counts: Object.fromEntries(BOOKING_STAGES.map((key) => [key, byStage(key)])),
      today: { leaving: today("leaving"), arriving: today("arriving"), missed: today("missed") },
      homes: [...new Set(homes.map((h) => h.title))],
      total, page: at, pages, size,
      share: sums.reduce((sum, s) => sum + share(
        Number(s._sum.totalAmount ?? 0) - Number(s._sum.transportFare ?? 0),
        servicesOf(s.propertyId),
      ), movedMore),
      items: found.map((b) => {
        const release = b.payoutReleases[0] ?? null;
        const claims = b.invoices.filter((i) => String(i.invoiceNumber ?? "").startsWith("OINV-"));
        const claim = claims.find((i) => i.id === release?.sourceId) ?? claims[claims.length - 1] ?? null;
        const guestPaid = b.invoices.find((i) => i.paidAt && !String(i.invoiceNumber ?? "").startsWith("OINV-"));
        return {
          bookingReference: customerBookingReference(b.id),
          group: b.group,
          guestName: b.guestName ?? b.user?.name ?? null,
          home: b.property?.title ?? null,
          room: b.roomCode ?? null,
          rooms: b.roomsQty,
          checkIn: b.checkIn,
          checkOut: b.checkOut,
          share: Math.round(agreed.get(b.id)?.ownerNet ?? share(Number(b.totalAmount ?? 0) - Number(b.transportFare ?? 0), b.property?.services)),
          bookedAt: b.createdAt,
          // A shown booking that is not cancelled was paid, also when no receipt date is on record.
          paid: b.group !== "cancelled" || Boolean(guestPaid),
          paidAt: guestPaid?.paidAt ?? null,
          codeAt: b.code?.usedAt ?? null,
          left: left.get(b.id) ?? null,
          payout: payoutStep({
            claim,
            release: release && { ...release, handoffStatus: release.withdrawalJobs[0]?.status ?? null },
            portions: portions.filter((p) => p.releaseId === release?.id).map((p) => {
              const transfer = transfers.find((t) => t.sourceId === p.challengeId);
              return { grossAmount: p.grossAmount, transferStatus: transfer?.status ?? null, transferPaidAt: transfer?.paidAt ?? null };
            }),
          }),
        };
      }),
    });
  } catch (err: any) {
    console.error("GET /owner/bookings/list error:", err);
    return res.status(500).json({ error: "Failed to load bookings" });
  }
};
router.get("/list", getOwnerBookingList);

/**
 * GET /owner/bookings/months - finished stays and the owner's share of them in
 * each of the last six months, by the day the stay ended.
 */
const getOwnerFinishedMonths: RequestHandler = async (req, res) => {
  const ownerId = (req as AuthedRequest).user?.id;
  if (!ownerId) return res.status(401).json({ error: "Unauthorized" });
  try {
    const months = lastMonths(6);
    const [total, stays, homes, defaultCommissionPercent] = await Promise.all([
      prisma.booking.count({ where: { property: { ownerId }, status: "CHECKED_OUT" } }),
      prisma.booking.findMany({
        where: { property: { ownerId }, status: "CHECKED_OUT", checkOut: { gte: monthBounds(months[0])!.start, lt: monthBounds(months[5])!.end } },
        select: { id: true, propertyId: true, checkOut: true, totalAmount: true, transportFare: true },
      }),
      prisma.property.findMany({ where: { ownerId }, select: { id: true, services: true } }),
      getEffectiveCommissionPercent(null),
    ]);
    const percent = new Map<number, number>(homes.map((h) => {
      const own = Number((h.services as { commissionPercent?: unknown } | null)?.commissionPercent ?? NaN);
      return [h.id, Number.isFinite(own) && own >= 0 ? Math.min(100, own) : defaultCommissionPercent];
    }));
    const moves = await agreedStays(stays.map((stay) => stay.id));
    const sums = new Map(months.map((month) => [month, { stays: 0, share: 0 }]));
    for (const stay of stays) {
      const sum = sums.get(monthOf(stay.checkOut));
      if (!sum) continue;
      sum.stays += 1;
      const gross = Math.max(0, Number(stay.totalAmount ?? 0) - Number(stay.transportFare ?? 0));
      sum.share += moves.get(stay.id)?.ownerNet ?? extractOwnerPayoutFromAccommodationGross(gross, percent.get(stay.propertyId) ?? defaultCommissionPercent).ownerPayout;
    }
    return res.json({ total, months: months.map((month) => ({ month, stays: sums.get(month)!.stays, share: Math.round(sums.get(month)!.share) })) });
  } catch (err: any) {
    console.error("GET /owner/bookings/months error:", err);
    return res.status(500).json({ error: "Failed to load finished stays" });
  }
};
router.get("/months", getOwnerFinishedMonths);

/** GET /owner/bookings/checked-in - Get checked-in bookings for the owner */
const getCheckedInBookings: RequestHandler = async (req, res) => {
  const r = req as AuthedRequest;
  try {
    const ownerId = r.user?.id;

    if (!ownerId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    // Get bookings with status CHECKED_IN that belong to owner's properties
    const t0 = Date.now();
    const defaultCommissionPercent = await getEffectiveCommissionPercent(null);
    const bookings = await prisma.booking.findMany({
      where: {
        property: { ownerId },
        status: "CHECKED_IN",
      },
      include: {
        property: {
          select: {
            id: true,
            title: true,
            services: true,
          },
        },
        code: {
          select: {
            id: true,
            codeVisible: true,
            status: true,
            usedAt: true,
            usedByOwner: true,
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          },
        },
      },
      orderBy: {
        checkIn: 'desc',
      },
    });

    // Map to include relevant fields for the UI
    const moves = await agreedStays(bookings.map((b) => b.id));
    const mapped = bookings.map((b: any) => {
      const gross = Math.max(0, Number(b.totalAmount || 0) - Number((b as any).transportFare || 0));
      const cp = (() => { const v = Number((b as any).property?.services?.commissionPercent); return Number.isFinite(v) && v >= 0 ? Math.min(100, v) : defaultCommissionPercent; })();
      const ownerPayout = moves.get(b.id)?.ownerNet ?? extractOwnerPayoutFromAccommodationGross(gross, cp).ownerPayout;
      return {
      id: b.id,
      bookingReference: customerBookingReference(b.id),
      property: b.property,
      code: b.code,
      codeVisible: b.code?.codeVisible ?? null,
      validatedAt: b.code?.usedAt ?? null,
      guestName: b.guestName ?? b.user?.name ?? null,
      customerName: b.guestName ?? b.user?.name ?? null,
      guestPhone: b.guestPhone ?? b.user?.phone ?? null,
      phone: b.guestPhone ?? b.user?.phone ?? null,
      roomType: b.roomType ?? b.roomCode ?? null,
      roomCode: b.roomCode,
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      status: b.status,
      totalAmount: moves.get(b.id)?.worth ?? b.totalAmount,
      transportFare: (b as any).transportFare ?? null,
      ownerBaseAmount: ownerPayout,
      createdAt: b.createdAt,
      user: b.user,
      };
    });

    return (res as Response).json(mapped);
  } catch (err: any) {
    console.error("GET /owner/bookings/checked-in error:", err);
    return res.status(500).json({ error: "Failed to load checked-in bookings" });
  }
};
router.get("/checked-in", getCheckedInBookings);

/** GET /owner/bookings/for-checkout - guests due to leave today or already late (see departuresUntil) */
const getForCheckoutBookings: RequestHandler = async (req, res) => {
  const r = req as AuthedRequest;
  try {
    const ownerId = r.user?.id;
    if (!ownerId) return res.status(401).json({ error: "Unauthorized" });

    const cutoff = departuresUntil();

    const t0 = Date.now();
    const defaultCommissionPercent = await getEffectiveCommissionPercent(null);
    const bookings = await prisma.booking.findMany({
      where: {
        property: { ownerId },
        status: "CHECKED_IN",
        checkOut: { lte: cutoff },
      },
      include: {
        property: { select: { id: true, title: true, services: true, nrmsActivatedAt: true } },
        code: { select: { id: true, codeVisible: true, status: true, usedAt: true, usedByOwner: true } },
        user: { select: { id: true, name: true, email: true, phone: true } },
      },
      orderBy: { checkOut: "asc" },
    });

    const moves = await agreedStays(bookings.map((b) => b.id));
    const mapped = bookings.map((b: any) => {
      const gross = Math.max(0, Number(b.totalAmount || 0) - Number((b as any).transportFare || 0));
      const cp = (() => { const v = Number((b as any).property?.services?.commissionPercent); return Number.isFinite(v) && v >= 0 ? Math.min(100, v) : defaultCommissionPercent; })();
      const ownerPayout = moves.get(b.id)?.ownerNet ?? extractOwnerPayoutFromAccommodationGross(gross, cp).ownerPayout;
      return {
      id: b.id,
      bookingReference: customerBookingReference(b.id),
      property: b.property,
      code: b.code,
      codeVisible: b.code?.codeVisible ?? null,
      validatedAt: b.code?.usedAt ?? null,
      guestName: b.guestName ?? b.user?.name ?? null,
      guestPhone: b.guestPhone ?? b.user?.phone ?? null,
      guestEmail: b.guestEmail ?? b.user?.email ?? null,
      roomCode: b.roomCode,
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      status: b.status,
      totalAmount: moves.get(b.id)?.worth ?? b.totalAmount,
      transportFare: (b as any).transportFare ?? null,
      ownerBaseAmount: ownerPayout,
      createdAt: b.createdAt,
      };
    });
    return (res as Response).json(mapped);
  } catch (err: any) {
    console.error("GET /owner/bookings/for-checkout error:", err);
    return res.status(500).json({ error: "Failed to load check-out queue" });
  }
};
router.get("/for-checkout", getForCheckoutBookings);

/** GET /owner/bookings/checked-out - Get checked-out bookings for the owner */
const getCheckedOutBookings: RequestHandler = async (req, res) => {
  const r = req as AuthedRequest;
  try {
    const ownerId = r.user?.id;

    if (!ownerId) return res.status(401).json({ error: "Unauthorized" });

    const t0 = Date.now();
    const defaultCommissionPercent = await getEffectiveCommissionPercent(null);
    const bookings = await prisma.booking.findMany({
      where: {
        property: { ownerId },
        status: "CHECKED_OUT",
      },
      include: {
        property: {
          select: {
            id: true,
            title: true,
            services: true,
          },
        },
        code: {
          select: {
            id: true,
            codeVisible: true,
            status: true,
            usedAt: true,
            usedByOwner: true,
          },
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          },
        },
      },
      orderBy: {
        checkOut: 'desc',
      },
    });

    const calcOverdueHours = (scheduledCheckOut: any, confirmedAt: any) => {
      const a = new Date(String(scheduledCheckOut ?? '')).getTime();
      const b = new Date(String(confirmedAt ?? '')).getTime();
      if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
      const diff = b - a;
      if (diff <= 0) return 0;
      // Count partial hours as an hour overdue.
      return Math.ceil(diff / 3600000);
    };

    const calcOverdueDays = (scheduledCheckOut: any, confirmedAt: any) => {
      const a = new Date(String(scheduledCheckOut ?? '')).getTime();
      const b = new Date(String(confirmedAt ?? '')).getTime();
      if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
      const diff = b - a;
      if (diff <= 0) return 0;
      // Count partial days as a day overdue.
      return Math.ceil(diff / 86400000);
    };

    const left = await checkoutRecords(bookings.map((b) => b.id));
    const moves = await agreedStays(bookings.map((b) => b.id));
    const mapped = bookings.map((b: any) => {
      // Never the booking's last change: a later refund or edit is not a late guest.
      const confirmedAt = left.get(b.id)?.at ?? null;
      const overdueHours = confirmedAt ? calcOverdueHours(b.checkOut, confirmedAt) : null;
      const overdueDays = confirmedAt ? calcOverdueDays(b.checkOut, confirmedAt) : null;
      const timing = confirmedAt ? ((overdueHours ?? 0) > 0 ? 'OVERDUE' : 'NORMAL') : 'UNKNOWN';

      return {
      id: b.id,
      bookingReference: customerBookingReference(b.id),
      property: b.property,
      code: b.code,
      codeVisible: b.code?.codeVisible ?? null,
      validatedAt: b.code?.usedAt ?? null,
      guestName: b.guestName ?? b.user?.name ?? null,
      customerName: b.guestName ?? b.user?.name ?? null,
      guestPhone: b.guestPhone ?? b.user?.phone ?? null,
      phone: b.guestPhone ?? b.user?.phone ?? null,
      roomType: b.roomType ?? b.roomCode ?? null,
      roomCode: b.roomCode,
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      status: b.status,
      totalAmount: moves.get(b.id)?.worth ?? b.totalAmount,
      transportFare: (b as any).transportFare ?? null,
      ownerBaseAmount: (() => { const g = Math.max(0, Number(b.totalAmount || 0) - Number((b as any).transportFare || 0)); const cp = (() => { const v = Number((b as any).property?.services?.commissionPercent); return Number.isFinite(v) && v >= 0 ? Math.min(100, v) : defaultCommissionPercent; })(); return moves.get(b.id)?.ownerNet ?? extractOwnerPayoutFromAccommodationGross(g, cp).ownerPayout; })(),
      createdAt: b.createdAt,
      user: b.user,
      checkoutConfirmedAt: confirmedAt,
      overdueHours,
      overdueDays,
      checkoutTiming: timing,
      };
    });
    return (res as Response).json(mapped);
  } catch (err: any) {
    console.error("GET /owner/bookings/checked-out error:", err);
    return res.status(500).json({ error: "Failed to load checked-out bookings" });
  }
};
router.get("/checked-out", getCheckedOutBookings);

// GET /owner/bookings/:id — checked-in booking details (with code + property)
const getBooking: RequestHandler = async (req, res) => {
  const r = req as AuthedRequest;
  const identifier = String(req.params.id || "").trim();
  let id = Number(identifier);
  if (!Number.isFinite(id) && isCustomerBookingReference(identifier)) {
    const candidates = await prisma.booking.findMany({
      where: { property: { ownerId: r.user!.id } },
      select: { id: true },
    });
    id = candidates.find((candidate) => matchesCustomerBookingReference(identifier, candidate.id))?.id ?? NaN;
  }
  if (!Number.isFinite(id)) return (res as Response).status(400).json({ error: "booking reference required" });
  const b = await prisma.booking.findFirst({
    where: { id, property: { ownerId: r.user!.id } },
    include: {
      property: { select: { id: true, title: true, type: true, basePrice: true, currency: true, services: true } },
      code: true,
    },
  });
  if (!b) return (res as Response).status(404).json({ error: "Not found" });

  const moved = await agreedStay(b.id);
  const totalAmount = moved?.worth ?? Number((b as any).totalAmount ?? 0);
  const transportFare = Number((b as any).transportFare ?? 0);
  const accommodationGross = Math.max(0, totalAmount - transportFare);
  const commissionPercent = await getEffectiveCommissionPercent((b as any).property?.services);
  const ownerBaseAmount = moved?.ownerNet ?? extractOwnerPayoutFromAccommodationGross(accommodationGross, commissionPercent).ownerPayout;

  (res as Response).json({
    ...(b as any),
    totalAmount,
    bookingReference: customerBookingReference(b.id),
    transportFare: (b as any).transportFare ?? null,
    ownerBaseAmount,
    // Booked for a sponsored event: the price, what the owner gives, and what they receive.
    event: moved?.worth == null ? await eventShareOf(b.id) : null,
  });
};

/** GET /owner/bookings/recent - Get recent bookings for the owner */
const getRecentBookings: RequestHandler = async (req, res) => {
  const r = req as AuthedRequest;
  const ownerId = r.user!.id;

  // Get recent bookings (last 50, ordered by creation date descending)
  // Filter for bookings that belong to owner's properties
  const bookings = await prisma.booking.findMany({
    where: {
      property: { ownerId },
      status: { in: ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"] },
      code: { isNot: null },
    },
    include: {
      property: {
        select: {
          id: true,
          title: true,
        },
      },
      code: {
        select: {
          id: true,
          codeVisible: true,
          status: true,
        },
      },
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
        },
      },
    },
    orderBy: {
      createdAt: 'desc',
    },
    take: 50,
  });

  // Map to include relevant fields for the UI
  const mapped = bookings.map((b: any) => ({
    id: b.id,
    bookingReference: customerBookingReference(b.id),
    property: b.property,
    code: b.code,
    codeVisible: b.code?.codeVisible ?? null,
    guestName: b.guestName ?? b.user?.name ?? null,
    customerName: b.guestName ?? b.user?.name ?? null,
    guestPhone: b.guestPhone ?? b.user?.phone ?? null,
    phone: b.guestPhone ?? b.user?.phone ?? null,
    roomType: b.roomType ?? b.roomCode ?? null,
    roomCode: b.roomCode,
    checkIn: b.checkIn,
    checkOut: b.checkOut,
    status: b.status,
    totalAmount: b.totalAmount,
    transportFare: (b as any).transportFare ?? null,
    ownerBaseAmount: Math.max(0, Number(b.totalAmount || 0) - Number((b as any).transportFare || 0)),
    createdAt: b.createdAt,
    user: b.user,
  }));

  res.setHeader('Content-Type', 'application/json');
  return (res as Response).json(mapped);
};
router.get("/recent", getRecentBookings);

router.get("/:id", getBooking);

/** OWNER: confirm check-out (owner completes the process) */
const confirmCheckout: RequestHandler = async (req, res) => {
  const r = req as AuthedRequest;
  const id = await resolveOwnerBookingId(r.user!.id, req.params.id);
  if (!id) return (res as Response).status(400).json({ error: "booking id required" });

  const body = (req as any).body ?? {};
  const ratingRaw = body?.rating;
  const feedbackRaw = body?.feedback;
  const rating = Number(ratingRaw);
  const feedback = typeof feedbackRaw === "string" ? feedbackRaw.trim().slice(0, 500) : null;

  const booking = await prisma.booking.findFirst({
    where: { id, property: { ownerId: r.user!.id } },
    include: { property: { select: { id: true, title: true, type: true, basePrice: true, currency: true, nrmsActivatedAt: true } } },
  });
  if (!booking) return (res as Response).status(404).json({ error: "Booking not found" });

  // Once NRMS is active, it is the sole checkout writer for this property.
  // The legacy queue remains readable because both surfaces share the same
  // calendar, but it must not independently advance the booking lifecycle.
  if (booking.property.nrmsActivatedAt) {
    return (res as Response).status(409).json({
      error: "This property is managed in NRMS. Complete check-out from the NRMS front desk.",
      code: "NRMS_CHECKOUT_MANAGED",
      redirectTo: "/owner/nrms",
    });
  }

  if (booking.status === "CHECKED_OUT") {
    return (res as Response).json({ ok: true, bookingId: booking.id, status: booking.status, alreadyConfirmed: true });
  }
  if (booking.status !== "CHECKED_IN") return (res as Response).status(400).json({ error: "Booking must be CHECKED_IN to confirm check-out" });
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return (res as Response).status(400).json({ error: "Please rate the guest (1–5) before confirming check-out" });

  const ip = req.ip || req.headers["x-forwarded-for"] || null;
  const ua = req.get("user-agent") || null;
  // The rating lives only in this record, so the check-out and its record are
  // saved together or not at all. A second press, or a cancellation that got
  // there first, finds the stay no longer checked in and changes nothing.
  const updated = await prisma.$transaction(async (tx: any) => {
    const mine = await tx.booking.updateMany({ where: { id: booking.id, status: "CHECKED_IN" }, data: { status: "CHECKED_OUT" } });
    if (mine.count !== 1) return null;
    const done = await updateNoLsafBookingStatus(tx, booking.id, "CHECKED_OUT");
    await tx.auditLog.create({
      data: {
        actorId: r.user!.id,
        actorRole: "OWNER",
        action: "BOOKING_CHECKOUT_CONFIRMED",
        entity: "BOOKING",
        entityId: booking.id,
        beforeJson: { status: booking.status, checkOut: booking.checkOut },
        afterJson: { status: done.status, rating, feedback, ui: "owner-checkout", at: new Date().toISOString() },
        ip: ip ? String(ip).slice(0, 64) : null,
        ua: ua ? String(ua).slice(0, 255) : null,
      },
    });
    return done;
  });
  if (!updated) {
    const fresh = await prisma.booking.findUnique({ where: { id: booking.id }, select: { status: true } });
    if (fresh?.status === "CHECKED_OUT") return (res as Response).json({ ok: true, bookingId: booking.id, status: fresh.status, alreadyConfirmed: true });
    return (res as Response).status(409).json({ error: "This booking changed a moment ago. Refresh and look again.", code: "BOOKING_CHANGED" });
  }

  // notify admins in real-time
  try {
    req.app.get('io').emit('admin:owner:checkout', { bookingId: updated.id, ownerId: r.user!.id });
  } catch (err) {
    // ignore
  }

  await invalidateOwnerReports(r.user!.id);
  // Ask the guest to rate their stay (in-app, plus email when verified). Never blocks check-out.
  void askGuestToReview(updated.id).catch((err) => console.warn("[checkout] review request failed", err?.message || err));
  return (res as Response).json({ ok: true, bookingId: updated.id, status: updated.status });
};
router.post("/:id/confirm-checkout", (async (req, res, next) => {
  try {
    await confirmCheckout(req, res, next);
  } catch (err) {
    console.error("POST /owner/bookings/:id/confirm-checkout error:", err);
    if (!res.headersSent) res.status(500).json({ error: "The check-out was not saved. Please try again." });
  }
}) as RequestHandler);

/** OWNER: one-click create + send invoice for a booking (creates invoice and auto-submits) */
const sendInvoiceFromBooking: RequestHandler = async (req, res) => {
  const r = req as AuthedRequest;
  const id = Number(req.params.id);
  if (!id) return (res as Response).status(400).json({ error: "booking id required" });

  const booking = await prisma.booking.findFirst({
    where: { id, property: { ownerId: r.user!.id } },
    include: {
      property: { select: { id: true, title: true, type: true, basePrice: true, currency: true, services: true } },
      code: true,
    },
  });
  if (!booking) return (res as Response).status(404).json({ error: "Booking not found" });
  if (booking.status !== "CHECKED_IN") return (res as Response).status(400).json({ error: "Booking must be CHECKED_IN" });
  if (!booking.code || booking.code.status !== "USED") return (res as Response).status(400).json({ error: "Check-in code must be USED" });
  // Stays under the payout date lock are claimed only through the OTP withdrawal.
  if (await claimRequiresWithdrawal(booking.id)) return (res as Response).status(409).json(USE_WITHDRAW_RESPONSE);

  // owner details
  const owner = await prisma.user.findUnique({ where: { id: r.user!.id } });

  // compute amount
  const nights = Math.max(1, Math.ceil((+booking.checkOut - +booking.checkIn) / (1000*60*60*24)));
  const pricePerNight = (booking as any).pricePerNight ?? booking.property?.basePrice ?? null;
  const transportFare = (booking as any).includeTransport ? Number((booking as any).transportFare || 0) : 0;
  const accommodationGross = booking.totalAmount
    ? Math.max(0, Number(booking.totalAmount) - transportFare)
    : (pricePerNight ? (pricePerNight as any) * nights : 0);

  // One-time flow shortcut:
  // - Create DRAFT invoice if missing
  // - Submit once (DRAFT -> REQUESTED)
  const makeOwnerInvoiceNumber = (bookingId: number, codeId: number) => {
    const now = new Date();
    const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
    return `OINV-${ym}-${String(bookingId).padStart(6, "0")}-${String(codeId).padStart(4, "0")}`;
  };

  const invoiceNumber = makeOwnerInvoiceNumber(booking.id, booking.code!.id);
  const commissionPercent = await getEffectiveCommissionPercent((booking.property as any)?.services);
  const ownerPayout = resolveOwnerPayoutAmount({
    // A moved guest: the payout agreed at the move.
    netPayable: (await agreedStay(booking.id))?.ownerNet,
    invoiceNumber,
    invoiceTotal: accommodationGross,
    bookingTotalAmount: booking.totalAmount,
    transportFare,
    commissionPercent,
  });

  const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    // By booking, never by the month-stamped number: a claim made last month
    // must be found again, or the same stay gets a second claim that would
    // pass the solvency gate on its own and could be paid twice.
    const existing = await tx.invoice.findFirst({
      where: { ownerId: r.user!.id, bookingId: booking.id, invoiceNumber: { startsWith: "OINV-" } },
      orderBy: { id: "asc" },
    });
    let invoice = existing;
    let created = false;
    if (!invoice) {
      invoice = await tx.invoice.create({
        data: {
          invoiceNumber,
          ownerId: r.user!.id,
          bookingId: booking.id,
          status: "DRAFT",
          total: ownerPayout as any,
          taxPercent: 0 as any,
          commissionPercent: null,
          commissionAmount: null,
          netPayable: ownerPayout as any,
        } as any,
      });
      created = true;
    }

    // Submit once: only transition when DRAFT.
    let submitted = false;
    if (invoice.status === "DRAFT") {
      invoice = await tx.invoice.update({ where: { id: invoice.id }, data: { status: "REQUESTED" } });
      await recordOwnerClaimSent(tx, r.user!.id, invoice.id);
      submitted = true;
    }

    return { invoiceId: invoice.id, status: invoice.status, created, submitted };
  });

  await invalidateOwnerReports(r.user!.id);
  if (result.submitted) {
    try {
      await notifyAdmins("owner_payout_claim_submitted", {
        ownerId: r.user!.id,
        ownerName: owner?.name || (owner as any)?.fullName || owner?.email || null,
        invoiceId: result.invoiceId,
        invoiceNumber,
        bookingId: booking.id,
        propertyId: booking.property?.id ?? null,
        propertyTitle: booking.property?.title ?? null,
        amount: ownerPayout,
      });
    } catch {
      // Notification delivery must not fail an otherwise successful payout claim.
    }
    try {
      req.app.get('io')?.to?.('admin')?.emit?.('admin:invoice:submitted', {
        invoiceId: result.invoiceId,
        bookingId: booking.id,
      });
    } catch {}
  }

  return (res as Response).status(result.created ? 201 : 200).json({ ok: true, invoiceId: result.invoiceId, status: result.status, created: result.created, submitted: result.submitted });
};
router.post("/:id/send-invoice", sendInvoiceFromBooking);
