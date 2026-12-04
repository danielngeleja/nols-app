import { describe, expect, it } from "vitest";
import { countSeparateUnits, getStayBookingMode, getStayBookingStyle, occupancyPrice } from "./stayPresentation";
import { normalizeRoom } from "./roomSpec";

describe("traveller stay presentation", () => {
  it("uses the saved booking setup rather than guessing from the property type", () => {
    expect(getStayBookingMode({ type: "APARTMENT", roomsSpec: [{ bookingMode: "ROOM" }] })).toBe("ROOM");
    expect(getStayBookingMode({ type: "VILLA", roomsSpec: [{ bookingMode: "ENTIRE_UNIT" }] })).toBe("ENTIRE_UNIT");
    expect(getStayBookingMode({ type: "HOTEL", roomsSpec: [{ bookingMode: "ROOM" }] })).toBe("ROOM");
    expect(getStayBookingMode({ type: "VILLA", roomsSpec: [{ roomType: "Suite" }, { roomType: "Deluxe" }] })).toBe("ROOM");
  });

  it("tells separate units apart from the entire place, matching web", () => {
    const units = {
      type: "APARTMENT",
      roomsSpec: [
        { roomType: "1 Bedroom Apartment", bookingMode: "ENTIRE_UNIT" as const, unitStyle: "UNIT" as const, roomsCount: 3 },
        { roomType: "2 Bedroom Apartment", bookingMode: "ENTIRE_UNIT" as const, unitStyle: "UNIT" as const, roomsCount: 2 }
      ]
    };
    expect(getStayBookingStyle(units)).toBe("UNITS");
    expect(countSeparateUnits(units)).toBe(5);
    expect(getStayBookingStyle({ type: "VILLA", roomsSpec: [{ bookingMode: "ENTIRE_UNIT" }] })).toBe("ENTIRE");
    expect(getStayBookingStyle({ type: "HOTEL", roomsSpec: [{ bookingMode: "ROOM" }] })).toBe("ROOM");
    expect(normalizeRoom(units.roomsSpec[0], 0, "TZS", null).unitStyle).toBe("UNIT");
    expect(normalizeRoom({ roomType: "Villa", bookingMode: "ENTIRE_UNIT" }, 0, "TZS", null).unitStyle).toBeNull();
  });

  it("prices additional guests against declared capacity and included guests", () => {
    const villa = normalizeRoom({
      roomType: "Villa",
      bookingMode: "ENTIRE_UNIT",
      maxGuestsPerUnit: 9,
      includedGuests: 4,
      extraGuestFee: 20000,
      bedrooms: [{ name: "Kilimanjaro", beds: { queen: 1 }, sleeps: 2 }]
    }, 0, "TZS", 150000);
    expect(villa.bedrooms).toEqual([{ name: "Kilimanjaro", bedsSummary: "1 Queen", sleeps: 2 }]);
    expect(occupancyPrice(villa, 6, 1, 10)).toEqual({
      maximumGuests: 9,
      includedGuests: 4,
      extraGuests: 2,
      grossExtraGuestFee: 22000
    });
  });

  it("multiplies room capacity and included guests when multiple rooms are booked", () => {
    const room = normalizeRoom({ roomType: "Suite", maxGuestsPerUnit: 3, includedGuests: 2, extraGuestFee: 10000 }, 0, "TZS", 80000);
    expect(occupancyPrice(room, 5, 2, 0)).toMatchObject({ maximumGuests: 6, extraGuests: 1 });
  });
});
