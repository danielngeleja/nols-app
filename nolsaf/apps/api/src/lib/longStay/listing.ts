/**
 * Long-stay listing rules (docs/LONG_STAY_RENTALS.md sections 3.1 and 12,
 * decisions 7 to 9). Shared by the owner listing save/submit handlers, the
 * owner long-stay routes and admin approval, so the rules live in one place:
 *
 *  - only a landlord an admin switched on (and not paused) may use LONG_STAY;
 *  - only home types may rent long stay;
 *  - the monthly terms are validated here and nowhere else;
 *  - a listing cannot leave long stay while a tenancy on it is still open.
 */
import { Prisma } from "@prisma/client";
import { effectiveRoomSelectionCode, roomsSpecEntries, roomTypeNameFor } from "../roomSelectionCode.js";
import { AVAILABILITY_BLOCKING_BOOKING_STATUSES } from "../bookingStatus.js";
import { longStayUnitPhotoRefusal } from "../photoAreas.js";
import { z } from "zod";
import {
  computeLongStayQuote,
  isLongStayPropertyType,
  LONG_STAY_CURRENCIES,
  LONG_STAY_MAX_TERM_MONTHS,
  LONG_STAY_TERM_MONTHS,
  LongStayQuoteError,
  normalizeLongStayRates,
} from "./fees.js";
import { isTerminalTenancyStatus, isTenancyStatus, RESERVATION_HOLD_STATUSES, TENANCY_DATE_HOLD_STATUSES } from "./tenancyState.js";

export const RENTAL_MODES = ["NIGHTLY", "LONG_STAY"] as const;
export type RentalMode = (typeof RENTAL_MODES)[number];

export class LongStayListingError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "LongStayListingError";
  }
}

/** Today's default rates from SystemSetting (a tenancy snapshots its own). */
export async function currentLongStayRates(db: any) {
  const row = await db.systemSetting.findUnique({
    where: { id: 1 },
    select: { longStayLandlordPercent: true, longStayTenantPercent: true, longStayLandlordCapMonths: true, longStayTenantCapMonths: true },
  }).catch(() => null);
  return normalizeLongStayRates({
    landlordPercent: row?.longStayLandlordPercent,
    tenantPercent: row?.longStayTenantPercent,
    landlordCapMonths: row?.longStayLandlordCapMonths,
    tenantCapMonths: row?.longStayTenantCapMonths,
  });
}

// ---------- Landlord switch ----------

export type LandlordGate = { granted: boolean; paused: boolean; pauseReason: string | null; enabledAt: Date | null };

export async function landlordGate(db: any, userId: number): Promise<LandlordGate> {
  const row = await db.longStayLandlordGrant.findUnique({
    where: { userId },
    select: { enabledAt: true, pausedAt: true, pauseReason: true },
  });
  return {
    granted: Boolean(row),
    paused: Boolean(row?.pausedAt),
    pauseReason: row?.pauseReason ?? null,
    enabledAt: row?.enabledAt ?? null,
  };
}

export function landlordGateRefusal(gate: LandlordGate): string | null {
  if (!gate.granted) return "Long stays are not switched on for your account. Ask NoLSAF to switch them on.";
  if (gate.paused) return `Long stays are paused for your account${gate.pauseReason ? `: ${gate.pauseReason}` : ""}. Contact NoLSAF.`;
  return null;
}

/**
 * May an assisted listing (a Sales Partner editing for the owner) save
 * long-stay terms right now? Yes when the owner is switched on, or while the
 * partner's request for this listing is waiting (docs/LONG_STAY_RENTALS.md
 * section 15). Submitting still needs the switch: longStaySubmitRefusal.
 */
export async function assistedLongStayDraftRefusal(db: any, propertyId: number | null, ownerUserId: number): Promise<string | null> {
  const gate = await landlordGate(db, ownerUserId);
  if (gate.paused) return `Long stays are paused for this owner${gate.pauseReason ? `: ${gate.pauseReason}` : ""}. Contact NoLSAF.`;
  if (gate.granted) return null;
  const assisted = propertyId != null
    ? await db.salesAssistedListing.findUnique({ where: { propertyId }, select: { id: true } })
    : null;
  const pending = assisted
    ? await db.longStayAccessRequest.findFirst({ where: { assistedListingId: assisted.id, status: "PENDING" }, select: { id: true } }).catch(() => null)
    : null;
  if (pending) return null;
  return "Long stay is not switched on for this owner yet. Use \"Request long stay\" on this listing and NoLSAF will review it.";
}

