/**
 * Reservation and lease (docs/LONG_STAY_RENTALS.md section 3.3).
 *
 *  - The tenant reserves at the listed terms: a move-in date and a term the
 *    listing allows. No viewing, no haggling: the home was inspected by NoLSAF
 *    and its terms are public. The home must have a current inspection.
 *  - The landlord confirms within 24 hours, or it lapses. Confirming freezes
 *    the money once, on the server, from
 *    the listing and today's rates, and frozen on the tenancy together with
 *    the lease text's inputs and its SHA-256.
 *  - Each side accepts the lease by sending the hash of the text they read.
 *    The tenant must have a verified ID by then. When both have accepted, the
 *    tenant has 48 hours to pay (milestone 6).
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { LONG_STAY_MAX_TERM_MONTHS, LongStayQuoteError, longStayOpen } from "./fees.js";
import { buildLease, rebuildLease, addMonths, leaseHash, leaseRulesFrom, LEASE_VERSION, type LeaseInput } from "./lease.js";
import { currentLongStayRates, discountForTerm, landlordGate, landlordGateRefusal, quoteLongStayTerm, rowToTerms, todayInEat } from "./listing.js";
import { suppliedItems, tenantItems } from "./furnishing.js";
import { tenantPaymentRefusal } from "./tenantIdentity.js";
import { CONFIRM_WITHIN_HOURS, logEvent, MAX_OPEN_REQUESTS_PER_TENANT, moveTenancy, newTenancyRef, TenancyError } from "./tenancyService.js";
import { isTenancyStatus, RESERVATION_HOLD_STATUSES, TENANCY_DATE_HOLD_STATUSES } from "./tenancyState.js";
import { isLongStayPropertyType } from "./fees.js";
import { inspectionRefusal } from "./inspection.js";
import { addonContext, addonLineFor, addonLines, addonRoomLabel, clampTurnover, termsForLine, type AddonLine, leaseCalendarRefusal, lockPropertyCalendar, MONTHLY_ON_SALE_WHERE, takesMonthly, type AddonContext } from "./leaseBlock.js";

/** Payment is allowed up to 60 days before move-in, so an offer cannot reach further out. */
export const MAX_DAYS_TO_MOVE_IN = 60;
export const PAYMENT_WINDOW_HOURS = 48;
export const offerSchema = z.object({
  moveInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  termMonths: z.coerce.number().int().min(1).max(LONG_STAY_MAX_TERM_MONTHS),
}).strict();
export const leaseAcceptSchema = z.object({ leaseHash: z.string().regex(/^[0-9a-f]{64}$/) }).strict();

function addDays(isoDay: string, days: number): string {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const isoDay = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString().slice(0, 10) : null);

async function loadListing(db: any, propertyId: number) {
  const property = await db.property.findUnique({
    where: { id: propertyId },
    select: { id: true, ownerId: true, status: true, rentalMode: true, title: true, district: true, regionName: true, roomsSpec: true, longStayListing: true, services: true },
  });
  const terms = rowToTerms(property?.longStayListing);
  if (!property || property.status !== "APPROVED" || !takesMonthly(property) || !terms) {
    throw new TenancyError("This home is no longer offered for long stays.", 409);
  }
  if (terms.currency !== "TZS") throw new TenancyError("This home needs a monthly rent in TZS.", 409);
  return { property, terms };
}

/**
 * The unit type a tenant rents on a monthly add-on: the one asked for, or the
 * only one. Null for the whole place.
 */
function chosenLine(listing: any, roomCode: string | null | undefined): AddonLine | null {
  const lines = addonLines(listing);
  if (!lines) return null;
  if (!roomCode) {
    if (lines.length === 1) return lines[0];
    throw new TenancyError("Choose which unit type to rent.", 400);
  }
  const line = addonLineFor(listing, roomCode);
  if (!line) throw new TenancyError("This unit type is not let by the month.", 409);
  return line;
}

/** The lease's [move-in, end + turnover) on the nightly calendar, for the add-on check. */
function addonRange(listing: { turnoverDays?: number | null }, moveIn: string, end: string) {
  return { start: moveIn, end: addDays(end, clampTurnover(listing?.turnoverDays ?? 0)) };
}

