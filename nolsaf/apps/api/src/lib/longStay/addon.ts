/**
 * Monthly add-on on a live nightly listing (docs/LONG_STAY_RENTALS.md 16.3,
 * 16.7, 16.10). The owner switches on "Also rent monthly" without creating a
 * new listing; admin reviews only the add-on; the nightly listing stays on
 * sale throughout.
 *
 * Status: DRAFT -> PENDING -> APPROVED (on sale) | REJECTED; APPROVED <-> PAUSED.
 * PENDING is locked: the owner withdraws it to DRAFT to edit (withdrawAddon).
 * Changing the money terms, the room or how many rooms may be let sends an
 * approved add-on back to PENDING (no new reservations until approved again);
 * turnover days and monthly priority are the owner's to change at any time.
 * Running leases are never touched by any of this.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { LONG_STAY_TERM_MONTHS, isLongStayPropertyType, longStayOpen } from "./fees.js";
import { currentLongStayRates, depositForRent, furnishingInventoryRefusal, landlordGate, landlordGateRefusal, parseLongStayTerms, publicLongStayPrice, rentForTerm,publicLongStayView, rowToTerms, termsToRow, todayInEat, wholeHomeRefusal, LongStayListingError } from "./listing.js";
import { Prisma } from "@prisma/client";
import { addDays, addonLines, addonRoomLabel, clampTurnover, leaseStartsByTerm, MAX_TURNOVER_DAYS, optionCapacity, syncLeaseBlock, termsForLine, type AddonLine } from "./leaseBlock.js";
import { publicInspectionReport, monthlyChecks, coversMonthlyChecks, inspectionCurrent } from "./inspection.js";
import { monthlyPhotosInputRefusal, monthlyPhotosRefusal } from "./monthlyPhotos.js";
import { MAX_DAYS_TO_MOVE_IN } from "./offerService.js";
import { moveTenancy } from "./tenancyService.js";
import { TENANCY_DATE_HOLD_STATUSES } from "./tenancyState.js";
import { effectiveRoomSelectionCode, roomsSpecEntries, roomTypeNameFor } from "../roomSelectionCode.js";

export const ADDON_STATUSES = ["DRAFT", "PENDING", "APPROVED", "PAUSED", "REJECTED"] as const;
export type AddonStatus = (typeof ADDON_STATUSES)[number];

const addonRoomSchema = z.object({
  roomCode: z.string().trim().min(1).max(60),
  /** Most let by the month at once; sold on demand up to this. */
  maxLeases: z.coerce.number().int().min(1).max(50),
  /** This type's own monthly rent; null = the add-on's rent. */
  monthlyRent: z.coerce.number().positive().nullable().optional(),
}).strict();

export const addonSaveSchema = z.object({
  terms: z.unknown(),
  /** Every unit type let by the month (16.14). Wins over roomCode/maxLeases. */
  rooms: z.array(addonRoomSchema).min(1).max(20).optional(),
  /** One unit type (older clients); null = the whole place. */
  roomCode: z.string().trim().min(1).max(60).nullable().default(null),
  maxLeases: z.coerce.number().int().min(1).max(50).default(1),
  turnoverDays: z.coerce.number().int().min(0).max(MAX_TURNOVER_DAYS).default(2),
  monthlyPriority: z.boolean().default(false),
}).strict();

export const addonSettingsSchema = z.object({
  turnoverDays: z.coerce.number().int().min(0).max(MAX_TURNOVER_DAYS).optional(),
  monthlyPriority: z.boolean().optional(),
}).strict();

export const addonNoteSchema = z.object({ note: z.string().trim().min(5).max(300) }).strict();

type PropertyRow = { id: number; ownerId: number; type: string; status: string; rentalMode: string | null; roomsSpec: unknown; title?: string | null; photos?: unknown; photoAreas?: unknown };

/** The fields that need admin review again when they change. */
/** The database may hand JSON keys back in another order; that is not a change. */
const sorted = (_key: string, value: any) => (value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value);

function reviewFingerprint(row: any): string {
  const terms = rowToTerms(row);
  return createHash("sha256").update(JSON.stringify({ terms, rooms: addonLines(row) }, sorted)).digest("hex");
}