// ---------- Terms ----------

// Shared with the owner form. These are physical features, separate from who pays each bill.
export const MONTHLY_AMENITIES = {
  "Water and power": ["Running water", "Water tank", "Borehole", "Own water meter", "Own LUKU meter", "Backup generator", "Solar power", "Fibre internet ready"],
  "Kitchen and dining": ["Private kitchen", "Kitchenette", "Stove", "Oven", "Refrigerator", "Freezer", "Microwave", "Kitchen cupboards", "Sink and worktop", "Dining table"],
  "Living and storage": ["Sitting room", "Dining area", "Balcony", "Store room", "Laundry area", "Servant quarter (DSQ)", "Private entrance", "Garden or courtyard", "Beds and mattresses", "Sofa set", "Wardrobes", "Curtains", "Washing machine", "TV", "Air conditioning", "Ceiling fans", "Water heater", "Mosquito nets"],
  "Security": ["Gated compound", "CCTV", "Burglar bars", "Electric fence", "Alarm system"],
  "Access and services": ["All-weather road", "Near public transport", "Near shops", "Rubbish collection"],
};
const monthlyItems = new Set(Object.values(MONTHLY_AMENITIES).flat());

const UTILITY = z.enum(["INCLUDED", "TENANT"]);
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Today in Dar es Salaam as YYYY-MM-DD (API hosts run UTC). */
export function todayInEat(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const DISCOUNT = z.coerce.number().int().min(1).max(30);
const BILL = z.coerce.number().int("Enter bill estimates in whole TZS.").min(0).max(100_000_000);

export const longStayTermsSchema = z.object({
  monthlyRent: z.coerce.number().positive(),
  currency: z.enum(LONG_STAY_CURRENCIES).refine((currency): boolean => currency === "TZS", "Enter monthly rent in TZS for new long stays."),
  minTermMonths: z.coerce.number().int().refine((n) => (LONG_STAY_TERM_MONTHS as readonly number[]).includes(n), "Minimum term must be 3, 6 or 12 months."),
  maxTermMonths: z.coerce.number().int().max(LONG_STAY_MAX_TERM_MONTHS).nullable().optional(),
  upfrontMonths: z.coerce.number().int().min(1),
  furnished: z.enum(["FURNISHED", "SEMI", "UNFURNISHED"]),
  utilities: z.object({
    water: UTILITY,
    electricity: UTILITY,
    internet: UTILITY,
    security: UTILITY,
    serviceCharge: UTILITY,
  }).strict(),
  securityDepositMonths: z.coerce.number().refine((n) => [0, 0.5, 1, 2].includes(n), "Choose no deposit, half a month, one month, or two months."),
  securityDepositAmount: z.number().int().positive().max(400_000_000).nullable().optional(),
  noticePeriodDays: z.coerce.number().int().min(14).max(90),
  balanceMethods: z.array(z.enum(["BANK", "MOBILE_MONEY"])).min(1).max(2),
  residencyRules: z.object({
    petsAllowed: z.boolean(),
    maxOccupants: z.coerce.number().int().min(1),
    useBedroomCapacity: z.boolean().optional(),
    // Living rules of a monthly add-on (section 16). A monthly home keeps its
    // own in services.houseRules; an add-on cannot, because the nightly listing
    // shares those with its guests. Read through livingRulesFor().
    monthlyAmenities: z.array(z.object({
      roomCode: z.string().trim().min(1).max(60).nullable(),
      items: z.array(z.string().refine(item => monthlyItems.has(item), "Choose a listed monthly amenity."))
        .min(1).max(monthlyItems.size).refine(items => new Set(items).size === items.length, "Choose each amenity once."),
    }).strict()).max(20).optional(),
    smokingPolicy: z.enum(["outside", "none", "allowed"]).nullable().optional(),
    overnightGuests: z.enum(["allowed", "limited", "none"]).nullable().optional(),
    overnightNights: z.coerce.number().int().min(1).max(30).nullable().optional(),
    quietHours: z.string().trim().max(40).nullable().optional(),
    other: z.string().trim().max(300).nullable().optional(),
  }).strict().refine(rules => rules.useBedroomCapacity !== undefined || rules.maxOccupants <= 30, {
    path: ["maxOccupants"], message: "Enter up to 30 occupants.",
  }).nullable().optional(),
  availableFrom: z.string().regex(ISO_DAY, "Use a date like 2027-01-01."),
  /** Percent off the monthly rent for leases of 6+ and 12+ months (1 to 30). */
  discounts: z.object({ m6: DISCOUNT.nullable().optional(), m12: DISCOUNT.nullable().optional() }).strict().nullable().optional(),
  /** What the tenant should expect to pay a month for each bill they pay themselves (a guide, never charged). */
  billEstimates: z.object({
    water: BILL.nullable().optional(),
    electricity: BILL.nullable().optional(),
    internet: BILL.nullable().optional(),
    security: BILL.nullable().optional(),
    serviceCharge: BILL.nullable().optional(),
  }).strict().nullable().optional(),
}).strict().superRefine((t, ctx) => {
  if (t.discounts?.m6 && t.discounts?.m12 && t.discounts.m12 < t.discounts.m6) {
    ctx.addIssue({ code: "custom", path: ["discounts"], message: "The 12-month discount cannot be smaller than the 6-month one." });
  }
  if (t.maxTermMonths != null && t.maxTermMonths < t.minTermMonths) {
    ctx.addIssue({ code: "custom", path: ["maxTermMonths"], message: "The longest term cannot be shorter than the minimum term." });
  }
  if (t.upfrontMonths > t.minTermMonths) {
    ctx.addIssue({ code: "custom", path: ["upfrontMonths"], message: "Months paid up front cannot be more than the minimum term." });
  }
  if (t.securityDepositAmount != null) {
    if (t.securityDepositMonths !== 0) ctx.addIssue({ code: "custom", path: ["securityDepositMonths"], message: "Choose either a rent-based deposit or a custom TZS amount." });
    if (t.securityDepositAmount > Math.round(rentForTerm(t, t.minTermMonths) * 2)) ctx.addIssue({ code: "custom", path: ["securityDepositAmount"], message: "A custom deposit cannot exceed two months of rent." });
  }
  // Rent format and size follow the same rules a tenancy quote uses.
  try {
    computeLongStayQuote({ monthlyRent: t.monthlyRent, termMonths: t.minTermMonths, upfrontMonths: Math.min(t.upfrontMonths, t.minTermMonths), currency: t.currency });
  } catch (error) {
    if (error instanceof LongStayQuoteError) ctx.addIssue({ code: "custom", path: ["monthlyRent"], message: error.message });
    else throw error;
  }
});

export type LongStayTerms = z.infer<typeof longStayTermsSchema>;

/** Parses terms and checks the move-in window against today. */
export function parseLongStayTerms(input: unknown, today = todayInEat()): LongStayTerms {
  const parsed = longStayTermsSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new LongStayListingError(issue?.message || "The long-stay terms are not valid.");
  }
  const data = parsed.data;
  // Estimates only make sense for bills the tenant pays; drop the rest and empty values.
  const estimates = Object.fromEntries(Object.entries(data.billEstimates ?? {}).filter(([key, v]) => v != null && v > 0 && (data.utilities as any)[key] === "TENANT"));
  const discounts = { m6: data.discounts?.m6 ?? null, m12: data.discounts?.m12 ?? null };
  const terms = {
    ...data,
    balanceMethods: Array.from(new Set(data.balanceMethods)),
    discounts: discounts.m6 || discounts.m12 ? discounts : null,
    billEstimates: Object.keys(estimates).length ? estimates : null,
  };
  if (terms.availableFrom < today) throw new LongStayListingError("Available from cannot be in the past.");
  if (terms.availableFrom > addDays(today, 365)) throw new LongStayListingError("Available from must be within the next 12 months.");
  return terms;
}