/**
 * Monthly add-on: the lease must fit the shared calendar (nightly bookings,
 * blocks, NRMS holds, other leases) night by night. A renewal by the same
 * tenant starts on the previous lease's end with no turnover gap.
 */
async function assertAddonCalendarFree(db: any, ctx: AddonContext, listing: any, tenancy: { id: number; tenantId: number }, moveIn: string, end: string) {
  const refusal = await leaseCalendarRefusal(db, ctx, addonRange(listing, moveIn, end), { tenancyId: tenancy.id || undefined, tenantId: tenancy.tenantId, moveIn });
  if (refusal) throw new TenancyError(refusal, 409, "HOME_RESERVED");
}

/** Checks an offer's dates and term against the listing; returns the end date. */
export function checkOfferTerms(terms: { minTermMonths: number; maxTermMonths?: number | null; availableFrom: string }, offer: { moveInDate: string; termMonths: number }, today = todayInEat()) {
  const max = terms.maxTermMonths ?? LONG_STAY_MAX_TERM_MONTHS;
  if (offer.termMonths < terms.minTermMonths) throw new TenancyError(`The minimum stay is ${terms.minTermMonths} months.`);
  if (offer.termMonths > max) throw new TenancyError(`The longest stay offered is ${max} months.`);
  const earliest = [terms.availableFrom, addDays(today, 2)].sort().pop() as string;
  if (offer.moveInDate < earliest) throw new TenancyError(`Choose a move-in date from ${earliest}.`);
  if (offer.moveInDate > addDays(today, MAX_DAYS_TO_MOVE_IN)) throw new TenancyError(`Choose a move-in date within the next ${MAX_DAYS_TO_MOVE_IN} days.`);
  return addMonths(offer.moveInDate, offer.termMonths);
}

async function assertDatesFree(db: any, tenancy: { id: number; propertyId: number }, moveIn: string, end: string) {
  const others: Array<{ status: string; moveInDate: Date | null; endDate: Date | null }> = await db.tenancy.findMany({
    where: { propertyId: tenancy.propertyId, id: { not: tenancy.id }, status: { in: TENANCY_DATE_HOLD_STATUSES } },
    select: { status: true, moveInDate: true, endDate: true },
  });
  if (others.some((t) => RESERVATION_HOLD_STATUSES.includes(t.status))) {
    throw new TenancyError("This home is reserved and isn’t taking new reservations.", 409, "HOME_RESERVED");
  }
  const clash = others.some((t) => {
    const a = isoDay(t.moveInDate);
    const b = isoDay(t.endDate);
    return a && b && a < end && moveIn < b;
  });
  if (clash) throw new TenancyError("These dates overlap another tenancy on this home. Choose a later move-in.", 409);
}

// Only compare values the tenant is asked to accept. Server-computed
// versions also protect requests made from a stale browser tab.
function quoteVersion(terms: ReturnType<typeof rowToTerms>, months: number, quote: ReturnType<typeof quoteLongStayTerm>, room: string | null) {
  return createHash("sha256").update(JSON.stringify([room, months, terms, quote.monthlyRent,
    quote.upfrontMonths, quote.tenantFee, quote.bookingAmount, quote.balanceDue])).digest("hex");
}

/** What a term of a home would cost, from the listing and today's rates (before reserving). */
export async function quoteForHome(db: any, propertyKey: string, termMonths: number, roomCode?: string | null) {
  const property = await db.property.findFirst({ where: { nrmsBookingKey: propertyKey, status: "APPROVED", ...MONTHLY_ON_SALE_WHERE }, select: { id: true } });
  if (!property) throw new TenancyError("This home is not available for long stays.", 404);
  const { property: loaded, terms: listingTerms } = await loadListing(db, property.id);
  const onAddon = Boolean(addonContext(loaded));
  const line = onAddon ? chosenLine(loaded.longStayListing, roomCode) : null;
  if (roomCode && !line) throw new TenancyError("This unit is no longer offered.", 409);
  const terms = termsForLine(listingTerms, line);
  const max = terms.maxTermMonths ?? LONG_STAY_MAX_TERM_MONTHS;
  if (termMonths < terms.minTermMonths || termMonths > max) throw new TenancyError(`Choose a term from ${terms.minTermMonths} to ${max} months.`);
  try {
    const quote = quoteLongStayTerm(terms, termMonths, await currentLongStayRates(db));
    return { ...quote, quoteVersion: quoteVersion(terms, termMonths, quote, onAddon ? line?.roomCode ?? null : null), listedRent: terms.monthlyRent, discountPercent: discountForTerm(terms, termMonths) };
  } catch (error) {
    if (error instanceof LongStayQuoteError) throw new TenancyError(error.message);
    throw error;
  }
}

