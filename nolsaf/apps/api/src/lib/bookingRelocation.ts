import type { Request, Router, RequestHandler } from "express";
import { adminBookingReference } from "./adminBookingReference.js";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { auditOrThrow } from "./audit.js";
import { invalidateOwnerReports } from "./cache.js";
import { generateReadableCode, hashCode } from "./codes.js";
import { sendBookingCodeNotification } from "./bookingCodeService.js";
import { maskPhone } from "./guestCodeRequests.js";
import { getRoomTypeAvailability, lockPropertyInventory } from "./nrmsAvailability.js";
import { resolveMarketplaceRoomType, syncNoLsafBookingToNrms } from "./nolsafMarketplaceNrms.js";
import { computeDraftBookingAvailability } from "./draftBookingAvailability.js";
import { effectiveRoomSelectionCode, roomsSpecEntries } from "./roomSelectionCode.js";
import { accommodationTotals, nightlyNetFor } from "./stayPrice.js";
import { extractOwnerPayoutFromAccommodationGross, normalizeCommissionPercent, roundMoney } from "./accommodationPayout.js";
import { alike, kmBetween, moveMoney, MOST_PLACES, stepsFrom, type MoveMoney } from "./movePolicy.js";
import { recognizeInvoiceRevenue } from "./revenueRecognition.js";
import { endContribution, entryMoney } from "./eventEntries.js";
import { restateRevenue } from "./revenueLedger.js";
import { monthlyPriorityRefusal } from "./longStay/leaseBlock.js";
import { addedRideRef } from "./rideAddon.js";
import { askFirstOwner, publishTold, sendMoveCode, sendToOwners, tellAsked, tellCheck, tellGuest, tellMoved, tellNotNeeded, type Told } from "./bookingRelocationNotices.js";
import { answerBy, destinationOf, MOST_SKIPS, MOVE_FAILED, MoveConflict as Conflict, ownerHolds, ownerWords, raisedLately, referenceUsed, refundMark, refundTo, secondPerson, startedBy, USED_REFERENCE, VOUCHED, watchMoves } from "./moveGuards.js";
import { checkVisitCode, newVisitCode, VisitCodeUnavailable } from "./visitPhoneCode.js";
import { registerOtpAttempt } from "./otpAttempts.js";
import { notifyAdmins } from "./notifications.js";

type Db = Prisma.TransactionClient;
/** This property has no pin, so nothing can be looked for near it. */
export class NoPin extends Conflict {}

const search = z.object({
  guests: z.coerce.number().int().min(1).max(500),
  children: z.coerce.number().int().min(0).max(499).default(0),
  radius: z.coerce.number().min(1).max(25),
});
const id = z.number().int().positive();
export const moveRequest = search
  .extend({
    fromId: id,
    propertyId: id,
    ownerId: id,
    invoiceId: id,
    version: z.string().datetime(),
    roomCode: z.string().max(60).nullable(),
    paid: z.number().positive(),
    ownerNet: z.number().positive(),
    listTotal: z.number().nonnegative(),
    reason: z.string().trim().min(5).max(500),
    guestAccepted: z.literal(true),
    ownerAccepted: z.literal(true),
  })
  .strict();
type Move = z.infer<typeof moveRequest>;

const location = {
  district: true,
  regionName: true,
  city: true,
  latitude: true,
  longitude: true,
  country: true,
} as const;
const destination = {
  ...location,
  id: true,
  title: true,
  ownerId: true,
  ward: true,
  type: true,
  hotelStar: true,
  basePrice: true,
  roomsSpec: true,
  services: true,
  status: true,
  maxGuests: true,
  totalBedrooms: true,
  nrmsActivatedAt: true,
  owner: { select: { name: true, phone: true, email: true } },
  longStayListing: {
    select: { kind: true, addonStatus: true, monthlyPriority: true, roomCode: true, maxLeases: true, addonRooms: true },
  },
} as const;
type Place = Prisma.PropertyGetPayload<{ select: typeof destination }>;
export type Offer = MoveMoney & {
  propertyId: number;
  title: string;
  ownerId: number;
  km: number;
  roomCode: string | null;
  listTotal: number;
  commissionPercent: number;
};
type Point = { latitude: unknown; longitude: unknown };

function pin(p: Point) {
  if (p.latitude == null || p.longitude == null) return null;
  const lat = Number(p.latitude),
    lon = Number(p.longitude);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat || lon) ? { lat, lon } : null;
}
export function distanceKm(a: Point, b: Point) {
  const x = pin(a),
    y = pin(b);
  return x && y ? kmBetween(x, y) : null;
}

const stayInclude = {
  property: { select: { ...location, title: true, ownerId: true, currency: true, type: true, hotelStar: true, basePrice: true, roomsSpec: true, maxGuests: true } },
  // An earlier move may have made the stay cheaper. What is left is what it is worth now.
  relocations: { where: { status: "RELOCATED" }, orderBy: { id: "desc" }, take: 1, select: { settlement: { select: { agreedTotal: true } } } },
  invoices: {
    select: {
      id: true,
      ownerId: true,
      invoiceNumber: true,
      status: true,
      total: true,
      paymentEvents: { select: { amount: true, currency: true, status: true } },
    },
  },
  code: true,
  payoutReleases: { select: { id: true } },
  paymentReconciliationCase: { select: { status: true } },
  cancellationRequests: { where: { NOT: { status: "REJECTED" }, status: { not: "WITHDRAWN" } }, select: { id: true } },
  nrmsReservation: {
    select: {
      id: true,
      status: true,
      source: true,
      groupId: true,
      checkedInAt: true,
      adults: true,
      children: true,
      _count: { select: { charges: true, payments: true, masterFolioItems: true } },
    },
  },
} as const;
type Stay = Prisma.BookingGetPayload<{ include: typeof stayInclude }>;