/** Shape stored in long_stay_listing, ready for create/update. */
export function termsToRow(terms: LongStayTerms) {
  return {
    monthlyRent: terms.monthlyRent,
    currency: terms.currency,
    minTermMonths: terms.minTermMonths,
    maxTermMonths: terms.maxTermMonths ?? null,
    upfrontMonths: terms.upfrontMonths,
    furnished: terms.furnished,
    utilities: terms.utilities,
    securityDepositMonths: terms.securityDepositMonths,
    securityDepositAmount: terms.securityDepositAmount ?? null,
    noticePeriodDays: terms.noticePeriodDays,
    balanceMethods: terms.balanceMethods,
    residencyRules: terms.residencyRules ?? null,
    availableFrom: new Date(`${terms.availableFrom}T00:00:00Z`),
    discounts: terms.discounts ?? null,
    billEstimates: terms.billEstimates ?? null,
  };
}

/** The long-stay discount, in percent, a lease of this many months gets (or 0). */
export function discountForTerm(terms: Pick<LongStayTerms, "discounts">, termMonths: number): number {
  const d = terms.discounts;
  if (!d) return 0;
  if (termMonths >= 12) return d.m12 ?? d.m6 ?? 0;
  if (termMonths >= 6) return d.m6 ?? 0;
  return 0;
}

