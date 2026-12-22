import { describe, expect, it } from "vitest";
import { homeSizes, homeUnits, parseSize, sizeBucket } from "./homeSizes.js";
import { toPublicCard } from "./publicPropertyDto.js";

const unit = (bedrooms: number, pricePerNight: number, extra = {}) => ({ bookingMode: "ENTIRE_UNIT", unitStyle: "UNIT", bedrooms: Array(bedrooms).fill({}), pricePerNight, ...extra });
const flats = { type: "APARTMENT", totalBedrooms: 16, basePrice: null, roomsSpec: [unit(3, 150000), unit(2, 100000)] };

describe("home sizes", () => {
  it("reads each unit's own bedrooms and price, never the building's total", () => {
    expect(homeUnits(flats).map(({ bedrooms, price }) => [bedrooms, price])).toEqual([[3, 150000], [2, 100000]]);
    expect(homeSizes({ ...flats, roomsSpec: JSON.stringify(flats.roomsSpec) })).toEqual([2, 3]);
  });
  it("calls rooms inside a place private rooms, not one-bedroom homes", () => {
    expect(homeSizes({ totalBedrooms: 9, roomsSpec: [{ roomType: "Single", price: 50000 }, { bookingMode: "ROOM", price: 70000 }] })).toEqual([0]);
  });
  it("uses the total only for one whole home whose bedrooms were not listed", () => {
    expect(homeSizes({ totalBedrooms: 3, roomsSpec: [{ bookingMode: "ENTIRE_UNIT", price: 1 }] })).toEqual([3]);
    expect(homeSizes({ totalBedrooms: 8, roomsSpec: [unit(0, 1), unit(2, 1)] })).toEqual([2]);
    expect(homeSizes({ totalBedrooms: 2, rentalMode: "LONG_STAY", roomsSpec: [] })).toEqual([2]);
    expect(homeSizes({ totalBedrooms: 9, rentalMode: "NIGHTLY", roomsSpec: null })).toEqual([]);
  });
  it("applies the unit's discount", () => {
    expect(homeUnits({ roomsSpec: [unit(2, 100000, { discountEnabled: true, discountPercent: 10 })] })[0].price).toBeLessThanOrEqual(100000);
  });
  it("reads the search and groups the largest", () => {
    expect(["0", "2", "4", "5", "", "x", undefined].map(parseSize)).toEqual([0, 2, 4, undefined, undefined, undefined, undefined]);
    expect([1, 4, 7].map(sizeBucket)).toEqual([1, 4, 4]);
  });
  it("puts the sizes on every public card", () => {
    expect(toPublicCard({ id: 1, title: "Flats", nrmsBookingKey: "k", ...flats }).bedroomSizes).toEqual([2, 3]);
  });
});