/**
 * After a landlord confirms one reservation, others on the same home whose
 * dates now clash are closed. Returns their tenants, to tell them.
 */
export async function cancelClashingReservations(db: any, confirmed: { id: number; propertyId: number; moveInDate: Date | string; endDate: Date | string | null }): Promise<number[]> {
  const a = isoDay(confirmed.moveInDate);
  const b = isoDay(confirmed.endDate);
  if (!a || !b) return [];
  const pending = await db.tenancy.findMany({ where: { propertyId: confirmed.propertyId, id: { not: confirmed.id }, status: "OFFERED" } });
  // Monthly add-on: several rooms may be let at once, so a reservation closes only if it no longer fits the calendar.
  const property = pending.length
    ? await db.property.findUnique({ where: { id: confirmed.propertyId }, select: { id: true, rentalMode: true, longStayListing: true } })
    : null;
  const closed: number[] = [];
  for (const t of pending) {
    const x = isoDay(t.moveInDate);
    const y = isoDay(t.endDate);
    if (!x || !y) continue;
    // Each reservation is checked on its own unit type's share of the calendar.
    const ctx = property ? addonContext(property, t.roomCode ?? null) : null;
    if (ctx) {
      const refusal = await leaseCalendarRefusal(db, ctx, addonRange(property!.longStayListing, x, y), { tenancyId: t.id, tenantId: t.tenantId, moveIn: x });
      if (!refusal) continue;
    } else if (!(x < b && a < y)) continue;
    try {
      await moveTenancy(db, t, "CANCELLED", "SYSTEM", null, { cancelledAt: new Date(), cancelledBy: "SYSTEM", cancelReason: "Another tenant was confirmed for these dates." }, { reason: "DATES_TAKEN" });
      closed.push(t.tenantId);
    } catch {
      // Moved by someone else meanwhile; nothing to do.
    }
  }
  return closed;
}

/** Reservations the landlord did not answer within 24 hours lapse. */
export async function lapseUnansweredReservations(db: any, now = new Date()): Promise<Array<{ tenantId: number; landlordId: number; propertyId: number; publicRef: string }>> {
  const cutoff = new Date(now.getTime() - CONFIRM_WITHIN_HOURS * 3_600_000);
  const rows = await db.tenancy.findMany({ where: { status: "OFFERED", offeredAt: { lt: cutoff } }, take: 200 });
  const lapsed: Array<{ tenantId: number; landlordId: number; propertyId: number; publicRef: string }> = [];
  for (const t of rows) {
    try {
      await moveTenancy(db, t, "CANCELLED", "SYSTEM", null, { cancelledAt: now, cancelledBy: "SYSTEM", cancelReason: "The landlord did not confirm within 24 hours." }, { reason: "NOT_CONFIRMED" });
      lapsed.push({ tenantId: t.tenantId, landlordId: t.landlordId, propertyId: t.propertyId, publicRef: t.publicRef });
    } catch {
      // Confirmed or closed at the same moment.
    }
  }
  return lapsed;
}

/** The living rules saved on a listing (services.houseRules), as lease sentences. */
export function houseRulesOf(services: unknown): string[] {
  return leaseRulesFrom(rawHouseRulesOf(services));
}

function rawHouseRulesOf(services: unknown): any {
  let value: any = services;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return null; }
  }
  return value && typeof value === "object" && value.houseRules && typeof value.houseRules === "object" ? value.houseRules : null;
}

/**
 * The raw living rules the lease uses. A monthly add-on keeps its own on the
 * add-on (residencyRules), because the nightly listing's house rules are for
 * nightly guests; a monthly home keeps them in services.houseRules.
 */