/** The unit types a save asks for, or null for the whole place. */
export function inputLines(input: Pick<z.infer<typeof addonSaveSchema>, "rooms" | "roomCode" | "maxLeases">): AddonLine[] | null {
  if (input.rooms?.length) {
    return input.rooms.map((r) => ({ roomCode: r.roomCode, maxLeases: r.maxLeases, monthlyRent: r.monthlyRent ?? null }));
  }
  return input.roomCode ? [{ roomCode: input.roomCode, maxLeases: input.maxLeases, monthlyRent: null }] : null;
}

/** Every unit type must be a real one with enough units, each once; or the whole place on a whole-home set-up. */
export function addonLinesRefusal(roomsSpec: unknown, lines: AddonLine[] | null): string | null {
  if (!lines) return addonRoomRefusal(roomsSpec, null, 1);
  const seen = new Set<string>();
  for (const line of lines) {
    const key = line.roomCode.toLowerCase();
    if (seen.has(key)) return "Each unit type is listed once.";
    seen.add(key);
    const refusal = addonRoomRefusal(roomsSpec, line.roomCode, line.maxLeases);
    if (refusal) return lines.length > 1 ? `${addonRoomLabel(roomsSpec, line.roomCode)}: ${refusal}` : refusal;
  }
  return null;
}

/** Running leases keep their unit type: it stays let by the month, with room for them. */
function heldLeasesRefusal(roomsSpec: unknown, held: Array<{ roomCode: string | null }>, lines: AddonLine[] | null): string | null {
  const counts = new Map<string, number>();
  for (const t of held) {
    const code = t.roomCode ?? null;
    if (!lines) {
      if (code) return "A lease is running on one unit type. Monthly renting of the whole place can start once it ends.";
      continue;
    }
    const line = lines.find((l) => code && l.roomCode.toLowerCase() === code.toLowerCase());
    if (!line) {
      return code
        ? `A lease is running on the ${addonRoomLabel(roomsSpec, code)}. It can stop being let by the month once that lease ends.`
        : "A lease is running on the whole place. Unit types can be let by the month once it ends.";
    }
    const n = (counts.get(line.roomCode) ?? 0) + 1;
    counts.set(line.roomCode, n);
    if (n > line.maxLeases) return `The new limit for the ${addonRoomLabel(roomsSpec, line.roomCode)} is below the leases already running.`;
  }
  return null;
}

/** The room options an owner may let monthly: code, label and how many rooms. */
export function addonRoomOptions(roomsSpec: unknown) {
  return roomsSpecEntries(roomsSpec).map((entry: any) => {
    const code = effectiveRoomSelectionCode(entry);
    return { code, label: roomTypeNameFor(entry) || code, rooms: optionCapacity(roomsSpec, code) };
  });
}

/** Why this owner cannot put a monthly add-on on this listing, or null. */
export async function addonEligibilityRefusal(db: any, property: PropertyRow, ownerId: number): Promise<string | null> {
  if (property.ownerId !== ownerId) return "Not found";
  const gate = landlordGateRefusal(await landlordGate(db, ownerId));
  if (gate) return gate;
  if (property.rentalMode !== "NIGHTLY") return "This listing already rents by the month only.";
  if (property.status !== "APPROVED") return "Monthly renting can be added once the nightly listing is live.";
  if (!isLongStayPropertyType(property.type)) return "Monthly renting is for houses, apartments, condos, villas, townhouses and bungalows.";
  return null;
}

/**
 * A tenant lives there: the lease must say whether they may smoke and have
 * people stay over. The nightly listing never asks this, so the add-on does.
 */
export function addonLivingRulesRefusal(residencyRules: unknown): string | null {
  const r: any = residencyRules && typeof residencyRules === "object" ? residencyRules : {};
  const missing = [!r.smokingPolicy ? "smoking" : null, !r.overnightGuests ? "overnight visitors" : null].filter(Boolean);
  return missing.length ? `Set the living rules (${missing.join(" and ")}) before sending.` : null;
}