/**
 * The monthly rent a lease of this length pays: the listed rent less its
 * discount, rounded to the currency (TZS whole shillings, USD cents).
 */
export function rentForTerm(terms: Pick<LongStayTerms, "monthlyRent" | "currency" | "discounts">, termMonths: number): number {
  return applyDiscount(terms.monthlyRent, terms.currency, discountForTerm(terms, termMonths));
}

export function depositForRent(terms: Pick<LongStayTerms, "securityDepositMonths" | "securityDepositAmount">, monthlyRent: number): number {
  return terms.securityDepositAmount == null ? Math.round(monthlyRent * terms.securityDepositMonths) : terms.securityDepositAmount;
}

export function quoteLongStayTerm(
  terms: Pick<LongStayTerms, "monthlyRent" | "currency" | "discounts" | "upfrontMonths">,
  termMonths: number,
  rates: Awaited<ReturnType<typeof currentLongStayRates>>,
) {
  return computeLongStayQuote({
    monthlyRent: rentForTerm(terms, termMonths),
    termMonths,
    upfrontMonths: Math.min(terms.upfrontMonths, termMonths),
    currency: terms.currency,
    rates,
  });
}

export function publicLongStayPrice(terms: NonNullable<ReturnType<typeof publicLongStayView>>, rates: Awaited<ReturnType<typeof currentLongStayRates>>) {
  try {
    const { monthlyRent, tenantFee, bookingAmount, balanceDue, upfrontMonths } = quoteLongStayTerm(terms, terms.minTermMonths, rates);
    return { monthlyRent, tenantFee, bookingAmount, balanceDue, upfrontMonths };
  } catch (error) {
    if (error instanceof LongStayQuoteError) return null;
    throw error;
  }
}

/** A rent less a percent, rounded to the currency's smallest unit. */
export function applyDiscount(monthlyRent: number, currency: string, percent: number): number {
  const scale = String(currency).toUpperCase() === "TZS" ? 1 : 100;
  const minor = Math.round(monthlyRent * scale);
  return Math.round((minor * (100 - Math.max(0, Math.min(30, percent || 0)))) / 100) / scale;
}

/** Public/owner view of a stored row (dates as YYYY-MM-DD, decimals as numbers). */
export function rowToTerms(row: any): LongStayTerms | null {
  if (!row) return null;
  return {
    monthlyRent: Number(row.monthlyRent),
    currency: row.currency,
    minTermMonths: row.minTermMonths,
    maxTermMonths: row.maxTermMonths ?? null,
    upfrontMonths: row.upfrontMonths,
    furnished: row.furnished,
    utilities: row.utilities,
    securityDepositMonths: row.securityDepositMonths,
    securityDepositAmount: row.securityDepositAmount ?? null,
    noticePeriodDays: row.noticePeriodDays,
    balanceMethods: row.balanceMethods,
    residencyRules: row.residencyRules ?? null,
    availableFrom: new Date(row.availableFrom).toISOString().slice(0, 10),
    discounts: row.discounts ?? null,
    billEstimates: row.billEstimates ?? null,
  } as LongStayTerms;
}