export function rawLivingRulesFor(listing: { kind?: string | null; residencyRules?: unknown } | null | undefined, services: unknown): any {
  if (listing?.kind === "ADDON") {
    const r: any = listing.residencyRules && typeof listing.residencyRules === "object" ? listing.residencyRules : null;
    if (!r) return null;
    const { smokingPolicy, overnightGuests, overnightNights, quietHours, other } = r;
    return { smokingPolicy: smokingPolicy ?? null, overnightGuests: overnightGuests ?? null, overnightNights: overnightNights ?? null, quietHours: quietHours ?? null, other: other ?? null };
  }
  return rawHouseRulesOf(services);
}

/** The living rules for a listing, as lease sentences. */
export function livingRulesFor(listing: { kind?: string | null; residencyRules?: unknown } | null | undefined, services: unknown): string[] {
  return leaseRulesFrom(rawLivingRulesFor(listing, services));
}

/** Whether a reservation is past the landlord's 24 hours to confirm. */
export function reservationLapsed(tenancy: { status: string; offeredAt?: Date | string | null }, now = new Date()): boolean {
  return tenancy.status === "OFFERED" && Boolean(tenancy.offeredAt) && now.getTime() - new Date(tenancy.offeredAt!).getTime() > CONFIRM_WITHIN_HOURS * 3_600_000;
}

/**
 * The tenant reserves a home at its listed terms. Creates an OFFERED tenancy
 * for the landlord to confirm within 24 hours. The property is found by its
 * public key only (never a row id), must be an approved long-stay home with a
 * current NoLSAF inspection, and the tenant cannot be its landlord.
 */
export async function createReservation(db: any, input: { tenantId: number; propertyKey: string; moveInDate: string; termMonths: number; quoteVersion?: string; roomCode?: string | null }, today = todayInEat(), now = new Date()) {
  if (!longStayOpen()) throw new TenancyError("Long stays are not open yet.", 403);
  const property = await db.property.findFirst({
    where: { nrmsBookingKey: input.propertyKey, status: "APPROVED", ...MONTHLY_ON_SALE_WHERE },
    select: { id: true, ownerId: true, type: true, title: true, rentalMode: true, roomsSpec: true, longStayListing: true },
  });
  const listingTerms = rowToTerms(property?.longStayListing);
  // On an add-on the tenant rents one unit type, at that type's rent.
  const line = property && listingTerms && addonContext(property) ? chosenLine(property.longStayListing, input.roomCode) : null;
  if (input.roomCode && !line) throw new TenancyError("This unit is no longer offered.", 409);
  const terms = listingTerms ? termsForLine(listingTerms, line) : null;
  if (!property || !terms || !isLongStayPropertyType(property.type)) throw new TenancyError("This home is not available for long stays.", 404);
  if (terms.currency !== "TZS") throw new TenancyError("This home needs a monthly rent in TZS.", 409);
  if (property.ownerId === input.tenantId) throw new TenancyError("You cannot reserve your own home.", 403);
  if (landlordGateRefusal(await landlordGate(db, property.ownerId))) throw new TenancyError("This home is not taking reservations right now.", 409);
  const inspection = await inspectionRefusal(db, property.id, today);
  if (inspection) throw new TenancyError("This home is waiting for its NoLSAF inspection. Try again soon.", 409);

  const end = checkOfferTerms(terms, input, today);
  const [mine, openCount] = await Promise.all([
    db.tenancy.findFirst({ where: { propertyId: property.id, tenantId: input.tenantId, roomCode: line?.roomCode ?? null, status: { in: ["OFFERED", "ACCEPTED", "AWAITING_PAYMENT"] } }, select: { publicRef: true } }),
    db.tenancy.count({ where: { tenantId: input.tenantId, status: { in: ["OFFERED", "ACCEPTED", "AWAITING_PAYMENT"] } } }),
  ]);
  if (mine) throw new TenancyError("You already reserved this home. Open it in your long stays.", 409);
  if (openCount >= MAX_OPEN_REQUESTS_PER_TENANT) throw new TenancyError(`You can hold ${MAX_OPEN_REQUESTS_PER_TENANT} reservations at a time. Close one first.`, 429);
  const ctx = addonContext(property, line?.roomCode ?? null);
  // A reservation holds nothing yet: this is an early answer. The landlord's confirm checks again under the lock.
  if (ctx) await assertAddonCalendarFree(db, ctx, property.longStayListing, { id: 0, tenantId: input.tenantId }, input.moveInDate, end);
  else await assertDatesFree(db, { id: 0, propertyId: property.id }, input.moveInDate, end);

  const original = quoteLongStayTerm(terms, input.termMonths, await currentLongStayRates(db));
  const version = quoteVersion(terms, input.termMonths, original, ctx?.roomCode ?? null);
  if (input.quoteVersion && input.quoteVersion !== version) {
    throw new TenancyError("The quote changed. Reload and review the new terms before reserving.", 409, "QUOTE_CHANGED");
  }
  const tenancy = await db.tenancy.create({
    data: {
      publicRef: newTenancyRef(),
      propertyId: property.id,
      landlordId: property.ownerId,
      tenantId: input.tenantId,
      status: "OFFERED",
      termsSnapshot: { ...(ctx?.roomCode ? { requestedRoom: addonRoomLabel(property.roomsSpec, ctx.roomCode) } : {}), requestedVersion: version, requestedTerms: terms, requestedQuote: original },
      roomCode: ctx ? ctx.roomCode : null,
      currency: terms.currency,
      moveInDate: new Date(`${input.moveInDate}T00:00:00Z`),
      termMonths: input.termMonths,
      endDate: new Date(`${end}T00:00:00Z`),
      offeredAt: now,
    },
  });
  await logEvent(db, tenancy.id, input.tenantId, "TENANT", "RESERVATION_REQUESTED", { toStatus: "OFFERED", data: { moveInDate: input.moveInDate, termMonths: input.termMonths, quoteVersion: version, currency: terms.currency, monthlyRent: original.monthlyRent, bookingAmount: original.bookingAmount, balanceDue: original.balanceDue } });
  return { tenancy, property };
}

