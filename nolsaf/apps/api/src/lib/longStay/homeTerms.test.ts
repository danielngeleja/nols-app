import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { homeTermsSchema, saveHomeTerms } from "./homeTerms.js";

const terms = { monthlyRent: 1_000_000, currency: "TZS", minTermMonths: 6, maxTermMonths: null, upfrontMonths: 6, furnished: "SEMI",
  utilities: { water: "INCLUDED", electricity: "TENANT", internet: "TENANT", security: "INCLUDED", serviceCharge: "INCLUDED" },
  billEstimates: null, discounts: null, securityDepositMonths: 1, noticePeriodDays: 30, balanceMethods: ["BANK"],
  residencyRules: { petsAllowed: false, maxOccupants: 4 }, availableFrom: "2027-01-10" };
const units = [["A", "Studio", 500_000], ["B", "Two bedroom", 900_000]].map(([code, roomType, monthlyRent]) =>
  ({ code, roomType, bookingMode: "ENTIRE_UNIT", unitStyle: "UNIT", roomsCount: 2, monthlyRent, otherAmenities: ["Refrigerator"] }));

function setup(over: any = {}) {
  const property: any = { id: 1, ownerId: 9, title: "Home", type: "APARTMENT", status: "APPROVED", rentalMode: "LONG_STAY", roomsSpec: [], ...over };
  let listing: any = over.listing ?? null;
  const tx: any = {
    property: {
      findFirst: vi.fn(async ({ where }: any) => (where.ownerId === property.ownerId ? { ...property, longStayListing: listing } : null)),
      findUnique: vi.fn(async () => property),
      update: vi.fn(async ({ data }: any) => Object.assign(property, data)),
    },
    longStayListing: {
      findUnique: vi.fn(async () => listing),
      upsert: vi.fn(async ({ update }: any) => (listing = { kind: "HOME", ...listing, ...update })),
    },
    longStayLandlordGrant: { findUnique: vi.fn(async () => ({ enabledAt: new Date() })) },
    booking: { count: vi.fn(async () => 0), findMany: vi.fn(async () => []) },
    tenancy: { findMany: vi.fn(async () => []) },
  };
  return { tx, property, listing: () => listing };
}
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-22T09:00:00Z")); });
afterEach(() => vi.useRealTimers());

describe("saving only the terms of a monthly home", () => {
  it("sends changed terms of a live home to NoLSAF, and leaves an unchanged one live", async () => {
    const s = setup();
    expect(await saveHomeTerms(s.tx, 1, 9, { terms })).toMatchObject({ status: "PENDING", sentForReview: true });
    s.property.status = "APPROVED";
    expect(await saveHomeTerms(s.tx, 1, 9, { terms })).toMatchObject({ status: "APPROVED", changed: false, sentForReview: false });
    expect(await saveHomeTerms(s.tx, 1, 9, { terms: { ...terms, monthlyRent: 1_100_000 } })).toMatchObject({ sentForReview: true });
  });
  it("sets a rent per unit type and keeps the rest of the rooms", async () => {
    const s = setup({ roomsSpec: units });
    await saveHomeTerms(s.tx, 1, 9, { terms, rents: { B: 950_000 } });
    expect(s.property.roomsSpec).toEqual([units[0], { ...units[1], monthlyRent: 950_000 }]);
    expect(s.listing()).toMatchObject({ monthlyRent: 500_000, addonRooms: [{ roomCode: "A", monthlyRent: 500_000 }, { roomCode: "B", monthlyRent: 950_000 }] });
    await expect(saveHomeTerms(s.tx, 1, 9, { terms, rents: { Z: 1 } })).rejects.toMatchObject({ status: 409 });
  });
  it("refuses another owner's home, a suspended one and a nightly listing", async () => {
    await expect(saveHomeTerms(setup().tx, 1, 8, { terms })).rejects.toMatchObject({ status: 404 });
    await expect(saveHomeTerms(setup({ status: "SUSPENDED" }).tx, 1, 9, { terms })).rejects.toMatchObject({ status: 409 });
    await expect(saveHomeTerms(setup({ rentalMode: "NIGHTLY" }).tx, 1, 9, { terms })).rejects.toMatchObject({ status: 409 });
  });
  it("takes whole positive rents only", () => {
    expect(homeTermsSchema.safeParse({ terms, rents: { A: 1.5 } }).success).toBe(false);
  });
});
