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
import { bedsToCodePart, effectiveRoomSelectionCode, roomsSpecEntries, roomTypeNameFor } from "./roomSelectionCode.js";
import { accommodationTotals, nightlyNetFor } from "./stayPrice.js";
import { normalizeCommissionPercent, resolveOwnerPayoutAmount } from "./accommodationPayout.js";
import { monthlyPriorityRefusal } from "./longStay/leaseBlock.js";
import { addedRideRef } from "./rideAddon.js";
import { publishTold, sendToOwners, tellAsked, tellGuest, tellMoved, tellNotNeeded, type Told } from "./bookingRelocationNotices.js";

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
  owner: { select: { name: true, phone: true, email: true } },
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

function values(...lists: unknown[]) {
  return [
    ...new Set(
      lists
        .flatMap((list) => (Array.isArray(list) ? list : []))
        .filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
        .map((item) => item.trim()),
    ),
  ];
}

function gallery(...lists: unknown[]) {
  return values(...lists)
    .filter((url) => /^(https?:\/\/|\/(?![\/\\]))/i.test(url))
    .slice(0, 12);
}

function description(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, 2000) : "";
}

// Fetch photos and room descriptions only for the opened property. Reuse the
// same inventory, location and pricing checks as search and confirmation.
export async function inspectReplacement(db: Db, bookingId: number, propertyId: number, query: z.infer<typeof search>) {
  const { b } = await loadStay(db, bookingId);
  checkGuests(b, query);
  const p = await db.property.findFirst({
    where: { AND: [targetFilter(b), { id: propertyId }] },
    select: {
      ...destination,
      description: true,
      street: true,
      photos: true,
      images: {
        where: { status: "READY" },
        select: { url: true, thumbnailUrl: true },
        orderBy: { id: "asc" },
        take: 12,
      },
    },
  });
  if (!p) throw new Conflict("This property is no longer available. Search again.");
  const available = await offers(db, b, p, query);
  if (!available.length)
    throw new Conflict("No rooms are available for this stay at this property. Choose another property.");
  const entries = roomsSpecEntries(p.roomsSpec);
  const rooms = available.map((o) => {
    const spec = (entries.find((entry) => effectiveRoomSelectionCode(entry) === o.roomCode) ?? {}) as Record<
      string,
      unknown
    >;
    const capacity = Number(spec.maxGuestsPerUnit);
    return {
      ...o,
      description: description(spec.roomDescription || spec.description),
      beds: bedsToCodePart(spec.beds) || description(spec.bedsSummary || spec.beds),
      capacity: Number.isInteger(capacity) && capacity > 0 ? capacity : null,
      amenities: values(
        spec.amenities,
        spec.otherAmenities,
        spec.bathPrivate === "yes" ? ["Private bathroom"] : spec.bathPrivate === "no" ? ["Shared bathroom"] : [],
      ),
      photos: gallery(spec.roomImages, spec.photos, spec.images),
    };
  });
  return {
    version: b.updatedAt.toISOString(),
    checkIn: b.checkIn,
    checkOut: b.checkOut,
    description: p.description,
    address: values([p.street, p.ward, p.district, p.city, p.regionName, p.country]).join(", "),
    amenities: values(p.services, (p.services as { tags?: unknown } | null)?.tags),
    photos: gallery(
      p.images.map((image) => image.url || image.thumbnailUrl),
      p.photos,
    ),
    rooms,
  };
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
  await tellMoved(db, told, b, b.property, p);
  return [b.property.ownerId, p.ownerId];
}

const note = z.string().trim().min(5).max(500);
const stamp = { caseId: id, revision: z.number().int().nonnegative() };
const amount = z.number().min(0).max(9999999999.99).multipleOf(0.01);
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
      radius: z.number().int().min(1).max(100),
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
      note,
    })
    .strict(),
  z.object({ action: z.literal("WITHDRAW"), ...stamp, offerId: id }).strict(),
  z.object({ action: z.literal("CONFIRM"), ...stamp, offerId: id }).strict(),
  z
    .object({ action: z.literal("REVIEW"), ...stamp, finding: z.enum(["JUSTIFIED", "UNJUSTIFIED", "DISMISSED"]), note })
    .strict(),
  z.object({ action: z.literal("RECONCILE"), ...stamp, compensation: amount, recovery: amount, note }).strict(),
  z.object({ action: z.literal("REFUND"), ...stamp, note }).strict(),
  z.object({ action: z.literal("CLOSE"), ...stamp, note }).strict(),
]);
type Action = z.infer<typeof caseAction>;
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
  const staff = [...new Set(cases.flatMap((c) => [c.openedBy, c.closedBy, ...c.offers.flatMap((o) => [o.ownerRecordedBy, o.guestRecordedBy])]))].filter(
    (key): key is number => key != null,
  );
  const names = staff.length ? await db.user.findMany({ where: { id: { in: staff } }, select: { id: true, name: true } }) : [];
  const nameOf = (key: number | null) => names.find((n) => n.id === key)?.name ?? null;
  return cases.map((c) => ({
    ...c,
    openedByName: nameOf(c.openedBy),
    closedByName: nameOf(c.closedBy),
    offers: c.offers.map((o) => ({ ...o, ownerRecordedByName: nameOf(o.ownerRecordedBy), guestRecordedByName: nameOf(o.guestRecordedBy) })),
    unjustifiedCount: counts.find((n) => n.ownerId === c.fromOwnerId)?._count._all ?? 0,
  }));
}