/**
 * Landlord accepts: freeze the money and the lease. Everything is checked
 * again because the listing, the landlord's switch and other tenancies may
 * have changed since the offer.
 */
export async function acceptOffer(db: any, tenancy: any, landlordId: number, today = todayInEat()) {
  if (!longStayOpen()) throw new TenancyError("Long stays are not open yet.", 403);
  if (tenancy.currency !== "TZS") throw new TenancyError("New leases require TZS. Request a new booking at the updated price.", 409);
  if (tenancy.status !== "OFFERED" || !tenancy.moveInDate || !tenancy.termMonths) throw new TenancyError("There is no reservation to confirm.", 409);
  if (reservationLapsed(tenancy)) throw new TenancyError("The 24 hours to confirm this reservation have passed.", 409);
  const refusal = landlordGateRefusal(await landlordGate(db, landlordId));
  if (refusal) throw new TenancyError(refusal, 403);
  const { property, terms: listingTerms } = await loadListing(db, tenancy.propertyId);
  // The reserved unit type's rent: the lease and the money are frozen at it.
  const terms = termsForLine(listingTerms, addonLineFor(property.longStayListing, tenancy.roomCode));
  const inspection = await inspectionRefusal(db, tenancy.propertyId, today);
  if (inspection) throw new TenancyError(inspection, 409);
  const moveIn = isoDay(tenancy.moveInDate)!;
  const end = checkOfferTerms(terms, { moveInDate: moveIn, termMonths: tenancy.termMonths }, today);
  const ctx = addonContext(property, tenancy.roomCode ?? null);
  if (!ctx && tenancy.roomCode) throw new TenancyError("This unit is no longer offered. Request a new booking.", 409);
  if (ctx) {
    // Same row lock as nightly booking: a nightly guest and this lease can never both take the last room.
    // The lease's block is written by the ACCEPTED move below, inside this transaction.
    await lockPropertyCalendar(db, property.id);
    if (tenancy.roomCode !== ctx.roomCode || ctx.maxLeases < 1) throw new TenancyError("The room offered by the month changed since this reservation. Ask the tenant to reserve again.", 409);
    await assertAddonCalendarFree(db, ctx, property.longStayListing, tenancy, moveIn, end);
  } else {
    await assertDatesFree(db, tenancy, moveIn, end);
  }

  const rates = await currentLongStayRates(db);
  let quote;
  try {
    // A longer lease gets the listing's discount, frozen into the money and the lease here.
    quote = quoteLongStayTerm(terms, tenancy.termMonths, rates);
  } catch (error) {
    if (error instanceof LongStayQuoteError) throw new TenancyError(error.message);
    throw error;
  }

  const requested = tenancy.termsSnapshot?.requestedVersion;
  if (requested && requested !== quoteVersion(terms, tenancy.termMonths, quote, ctx?.roomCode ?? null)) {
    throw new TenancyError("The terms changed after this request. Decline it and ask the tenant to review the new quote and reserve again.", 409, "QUOTE_CHANGED");
  }

  const [tenant, landlord] = await Promise.all([
    db.user.findUnique({ where: { id: tenancy.tenantId }, select: { fullName: true, name: true } }),
    db.user.findUnique({ where: { id: landlordId }, select: { fullName: true, name: true } }),
  ]);
  const brings = tenantItems(property.roomsSpec, terms.furnished, tenancy.roomCode, terms.residencyRules?.monthlyAmenities);
  const leaseInput: LeaseInput = {
    tenancyRef: tenancy.publicRef,
    tenantName: tenant?.fullName || tenant?.name || "The Tenant",
    landlordName: landlord?.fullName || landlord?.name || "The Landlord",
    homeTitle: property.title,
    homeArea: [property.district, property.regionName].filter(Boolean).join(", "),
    moveInDate: moveIn,
    endDate: end,
    termMonths: tenancy.termMonths,
    upfrontMonths: quote.upfrontMonths,
    currency: quote.currency,
    monthlyRent: quote.monthlyRent,
    firstMonthViaNolsaf: quote.monthlyRent,
    tenantFee: quote.tenantFee,
    balanceDue: quote.balanceDue,
    securityDepositMonths: terms.securityDepositMonths,
    securityDepositAmount: terms.securityDepositAmount ?? null,
    noticePeriodDays: terms.noticePeriodDays,
    furnished: terms.furnished,
    supplied: suppliedItems(property.roomsSpec, terms.furnished, tenancy.roomCode, terms.residencyRules?.monthlyAmenities),
    ...(brings?.length ? { brings } : {}),
    utilities: terms.utilities,
    balanceMethods: terms.balanceMethods,
    petsAllowed: terms.residencyRules?.petsAllowed ?? null,
    maxOccupants: terms.residencyRules?.maxOccupants ?? null,
    ...(discountForTerm(terms, tenancy.termMonths) ? { listedRent: terms.monthlyRent, discountPercent: discountForTerm(terms, tenancy.termMonths) } : {}),
    ...(livingRulesFor(property.longStayListing, property.services).length ? { houseRules: livingRulesFor(property.longStayListing, property.services) } : {}),
    // One room let by the month: the lease names that room, not the whole property.
    ...(ctx?.roomCode ? { roomLet: addonRoomLabel(property.roomsSpec, ctx.roomCode) } : {}),
  };
  const text = buildLease(leaseInput);

  await moveTenancy(db, tenancy, "ACCEPTED", "LANDLORD", landlordId, {
    offerAcceptedAt: new Date(),
    endDate: new Date(`${end}T00:00:00Z`),
    currency: quote.currency,
    monthlyRent: quote.monthlyRent,
    upfrontMonths: quote.upfrontMonths,
    landlordPercent: rates.landlordPercent,
    tenantPercent: rates.tenantPercent,
    landlordCapMonths: rates.landlordCapMonths,
    tenantCapMonths: rates.tenantCapMonths,
    tenantFee: quote.tenantFee,
    landlordCommission: quote.landlordCommission,
    bookingAmount: quote.bookingAmount,
    balanceDue: quote.balanceDue,
    termsSnapshot: { ...(requested ? tenancy.termsSnapshot : {}), listing: terms, lease: leaseInput, leaseText: text, landlordPayout: quote.landlordPayout },
    leaseVersion: LEASE_VERSION,
    leaseHash: leaseHash(text),
    tenantLeaseAcceptedAt: null,
    landlordLeaseAcceptedAt: null,
  }, { leaseVersion: LEASE_VERSION });
  return { leaseHash: leaseHash(text) };
}

