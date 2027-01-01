import { describe, expect, it, vi } from "vitest";
import {
  LongStayListingError,
  applyDiscount,
  discountForTerm,
  furnishingInventoryRefusal,
  longStaySubmitRefusal,
  rentForTerm,
  longStayTypeRefusal,
  parseLongStayTerms,
  publicLongStayPrice,
  quoteLongStayTerm,
  publicLongStayView,
  termsToRow,
  validateRentalMode,
  writeRentalMode,
} from "./listing.js";
import { normalizeLongStayRates } from "./fees.js";
import { addonLineFor, termsForLine } from "./leaseBlock.js";

const TODAY = "2026-11-21";
const terms = {
  monthlyRent: 1_500_000,
  currency: "TZS",
  minTermMonths: 6,
  upfrontMonths: 6,
  furnished: "FURNISHED",
  utilities: { water: "INCLUDED", electricity: "TENANT", internet: "TENANT", security: "INCLUDED", serviceCharge: "INCLUDED" },
  securityDepositMonths: 1,
  noticePeriodDays: 30,
  balanceMethods: ["BANK", "MOBILE_MONEY"],
  residencyRules: { petsAllowed: false, maxOccupants: 4 },
  availableFrom: "2027-01-01",
};

describe("monthly furnishing inventory", () => {
  const emptyBedroom = { name: "Bedroom 1", beds: { twin: 0, full: 0, queen: 0, king: 0 }, sleeps: 2 };
  it("accepts an empty unfurnished or semi-furnished bedroom, but not a furnished one", () => {
    const rooms = [{ bookingMode: "ENTIRE_UNIT", bedrooms: [emptyBedroom] }];
    expect(furnishingInventoryRefusal(rooms, "UNFURNISHED")).toBeNull();
    expect(furnishingInventoryRefusal(rooms, "SEMI")).toMatch(/at least one main item/);
    expect(furnishingInventoryRefusal([{ ...rooms[0], otherAmenities: ["Refrigerator"] }], "SEMI")).toBeNull();
    expect(furnishingInventoryRefusal([{ ...rooms[0], otherAmenities: ["Freestanding wardrobe"] }], "SEMI")).toBeNull();
    expect(furnishingInventoryRefusal([{ ...rooms[0], otherAmenities: ["Microwave", "Curtains", "Mosquito nets"] }], "SEMI")).toMatch(/at least one main item/);
    expect(furnishingInventoryRefusal([{ ...rooms[0], otherAmenities: ["Built-in wardrobes", "Sink and worktop"] }], "SEMI")).toMatch(/at least one main item/);
    expect(furnishingInventoryRefusal(rooms, "FURNISHED")).toMatch(/supplied bed/);
  });
  it("rejects supplied beds and a contradictory bed amenity for an unfurnished home", () => {
    expect(furnishingInventoryRefusal([{ beds: { queen: 1 } }], "UNFURNISHED")).toMatch(/cannot list supplied beds/);
    expect(furnishingInventoryRefusal([{ bedrooms: [emptyBedroom], otherAmenities: ["Beds and mattresses"] }], "UNFURNISHED")).toMatch(/Remove 'Beds and mattresses'/);
    expect(furnishingInventoryRefusal([{ bedrooms: [emptyBedroom], otherAmenities: ["Sofa set"] }], "UNFURNISHED")).toMatch(/fixed fittings only. Remove Sofa set/);
  });
});

describe("public reservation status", () => {
  it.each(["ACCEPTED", "AWAITING_PAYMENT", "RESERVED", "MOVE_IN"])("shows %s as a reservation hold", (status) => {
    expect(publicLongStayView(termsToRow(terms as any), [{ status, endDate: new Date("2027-06-10") }], TODAY))
      .toMatchObject({ reserved: true, availableNow: false, availableFrom: "2027-06-10" });
  });

  it("keeps pending requests and past reservations from marking the home reserved", () => {
    expect(publicLongStayView(termsToRow(terms as any), [
      { status: "OFFERED", endDate: new Date("2027-06-10") },
      { status: "CANCELLED", endDate: new Date("2027-06-10") },
      { status: "ENDED", endDate: new Date("2027-06-10") },
    ], TODAY)).toMatchObject({ reserved: false, availableFrom: "2027-01-01" });
    expect(publicLongStayView(termsToRow(terms as any), [{ status: "ACTIVE", endDate: new Date("2027-06-10") }], TODAY))
      .toMatchObject({ reserved: false, availableFrom: "2027-06-10" });
  });
});