export async function loadStay(db: Db, bookingId: number) {
  const b = await db.booking.findUnique({ where: { id: bookingId }, include: stayInclude });
  if (!b) throw new Conflict("Booking not found.");
  const invoice = verifiedInvoice(b, await entryMoney(bookingId, db));
  return { b, invoice, paid: new Prisma.Decimal(b.relocations?.[0]?.settlement?.agreedTotal ?? b.totalAmount) };
}
/** `entries`: event entries paid with the stay. They came in the same payment, and are not part of what is moved. */
export function verifiedInvoice(b: Stay, entries = 0) {
  const r = b.nrmsReservation;
  if (
    !["CONFIRMED", "PENDING_CHECKIN", "NEW"].includes(b.status) ||
    b.checkOut <= new Date() ||
    b.code?.usedAt ||
    (b.code && b.code.status !== "ACTIVE") ||
    (r &&
      (r.source !== "NOLSAF" ||
        r.checkedInAt ||
        r.groupId ||
        r.status !== "CONFIRMED" ||
        Object.values(r._count).some(Boolean)))
  )
    throw new Conflict("Only open stays before check-in can be relocated.");
  if (b.includeTransport || b.driverId || Number(b.transportFare))
    throw new Conflict("Resolve the linked transport before changing the stay.");
  if (
    b.cancellationRequests.length ||
    b.payoutReleases.length ||
    (b.paymentReconciliationCase && b.paymentReconciliationCase.status !== "RESOLVED") ||
    b.invoices.some((i) => !i.invoiceNumber?.startsWith("INV-") || /REFUND|DISPUT|REVERSED/.test(i.status))
  )
    throw new Conflict("Resolve any claims, payouts, cancellations or payment issues before relocation.");
  const paid = b.invoices.filter(
    (i) => ["PAID", "CUSTOMER_PAID"].includes(i.status) || i.paymentEvents.some((e) => e.status === "SUCCESS"),
  );
  const inv = paid[0];
  const events = inv?.paymentEvents.filter((e) => e.status === "SUCCESS") ?? [];
  if (
    paid.length !== 1 ||
    !["PAID", "CUSTOMER_PAID"].includes(inv.status) ||
    inv.ownerId !== b.property.ownerId ||
    b.property.currency !== "TZS" ||
    !b.totalAmount.gt(0) ||
    !inv.total.eq(b.totalAmount) ||
    events.some((e) => e.currency !== "TZS" || !e.amount.gt(0)) ||
    !events.reduce((sum, e) => sum.plus(e.amount), new Prisma.Decimal(0)).eq(b.totalAmount.plus(entries))
  )
    throw new Conflict("A matching, provider-confirmed payment in TZS is required. Check payment reconciliation.");
  return inv;
}

function targetFilter(b: Stay): Prisma.PropertyWhereInput {
  return {
    status: "APPROVED",
    rentalMode: "NIGHTLY",
    currency: "TZS",
    country: b.property.country,
    id: { not: b.propertyId },
    ownerId: { notIn: [b.property.ownerId, ...(b.userId ? [b.userId] : [])] },
    owner: { role: "OWNER", deletedAt: null, suspendedAt: null, OR: [{ isDisabled: false }, { isDisabled: null }] },
  };
}
export type Party = { guests: number; children: number };
type Priced = Offer & { place: Place };
/** Rooms at one place that the rules allow, with their money. Says nothing about who is staying there. */
function allowed(b: Stay, paid: number, p: Place, query: z.infer<typeof search>, systemPercent: unknown): Priced[] {
  const from = pin(b.property),
    to = pin(p);
  if (!from || !to || !alike(b.property, from, p, to) || (p.maxGuests && query.guests > p.maxGuests)) return [];
  const km = kmBetween(from, to);
  if (km > query.radius) return [];
  const own = (p.services as { commissionPercent?: number } | null)?.commissionPercent;
  const commissionPercent = normalizeCommissionPercent(own ?? systemPercent);
  const entries = roomsSpecEntries(p.roomsSpec);
  return (entries.length ? entries : [null]).flatMap((entry) => {
    const roomCode = entry ? effectiveRoomSelectionCode(entry) : null;
    if (roomCode && roomCode.length > 60) return [];
    if (monthlyPriorityRefusal(p.longStayListing, { checkOut: b.checkOut, roomCode }, p.roomsSpec)) return [];
    const totals = accommodationTotals({
      ...nightlyNetFor({ ...p, roomCode }),
      roomsQty: b.roomsQty,
      guestCount: query.guests,
      commissionPercent,
      nights: Math.max(1, Math.ceil((+b.checkOut - +b.checkIn) / 86400000)),
    });
    const listTotal = Math.round(totals.accommodationGross),
      money = totals.overCapacity ? null : moveMoney(paid, listTotal, commissionPercent);
    return money ? [{ ...money, place: p, propertyId: p.id, title: p.title, ownerId: p.ownerId, km, roomCode, listTotal, commissionPercent }] : [];
  });
}

/** Whether that room is really free for the same dates, in the marketplace and at the desk. */
async function isFree(db: Db, b: Stay, { place: p, roomCode }: Priced) {
  const availability = await computeDraftBookingAvailability({ ...b, property: p, propertyId: p.id, roomCode }, { db });
  if (!availability.available) return false;
  if (!p.nrmsActivatedAt) return true;
  const typeId = await resolveMarketplaceRoomType(db, p.id, p.roomsSpec, roomCode);
  if (!typeId || !(await db.roomType.findFirst({ where: { id: typeId, propertyId: p.id, status: "ACTIVE" }, select: { id: true } }))) return false;
  return (await getRoomTypeAvailability(db, p.id, typeId, b.checkIn, b.checkOut)).available >= b.roomsQty;
}
const systemPercentOf = async (db: Db) =>
  (await db.systemSetting.findUnique({ where: { id: 1 }, select: { commissionPercent: true } }))?.commissionPercent;

/** The one room asked for, if the rules still allow it and it is still free. */
async function offerFor(db: Db, b: Stay, paid: number, p: Place, query: z.infer<typeof search>, roomCode: string | null) {
  const found = allowed(b, paid, p, query, await systemPercentOf(db)).find((one) => one.roomCode === roomCode);
  return found && (await isFree(db, b, found)) ? found : null;
}

/** Never ask about more rooms than this in one search. */
const MOST_CHECKS = 60;
/**
 * The system's own choice: nearest step first, and in it a place that costs no more than the
 * guest paid before a dearer one, then the closest. One room for each place, at most `most` of them.
 * Empty when nothing within reach is allowed and free.
 */
export async function pickPlaces(db: Db, bookingId: number, party: Party, seen: number[] = [], most: number = MOST_PLACES): Promise<Array<Offer & { radius: number }>> {
  const { b, paid } = await loadStay(db, bookingId);
  const origin = pin(b.property);
  if (!origin) throw new NoPin("This property has no place on the map, so the system cannot look near it. Offer the guest a refund.");
  const steps = stepsFrom(origin),
    reach = steps[steps.length - 1],
    query = { ...party, radius: reach };
  checkGuests(b, query);
  const high = reach / 110,
    wide = high / Math.max(0.001, Math.cos(((Math.abs(origin.lat) + high) * Math.PI) / 180));
  const places = await db.property.findMany({
    where: {
      AND: [
        targetFilter(b),
        {
          id: { notIn: seen },
          type: b.property.type,
          latitude: { gte: origin.lat - high, lte: origin.lat + high },
          longitude: { gte: origin.lon - wide, lte: origin.lon + wide },
        },
      ],
    },
    select: destination,
  });
  const percent = await systemPercentOf(db),
    amount = Number(paid);
  // Nobody earns NoLSAF's half by putting a price up just before a move.
  const raised = await raisedLately(db, places.map((p) => p.id));
  const rooms = places.filter((p) => !raised.has(p.id)).flatMap((p) => allowed(b, amount, p, query, percent));
  const dearer = (one: Priced) => Number(one.listTotal > amount);
  let checks = 0;
  const found: Array<Offer & { radius: number }> = [];
  for (const [n, radius] of steps.entries()) {
    const ring = rooms
      .filter((one) => one.km <= radius && (n === 0 || one.km > steps[n - 1]))
      .sort((x, y) => dearer(x) - dearer(y) || x.km - y.km || Math.abs(x.listTotal - amount) - Math.abs(y.listTotal - amount) || x.propertyId - y.propertyId);
    for (const room of ring) {
      if (found.length >= most) return found;
      if (found.some((one) => one.propertyId === room.propertyId)) continue;
      if (++checks > MOST_CHECKS) return found;
      if (await isFree(db, b, room)) {
        const { place: _place, ...offer } = room;
        found.push({ ...offer, radius });
      }
    }
  }
  return found;
}
/** The first of them, for an admin who offers one place at a time. */
export const pickPlace = async (db: Db, bookingId: number, party: Party, seen: number[] = []) => (await pickPlaces(db, bookingId, party, seen, 1))[0] ?? null;