/** Both reading and signing require the exact text fingerprinted at offer acceptance. */
export function leaseTextOf(tenancy: any): string | null {
  const snapshot = tenancy?.termsSnapshot;
  if (!snapshot || !tenancy.leaseHash) return null;
  if (snapshot.leaseText !== undefined) {
    const text = snapshot.leaseText;
    return typeof text === "string" && leaseHash(text) === tenancy.leaseHash ? text : null;
  }

  const input = snapshot.lease as LeaseInput | undefined;
  if (!input) return null;
  const version = tenancy.leaseVersion ?? LEASE_VERSION;
  try {
    const text = rebuildLease(input, version);
    if (!text) return null;
    if (leaseHash(text) === tenancy.leaseHash) return text;

    // JSON storage can reorder keys. Restore the original listing schema's utility order.
    const utilities = { ...input.utilities };
    const ordered: Record<string, string> = {};
    for (const key of ["water", "electricity", "internet", "security", "serviceCharge"]) {
      if (key in utilities) ordered[key] = utilities[key]!;
    }
    const restored = rebuildLease({ ...input, utilities: { ...ordered, ...utilities } }, version);
    return restored && leaseHash(restored) === tenancy.leaseHash ? restored : null;
  } catch {
    // Malformed historical inputs cannot be displayed or signed.
    return null;
  }
}