type Dispatch = {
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
): Promise<Dispatch | null> {
  const actor = Number(req.user?.id);
  if (!Number.isSafeInteger(actor) || actor < 1) throw new Conflict("Sign in again.");
  const now = new Date();
  if (input.action === "OPEN") {
    await db.$queryRaw`SELECT id FROM booking WHERE id = ${bookingId} FOR UPDATE`;
    const { b, invoice } = await loadStay(db, bookingId);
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
        paid: b.totalAmount,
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
  const moving = () =>
    db.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: { id: true, userId: true, checkIn: true, checkOut: true, roomsQty: true },
    });
  switch (input.action) {
    case "REVIEW":
      if (!c.refusal || c.refusal.finding !== "REPORTED") throw new Conflict(stale);
      await db.ownerRefusal.update({
        where: { relocationId: c.id },
        data: { finding: input.finding, reviewNote: input.note, reviewedBy: actor, reviewedAt: now },
      });
      break;
    case "RECONCILE":
      if (c.status !== "RELOCATED" || !c.settlement || c.settlement.reconciledAt) throw new Conflict(stale);
      await db.relocationSettlement.update({
        where: { relocationId: c.id },
        data: {
          compensation: input.compensation,
          recovery: input.recovery,
          reconciliationNote: input.note,
          reconciledBy: actor,
          reconciledAt: now,
        },
      });
      break;
    case "SEARCH":
      if (c.status !== "INVESTIGATING") throw new Conflict(stale);
      data.status = "SEARCHING";
      break;
    case "OFFER": {
      if (c.status !== "SEARCHING" || current) throw new Conflict(stale);
      const { b, invoice } = await loadStay(db, bookingId);
      if (
        +b.updatedAt !== +c.bookingVersion ||
        invoice.id !== c.invoiceId ||
        b.propertyId !== c.fromPropertyId ||
        b.property.ownerId !== c.fromOwnerId ||
        !c.paid.eq(b.totalAmount)
      )
        throw new Conflict("Original booking changed. Close this case and reopen with current details.");
      const query = search.parse(input);
      checkGuests(b, query);
      const p = await db.property.findFirst({
        where: { AND: [targetFilter(b), { id: input.propertyId, ownerId: input.ownerId }] },
        select: destination,
      });
      const o = p && (await offers(db, b, p, query, input.roomCode))[0];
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
        },
      });
      await tellAsked(db, told, b, { ...o, guests: input.guests });
      data.status = "AWAITING_OWNER";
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
      await db.bookingRelocationOffer.update({
        where: { id: current.id },
        data: owner
          ? {
              status: input.accepted ? "OWNER_ACCEPTED" : "OWNER_DECLINED",
              ownerNote: input.note,
              ownerRecordedBy: actor,
              ownerRespondedAt: now,
            }
          : {
              status: input.accepted ? "ACCEPTED" : "GUEST_DECLINED",
              guestNote: input.note,
              guestRecordedBy: actor,
              guestRespondedAt: now,
            },
      });
      data.status = !input.accepted ? "SEARCHING" : owner ? "AWAITING_GUEST" : "READY";
      if (owner && input.accepted) await tellGuest(db, told, await moving(), c.fromTitle, current, "PROPOSED");
      if (!owner && !input.accepted) await tellNotNeeded(db, told, await moving(), current);
      break;
    }
    case "WITHDRAW":
    case "REFUND":
    case "CLOSE":
      if (input.action === "REFUND" && c.status === "REFUND_REQUIRED") throw new Conflict(stale);
      if (current) await db.bookingRelocationOffer.update({ where: { id: current.id }, data: { status: "WITHDRAWN" } });
      {
        const stay = await moving(),
          guestKnew = !!current && current.status !== "PENDING";
        if (current) await tellNotNeeded(db, told, stay, current);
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
      const owners = await relocate(db, req, bookingId, move, told);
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
          agreedTotal: c.paid,
          estimatedOwnerNet: current.ownerNet,
          guestDue: 0,
          recordedBy: actor,
        },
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
    { ...input, status: data.status ?? c.status },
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

export function registerRelocation(router: Router, blockImpersonated: RequestHandler, finance: RequestHandler) {
  router.get("/:id/relocation/properties/:propertyId", async (req, res, next) => {
    const query = search.safeParse(req.query);
    const booking = Number(req.params.id),
      property = Number(req.params.propertyId);
    if (!query.success || !id.safeParse(booking).success || !id.safeParse(property).success)
      return res.status(400).json({ error: "Check the property, guest count and search radius." });
    try {
      res.set("Cache-Control", "no-store");
      return res.json(await inspectReplacement(prisma, booking, property, query.data));
    } catch (e) {
      if (e instanceof Conflict) return res.status(409).json({ error: e.message });
      next(e);
    }
  });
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
  router.post(
    "/:id/relocation",
    blockImpersonated,
    // Both change who receives money, so both need a fresh finance code.
    (req, res, next) => (["RECONCILE", "CONFIRM"].includes(req.body?.action) ? finance(req, res, next) : next()),
    async (req, res, next) => {
      const input = caseAction.safeParse(req.body);
      const key = Number(req.params.id);
      if (!input.success || !id.safeParse(key).success)
        return res.status(400).json({ error: "Check the case details, amounts and required notes." });
      try {
        const told: Told = [];
        const job = await prisma.$transaction((tx: Db) => changeCase(tx, req, key, input.data, told), {
          isolationLevel: "Serializable",
          timeout: 20000,
        });
        publishTold(told);
        if (!job) return res.json({ ok: true });
        job.owners.forEach(invalidateOwnerReports);
        return res.json(await deliverRelocation(key, job));
      } catch (e) {
        if (e instanceof Conflict) return res.status(409).json({ error: e.message });
        if (["P2034", "P2002", "P2025"].includes((e as any)?.code))
          return res.status(409).json({ error: "Booking changed. Refresh before trying again." });
        next(e);
      }
    },
  );
}