function checkGuests(b: Stay, input: Party) {
  const r = b.nrmsReservation;
  if (
    input.children >= input.guests ||
    (r && (input.children < r.children || input.guests - input.children < r.adults))
  )
    throw new Conflict("Include every adult and child on the original reservation.");
  // Too many guests would make every place look too small and open the way to a full refund.
  const booked = accommodationTotals({ ...nightlyNetFor({ ...b.property, roomCode: b.roomCode }), roomsQty: b.roomsQty, guestCount: input.guests, commissionPercent: 0, nights: 1 });
  if (booked.overCapacity || (b.property.maxGuests && input.guests > b.property.maxGuests))
    throw new Conflict("That is more guests than the booked room can take.");
}

/**
 * Rides the guest paid for on their own, still going to a property. The ride is a separate order,
 * so moving the stay does not move it: a person has to tell the driver.
 */
export async function ridesTo(db: Pick<Db, "transportBooking">, stay: { userId: number | null; checkIn: Date; checkOut: Date }, propertyId: number) {
  if (!stay.userId) return [];
  const rides = await db.transportBooking.findMany({
    where: {
      userId: stay.userId,
      propertyId,
      paymentStatus: "PAID",
      paymentRef: { startsWith: "RDE-" },
      status: { notIn: ["COMPLETED", "CANCELED", "CANCELLED"] },
      scheduledDate: { gte: new Date(+stay.checkIn - 86400000), lt: new Date(+stay.checkOut + 86400000) },
    },
    select: { scheduledDate: true, vehicleType: true, fromAddress: true, driver: { select: { name: true, phone: true } } },
    orderBy: { scheduledDate: "asc" },
    take: 10,
  });
  return rides.map((ride) => ({ at: ride.scheduledDate, vehicle: ride.vehicleType, from: ride.fromAddress, driver: ride.driver }));
}

export async function relocate(db: Db, req: Request, bookingId: number, input: Move, told: Told = []) {
  if (input.propertyId === input.fromId) throw new Conflict("Select a different property.");
  for (const key of [input.fromId, input.propertyId].sort((a, b) => a - b)) await lockPropertyInventory(db, key);
  await db.$queryRaw`SELECT id FROM booking WHERE id = ${bookingId} FOR UPDATE`;
  const { b, invoice, paid } = await loadStay(db, bookingId);
  checkGuests(b, input);
  if (
    input.fromId !== b.propertyId ||
    input.version !== b.updatedAt.toISOString() ||
    invoice.id !== input.invoiceId ||
    !paid.eq(input.paid)
  )
    throw new Conflict("Booking changed. Refresh the booking and search again.");
  const p = await db.property.findFirst({
    where: { AND: [targetFilter(b), { id: input.propertyId, ownerId: input.ownerId }] },
    select: destination,
  });
  const offer = p && (await offerFor(db, b, input.paid, p, input, input.roomCode));
  if (!p || !offer || offer.ownerNet !== input.ownerNet || offer.listTotal !== input.listTotal)
    throw new Conflict("Availability, ownership or price changed. Search again.");

  // Retire the code row itself so a pending validation using its old ID cannot consume the replacement.
  if (b.code) {
    const old = await db.checkinCode.deleteMany({ where: { id: b.code.id, status: "ACTIVE", usedAt: null } });
    if (old.count !== 1) throw new Conflict("The original code has changed.");
  }
  const old = b.nrmsReservation;
  if (old) {
    await db.reservationRoomAllocation.updateMany({
      where: { reservationId: old.id, status: "ACTIVE" },
      data: { status: "RELEASED" },
    });
    await db.reservation.update({
      where: { id: old.id },
      data: {
        bookingId: null,
        externalRef: "RELOCATED-" + b.id + "-" + old.id,
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelReason: "Guest relocated by NoLSAF",
      },
    });
  }
  await db.booking.update({
    where: { id: b.id },
    data: { propertyId: p.id, roomCode: offer.roomCode, status: "CONFIRMED" },
  });
  // The payment must be in the revenue book as it came in, before its split changes.
  await recognizeInvoiceRevenue(db, invoice.id);
  // Retain the original receipt, provider events, payment reference and amount. Only who earns what changes.
  await db.invoice.updateMany({
    where: { bookingId: b.id, ownerId: b.property.ownerId, invoiceNumber: { startsWith: "INV-" } },
    data: { ownerId: p.ownerId, netPayable: offer.ownerNet, commissionAmount: offer.commission, commissionPercent: offer.commissionPercent },
  });
  const reservation = await syncNoLsafBookingToNrms(db, b.id);
  if (
    p.nrmsActivatedAt &&
    (!reservation ||
      (await db.reservationRoomAllocation.count({
        where: { reservationId: reservation.id, status: "ACTIVE" },
      })) !== b.roomsQty)
  )
    throw new Conflict("The replacement room could not be allocated. Choose another option.");
  if (reservation)
    await db.reservation.update({
      where: { id: reservation.id },
      data: { adults: input.guests - input.children, children: input.children },
    });
  let code = generateReadableCode(6);
  while (code === b.code?.code || code === b.code?.codeVisible) code = generateReadableCode(6);
  await db.checkinCode.create({
    data: { bookingId: b.id, code, codeVisible: code, codeHash: hashCode(code), status: "ACTIVE" },
  });
  await db.guestCodeRequest.updateMany({
    where: { bookingId: b.id, status: { in: ["NEEDS_REVIEW", "UNREACHABLE"] } },
    data: {
      status: "REJECTED",
      adminNote: "Original code retired after relocation",
      resolvedAt: new Date(),
      resolvedById: (req as any).user.id,
    },
  });
  // An unpaid ride was priced to the old address. The guest can ask again from the new one.
  if (b.userId)
    await db.transportBooking.updateMany({
      where: { userId: b.userId, paymentRef: addedRideRef(b.id), status: "PAYMENT_PENDING" },
      data: { status: "CANCELED" },
    });
  await auditOrThrow(
    db,
    req,
    "BOOKING_RELOCATED",
    "BOOKING",
    {
      propertyId: b.propertyId,
      ownerId: b.property.ownerId,
      title: b.property.title,
      roomCode: b.roomCode,
      // The code itself is gone. Its fingerprint lets a desk say why it stopped working.
      oldCodeHash: b.code?.codeHash ?? null,
    },
    { ...input, title: p.title, km: offer.km },
    b.id,
  );
  await tellMoved(db, told, b, b.property, p, offer.refund);
  return { owners: [b.property.ownerId, p.ownerId], money: offer };
}