/**
 * What a visitor sees of a long-stay home: the terms and the earliest move-in.
 * Balance methods stay private until a lease is offered.
 */
export function publicLongStayView(row: any, tenancies: Array<{ status: string; endDate: Date | null }>, today = todayInEat()) {
  const terms = rowToTerms(row);
  if (!terms) return null;
  // A reserved or let home is free again the day its tenancy ends.
  const busyUntil = tenancies
    .filter((t) => TENANCY_DATE_HOLD_STATUSES.includes(t.status))
    .map((t) => (t.endDate ? new Date(t.endDate).toISOString().slice(0, 10) : "9999-12-31"))
    .sort()
    .pop();
  const earliest = [terms.availableFrom, today, busyUntil].filter(Boolean).sort().pop() as string;
  const reserved = tenancies.some((t) => RESERVATION_HOLD_STATUSES.includes(t.status));
  return {
    monthlyRent: terms.monthlyRent,
    currency: terms.currency,
    minTermMonths: terms.minTermMonths,
    maxTermMonths: terms.maxTermMonths ?? null,
    upfrontMonths: terms.upfrontMonths,
    furnished: terms.furnished,
    utilities: terms.utilities,
    securityDepositMonths: terms.securityDepositMonths,
    securityDepositAmount: terms.securityDepositAmount ?? null,
    noticePeriodDays: terms.noticePeriodDays,
    residencyRules: terms.residencyRules ?? null,
    discounts: terms.discounts ?? null,
    billEstimates: terms.billEstimates ?? null,
    depositAmount: depositForRent(terms, rentForTerm(terms, terms.minTermMonths)),
    availableFrom: earliest === "9999-12-31" ? null : earliest,
    availableNow: !reserved && earliest === today,
    reserved,
  };
}

// ---------- Applying a rental mode to a listing ----------

/** Nightly bookings on this home that hold dates from today on (unpaid, confirmed or in house). */
export async function upcomingNightlyBookings(db: any, propertyId: number, now = new Date()): Promise<number> {
  return db.booking.count({ where: { propertyId, status: { in: ["NEW", ...AVAILABILITY_BLOCKING_BOOKING_STATUSES] }, checkOut: { gt: now } } });
}

/** A whole-place add-on must not consume a single room's inventory. */
export function wholeHomeRefusal(spec: unknown): string | null {
  return roomsSpecEntries(spec).some((r: any) => r?.bookingMode !== "ENTIRE_UNIT" || r?.unitStyle === "UNIT")
    ? "Choose which rooms or units are available monthly." : null;
}

const SUPPLIED_FURNISHINGS = new Set([
  "sofa set", "dining table", "freestanding wardrobe", "curtains", "washing machine", "tv", "mosquito nets",
  "stove", "oven", "refrigerator", "freezer", "microwave", "wardrobes", "wardrobe", "table", "chair", "desk",
  "couches", "blackout curtains", "bedside lamps", "flat screen tv", "mini fridge", "coffee maker", "electric kettle",
  "iron", "ps station", "clothes rack", "cookware", "dishes and cutlery",
]);

/** The furnished label must agree with the beds the tenant will actually receive. */
export function furnishingInventoryRefusal(spec: unknown, furnishing: LongStayTerms["furnished"], roomCodes?: Array<string | null>): string | null {
  const selected = roomCodes && roomCodes.some(code => code != null)
    ? roomsSpecEntries(spec).filter((room: any) => roomCodes.includes(effectiveRoomSelectionCode(room)))
    : roomsSpecEntries(spec);
  for (const room of selected as any[]) {
    const bedrooms = Array.isArray(room?.bedrooms) && room.bedrooms.length ? room.bedrooms : [room];
    const anyBeds = [room, ...bedrooms].some((bedroom: any) => ["twin", "full", "queen", "king"].some(key => Number(bedroom?.beds?.[key]) > 0));
    if (furnishing === "UNFURNISHED" && anyBeds) return "An unfurnished monthly home cannot list supplied beds. Remove the beds or choose semi-furnished.";
    for (const bedroom of bedrooms) {
      const hasBed = ["twin", "full", "queen", "king"].some(key => Number(bedroom?.beds?.[key]) > 0);
      if (furnishing === "FURNISHED" && !hasBed) return "A furnished monthly home needs a supplied bed in every bedroom.";
    }
    const items = [...(Array.isArray(room?.otherAmenities) ? room.otherAmenities : []), ...(Array.isArray(room?.amenities) ? room.amenities : [])];
    if (!anyBeds && items.includes("Beds and mattresses")) return "Remove 'Beds and mattresses' from the amenities when no beds are supplied.";
    if (furnishing === "SEMI" && !anyBeds && !items.some(item => typeof item === "string" && SUPPLIED_FURNISHINGS.has(item.trim().toLowerCase()))) return "A semi-furnished home needs at least one listed bed, piece of furniture or appliance. Otherwise choose unfurnished.";
    if (furnishing === "UNFURNISHED" && items.some(item => ["Sofa set", "Dining table", "Table", "Chair", "Couches"].includes(item))) return "An unfurnished home cannot list supplied seating or tables. Remove those items or choose semi-furnished.";
  }
  return null;
}