/** Room choice rules: a real option with enough rooms, or the whole place on a whole-home set-up. */
export function addonRoomRefusal(roomsSpec: unknown, roomCode: string | null, maxLeases: number): string | null {
  if (roomCode == null) {
    if (maxLeases !== 1) return "The whole place is let to one tenant at a time.";
    return wholeHomeRefusal(roomsSpec) ? "This listing has several rooms or units. Choose which room is let by the month." : null;
  }
  const capacity = optionCapacity(roomsSpec, roomCode);
  if (capacity < 1) return "Choose one of this listing's rooms.";
  if (maxLeases > capacity) return `This room has ${capacity} on the listing, so at most ${capacity} can be let at the same time.`;
  return null;
}

// Nightly edits must leave the option promised to monthly tenants intact.
export function addonInventoryRefusal(addon: any, previous: unknown, next: unknown, type: string) {
  if (addon?.kind !== "ADDON") return null;
  if (!isLongStayPropertyType(type)) return "Turn off monthly renting before changing this property type.";
  const lines = addonLines(addon);
  const refusal = addonLinesRefusal(next, lines);
  if (refusal) return "Keep the monthly room and its lease capacity. " + refusal;
  for (const line of lines ?? []) {
    const option = (spec: unknown) => addonRoomOptions(spec).find(o => o.code === line.roomCode);
    const before = option(previous), after = option(next);
    if (!after || (before && (before.label !== after.label || after.rooms < before.rooms))) {
      return "Turn off monthly renting before renaming or reducing the rooms offered by the month.";
    }
  }
  // Only a change that breaks the promise is stopped, so an older listing can still be edited.
  const broken = savedFurnishingRefusal(next, addon);
  return broken && !savedFurnishingRefusal(previous, addon) ? "Monthly tenants are promised this. " + broken : null;
}

/** Nightly guests sleep in these rooms, so they are never let empty. */
const NEVER_UNFURNISHED = "Nightly guests stay here too, so this home cannot be unfurnished. Choose furnished or semi-furnished.";

/** Each home let by the month, with the name the owner knows it by. */
function monthlyHomes(roomsSpec: unknown, row: any) {
  return addonLines(row)?.map(line => ({ code: line.roomCode as string | null, label: addonRoomLabel(roomsSpec, line.roomCode) })) ?? [{ code: null, label: "the whole place" }];
}

/** The saved add-on's furnishing label against the rooms it lets, or null when they agree. */
function savedFurnishingRefusal(roomsSpec: unknown, row: any): string | null {
  if (!row?.furnished) return null;
  if (row.furnished === "UNFURNISHED") return NEVER_UNFURNISHED;
  return furnishingInventoryRefusal(roomsSpec, row.furnished, addonLines(row)?.map(line => line.roomCode), row.residencyRules?.monthlyAmenities);
}

async function heldLeases(db: any, propertyId: number) {
  return db.tenancy.findMany({ where: { propertyId, status: { in: TENANCY_DATE_HOLD_STATUSES } }, select: { id: true, roomCode: true } });
}

/** Owner's view of the add-on (or null when there is none). */
export function addonView(row: any) {
  if (!row || row.kind !== "ADDON") return null;
  return {
    status: row.addonStatus as AddonStatus,
    note: row.addonNote ?? null,
    reviewedAt: row.addonReviewedAt ?? null,
    roomCode: row.roomCode ?? null,
    maxLeases: row.maxLeases,
    /** Every unit type let by the month; null = the whole place. */
    rooms: addonLines(row),
    turnoverDays: row.turnoverDays,
    monthlyPriority: Boolean(row.monthlyPriority),
    terms: rowToTerms(row),
    bookingsOpen: longStayOpen(),
  };
}