const note = z.string().trim().min(5).max(500);
const stamp = { caseId: id, revision: z.number().int().nonnegative() };
export const caseAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("OPEN"), reason: note, refusal: z.boolean(), version: z.string().datetime() }).strict(),
  z.object({ action: z.literal("SEARCH"), ...stamp }).strict(),
  z
    .object({
      action: z.literal("OFFER"),
      ...stamp,
      propertyId: id,
      ownerId: id,
      roomCode: z.string().max(60).nullable(),
      guests: z.number().int().min(1).max(500),
      children: z.number().int().min(0).max(499),
      radius: z.number().int().min(1).max(25),
      listTotal: z.number().nonnegative(),
      ownerNet: z.number().positive(),
    })
    .strict(),
  z
    .object({
      action: z.literal("RESPOND"),
      ...stamp,
      offerId: id,
      party: z.enum(["OWNER", "GUEST"]),
      accepted: z.boolean(),
      /** Read to us by the person who says yes, from their own phone. */
      code: z.string().regex(/^\d{6}$/).optional(),
      note,
    })
    .strict(),
  z.object({ action: z.literal("VOUCH"), ...stamp, note }).strict(),
  z.object({ action: z.literal("WITHDRAW"), ...stamp, offerId: id, note }).strict(),
  z.object({ action: z.literal("CONFIRM"), ...stamp, offerId: id }).strict(),
  z
    .object({ action: z.literal("REVIEW"), ...stamp, finding: z.enum(["JUSTIFIED", "UNJUSTIFIED", "DISMISSED"]), note })
    .strict(),
  z.object({ action: z.literal("RECONCILE"), ...stamp, reference: z.string().trim().regex(/^$|^[A-Za-z0-9][A-Za-z0-9._\/-]{3,79}$/).default(""), note }).strict(),
  z.object({ action: z.literal("REFUND"), ...stamp, note, guests: z.number().int().min(1).max(500), children: z.number().int().min(0).max(499) }).strict(),
  z.object({ action: z.literal("CLOSE"), ...stamp, note }).strict(),
]);
export type Action = z.infer<typeof caseAction>;
/** An admin asks the system for a place. The place itself is never theirs to send. */
const pickRequest = z
  .object({ action: z.literal("PICK"), ...stamp, guests: z.number().int().min(1).max(500), children: z.number().int().min(0).max(499) })
  .strict();
/** Sends the code that turns a yes into a proof. Nothing about the move changes. */
const codeRequest = z.object({ action: z.literal("SEND_CODE"), ...stamp, offerId: id }).strict();
/** What the route already made sure of, never taken from the request. */
export type Proof = {
  code?: boolean;
  nothingFits?: boolean;
  /** The guest or the owner does this signed in to their own account, so their word needs no code. */
  self?: boolean;
};
const codeKey = (caseId: number, offerId: number, party: string) => `move:${caseId}:${offerId}:${party}`;
const CODE_SENDS = 5;

/** What a booking has used up, over every move that was started for it. */
export async function spent(db: Db, bookingId: number) {
  const rows = await db.bookingRelocation.findMany({ where: { bookingId }, select: { status: true, offers: { select: { propertyId: true, status: true } } } });
  const offers = rows.flatMap((row) => row.offers), many = (status: string) => offers.filter((one) => one.status === status).length;
  return { moved: rows.some((row) => row.status === "RELOCATED"), refused: many("GUEST_DECLINED"), skipped: many("WITHDRAWN"), seen: offers.map((one) => one.propertyId) };
}
const onceOnly = "This guest was already moved once. Offer them a refund.";

/** The owner is asked only when they must give up part of their price. */
const wasAsked = (offer: { status: string; ownerRecordedBy?: number | null }) => offer.status === "PENDING" || offer.ownerRecordedBy != null;
const stale = "This case changed. Refresh the booking and review the latest decision.";

export async function caseHistory(db: Db, bookingId: number) {
  const cases = await db.bookingRelocation.findMany({
    where: { bookingId },
    orderBy: { id: "desc" },
    include: {
      offers: { orderBy: { id: "desc" }, include: { owner: { select: { name: true, phone: true, email: true } } } },
      refusal: true,
      settlement: true,
    },
  });
  const owners = [...new Set(cases.filter((c) => c.refusal).map((c) => c.fromOwnerId))];
  const counts = owners.length
    ? await db.ownerRefusal.groupBy({
        by: ["ownerId"],
        where: { ownerId: { in: owners }, finding: "UNJUSTIFIED" },
        _count: { _all: true },
      })
    : [];
  const words = cases.length ? await ownerWords(db, bookingId) : new Map();
  const stay = cases.length ? await db.booking.findUnique({ where: { id: bookingId }, select: { checkIn: true, userId: true } }) : null;
  const staff = [...new Set(cases.flatMap((c) => [c.openedBy, c.closedBy, words.get(c.id)?.checkedBy ?? null, ...c.offers.flatMap((o) => [o.ownerRecordedBy, o.guestRecordedBy])]))].filter(
    (key): key is number => key != null,
  );
  const names = staff.length ? await db.user.findMany({ where: { id: { in: staff } }, select: { id: true, name: true } }) : [];
  const nameOf = (key: number | null) => names.find((n) => n.id === key)?.name ?? null;
  return cases.map((c) => ({
    ...c,
    openedByName: nameOf(c.openedBy),
    startedBy: startedBy(c.openedBy, stay?.userId, c.fromOwnerId),
    closedByName: nameOf(c.closedBy),
    offers: c.offers.map((o) => ({ ...o, ownerRecordedByName: nameOf(o.ownerRecordedBy), guestRecordedByName: nameOf(o.guestRecordedBy) })),
    firstOwner: {
      said: words.get(c.id)?.said ?? null, at: words.get(c.id)?.at ?? null, checkedByName: nameOf(words.get(c.id)?.checkedBy ?? null),
      until: c.active && stay ? answerBy(c.createdAt, stay.checkIn) : null,
      holds: c.active && stay ? ownerHolds(words.get(c.id), c.createdAt, stay.checkIn, new Date(), c.openedBy === stay.userId) : null,
    },
    unjustifiedCount: counts.find((n) => n.ownerId === c.fromOwnerId)?._count._all ?? 0,
  }));
}