type MonthlyLine = { roomCode: string; maxLeases: number; monthlyRent: number; maxOccupants?: number };

function declaredUnitCapacity(room: { bookingMode?: string; bedrooms?: unknown; maxGuestsPerUnit?: unknown } | null): number | null {
  if (!room) return null;
  const valid = (value: number) => Number.isInteger(value) && value >= 1 && value <= 99;
  if (room.bookingMode === "ROOM") {
    const capacity = Number(room.maxGuestsPerUnit);
    return valid(capacity) ? capacity : null;
  }
  if (!Array.isArray(room.bedrooms) || !room.bedrooms.length) return null;
  const capacities = Array.from(room.bedrooms, bedroom => Number(bedroom?.sleeps));
  return capacities.every(valid) ? capacities.reduce((sum, capacity) => sum + capacity, 0) : null;
}

function unitOccupants(terms: LongStayTerms, capacity: number | null): number | undefined {
  const rules = terms.residencyRules;
  if (!rules || rules.useBedroomCapacity === undefined) return undefined;
  if (capacity == null) return rules.maxOccupants;
  return rules.useBedroomCapacity ? capacity : Math.min(capacity, rules.maxOccupants);
}

function syncListingOccupants(spec: unknown, terms: LongStayTerms) {
  const rules = terms.residencyRules;
  if (!rules || rules.useBedroomCapacity === undefined) return;
  const rooms = roomsSpecEntries(spec) as Array<Parameters<typeof declaredUnitCapacity>[0]>;
  const capacities = rooms.map(declaredUnitCapacity).filter((capacity): capacity is number => capacity != null);
  if (!capacities.length || capacities.length !== rooms.length) {
    if (rules.useBedroomCapacity) throw new LongStayListingError("Declare a capacity for every layout or set a manual occupancy limit.");
    if (rules.maxOccupants > 30) throw new LongStayListingError("Enter up to 30 occupants when a layout has no declared capacity.");
    return;
  }
  const largest = Math.max(...capacities);
  rules.maxOccupants = rules.useBedroomCapacity ? largest : Math.min(largest, rules.maxOccupants);
}

