import type { Request, Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { auditOrThrow } from "./audit.js";
import { invalidateOwnerReports } from "./cache.js";
import { generateReadableCode, hashCode } from "./codes.js";
import { sendBookingCodeNotification } from "./bookingCodeService.js";
import { getRoomTypeAvailability, lockPropertyInventory } from "./nrmsAvailability.js";
import { resolveMarketplaceRoomType, syncNoLsafBookingToNrms } from "./nolsafMarketplaceNrms.js";
import { computeDraftBookingAvailability } from "./draftBookingAvailability.js";
import { effectiveRoomSelectionCode, roomsSpecEntries, roomTypeNameFor } from "./roomSelectionCode.js";
import { accommodationTotals, nightlyNetFor } from "./stayPrice.js";
import { normalizeCommissionPercent, resolveOwnerPayoutAmount } from "./accommodationPayout.js";
import { monthlyPriorityRefusal } from "./longStay/leaseBlock.js";

type Db = Prisma.TransactionClient;
class Conflict extends Error {}

const search = z.object({
  guests: z.coerce.number().int().min(1).max(500),
  children: z.coerce.number().int().min(0).max(499).default(0),
  radius: z.coerce.number().min(1).max(100),
  q: z.string().trim().max(100).default(""),
  page: z.coerce.number().int().min(0).max(1000).default(0),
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
  owner: { select: { name: true, phone: true } },
  longStayListing: {
    select: { kind: true, addonStatus: true, monthlyPriority: true, roomCode: true, maxLeases: true, addonRooms: true },
  },
} as const;
type Place = Prisma.PropertyGetPayload<{ select: typeof destination }>;
type Offer = Pick<Place, "title" | "type" | "hotelStar" | "ownerId" | "owner"> & {
  propertyId: number;
  area: string;
  km: number | null;
  roomCode: string | null;
  room: string;
  free: number;
  listTotal: number;
  ownerNet: number;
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
  if (!x || !y) return null;
  const r = Math.PI / 180;
  const h =
    Math.sin(((x.lat - y.lat) * r) / 2) ** 2 +
    Math.cos(x.lat * r) * Math.cos(y.lat * r) * Math.sin(((x.lon - y.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

const stayInclude = {
  property: { select: { ...location, title: true, ownerId: true, currency: true } },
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
  cancellationRequests: { where: { status: { not: "REJECTED" } }, select: { id: true } },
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

async function loadStay(db: Db, bookingId: number) {
  const b = await db.booking.findUnique({ where: { id: bookingId }, include: stayInclude });
  if (!b) throw new Conflict("Booking not found.");
  const invoice = verifiedInvoice(b);
  return { b, invoice };
}
export function verifiedInvoice(b: Stay) {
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
    !events.reduce((sum, e) => sum.plus(e.amount), new Prisma.Decimal(0)).eq(b.totalAmount)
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
function sameArea(a: Stay["property"], p: Pick<Place, "district" | "city" | "regionName">) {
  return Boolean(
    (a.district && a.district === p.district && a.regionName === p.regionName) || (a.city && a.city === p.city),
  );
}
async function offers(db: Db, b: Stay, p: Place, query: z.infer<typeof search>, chosen?: string | null) {
  const km = distanceKm(b.property, p);
  if ((km === null ? !sameArea(b.property, p) : km > query.radius) || (p.maxGuests && query.guests > p.maxGuests))
    return [];
  const entries = roomsSpecEntries(p.roomsSpec);
  const options = entries.length ? entries : [null];
  const result: Offer[] = [];
  const pct = (p.services as { commissionPercent?: number } | null)?.commissionPercent;
  const commissionPercent = normalizeCommissionPercent(
    pct ??
      (await db.systemSetting.findUnique({ where: { id: 1 }, select: { commissionPercent: true } }))?.commissionPercent,
  );
  const ownerNet = resolveOwnerPayoutAmount({ bookingTotalAmount: b.totalAmount, commissionPercent });
  for (const entry of options) {
    const roomCode = entry ? effectiveRoomSelectionCode(entry) : null;
    if ((chosen !== undefined && chosen !== roomCode) || (roomCode && roomCode.length > 60)) continue;
    if (monthlyPriorityRefusal(p.longStayListing, { checkOut: b.checkOut, roomCode }, p.roomsSpec)) continue;
    const price = nightlyNetFor({ ...p, roomCode });
    const totals = accommodationTotals({
      ...price,
      roomsQty: b.roomsQty,
      guestCount: query.guests,
      commissionPercent,
      nights: Math.max(1, Math.ceil((+b.checkOut - +b.checkIn) / 86400000)),
    });
    if (totals.overCapacity || !ownerNet) continue;
    const availability = await computeDraftBookingAvailability(
      { ...b, property: p, propertyId: p.id, roomCode },
      { db },
    );
    if (!availability.available) continue;
    let free = availability.availableRooms;
    if (p.nrmsActivatedAt) {
      const typeId = await resolveMarketplaceRoomType(db, p.id, p.roomsSpec, roomCode);
      if (
        !typeId ||
        !(await db.roomType.findFirst({
          where: { id: typeId, propertyId: p.id, status: "ACTIVE" },
          select: { id: true },
        }))
      )
        continue;
      const inventory = await getRoomTypeAvailability(db, p.id, typeId, b.checkIn, b.checkOut);
      free = Math.min(free, inventory.available);
      if (free < b.roomsQty) continue;
    }
    result.push({
      propertyId: p.id,
      title: p.title,
      type: p.type,
      hotelStar: p.hotelStar,
      ownerId: p.ownerId,
      owner: p.owner,
      area: [p.ward, p.district, p.regionName].filter(Boolean).join(", "),
      km,
      roomCode,
      room: roomTypeNameFor(entry) || roomCode || "Entire property",
      free,
      listTotal: Math.round(totals.accommodationGross),
      ownerNet,
    });
  }
  return result;
}

export async function nearby(db: Db, bookingId: number, query: z.infer<typeof search>) {
  const { b, invoice } = await loadStay(db, bookingId);
  checkGuests(b, query);
  const a = b.property,
    origin = pin(a);
  const area: Prisma.PropertyWhereInput[] = [];
  if (a.district) area.push({ district: a.district, regionName: a.regionName });
  if (a.city) area.push({ city: a.city });
  if (origin) {
    const delta = query.radius / 110;
    const width = delta / Math.max(0.001, Math.cos(((Math.abs(origin.lat) + delta) * Math.PI) / 180));
    area.push({
      latitude: { gte: origin.lat - delta, lte: origin.lat + delta },
      longitude: { gte: origin.lon - width, lte: origin.lon + width },
    });
  }
  if (!area.length) throw new Conflict("The original property has no usable location.");
  const places = await db.property.findMany({
    where: { ...targetFilter(b), OR: area, ...(query.q ? { title: { contains: query.q } } : {}) },
    select: { id: true, ...location },
  });
  const ranked = places
    .map((p) => ({ id: p.id, km: distanceKm(a, p), local: sameArea(a, p) }))
    .filter((p) => (p.km === null ? p.local : p.km <= query.radius))
    .sort((x, y) => (x.km ?? Infinity) - (y.km ?? Infinity) || x.id - y.id);
  const start = query.page * 10;
  const ids = ranked.slice(start, start + 10).map((p) => p.id);
  const rows = await db.property.findMany({
    where: { AND: [targetFilter(b), { id: { in: ids } }] },
    select: destination,
  });
  const options: Offer[] = [];
  for (const key of ids) {
    const p = rows.find((row) => row.id === key);
    if (p) options.push(...(await offers(db, b, p, query)));
  }
  return {
    options,
    more: ranked.length > start + 10,
    fromId: b.propertyId,
    invoiceId: invoice.id,
    version: b.updatedAt.toISOString(),
    paid: Number(b.totalAmount),
    rooms: b.roomsQty,
  };
}

function checkGuests(b: Stay, input: z.infer<typeof search>) {
  const r = b.nrmsReservation;
  if (
    input.children >= input.guests ||
    (r && (input.children < r.children || input.guests - input.children < r.adults))
  )
    throw new Conflict("Include every adult and child on the original reservation.");
}

export async function relocate(db: Db, req: Request, bookingId: number, input: Move) {
  if (input.propertyId === input.fromId) throw new Conflict("Select a different property.");
  for (const key of [input.fromId, input.propertyId].sort((a, b) => a - b)) await lockPropertyInventory(db, key);
  await db.$queryRaw`SELECT id FROM booking WHERE id = ${bookingId} FOR UPDATE`;
  const { b, invoice } = await loadStay(db, bookingId);
  checkGuests(b, input);
  if (
    input.fromId !== b.propertyId ||
    input.version !== b.updatedAt.toISOString() ||
    invoice.id !== input.invoiceId ||
    !b.totalAmount.eq(input.paid)
  )
    throw new Conflict("Booking changed. Refresh the booking and search again.");
  const p = await db.property.findFirst({
    where: { AND: [targetFilter(b), { id: input.propertyId, ownerId: input.ownerId }] },
    select: destination,
  });
  const offer = p && (await offers(db, b, p, input, input.roomCode))[0];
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
  // Retain the original receipt, provider events, payment reference and amount.
  await db.invoice.updateMany({
    where: { bookingId: b.id, ownerId: b.property.ownerId, invoiceNumber: { startsWith: "INV-" } },
    data: { ownerId: p.ownerId },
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
  await auditOrThrow(
    db,
    req,
    "BOOKING_RELOCATED",
    "BOOKING",
    { propertyId: b.propertyId, ownerId: b.property.ownerId, title: b.property.title, roomCode: b.roomCode },
    { ...input, title: p.title, km: offer.km },
    b.id,
  );
  const note =
    "Booking #" + b.id + " · " + b.checkIn.toISOString().slice(0, 10) + " to " + b.checkOut.toISOString().slice(0, 10);
  await db.notification.createMany({
    data: [
      {
        ownerId: b.property.ownerId,
        type: "booking",
        title: "Booking relocated",
        body: note + " has moved from " + b.property.title + ". The old code is invalid. No payout is due.",
      },
      {
        ownerId: p.ownerId,
        type: "booking",
        title: "Paid stay confirmed",
        body: note + " at " + p.title + " is paid. Do not charge the guest again.",
      },
      ...(b.userId
        ? [
            {
              userId: b.userId,
              type: "booking",
              title: "Your new stay is confirmed",
              body: note + " is now at " + p.title + ". Use the new check-in code. No additional payment is due.",
            },
          ]
        : []),
    ],
  });
  return [b.property.ownerId, p.ownerId];
}

export function registerRelocation(router: Router) {
  router.get("/:id/relocation", async (req, res, next) => {
    const query = search.safeParse(req.query);
    const key = Number(req.params.id);
    if (!query.success || !id.safeParse(key).success)
      return res.status(400).json({ error: "Check the guest count and radius." });
    try {
      return res.json(await nearby(prisma, key, query.data));
    } catch (e) {
      if (e instanceof Conflict) return res.status(409).json({ error: e.message });
      next(e);
    }
  });
  router.post("/:id/relocation", async (req, res, next) => {
    const input = moveRequest.safeParse(req.body);
    const key = Number(req.params.id);
    if (!input.success || !id.safeParse(key).success)
      return res.status(400).json({ error: "Review the selection, reason and both approvals." });
    try {
      const owners = await prisma.$transaction((tx: Db) => relocate(tx, req, key, input.data), {
        isolationLevel: "Serializable",
        timeout: 20000,
      });
      owners.forEach(invalidateOwnerReports);
      const delivery = await sendBookingCodeNotification(key).catch(() => null);
      return res.json({ ok: true, sent: Boolean(delivery?.smsSent || delivery?.emailSent) });
    } catch (e) {
      if (e instanceof Conflict) return res.status(409).json({ error: e.message });
      if (["P2034", "P2002", "P2025"].includes((e as any)?.code))
        return res.status(409).json({ error: "Booking changed. Refresh before trying again." });
      next(e);
    }
  });
}