export type Dispatch = {
  owners: number[];
  requestId: number;
  codeId: number;
  inbox: boolean;
  phone: string | null;
  fromTitle: string;
  ownerNet: number;
};
/** Notes for the people involved are written here and put in `told`, to be sent live once this is saved. */
export async function changeCase(
  db: Db,
  req: Request,
  bookingId: number,
  input: Action,
  told: Told = [],
  proof: Proof = {},
): Promise<Dispatch | null> {
  const actor = Number(req.user?.id);
  if (!Number.isSafeInteger(actor) || actor < 1) throw new Conflict("Sign in again.");
  const now = new Date();
  if (input.action === "OPEN") {
    await db.$queryRaw`SELECT id FROM booking WHERE id = ${bookingId} FOR UPDATE`;
    const { b, invoice, paid } = await loadStay(db, bookingId);
    if (b.updatedAt.toISOString() !== input.version) throw new Conflict(stale);
    const row = await db.bookingRelocation.create({
      data: {
        bookingId,
        invoiceId: invoice.id,
        fromPropertyId: b.propertyId,
        fromOwnerId: b.property.ownerId,
        fromTitle: b.property.title,
        fromRoomCode: b.roomCode,
        bookingVersion: b.updatedAt,
        paid,
        openedBy: actor,
        reason: input.reason,
      },
    });
    if (input.refusal)
      await db.ownerRefusal.create({
        data: {
          relocationId: row.id,
          ownerId: b.property.ownerId,
          propertyId: b.propertyId,
          report: input.reason,
          reportedBy: actor,
        },
      });
    // The first owner hears of it at once, so nobody can say "they refused" behind their back.
    if (actor !== b.property.ownerId) await tellCheck(db, told, b, { ownerId: b.property.ownerId, title: b.property.title });
    await auditOrThrow(db, req, "RELOCATION_OPEN", "BOOKING", null, { ...input, caseId: row.id }, bookingId);
    return null;
  }
  // Compare-and-swap the case before touching any child rows. A failed transition rolls back the increment.
  const changed = await db.bookingRelocation.updateMany({
    where: { id: input.caseId, bookingId, revision: input.revision },
    data: { revision: { increment: 1 } },
  });
  if (changed.count !== 1) throw new Conflict(stale);
  const c = await db.bookingRelocation.findUniqueOrThrow({
    where: { id: input.caseId },
    include: {
      refusal: true,
      settlement: true,
      offers: { where: { status: { in: ["PENDING", "OWNER_ACCEPTED", "ACCEPTED"] } } },
    },
  });
  const current = c.offers[0];
  if (input.action !== "REVIEW" && input.action !== "RECONCILE" && !c.active) throw new Conflict(stale);
  if ("offerId" in input && (!current || current.id !== input.offerId)) throw new Conflict(stale);
  let dispatch: Dispatch | null = null;
  const data: Prisma.BookingRelocationUpdateInput = {};
  /** Kept with the decision: the one admin there was did a step that wants two people. */
  let alone = false;
  /** The guest leaves the first owner only once that owner agreed, was checked with, or let their time pass. */
  const firstOwnerClear = async (stay: { checkIn: Date; userId: number | null }) => {
    const holds = ownerHolds((await ownerWords(db, bookingId)).get(c.id), c.createdAt, stay.checkIn, now, c.openedBy === stay.userId);
    if (holds) throw new Conflict(holds);
  };
  const moving = () =>
    db.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: { id: true, userId: true, checkIn: true, checkOut: true, roomsQty: true },
    });
  switch (input.action) {
    case "REVIEW":
      if (!c.refusal || c.refusal.finding !== "REPORTED") throw new Conflict(stale);
      ({ alone } = await secondPerson(db, actor, [c.openedBy], "You started this move, so another admin has to judge the refusal."));
      await db.ownerRefusal.update({
        where: { relocationId: c.id },
        data: { finding: input.finding, reviewNote: input.note, reviewedBy: actor, reviewedAt: now },
      });
      break;
    case "RECONCILE":
      if (c.status !== "RELOCATED" || !c.settlement || c.settlement.reconciledAt) throw new Conflict(stale);
      if (c.refusal?.finding === "REPORTED") throw new Conflict("Judge the refusal first. It decides who carries the cost.");
      {
        const s = c.settlement,
          refund = roundMoney(Number(s.paid) - Number(s.agreedTotal));
        if (refund > 0 && input.reference.length < 4) throw new Conflict("Enter the payment reference of the refund you sent.");
        if (input.reference && (await referenceUsed(db, input.reference))) throw new Conflict(USED_REFERENCE);
        ({ alone } = await secondPerson(db, actor, [c.openedBy, c.closedBy, (await ownerWords(db, bookingId)).get(c.id)?.checkedBy], "You had a hand in this move, so another admin has to close its money."));
        const sentTo = refund > 0 ? destinationOf(await refundTo(db, bookingId)) : "";
        // What NoLSAF added, worked out from the agreed payout and never typed in.
        const bill = await db.invoice.findUnique({ where: { id: c.invoiceId }, select: { commissionPercent: true } });
        const usual = (gross: unknown) => extractOwnerPayoutFromAccommodationGross(Number(gross), Number(bill?.commissionPercent ?? 0)).ownerPayout;
        const dearer = Number(s.listTotal) > Number(s.paid);
        await db.relocationSettlement.update({
          where: { relocationId: c.id },
          data: {
            compensation: dearer ? roundMoney(Math.max(0, Number(s.estimatedOwnerNet) - usual(s.paid))) : 0,
            // An owner with no good reason owes the whole gap. Recorded here; nothing is taken by itself.
            recovery: dearer && c.refusal?.finding === "UNJUSTIFIED" ? roundMoney(usual(s.listTotal) - usual(s.paid)) : 0,
            reconciliationNote: [refund > 0 && `${refundMark(input.reference)}${sentTo}.`, input.note].filter(Boolean).join(" ").slice(0, 500),
            reconciledBy: actor,
            reconciledAt: now,
          },
        });
        if (refund > 0) await tellGuest(db, told, await moving(), c.fromTitle, null, "REFUNDED", refund);
      }
      break;
    case "VOUCH":
      ({ alone } = await secondPerson(db, actor, [c.openedBy], "You started this move, so another admin has to check with the first owner."));
      // From here the guest can choose, in their own account.
      if (!current && ["INVESTIGATING", "SEARCHING"].includes(c.status)) await tellGuest(db, told, await moving(), c.fromTitle, null, "CHOOSE");
      break;
    case "SEARCH":
      if (c.status !== "INVESTIGATING") throw new Conflict(stale);
      data.status = "SEARCHING";
      break;
    case "OFFER": {
      if (c.status !== "SEARCHING" || current) throw new Conflict(stale);
      const { b, invoice, paid } = await loadStay(db, bookingId);
      if (
        +b.updatedAt !== +c.bookingVersion ||
        invoice.id !== c.invoiceId ||
        b.propertyId !== c.fromPropertyId ||
        b.property.ownerId !== c.fromOwnerId ||
        !c.paid.eq(paid)
      )
        throw new Conflict("Original booking changed. Close this case and reopen with current details.");
      const query = search.parse(input);
      checkGuests(b, query);
      const p = await db.property.findFirst({
        where: { AND: [targetFilter(b), { id: input.propertyId, ownerId: input.ownerId }] },
        select: destination,
      });
      const o = p && (await offerFor(db, b, Number(paid), p, query, input.roomCode));
      if (!o || o.listTotal !== input.listTotal || o.ownerNet !== input.ownerNet)
        throw new Conflict("Room or price changed. Search again.");
      await db.bookingRelocationOffer.create({
        data: {
          relocationId: c.id,
          createdBy: actor,
          propertyId: o.propertyId,
          ownerId: o.ownerId,
          title: o.title,
          roomCode: o.roomCode,
          distanceKm: o.km,
          guests: input.guests,
          children: input.children,
          radius: input.radius,
          listTotal: o.listTotal,
          ownerNet: o.ownerNet,
          // A full price is like any other paid booking, so there is nothing to ask the owner.
          ...(o.gives > 0 ? {} : { status: "OWNER_ACCEPTED" as const, ownerRespondedAt: now }),
        },
      });
      if (o.gives > 0) await tellAsked(db, told, b, { ...o, guests: input.guests });
      // A guest who chose it on their own does not need to be told of it.
      else if (!proof.self) await tellGuest(db, told, b, c.fromTitle, o, "PROPOSED", o.refund);
      data.status = o.gives > 0 ? "AWAITING_OWNER" : "AWAITING_GUEST";
      break;
    }
    case "RESPOND": {
      const owner = input.party === "OWNER";
      if (
        owner
          ? c.status !== "AWAITING_OWNER" || current.status !== "PENDING"
          : c.status !== "AWAITING_GUEST" || current.status !== "OWNER_ACCEPTED"
      )
        throw new Conflict(stale);
      // An admin can write down a no. A yes needs the code from that person's own phone.
      if (input.accepted && !proof.code && !proof.self) throw new Conflict("A yes needs the code we sent to their phone.");
      const stay = await moving(), guestChose = owner && stay.userId != null && current.createdBy === stay.userId;
      await db.bookingRelocationOffer.update({
        where: { id: current.id },
        data: owner
          ? {
              status: input.accepted ? "OWNER_ACCEPTED" : "OWNER_DECLINED",
              ownerNote: input.note,
              ownerRecordedBy: actor,
              ownerRespondedAt: now,
              // The guest already said yes when they chose this place.
              ...(input.accepted && guestChose ? { status: "ACCEPTED" as const, guestRespondedAt: current.createdAt, guestRecordedBy: stay.userId, guestNote: "Chosen by the guest in their account" } : {}),
            }
          : {
              status: input.accepted ? "ACCEPTED" : "GUEST_DECLINED",
              guestNote: input.note,
              guestRecordedBy: actor,
              guestRespondedAt: now,
            },
      });
      data.status = !input.accepted ? "SEARCHING" : owner && !guestChose ? "AWAITING_GUEST" : "READY";
      if (guestChose && !input.accepted) await tellGuest(db, told, stay, c.fromTitle, current, "TAKEN");
      if (owner && input.accepted && !guestChose) await tellGuest(db, told, stay, c.fromTitle, current, "PROPOSED", Math.max(0, Number(c.paid) - Number(current.listTotal)));
      if (!owner && !input.accepted && wasAsked(current)) await tellNotNeeded(db, told, stay, current);
      break;
    }
    case "WITHDRAW":
    case "REFUND":
    case "CLOSE":
      if (input.action === "WITHDRAW" && (await spent(db, bookingId)).skipped >= MOST_SKIPS)
        throw new Conflict(`${MOST_SKIPS} places were already skipped. Write down their answer, or offer the guest a refund.`);
      if (input.action === "REFUND") {
        if (c.status === "REFUND_REQUIRED") throw new Conflict(stale);
        const used = await spent(db, bookingId), over = used.moved || used.refused >= MOST_PLACES || used.skipped >= MOST_SKIPS;
        if (!over && current) throw new Conflict("A place is on offer. Get the answer first.");
        if (!over && !proof.nothingFits) throw new Conflict("The system still has a place that fits. Offer it to the guest first.");
        const { b } = await loadStay(db, bookingId);
        await firstOwnerClear(b);
        if (!b.userId) throw new Conflict("This booking has no guest account, so a refund cannot be recorded. Link the guest's account first.");
        // An ordinary refund request from here on: another admin approves it, with a finance code.
        await db.cancellationRequest.create({
          data: {
            bookingId, userId: b.userId, bookingCode: b.code?.codeVisible ?? b.code?.code ?? "", status: "SUBMITTED",
            policyEligible: true, policyRefundPercent: 100, policyRule: MOVE_FAILED,
            reason: `NoLSAF could not move this stay (${input.guests} guests). ${input.note}`,
          },
        });
      }
      if (input.action === "CLOSE" && c.status === "REFUND_REQUIRED") {
        const asked = await db.cancellationRequest.findFirst({ where: { bookingId, policyRule: MOVE_FAILED, status: { notIn: ["REJECTED", "WITHDRAWN"] } }, orderBy: { id: "desc" }, select: { id: true, status: true } });
        if (asked && !["SUBMITTED", "REVIEWING", "NEED_INFO"].includes(asked.status)) throw new Conflict("The refund is already approved, so the stay cannot be kept.");
        if (asked) {
          const dropped = await db.cancellationRequest.updateMany({ where: { id: asked.id, status: asked.status }, data: { status: "REJECTED", decisionNote: input.note, reviewedBy: actor, reviewedAt: now } });
          if (dropped.count !== 1) throw new Conflict(stale);
        }
      }
      if (current)
        await db.bookingRelocationOffer.update({
          where: { id: current.id },
          data: { status: "WITHDRAWN", ...(input.action === "WITHDRAW" ? { [current.status === "PENDING" ? "ownerNote" : "guestNote"]: input.note } : {}) },
        });
      {
        const stay = await moving(),
          guestKnew = !proof.self && ((!!current && current.status !== "PENDING") || c.openedBy === stay.userId);
        if (current && wasAsked(current)) await tellNotNeeded(db, told, stay, current);
        if (input.action === "REFUND") await tellGuest(db, told, stay, c.fromTitle, null, "REFUND");
        else if (guestKnew)
          await tellGuest(db, told, stay, c.fromTitle, current, input.action === "WITHDRAW" ? "WITHDRAWN" : "CLOSED");
      }
      if (input.action === "WITHDRAW") data.status = "SEARCHING";
      else {
        data.resolution = input.note;
        if (input.action === "CLOSE")
          Object.assign(data, { active: null, status: "CLOSED", closedAt: now, closedBy: actor });
        else data.status = "REFUND_REQUIRED";
      }
      break;
    case "CONFIRM": {
      if (
        c.status !== "READY" ||
        current.status !== "ACCEPTED" ||
        !current.ownerRespondedAt ||
        !current.guestRespondedAt
      )
        throw new Conflict(stale);
      if ((await spent(db, bookingId)).moved) throw new Conflict(onceOnly);
      await firstOwnerClear(await moving());
      const move = moveRequest.parse({
        fromId: c.fromPropertyId,
        invoiceId: c.invoiceId,
        version: c.bookingVersion.toISOString(),
        paid: Number(c.paid),
        propertyId: current.propertyId,
        ownerId: current.ownerId,
        roomCode: current.roomCode,
        ownerNet: Number(current.ownerNet),
        listTotal: Number(current.listTotal),
        guests: current.guests,
        children: current.children,
        radius: current.radius,
        reason: c.reason,
        guestAccepted: true,
        ownerAccepted: true,
      });
      const { owners, money } = await relocate(db, req, bookingId, move, told);
      if (owners[0] !== c.fromOwnerId) throw new Conflict(stale);
      const recipient = await db.booking.findUniqueOrThrow({
        where: { id: bookingId },
        select: { guestPhone: true, userId: true, code: { select: { id: true } } },
      });
      if (!recipient.code || (!recipient.userId && !recipient.guestPhone?.trim())) {
        throw new Conflict("Confirm a traveller contact before relocating this stay.");
      }
      // Keep a durable follow-up if the app stops between commit and provider dispatch.
      const request = await db.guestCodeRequest.create({
        data: {
          bookingId,
          ownerId: current.ownerId,
          status: "NEEDS_REVIEW",
          reason: "New arrival code after relocation. Check delivery to the traveller.",
        },
        select: { id: true },
      });
      dispatch = {
        owners,
        requestId: request.id,
        codeId: recipient.code.id,
        inbox: !!recipient.userId,
        phone: recipient.guestPhone,
        fromTitle: c.fromTitle,
        ownerNet: Number(current.ownerNet),
      };
      await db.bookingRelocationOffer.update({ where: { id: current.id }, data: { status: "CONFIRMED" } });
      await db.relocationSettlement.create({
        data: {
          relocationId: c.id,
          offerId: current.id,
          paid: c.paid,
          listTotal: current.listTotal,
          difference: current.listTotal.minus(c.paid),
          agreedTotal: c.paid.minus(money.refund),
          estimatedOwnerNet: current.ownerNet,
          guestDue: 0,
          recordedBy: actor,
        },
      });
      // The new owner promised the event nothing. The runners' entries stay good.
      await endContribution(db, bookingId, `Guest moved to another place (case ${c.id})`);
      await restateRevenue(db, {
        original: { stream: "ACCOMMODATION", sourceType: "INVOICE", sourceId: c.invoiceId },
        sourceType: "STAY_MOVE",
        sourceId: c.id,
        now: { gross: Number(c.paid) - money.refund, commission: money.commission, partnerNet: money.ownerNet },
        reason: `Guest moved to another place (case ${c.id})`,
      });
      Object.assign(data, { status: "RELOCATED", closedAt: now, closedBy: actor, active: null });
      break;
    }
  }
  if (Object.keys(data).length) await db.bookingRelocation.update({ where: { id: c.id }, data });
  await auditOrThrow(
    db,
    req,
    "RELOCATION_" + input.action,
    "BOOKING",
    { status: c.status },
    // The code is spent and never kept. That it was right is.
    { ...input, ...("code" in input ? { code: undefined, provedByCode: Boolean(proof.code) } : {}), ...(alone ? { alone } : {}), ...(proof.self ? { inOwnAccount: true } : {}), status: data.status ?? c.status },
    bookingId,
  );
  return dispatch;
}