it("matches the six-month public price to the reservation, including fees and the payment split", () => {
  const listing = parseLongStayTerms({ ...terms, monthlyRent: 1_000_000, securityDepositMonths: 0, discounts: { m6: 8 } }, TODAY);
  const view = publicLongStayView(termsToRow(listing), [], TODAY)!;
  const rates = normalizeLongStayRates({});
  const quote = quoteLongStayTerm(listing, 6, rates);
  expect(view.depositAmount).toBe(0);
  expect(publicLongStayPrice(view, rates)).toEqual({
    monthlyRent: 920_000, upfrontMonths: 6, tenantFee: 220_800, bookingAmount: 1_140_800, balanceDue: 4_600_000,
  });
  expect(quote).toMatchObject({ ...publicLongStayPrice(view, rates), termRent: 5_520_000 });
  expect(quote.bookingAmount + quote.balanceDue).toBe(5_740_800);
});

it("publishes the discounted minimum lease and its configured tenant fee without landlord commission", () => {
  const listing = parseLongStayTerms({ ...terms, discounts: { m6: 10 } }, TODAY);
  const publicTerms = publicLongStayView(termsToRow(listing), [], TODAY)!;
  const rates = normalizeLongStayRates({ tenantPercent: 2 });

  expect(publicTerms.depositAmount).toBe(1_350_000);
  expect(publicLongStayPrice(publicTerms, rates)).toEqual({
    monthlyRent: 1_350_000,
    tenantFee: 162_000,
    bookingAmount: 1_512_000,
    balanceDue: 6_750_000,
    upfrontMonths: 6,
  });
});

function fakeDb(opts: { grant?: { pausedAt?: Date | null; pauseReason?: string | null } | null; tenancies?: string[]; listing?: any; bookings?: number; roomsSpec?: unknown; pendingRequest?: boolean } = {}) {
  return {
    longStayLandlordGrant: { findUnique: vi.fn(async () => (opts.grant === undefined ? { enabledAt: new Date(), pausedAt: null, pauseReason: null } : opts.grant)) },
    salesAssistedListing: { findUnique: vi.fn(async () => ({ id: 40 })) },
    longStayAccessRequest: { findFirst: vi.fn(async () => (opts.pendingRequest ? { id: 1 } : null)) },
    tenancy: { findMany: vi.fn(async () => (opts.tenancies ?? []).map((status) => ({ status }))) },
    longStayListing: { upsert: vi.fn(), deleteMany: vi.fn(), findUnique: vi.fn(async () => opts.listing ?? null) },
    property: { update: vi.fn(), findUnique: vi.fn(async () => ({ roomsSpec: opts.roomsSpec ?? [{ bookingMode: "ENTIRE_UNIT", beds: { queen: 1 }, otherAmenities: ["Sofa set"] }] })) },
    booking: { count: vi.fn(async () => opts.bookings ?? 0) },
  };
}

const base = { propertyId: 9, ownerId: 3, propertyType: "APARTMENT", rentalMode: "LONG_STAY" as const, terms, assisted: false };