/** Saves the add-on as a draft, or edits an existing one (section 16.3). */
export async function saveAddon(db: any, property: PropertyRow, ownerId: number, input: z.infer<typeof addonSaveSchema>) {
  const refusal = await addonEligibilityRefusal(db, property, ownerId);
  if (refusal) throw new LongStayListingError(refusal, refusal === "Not found" ? 404 : 403);
  const lines = inputLines(input);
  const roomRefusal = addonLinesRefusal(property.roomsSpec, lines);
  if (roomRefusal) throw new LongStayListingError(roomRefusal);
  const terms = parseLongStayTerms(input.terms);
  if (terms.residencyRules?.useBedroomCapacity !== undefined) {
    throw new LongStayListingError("Set the occupancy limit directly for a monthly add-on.");
  }
  if (terms.furnished === "UNFURNISHED") throw new LongStayListingError(NEVER_UNFURNISHED);
  const furnishingRefusal = furnishingInventoryRefusal(property.roomsSpec, terms.furnished, lines?.map(line => line.roomCode), terms.residencyRules?.monthlyAmenities);
  // A draft can be saved unfinished: sending it to NoLSAF asks again. One already approved cannot.
  const saved = furnishingRefusal ? await db.longStayListing.findUnique({ where: { propertyId: property.id }, select: { kind: true, addonStatus: true } }) : null;
  if (furnishingRefusal && saved?.kind === "ADDON" && ["APPROVED", "PAUSED"].includes(saved.addonStatus)) throw new LongStayListingError(furnishingRefusal);
  const targets = new Set<string | null>(lines ? lines.map(line => line.roomCode) : [null]);
  for (const group of terms.residencyRules?.monthlyAmenities ?? []) {
    if (!targets.delete(group.roomCode)) throw new LongStayListingError("Choose amenities only once per monthly unit type.");
  }
  const photosInput = monthlyPhotosInputRefusal(property, lines ? lines.map(line => line.roomCode) : [null], terms.residencyRules?.monthlyPhotos);
  if (photosInput) throw new LongStayListingError(photosInput);
  // A type's own rent follows the same rules as the add-on's rent.
  for (const line of lines ?? []) {
    if (line.monthlyRent != null) parseLongStayTerms({ ...(input.terms as object), monthlyRent: line.monthlyRent });
  }

  const existing = await db.longStayListing.findUnique({ where: { propertyId: property.id } });
  if (existing && existing.kind !== "ADDON") throw new LongStayListingError("This listing already rents by the month only.", 409);
  assertNotInReview(existing);
  if (existing) {
    const heldRefusal = heldLeasesRefusal(property.roomsSpec, await heldLeases(db, property.id), lines);
    if (heldRefusal) throw new LongStayListingError(heldRefusal, 409);
  }
  const data = {
    ...termsToRow(terms),
    kind: "ADDON",
    // roomCode and maxLeases mirror the first type, for readers of one type.
    roomCode: lines?.[0]?.roomCode ?? null,
    maxLeases: lines?.[0]?.maxLeases ?? 1,
    addonRooms: lines ? lines : Prisma.DbNull,
    turnoverDays: clampTurnover(input.turnoverDays),
    monthlyPriority: input.monthlyPriority,
  };
  let addonStatus: AddonStatus = existing?.addonStatus ?? "DRAFT";
  if (existing && ["APPROVED", "PAUSED"].includes(existing.addonStatus) && reviewFingerprint(existing) !== reviewFingerprint(data)) {
    // New money terms or a different room: NoLSAF reviews again before new reservations.
    addonStatus = "PENDING";
    const rulesRefusal = addonLivingRulesRefusal(data.residencyRules) ?? monthlyPhotosRefusal(monthlyHomes(property.roomsSpec, data), terms.residencyRules?.monthlyPhotos);
    if (rulesRefusal) throw new LongStayListingError(rulesRefusal);
  }
  if (addonStatus === "REJECTED") addonStatus = "DRAFT";
  const row = existing
    ? await db.longStayListing.update({ where: { propertyId: property.id }, data: { ...data, addonStatus } })
    : await db.longStayListing.create({ data: { propertyId: property.id, ...data, addonStatus } });
  // A new turnover length moves the holds of running leases at once.
  if (existing && existing.turnoverDays !== data.turnoverDays) await resyncLeases(db, property.id);
  return { row, resubmitted: Boolean(existing && addonStatus === "PENDING" && existing.addonStatus !== "PENDING") };
}

