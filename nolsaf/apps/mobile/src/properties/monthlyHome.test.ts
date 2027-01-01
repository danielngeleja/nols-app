import { describe, expect, it } from "vitest";

import { cardRent, isMonthlyCard, leaseOf, leaseOffers, leasePhotos, leaseRules } from "./monthlyHome";

const rent = { monthlyRent: 700000, currency: "TZS", inspected: false };
const room = (code: string) => ({ code, label: code, total: 4, monthly: 1 });
const offer = {
  monthlyRent: 1000000, currency: "TZS", minTermMonths: 6, open: true, availableFrom: "2026-12-28", room: room("3BR"),
  options: [
    { room: room("3BR"), monthlyRent: 1000000, availableFrom: "2026-12-28", open: true },
    { room: room("2BR"), monthlyRent: 800000, availableFrom: "2027-02-01", open: false }
  ]
} as never;

describe("homes let by the month", () => {
  it("takes a nightly home that is also let by the month", () => {
    const dual = { rentalMode: "NIGHTLY" as const, longStay: null, monthly: rent, stayView: "month" as const };
    expect(isMonthlyCard(dual)).toBe(true);
    expect(cardRent(dual)?.monthlyRent).toBe(700000);
    expect(isMonthlyCard({ ...dual, stayView: "night" })).toBe(false);
    expect(isMonthlyCard({ rentalMode: "NIGHTLY", longStay: null })).toBe(false);
    expect(isMonthlyCard({ rentalMode: "LONG_STAY", longStay: rent })).toBe(true);
  });
  it("opens a nightly home on its lease only when asked", () => {
    const detail = { rentalMode: "NIGHTLY" as const, longStay: null, monthly: offer };
    expect(leaseOf(detail, false, null)).toBeNull();
    expect(leaseOf(detail, true, null)?.roomCode).toBe("3BR");
  });
  it("uses the chosen unit's own rent, dates and code", () => {
    const lease = leaseOf({ rentalMode: "NIGHTLY", longStay: null, monthly: offer }, true, "2BR");
    expect(lease).toMatchObject({ roomCode: "2BR", terms: { monthlyRent: 800000, availableFrom: "2027-02-01", open: false, minTermMonths: 6 } });
    expect(lease?.options).toHaveLength(2);
  });
  it("keeps a whole home without a room code", () => {
    expect(leaseOf({ rentalMode: "LONG_STAY", longStay: { monthlyRent: 1, currency: "TZS" } as never, monthly: null }, false, null)).toMatchObject({ roomCode: null, options: [] });
  });
  it("shows tenants their own rules, never the nightly guests'", () => {
    const nightly = { checkIn: "14:00", pets: true, smoking: false, other: "No parties", safetyMeasures: ["Smoke alarm"] };
    const residencyRules = { petsAllowed: false, maxOccupants: 3, smokingPolicy: "none", overnightGuests: "limited", overnightNights: 5, quietHours: "22:00 to 06:00", other: null };
    expect(leaseRules({ rentalMode: "NIGHTLY" }, { residencyRules }, nightly)).toEqual({
      smoking: true, safetyMeasures: ["Smoke alarm"], other: "Overnight visitors up to 5 nights a month\nQuiet hours 22:00 to 06:00"
    });
    expect(leaseRules({ rentalMode: "NIGHTLY" }, { residencyRules: null }, { other: "No parties" })).toBeNull();
    expect(leaseRules({ rentalMode: "LONG_STAY" }, { residencyRules }, nightly)).toBe(nightly);
  });
  it("opens on the tenant's own home and leaves out the other homes", () => {
    const detail = { images: ["front", "two", "bed"], photoAreas: null, roomsSpec: [{ code: "2BR", roomImages: ["two"] }] } as never;
    const terms = { residencyRules: { petsAllowed: false, maxOccupants: 3, monthlyPhotos: [{ roomCode: "3BR", photos: [{ url: "bed", area: "BEDROOM" }] }] } };
    expect(leasePhotos(detail, terms, "3BR")).toEqual({ images: ["bed", "front"], areas: { bed: "BEDROOM" } });
    expect(leasePhotos(detail, terms, "2BR").images).toEqual(["front", "two", "bed"]);
  });
  it("lists what tenants get, without the breakfast of a night", () => {
    const terms = { residencyRules: { petsAllowed: false, maxOccupants: 3, monthlyAmenities: [{ roomCode: "3BR", items: ["Water tank"] }, { roomCode: "2BR", items: ["CCTV"] }] } };
    const nightly = ["Breakfast included", "Pool"];
    expect(leaseOffers({ rentalMode: "NIGHTLY" }, terms, "3BR", nightly)).toEqual(["Water tank", "Pool"]);
    expect(leaseOffers({ rentalMode: "LONG_STAY" }, terms, "3BR", nightly)).toBe(nightly);
  });
});