// Derive codes and capacity from the same inventory used by the property calendar.
function monthlyLines(spec: unknown, terms: LongStayTerms): MonthlyLine[] {
  const rooms = roomsSpecEntries(spec) as any[];
  if (!rooms.length || (rooms.length === 1 && rooms[0]?.bookingMode === "ENTIRE_UNIT" && rooms[0]?.unitStyle !== "UNIT" && Number(rooms[0]?.roomsCount ?? 1) === 1)) return [];
  const mode = rooms[0]?.bookingMode;
  const seen = new Set<string>();
  const names = new Set<string>();
  return rooms.map(room => {
    if (!room || room.bookingMode !== mode || !(mode === "ROOM" || (mode === "ENTIRE_UNIT" && room.unitStyle === "UNIT"))) {
      throw new LongStayListingError("Choose one booking style for this listing.");
    }
    const roomCode = effectiveRoomSelectionCode(room);
    const name = roomTypeNameFor(room).trim().toLowerCase();
    const maxLeases = Number(room.roomsCount);
    const monthlyRent = Number(room.monthlyRent);
    if (!name || !roomCode || roomCode.length > 60 || seen.has(roomCode.toLowerCase()) || names.has(name)) {
      throw new LongStayListingError("Give each room or apartment type a distinct name and a code of up to 60 characters.");
    }
    seen.add(roomCode.toLowerCase());
    names.add(name);
    if (!Number.isSafeInteger(maxLeases) || maxLeases < 1 || maxLeases > 2147483647) throw new LongStayListingError("Enter a valid number of units.");
    if (!Number.isSafeInteger(monthlyRent) || monthlyRent < 1 || monthlyRent > 200_000_000) throw new LongStayListingError("Enter each monthly rent in whole TZS, up to 200,000,000.");
    try { computeLongStayQuote({ monthlyRent, currency: "TZS", termMonths: terms.minTermMonths, upfrontMonths: Math.min(terms.minTermMonths, terms.upfrontMonths) }); }
    catch { throw new LongStayListingError("Check the monthly price and lease term for " + name + "."); }
    const maxOccupants = unitOccupants(terms, declaredUnitCapacity(room));
    return { roomCode, maxLeases, monthlyRent, ...(maxOccupants === undefined ? {} : { maxOccupants }) };
  });
}
async function hasOpenTenancy(db: any, propertyId: number): Promise<boolean> {
  const rows: Array<{ status: string }> = await db.tenancy.findMany({ where: { propertyId }, select: { status: true } });
  return rows.some((row) => isTenancyStatus(row.status) && !isTerminalTenancyStatus(row.status));
}

export type RentalModeChange = { rentalMode: RentalMode; terms: LongStayTerms | null; lines?: MonthlyLine[] };

const HOME_TYPES_ONLY = "Long stays are for houses, apartments, condos, villas, townhouses and bungalows.";

/**
 * Checks a requested rental mode before anything is written, so a refusal
 * leaves the listing untouched. `propertyId` is null on create.
 *
 * `assisted` is true when a sales partner edits on the owner's behalf: long
 * stay is allowed once the owner is switched on, or while the partner's
 * request is waiting (section 15).
 */
export async function validateRentalMode(db: any, input: {
  propertyId: number | null;
  ownerId: number;
  propertyType: string;
  rentalMode: RentalMode;
  terms: unknown;
  roomsSpec?: unknown;
  assisted: boolean;
}): Promise<RentalModeChange> {
  if (input.rentalMode === "LONG_STAY") {
    const refusal = input.assisted
      ? await assistedLongStayDraftRefusal(db, input.propertyId, input.ownerId)
      : landlordGateRefusal(await landlordGate(db, input.ownerId));
    if (refusal) throw new LongStayListingError(refusal, 403);
    if (!isLongStayPropertyType(input.propertyType)) throw new LongStayListingError(HOME_TYPES_ONLY);
    // An existing nightly home keeps its guests: it can turn monthly only once no nightly stay is still to come.
    if (input.propertyId != null) {
      // A nightly listing with a monthly add-on already rents by the month on its own calendar (section 16).
      const current = await db.longStayListing.findUnique({ where: { propertyId: input.propertyId }, select: { kind: true } });
      if (current?.kind === "ADDON") {
        throw new LongStayListingError("This listing already rents some rooms by the month. Turn off monthly renting on it before making the whole home monthly only.", 409);
      }
      const upcoming = await upcomingNightlyBookings(db, input.propertyId);
      if (upcoming > 0) {
        throw new LongStayListingError(`This home has ${upcoming} nightly ${upcoming === 1 ? "booking" : "bookings"} still to come. It can turn monthly once ${upcoming === 1 ? "that guest has" : "those guests have"} checked out.`, 409);
      }
    }
    // The landlord may choose monthly before the terms are finished; submit still requires them.
    if (input.terms == null) return { rentalMode: "LONG_STAY", terms: null };
    const terms = parseLongStayTerms(input.terms);
    const furnishingRefusal = furnishingInventoryRefusal(input.roomsSpec, terms.furnished);
    if (furnishingRefusal) throw new LongStayListingError(furnishingRefusal);
    for (const room of roomsSpecEntries(input.roomsSpec) as Array<{ roomType?: string; roomImages?: unknown; roomPhotoAreas?: unknown } | null>) {
      // Older layouts can still be managed through existing property tools.
      if (room?.roomPhotoAreas === undefined) continue;
      const refusal = longStayUnitPhotoRefusal(room.roomImages, room.roomPhotoAreas);
      if (refusal) throw new LongStayListingError(room.roomType ? `${room.roomType}: ${refusal}` : refusal);
    }
    syncListingOccupants(input.roomsSpec, terms);
    const lines = monthlyLines(input.roomsSpec, terms);
    if (lines.length) terms.monthlyRent = Math.min(...lines.map(line => line.monthlyRent));
    return { rentalMode: "LONG_STAY", terms, lines };
  }
  if (input.propertyId != null) {
    // A monthly add-on keeps its leases on the nightly listing: saving the listing as nightly is its normal state.
    const current = await db.longStayListing.findUnique({ where: { propertyId: input.propertyId }, select: { kind: true } });
    if (current?.kind !== "ADDON" && (await hasOpenTenancy(db, input.propertyId))) {
      throw new LongStayListingError("This home has an open tenancy, so it stays a long-stay listing until that ends.", 409);
    }
  }
  return { rentalMode: "NIGHTLY", terms: null };
}