/**
 * While NoLSAF reviews an add-on it is locked, so the reviewer approves
 * exactly what they read. The owner withdraws it (back to DRAFT) to edit.
 */
function assertNotInReview(row: any) {
  if (row?.kind === "ADDON" && row.addonStatus === "PENDING") {
    throw new LongStayListingError("This is with NoLSAF for review. Withdraw it from review to make changes.", 409);
  }
}

/** PENDING -> DRAFT: the owner takes it back from review to edit it. */
export async function withdrawAddon(db: any, property: PropertyRow, ownerId: number) {
  if (property.ownerId !== ownerId) throw new LongStayListingError("Not found", 404);
  const row = await db.longStayListing.findUnique({ where: { propertyId: property.id } });
  if (!row || row.kind !== "ADDON") throw new LongStayListingError("This listing does not rent by the month.", 404);
  if (row.addonStatus !== "PENDING") throw new LongStayListingError("This is not with NoLSAF for review.", 409);
  const done = await db.longStayListing.updateMany({ where: { propertyId: property.id, addonStatus: "PENDING" }, data: { addonStatus: "DRAFT" } });
  if (done.count !== 1) throw new LongStayListingError("NoLSAF decided on it a moment ago. Refresh to see the decision.", 409);
}

/** Turnover days and monthly priority: the owner's to change without review. */
export async function updateAddonSettings(db: any, property: PropertyRow, ownerId: number, input: z.infer<typeof addonSettingsSchema>) {
  if (property.ownerId !== ownerId) throw new LongStayListingError("Not found", 404);
  const existing = await db.longStayListing.findUnique({ where: { propertyId: property.id } });
  if (!existing || existing.kind !== "ADDON") throw new LongStayListingError("This listing does not rent by the month.", 404);
  assertNotInReview(existing);
  const data: Record<string, unknown> = {};
  if (input.turnoverDays !== undefined) data.turnoverDays = clampTurnover(input.turnoverDays);
  if (input.monthlyPriority !== undefined) data.monthlyPriority = input.monthlyPriority;
  const row = await db.longStayListing.update({ where: { propertyId: property.id }, data });
  if (data.turnoverDays !== undefined && data.turnoverDays !== existing.turnoverDays) await resyncLeases(db, property.id);
  return row;
}

async function resyncLeases(db: any, propertyId: number) {
  for (const t of await heldLeases(db, propertyId)) await syncLeaseBlock(db, t.id, todayInEat(), true);
  const ended = await db.tenancy.findMany({ where: { propertyId, status: "ENDED", OR: [{ endedAt: { gte: new Date(addDays(todayInEat(), -MAX_TURNOVER_DAYS)) } }, { endedAt: null, endDate: { gte: new Date(addDays(todayInEat(), -MAX_TURNOVER_DAYS)) } }] }, select: { id: true } });
  for (const t of ended) await syncLeaseBlock(db, t.id, todayInEat(), true);
}

/** DRAFT or REJECTED -> PENDING: ask NoLSAF to review. */
export async function submitAddon(db: any, property: PropertyRow, ownerId: number) {
  const refusal = await addonEligibilityRefusal(db, property, ownerId);
  if (refusal) throw new LongStayListingError(refusal, refusal === "Not found" ? 404 : 403);
  const row = await db.longStayListing.findUnique({ where: { propertyId: property.id } });
  if (!row || row.kind !== "ADDON") throw new LongStayListingError("Add the monthly terms first.", 404);
  if (row.currency !== "TZS") throw new LongStayListingError("Update the monthly terms to TZS before submitting.", 409);
  if (!["DRAFT", "REJECTED"].includes(row.addonStatus)) throw new LongStayListingError("This is already with NoLSAF or on sale.", 409);
  const roomRefusal = addonLinesRefusal(property.roomsSpec, addonLines(row));
  if (roomRefusal) throw new LongStayListingError(roomRefusal);
  const furnishingRefusal = savedFurnishingRefusal(property.roomsSpec, row);
  if (furnishingRefusal) throw new LongStayListingError(furnishingRefusal);
  const rulesRefusal = addonLivingRulesRefusal(row.residencyRules) ?? monthlyPhotosRefusal(monthlyHomes(property.roomsSpec, row), row.residencyRules?.monthlyPhotos);
  if (rulesRefusal) throw new LongStayListingError(rulesRefusal);
  const done = await db.longStayListing.updateMany({ where: { propertyId: property.id, addonStatus: row.addonStatus }, data: { addonStatus: "PENDING", addonNote: null } });
  if (done.count !== 1) throw new LongStayListingError("This changed a moment ago. Refresh and try again.", 409);
}