export async function deliverRelocation(bookingId: number, job: Dispatch) {
  const [result, owners] = await Promise.all([
    sendBookingCodeNotification(bookingId, { relocationCodeId: job.codeId }).catch(() => null),
    sendToOwners(bookingId, job),
  ]);
  const sent = !!result?.smsSent;
  if (sent || (job.inbox && !job.phone?.trim())) {
    try {
      await prisma.guestCodeRequest.updateMany({
        where: { id: job.requestId, bookingId, status: "NEEDS_REVIEW" },
        data: {
          status: "SENT",
          channel: sent ? "SMS" : "IN_APP",
          destinationMasked: sent ? maskPhone(job.phone) : "NoLSAF inbox",
          reason: sent
            ? "New arrival code sent after relocation."
            : "Relocation notice saved in the traveller inbox. New code available in My Bookings.",
        },
      });
    } catch {
      console.warn("[relocation] Check delivery record", job.requestId);
    }
  }
  return {
    ok: true,
    sent,
    inbox: job.inbox,
    emailSent: !!result?.emailSent,
    needsReview: !sent && (!job.inbox || !!job.phone?.trim()),
    owners,
  };
}

/** The code goes to the person's own contact. An admin can change the phone on a booking, so for a guest that one comes last. */
async function sendCode(req: Request, bookingId: number, { caseId, revision, offerId }: z.infer<typeof codeRequest>) {
  const row = await prisma.bookingRelocation.findFirst({
    where: { id: caseId, bookingId, revision, active: true, status: { in: ["AWAITING_OWNER", "AWAITING_GUEST"] } },
    select: {
      status: true, paid: true,
      booking: { select: { checkIn: true, checkOut: true, guestPhone: true, user: { select: { phone: true, email: true } } } },
      offers: { where: { id: offerId, status: { in: ["PENDING", "OWNER_ACCEPTED"] } }, select: { title: true, listTotal: true, ownerNet: true, guests: true, owner: { select: { phone: true, email: true } } } },
    },
  });
  const offer = row?.offers[0];
  if (!row || !offer) throw new Conflict(stale);
  const party = row.status === "AWAITING_OWNER" ? "OWNER" : "GUEST", key = codeKey(caseId, offerId, party);
  const to = party === "OWNER" ? offer.owner : { phone: row.booking.user?.phone || (await refundTo(prisma, bookingId))?.number || row.booking.guestPhone, email: row.booking.user?.email ?? null };
  if (!to.phone && !to.email) throw new Conflict("There is no phone or email to send a code to.");
  if ((await registerOtpAttempt(`${key}:sent`, 30 * 60)) > CODE_SENDS) throw new Conflict("Too many codes were sent. Wait half an hour.");
  const code = await newVisitCode(key);
  const sent = await sendMoveCode({ party, code, to, stay: row.booking, title: offer.title, ownerNet: Number(offer.ownerNet), refund: Math.max(0, Number(row.paid) - Number(offer.listTotal)), guests: offer.guests });
  await auditOrThrow(prisma, req, "RELOCATION_SEND_CODE", "BOOKING", null, { caseId, offerId, party, sentTo: sent }, bookingId);
  if (!sent) throw new Conflict("The code could not be sent. Check their phone number, or try again.");
  return { ok: true, sentTo: sent };
}