describe("parseLongStayTerms", () => {
  it("accepts complete terms and removes duplicate methods", () => {
    const parsed = parseLongStayTerms({ ...terms, balanceMethods: ["BANK", "BANK"] }, TODAY);
    expect(parsed.balanceMethods).toEqual(["BANK"]);
  });

  it("accepts half a month's rent and an editable fixed TZS deposit", () => {
    const half = parseLongStayTerms({ ...terms, monthlyRent: 800_000, securityDepositMonths: 0.5 }, TODAY);
    expect(publicLongStayView(termsToRow(half), [], TODAY)?.depositAmount).toBe(400_000);
    const oddRent = parseLongStayTerms({ ...terms, monthlyRent: 800_001, securityDepositMonths: 0.5 }, TODAY);
    expect(publicLongStayView(termsToRow(oddRent), [], TODAY)?.depositAmount).toBe(400_001);
    const custom = parseLongStayTerms({ ...terms, monthlyRent: 800_000, securityDepositMonths: 0, securityDepositAmount: 350_000 }, TODAY);
    expect(publicLongStayView(termsToRow(custom), [], TODAY)).toMatchObject({ securityDepositAmount: 350_000, depositAmount: 350_000 });
    expect(() => parseLongStayTerms({ ...terms, securityDepositMonths: 0.75 }, TODAY)).toThrow(LongStayListingError);
    expect(() => parseLongStayTerms({ ...terms, securityDepositMonths: 1, securityDepositAmount: 350_000 }, TODAY)).toThrow(LongStayListingError);
    expect(() => parseLongStayTerms({ ...terms, monthlyRent: 800_000, securityDepositMonths: 0, securityDepositAmount: 1_600_001 }, TODAY)).toThrow(LongStayListingError);
  });

  it("refuses unknown fields, bad terms and dates outside the window", () => {
    const bad = [
      { ...terms, extra: 1 },
      { ...terms, minTermMonths: 1 },
      { ...terms, minTermMonths: 9 },
      { ...terms, upfrontMonths: 7 },
      { ...terms, maxTermMonths: 3 },
      { ...terms, securityDepositMonths: 3 },
      { ...terms, noticePeriodDays: 7 },
      { ...terms, balanceMethods: [] },
      { ...terms, balanceMethods: ["CASH"] },
      { ...terms, currency: "EUR" },
      { ...terms, monthlyRent: 1500.5 },
      { ...terms, utilities: { ...terms.utilities, gas: "INCLUDED" } },
      { ...terms, availableFrom: "2026-11-20" },
      { ...terms, availableFrom: "2028-01-01" },
      { ...terms, availableFrom: "01/01/2027" },
    ];
    for (const input of bad) expect(() => parseLongStayTerms(input, TODAY), JSON.stringify(input)).toThrow(LongStayListingError);
  });
});