/**
 * The owner turns monthly renting off (16.10). Refused while a lease holds
 * dates (accepted onwards); open reservations are closed with a reason.
 * Returns the tenants of closed reservations, to tell them.
 */
export async function turnOffAddon(db: any, property: PropertyRow, ownerId: number): Promise<number[]> {
  if (property.ownerId !== ownerId) throw new LongStayListingError("Not found", 404);
  const row = await db.longStayListing.findUnique({ where: { propertyId: property.id } });
  if (!row || row.kind !== "ADDON") throw new LongStayListingError("This listing does not rent by the month.", 404);
  const held = await heldLeases(db, property.id);
  if (held.length) throw new LongStayListingError("A lease is running or about to start. Monthly renting can be turned off once every lease has ended.", 409);
  const open = await db.tenancy.findMany({ where: { propertyId: property.id, status: "OFFERED" } });
  const told: number[] = [];
  for (const t of open) {
    try {
      await moveTenancy(db, t, "CANCELLED", "LANDLORD", ownerId, { cancelledAt: new Date(), cancelledBy: "LANDLORD", cancelReason: "The landlord stopped renting this home by the month." }, { reason: "ADDON_OFF" });
      told.push(t.tenantId);
    } catch {
      throw new LongStayListingError("A reservation changed. Refresh before turning off monthly renting.", 409);
    }
  }
  await db.longStayListing.delete({ where: { propertyId: property.id } });
  return told;
}

// ---------- Public listing page ----------

/**
 * What a visitor sees of an approved add-on: the monthly terms, the room let
 * monthly, and the earliest move-in the shared calendar allows (a guide: the
 * landlord's confirm checks the exact dates again under the lock).
 */
export async function publicAddonOffer(db: any, propertyId: number, row: any, roomsSpec: unknown, today = todayInEat()) {
  const view = publicLongStayView(row, [], today);
  if (!view) return null;
  const [rates, inspection] = await Promise.all([currentLongStayRates(db), publicInspectionReport(db, propertyId, today)]);
  const from = [view.availableFrom ?? today, addDays(today, 2)].sort().pop() as string;
  const terms = LONG_STAY_TERM_MONTHS.filter(m => m >= view.minTermMonths && m <= (view.maxTermMonths ?? 24));
  const roomOptions = addonRoomOptions(roomsSpec);

  // One offer per unit type let by the month (or one for the whole place), each on its own share of the calendar.
  const offer = async (line: AddonLine | null) => {
    const lineView = termsForLine(view, line);
    if (line?.monthlyRent) lineView.depositAmount = depositForRent(lineView, rentForTerm(lineView, lineView.minTermMonths));
    const startsByTerm = await leaseStartsByTerm(db, {
      propertyId, roomCode: line?.roomCode ?? null, maxLeases: line?.maxLeases ?? 1,
    }, roomsSpec, from, addDays(today, MAX_DAYS_TO_MOVE_IN), terms, row.turnoverDays ?? 0);
    const earliest = startsByTerm[view.minTermMonths]?.[0] ?? null;
    const room = line ? roomOptions.find((o) => o.code === line.roomCode) ?? null : null;
    return {
      monthlyRent: lineView.monthlyRent,
      depositAmount: lineView.depositAmount,
      startsByTerm,
      availableFrom: earliest,
      availableNow: earliest === addDays(today, 2) || earliest === today,
      reserved: earliest == null,
      // How many of this room or unit the listing has, and how many may be let by the month at once.
      room: room ? { code: room.code, label: room.label, total: room.rooms, monthly: Math.min(room.rooms, line!.maxLeases) } : null,
      minimumLeasePrice: publicLongStayPrice(lineView, rates),
      open: longStayOpen() && Boolean(inspection.inspected) && earliest != null,
    };
  };
  const lines = addonLines(row);
  const options = lines ? await Promise.all(lines.map(offer)) : [await offer(null)];
  // The first type that can start soonest leads; every type is in options for the visitor to pick.
  const lead = options.find((o) => o.open) ?? options[0];
  return {
    ...view,
    ...lead,
    wholePlace: !lines,
    options,
    inspected: inspection.inspected,
    inspectionReport: inspection.report,
  };
}