/** Writes a change that validateRentalMode accepted. */
export async function writeRentalMode(db: any, propertyId: number, change: RentalModeChange): Promise<void> {
  if (change.rentalMode === "LONG_STAY" && change.terms) {
    const lines = change.lines ?? [];
    const row = { ...termsToRow(change.terms), roomCode: lines[0]?.roomCode ?? null,
      maxLeases: lines[0]?.maxLeases ?? 1, addonRooms: lines.length ? lines : Prisma.DbNull };
    await db.longStayListing.upsert({ where: { propertyId }, create: { propertyId, ...row }, update: row });
  } else if (change.rentalMode === "NIGHTLY") {
    // Only a monthly-only home's terms go; a monthly add-on (kind ADDON) belongs to the nightly listing.
    await db.longStayListing.deleteMany({ where: { propertyId, kind: "HOME" } });
  }
  // LONG_STAY without terms: keep any terms already saved, only the mode is set.
  await db.property.update({ where: { id: propertyId }, data: { rentalMode: change.rentalMode } });
}

/** A listing already on long stay may not change to a type that cannot rent long stay. */
export function longStayTypeRefusal(currentMode: string | null | undefined, nextType: string): string | null {
  return currentMode === "LONG_STAY" && !isLongStayPropertyType(nextType) ? HOME_TYPES_ONLY : null;
}

/**
 * Why a LONG_STAY listing cannot be submitted or approved, or null when it
 * can. Re-checks everything: the switch may have been paused since saving.
 */
export async function longStaySubmitRefusal(db: any, property: { id: number; ownerId: number; type: string; rentalMode?: string | null }): Promise<string | null> {
  if (property.rentalMode !== "LONG_STAY") return null;
  const refusal = landlordGateRefusal(await landlordGate(db, property.ownerId));
  if (refusal) return refusal;
  if (!isLongStayPropertyType(property.type)) return HOME_TYPES_ONLY;
  const [row, rooms] = await Promise.all([
    db.longStayListing.findUnique({ where: { propertyId: property.id } }),
    db.property.findUnique({ where: { id: property.id }, select: { roomsSpec: true } }),
  ]);
  if (!row) return "Add the monthly rent and terms before submitting.";
  if (row.currency !== "TZS") return "Update the monthly rent and estimates to TZS before submitting.";
  try {
    const terms = longStayTermsSchema.parse(rowToTerms(row));
    syncListingOccupants(rooms?.roomsSpec, terms);
    const expected = monthlyLines(rooms?.roomsSpec, terms);
    const saved = Array.isArray(row.addonRooms) ? row.addonRooms : [];
    if (terms.residencyRules?.maxOccupants !== row.residencyRules?.maxOccupants ||
        expected.length !== saved.length || expected.some((line, i) => line.roomCode !== saved[i]?.roomCode ||
        line.maxLeases !== saved[i]?.maxLeases || line.monthlyRent !== saved[i]?.monthlyRent || line.maxOccupants !== saved[i]?.maxOccupants)) {
      return "Save the current rooms and monthly rates together before submitting.";
    }
  } catch {
    return "The monthly terms are incomplete. Open them and save again.";
  }
  return null;
}