/**
 * One side accepts the exact lease text (by hash). When both have, the tenant
 * gets 48 hours to pay. Compare-and-set on status, version and hash.
 */
export async function acceptLease(db: any, tenancy: any, side: "TENANT" | "LANDLORD", userId: number, hash: string, now = new Date()) {
  if (tenancy.currency !== "TZS") throw new TenancyError("New leases require TZS. Request a new booking at the updated price.", 409);
  if (tenancy.status !== "ACCEPTED") throw new TenancyError("There is no lease waiting to be accepted.", 409);
  if (!tenancy.leaseHash || hash !== tenancy.leaseHash || !leaseTextOf(tenancy)) {
    throw new TenancyError("The lease changed. Reload it, read it again, then accept.", 409);
  }
  if (side === "TENANT") {
    const profile = await db.longStayTenantProfile.findUnique({ where: { userId } });
    const refusal = tenantPaymentRefusal(profile, tenancy.endDate, now);
    if (refusal) throw new TenancyError(`${refusal} You can accept the lease once your ID is in order.`, 409);
  } else {
    const refusal = landlordGateRefusal(await landlordGate(db, userId));
    if (refusal) throw new TenancyError(refusal, 403);
  }
  const field = side === "TENANT" ? "tenantLeaseAcceptedAt" : "landlordLeaseAcceptedAt";
  if (tenancy[field]) throw new TenancyError("You already accepted this lease.", 409);

  const result = await db.tenancy.updateMany({
    where: { id: tenancy.id, status: "ACCEPTED", version: tenancy.version, leaseHash: hash },
    data: { [field]: now, version: { increment: 1 } },
  });
  if (result.count !== 1) throw new TenancyError("This lease changed a moment ago. Refresh and try again.", 409);
  await db.tenancyEvent.create({ data: { tenancyId: tenancy.id, actorId: userId, actorRole: side, type: "LEASE_ACCEPTED", data: { leaseHash: hash, leaseVersion: tenancy.leaseVersion } } });

  const fresh = await db.tenancy.findUnique({ where: { id: tenancy.id } });
  if (fresh && isTenancyStatus(fresh.status) && fresh.status === "ACCEPTED" && fresh.tenantLeaseAcceptedAt && fresh.landlordLeaseAcceptedAt) {
    await moveTenancy(db, fresh, "AWAITING_PAYMENT", "SYSTEM", null, { paymentDueAt: new Date(now.getTime() + PAYMENT_WINDOW_HOURS * 3_600_000) });
    return { bothAccepted: true };
  }
  return { bothAccepted: false };
}