// ---------- Admin review ----------

export async function reviewAddon(db: any, propertyId: number, action: "APPROVE" | "REJECT" | "PAUSE" | "RESUME", note: string | null, now = new Date()) {
  const row = await db.longStayListing.findUnique({ where: { propertyId } });
  if (!row || row.kind !== "ADDON") throw new LongStayListingError("This listing has no monthly add-on.", 404);
  if (["APPROVE", "RESUME"].includes(action) && row.currency !== "TZS") throw new LongStayListingError("The owner must enter monthly prices in TZS.", 409);
  const from: Record<typeof action, string[]> = { APPROVE: ["PENDING"], REJECT: ["PENDING"], PAUSE: ["APPROVED"], RESUME: ["PAUSED"] };
  const to: Record<typeof action, AddonStatus> = { APPROVE: "APPROVED", REJECT: "REJECTED", PAUSE: "PAUSED", RESUME: "APPROVED" };
  if (!from[action].includes(row.addonStatus)) throw new LongStayListingError(`This add-on is ${String(row.addonStatus).toLowerCase()}.`, 409);
  if ((action === "REJECT" || action === "PAUSE") && !note) throw new LongStayListingError("Give the owner a reason (at least 5 characters).");
  if (action === "APPROVE" || action === "RESUME") {
    if (!longStayOpen()) throw new LongStayListingError("Long stays are not open yet (LONG_STAY_OPEN).", 409);
    const property = await db.property.findUnique({ where: { id: propertyId }, select: { id: true, ownerId: true, type: true, status: true, rentalMode: true, roomsSpec: true, services: true } });
    const refusal = property ? await addonEligibilityRefusal(db, property, property.ownerId) : "Not found";
    if (refusal || !property) throw new LongStayListingError(refusal || "Not found", 409);
    const required = monthlyChecks({ ...property, longStayListing: row });
    if (required.length) {
      const latest = await db.longStayInspection.findFirst({
        where: { propertyId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { status: true, validUntil: true, checklist: true },
      });
      if (!inspectionCurrent(latest, todayInEat(now)) || !coversMonthlyChecks(latest.checklist, required)) {
        throw new LongStayListingError("A Sales Partner must verify every new monthly amenity and NoLSAF must pass the report before approval. Open the inspection section.", 409);
      }
    }
    const roomRefusal = addonLinesRefusal(property.roomsSpec, addonLines(row));
    if (roomRefusal) throw new LongStayListingError(roomRefusal, 409);
    const furnishingRefusal = savedFurnishingRefusal(property.roomsSpec, row);
    if (furnishingRefusal) throw new LongStayListingError(furnishingRefusal, 409);
    // One that was on sale before photos were asked for can still resume.
    const photosRefusal = action === "APPROVE" ? monthlyPhotosRefusal(monthlyHomes(property.roomsSpec, row), row.residencyRules?.monthlyPhotos) : null;
    if (photosRefusal) throw new LongStayListingError(`Send it back to the owner. ${photosRefusal}`, 409);
  }
  const done = await db.longStayListing.updateMany({
    where: { propertyId, addonStatus: row.addonStatus, updatedAt: row.updatedAt },
    data: { addonStatus: to[action], addonNote: action === "APPROVE" || action === "RESUME" ? null : note, addonReviewedAt: now },
  });
  if (done.count !== 1) throw new LongStayListingError("This changed a moment ago. Refresh and try again.", 409);
  return { from: row.addonStatus as AddonStatus, to: to[action] };
}