/** What a failed step means to whoever asked for it. Null when it is not a refusal. */
export function refusalOf(e: unknown): { status: number; error: string } | null {
  if (e instanceof Conflict) return { status: 409, error: e.message };
  if (e instanceof VisitCodeUnavailable) return { status: 503, error: "Codes cannot be sent or checked right now. Try again in a moment." };
  if (["P2034", "P2002", "P2025"].includes((e as any)?.code)) return { status: 409, error: "Booking changed. Refresh before trying again." };
  return null;
}

export function registerRelocation(router: Router, blockImpersonated: RequestHandler, finance: RequestHandler) {
  router.get("/relocation-cases", async (req, res, next) => {
    const page = z.coerce
      .number()
      .int()
      .min(0)
      .max(100000)
      .safeParse(req.query.page ?? 0);
    if (!page.success) return res.status(400).json({ error: "Invalid page." });
    const scope = req.query.scope;
    const scopes = {
      active: { active: true },
      refusals: { refusal: { finding: "REPORTED" } },
      settlements: { settlement: { is: { reconciledAt: null } } },
      history: { active: null },
    } satisfies Record<string, Prisma.BookingRelocationWhereInput>;
    const where: Prisma.BookingRelocationWhereInput = ["refusals", "settlements", "history"].includes(String(scope))
      ? scopes[scope as keyof typeof scopes]
      : scopes.active;
    try {
      const tally = (one: Prisma.BookingRelocationWhereInput) => prisma.bookingRelocation.count({ where: one });
      const [active, refusals, settlements, history] = await Promise.all([
        tally(scopes.active),
        tally(scopes.refusals),
        tally(scopes.settlements),
        tally(scopes.history),
      ]);
      const rows = await prisma.bookingRelocation.findMany({
        where,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: 21,
        skip: page.data * 20,
        select: {
          id: true,
          bookingId: true,
          status: true,
          fromTitle: true,
          updatedAt: true,
          booking: { select: { checkIn: true, guestName: true, user: { select: { name: true } } } },
          offers: { take: 1, orderBy: { id: "desc" }, select: { title: true, status: true } },
        },
      });
      return res.json({
        counts: { active, refusals, settlements, history },
        rows: rows.slice(0, 20).map(({ booking, bookingId, ...r }) => ({
          ...r,
          reference: adminBookingReference(bookingId),
          guest: booking.guestName || booking.user?.name || null,
          checkIn: booking.checkIn,
        })),
        more: rows.length > 20,
      });
    } catch (e) {
      next(e);
    }
  });

  // The whole number, so only with a finance code, and every look is kept.
  router.get("/:id/relocation/refund-to", blockImpersonated, finance, async (req, res, next) => {
    const key = id.safeParse(Number(req.params.id));
    if (!key.success) return res.status(400).json({ error: "Booking not found." });
    try {
      const to = await refundTo(prisma, key.data);
      if (!to) return res.status(404).json({ error: "No payment was found for this stay." });
      await auditOrThrow(prisma, req, "REFUND_DESTINATION_VIEW", "BOOKING", null, { to: destinationOf(to) }, key.data);
      return res.json(to);
    } catch (e) {
      next(e);
    }
  });

  router.post(
    "/:id/relocation",
    blockImpersonated,
    // Both change who receives money, so both need a fresh finance code.
    (req, res, next) => (["RECONCILE", "CONFIRM"].includes(req.body?.action) ? finance(req, res, next) : next()),
    async (req, res, next) => {
      const key = Number(req.params.id);
      const ask = pickRequest.safeParse(req.body), wantsCode = codeRequest.safeParse(req.body);
      let input = caseAction.safeParse(ask.success || wantsCode.success || req.body?.action === "OFFER" ? null : req.body);
      if (!(ask.success || wantsCode.success || input.success) || !id.safeParse(key).success)
        return res.status(400).json({ error: "Check the case details, amounts and required notes." });
      try {
        if (wantsCode.success) return res.json(await sendCode(req, key, wantsCode.data));
        const proof: Proof = {};
        if (input.success && input.data.action === "RESPOND" && input.data.accepted) {
          const { caseId, offerId, party, code } = input.data;
          if (!code) throw new Conflict("Enter the code they read to you.");
          const answer = await checkVisitCode(codeKey(caseId, offerId, party), code);
          if (answer !== "VALID") throw new Conflict(answer === "WRONG" ? "That code is not right. Ask them to read it again." : "That code has ended. Send a new one.");
          proof.code = true;
        }
        if (input.success && input.data.action === "REFUND") {
          const { guests, children } = input.data, { seen } = await spent(prisma as unknown as Db, key);
          proof.nothingFits = await pickPlace(prisma as unknown as Db, key, { guests, children }, seen).then((found) => !found, (e) => {
            if (e instanceof NoPin) return true;
            throw e;
          });
        }
        // The search only reads, so it stays outside the locked change. The change checks the place again.
        if (ask.success) {
          const { caseId, revision, guests, children } = ask.data;
          const row = await prisma.bookingRelocation.findFirst({
            where: { id: caseId, bookingId: key, revision, active: true, status: "SEARCHING" },
            select: { id: true },
          });
          if (!row) throw new Conflict(stale);
          const used = await spent(prisma as unknown as Db, key);
          if (used.moved) throw new Conflict(onceOnly);
          if (used.refused >= MOST_PLACES)
            throw new Conflict(`The guest has said no to ${MOST_PLACES} places. Offer them a refund.`);
          const found = await pickPlace(prisma as unknown as Db, key, { guests, children }, used.seen);
          if (!found) return res.json({ ok: true, found: false });
          input = caseAction.safeParse({
            action: "OFFER", caseId, revision, guests, children, radius: found.radius,
            propertyId: found.propertyId, ownerId: found.ownerId, roomCode: found.roomCode, listTotal: found.listTotal, ownerNet: found.ownerNet,
          });
        }
        if (!input.success) throw new Conflict(stale);
        const change = input.data;
        const told: Told = [];
        const job = await prisma.$transaction((tx: Db) => changeCase(tx, req, key, change, told, proof), {
          isolationLevel: "Serializable",
          timeout: 20000,
        });
        publishTold(told);
        if (change.action === "OPEN") void askFirstOwner(key);
        if (change.action === "OPEN" || change.action === "CONFIRM") void watchMoves(key, Number(req.user?.id));
        if (change.action === "REFUND") void notifyAdmins("stay_move_refund", { bookingReference: adminBookingReference(key) });
        if (!job) return res.json({ ok: true, found: ask.success || undefined });
        job.owners.forEach(invalidateOwnerReports);
        return res.json(await deliverRelocation(key, job));
      } catch (e) {
        const no = refusalOf(e);
        return no ? res.status(no.status).json({ error: no.error }) : next(e);
      }
    },
  );
}