describe("validateRentalMode", () => {
  it("uses the booked layout's occupancy and applies a lower shared limit", async () => {
    const roomsSpec = [
      { roomType: "Two-bedroom", code: "two", bookingMode: "ENTIRE_UNIT", unitStyle: "UNIT", roomsCount: 5, monthlyRent: 1_000_000, bedrooms: [{ sleeps: 2 }, { sleeps: 2 }] },
      { roomType: "Three-bedroom", code: "three", bookingMode: "ENTIRE_UNIT", unitStyle: "UNIT", roomsCount: 2, monthlyRent: 1_500_000, bedrooms: [{ sleeps: 2 }, { sleeps: 2 }, { sleeps: 2 }] },
    ];
    async function occupants(useBedroomCapacity: boolean, maxOccupants: number) {
      const change = await validateRentalMode(fakeDb(), {
        ...base, roomsSpec,
        terms: { ...terms, furnished: "UNFURNISHED", residencyRules: { petsAllowed: false, useBedroomCapacity, maxOccupants } },
      });
      const listing = { addonRooms: change.lines };
      return roomsSpec.map(room => termsForLine(change.terms!, addonLineFor(listing, room.code)).residencyRules?.maxOccupants);
    }
    expect(await occupants(true, 1)).toEqual([4, 6]);
    expect(await occupants(false, 5)).toEqual([4, 5]);
  });

  it("allows a manual limit for an older layout with no bedroom capacities", async () => {
    const roomsSpec = [{ bookingMode: "ENTIRE_UNIT", bedrooms: [{ name: "Bedroom 1" }] }];
    for (const useBedroomCapacity of [true, false]) {
      const save = validateRentalMode(fakeDb(), {
        ...base, roomsSpec,
        terms: { ...terms, furnished: "UNFURNISHED", residencyRules: { petsAllowed: false, useBedroomCapacity, maxOccupants: 3 } },
      });
      if (useBedroomCapacity) await expect(save).rejects.toThrow(/set a manual occupancy limit/);
      else await expect(save).resolves.toMatchObject({ terms: { residencyRules: { maxOccupants: 3 } } });
    }
  });

  it("stores the bedroom total on a whole-home lease without unit lines", async () => {
    const change = await validateRentalMode(fakeDb(), {
      ...base,
      roomsSpec: [{ bookingMode: "ENTIRE_UNIT", roomsCount: 1, bedrooms: [{ sleeps: 2 }, { sleeps: 3 }] }],
      terms: { ...terms, furnished: "UNFURNISHED", residencyRules: { petsAllowed: false, useBedroomCapacity: true, maxOccupants: 1 } },
    });
    expect(change.lines).toEqual([]);
    expect(change.terms?.residencyRules?.maxOccupants).toBe(5);
  });

  it("lets a switched-on landlord list a home monthly", async () => {
    const change = await validateRentalMode(fakeDb(), base);
    expect(change.rentalMode).toBe("LONG_STAY");
    expect(change.terms?.monthlyRent).toBe(1_500_000);
  });

  it("saves an empty unfurnished bedroom and refuses a furnished claim for it", async () => {
    const roomsSpec = [{ bookingMode: "ENTIRE_UNIT", bedrooms: [{ name: "Bedroom 1", beds: { twin: 0, full: 0, queen: 0, king: 0 }, sleeps: 2 }] }];
    await expect(validateRentalMode(fakeDb(), { ...base, propertyId: null, roomsSpec, terms: { ...terms, furnished: "UNFURNISHED" } }))
      .resolves.toMatchObject({ rentalMode: "LONG_STAY", terms: { furnished: "UNFURNISHED" } });
    await expect(validateRentalMode(fakeDb(), { ...base, propertyId: null, roomsSpec }))
      .rejects.toThrow(/supplied bed/);
  });

  it("lets a Sales Partner write monthly terms once the owner is on, or while their request waits (section 15)", async () => {
    const assisted = { ...base, assisted: true };
    await expect(validateRentalMode(fakeDb(), assisted)).resolves.toMatchObject({ rentalMode: "LONG_STAY" });
    await expect(validateRentalMode(fakeDb({ grant: null, pendingRequest: true }), assisted)).resolves.toMatchObject({ rentalMode: "LONG_STAY" });
    await expect(validateRentalMode(fakeDb({ grant: null }), assisted)).rejects.toMatchObject({ status: 403, message: expect.stringMatching(/Request long stay/) });
    // A paused owner stays paused, request or not.
    await expect(validateRentalMode(fakeDb({ grant: { pausedAt: new Date(), pauseReason: "claim" }, pendingRequest: true }), assisted)).rejects.toMatchObject({ status: 403, message: expect.stringMatching(/paused/) });
  });

  it("refuses without the switch, while paused, and for hotels", async () => {
    await expect(validateRentalMode(fakeDb({ grant: null }), base)).rejects.toMatchObject({ status: 403, message: expect.stringMatching(/not switched on/) });
    await expect(validateRentalMode(fakeDb({ grant: { pausedAt: new Date(), pauseReason: "review" } }), base)).rejects.toMatchObject({ status: 403, message: expect.stringMatching(/paused.*: review/) });
    // An owner's own listing never counts a partner's request.
    await expect(validateRentalMode(fakeDb({ grant: null, pendingRequest: true }), base)).rejects.toMatchObject({ status: 403 });
    await expect(validateRentalMode(fakeDb(), { ...base, propertyType: "HOTEL" })).rejects.toThrow(/houses, apartments/);
    await expect(validateRentalMode(fakeDb({ bookings: 2 }), base)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/2 nightly bookings still to come/) });
    await expect(validateRentalMode(fakeDb({ bookings: 2 }), { ...base, propertyId: null })).resolves.toMatchObject({ rentalMode: "LONG_STAY" });
  });

  it("keeps a home on long stay while a tenancy is open", async () => {
    await expect(validateRentalMode(fakeDb({ tenancies: ["RESERVED"] }), { ...base, rentalMode: "NIGHTLY" })).rejects.toMatchObject({ status: 409 });
    await expect(validateRentalMode(fakeDb({ tenancies: ["CANCELLED", "ENDED"] }), { ...base, rentalMode: "NIGHTLY" })).resolves.toEqual({ rentalMode: "NIGHTLY", terms: null });
  });
});

describe("writeRentalMode", () => {
  it("stores terms with the mode, and clears them when going back to nightly", async () => {
    const db = fakeDb();
    const change = await validateRentalMode(db, base);
    await writeRentalMode(db, 9, change);
    expect(db.longStayListing.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { propertyId: 9 } }));
    expect(db.property.update).toHaveBeenCalledWith({ where: { id: 9 }, data: { rentalMode: "LONG_STAY" } });
    await writeRentalMode(db, 9, { rentalMode: "NIGHTLY", terms: null });
    // Only monthly-only terms go: a monthly add-on (kind ADDON) belongs to the nightly listing.
    expect(db.longStayListing.deleteMany).toHaveBeenCalledWith({ where: { propertyId: 9, kind: "HOME" } });
  });
});

describe("longStaySubmitRefusal and type changes", () => {
  const property = { id: 9, ownerId: 3, type: "APARTMENT", rentalMode: "LONG_STAY" };

  it("lets nightly listings through untouched", async () => {
    expect(await longStaySubmitRefusal(fakeDb({ grant: null }), { ...property, rentalMode: "NIGHTLY" })).toBeNull();
  });

  it("re-checks the switch, the type and the saved terms", async () => {
    const row = termsToRow(parseLongStayTerms(terms, TODAY));
    expect(await longStaySubmitRefusal(fakeDb({ listing: row }), property)).toBeNull();
    // Supplied items taken off after the terms were saved are caught here.
    expect(await longStaySubmitRefusal(fakeDb({ listing: row, roomsSpec: [{ bookingMode: "ENTIRE_UNIT", beds: { queen: 1 } }] }), property)).toMatch(/somewhere to sit/);
    expect(await longStaySubmitRefusal(fakeDb({ grant: null, listing: row }), property)).toMatch(/not switched on/);
    expect(await longStaySubmitRefusal(fakeDb({ listing: row }), { ...property, type: "LODGE" })).toMatch(/houses, apartments/);
    expect(await longStaySubmitRefusal(fakeDb(), property)).toMatch(/monthly rent and terms/);
    // Rooms or units may be let by the month now, but only with a saved monthly rate for each.
    expect(await longStaySubmitRefusal(fakeDb({ listing: row, roomsSpec: [{ bookingMode: "PER_ROOM" }] }), property)).toMatch(/rooms and monthly rates|incomplete/);
    expect(await longStaySubmitRefusal(fakeDb({ listing: row, roomsSpec: [{ bookingMode: "ENTIRE_UNIT", unitStyle: "UNIT" }] }), property)).toMatch(/rooms and monthly rates|incomplete/);
  });

  it("stops a long-stay listing from becoming a hotel", () => {
    expect(longStayTypeRefusal("LONG_STAY", "HOTEL")).toMatch(/houses, apartments/);
    expect(longStayTypeRefusal("LONG_STAY", "VILLA")).toBeNull();
    expect(longStayTypeRefusal("NIGHTLY", "HOTEL")).toBeNull();
  });
});

describe("discounts and bill estimates", () => {
  it("keeps discounts and only the estimates for bills the tenant pays", () => {
    const parsed = parseLongStayTerms({ ...terms, discounts: { m6: 5, m12: 10 }, billEstimates: { electricity: 60000, water: 20000, internet: 0 } }, TODAY);
    expect(parsed.discounts).toEqual({ m6: 5, m12: 10 });
    expect(parsed.billEstimates).toEqual({ electricity: 60000 });
    expect(parseLongStayTerms({ ...terms, discounts: { m6: null, m12: null } }, TODAY).discounts).toBeNull();
    expect(() => parseLongStayTerms({ ...terms, discounts: { m6: 10, m12: 5 } }, TODAY)).toThrow(/12-month discount/);
    expect(() => parseLongStayTerms({ ...terms, discounts: { m12: 40 } }, TODAY)).toThrow();
  });

  it("takes the right discount off for each lease length, rounded to the currency", () => {
    const t = { monthlyRent: 1_500_000, currency: "TZS" as const, discounts: { m6: 5, m12: 10 } };
    expect(discountForTerm(t, 3)).toBe(0);
    expect(rentForTerm(t, 3)).toBe(1_500_000);
    expect(rentForTerm(t, 6)).toBe(1_425_000);
    expect(rentForTerm(t, 12)).toBe(1_350_000);
    expect(rentForTerm({ ...t, discounts: { m6: 5, m12: null } }, 12)).toBe(1_425_000);
    expect(rentForTerm({ monthlyRent: 1234.55, currency: "USD" as const, discounts: { m6: 7, m12: null } }, 6)).toBe(1148.13);
    expect(applyDiscount(999_999, "TZS", 3)).toBe(969_999);
  });
});

describe("choosing monthly before the terms are finished", () => {
  it("saves the mode and keeps any saved terms", async () => {
    const db = fakeDb();
    const change = await validateRentalMode(db, { ...base, terms: null });
    expect(change).toEqual({ rentalMode: "LONG_STAY", terms: null });
    await writeRentalMode(db, 9, change);
    expect(db.longStayListing.deleteMany).not.toHaveBeenCalled();
    expect(db.property.update).toHaveBeenCalledWith({ where: { id: 9 }, data: { rentalMode: "LONG_STAY" } });
    await expect(validateRentalMode(fakeDb({ grant: null }), { ...base, terms: null })).rejects.toMatchObject({ status: 403 });
  });
});
