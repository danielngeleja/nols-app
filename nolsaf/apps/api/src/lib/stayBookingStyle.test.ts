import { describe, expect, it } from "vitest";
import { stayBookingStyle, stayCountRow, staySpaceWord } from "./stayBookingStyle.js";

describe("stay booking style wording", () => {
  it("tells rooms, the entire place and separate units apart", () => {
    expect(stayBookingStyle([{ bookingMode: "ROOM", roomType: "Deluxe" }])).toBe("ROOM");
    expect(stayBookingStyle([{ bookingMode: "ENTIRE_UNIT", roomType: "Villa" }])).toBe("ENTIRE");
    expect(stayBookingStyle([{ bookingMode: "ENTIRE_UNIT", unitStyle: "UNIT", roomsCount: 4 }])).toBe("UNITS");
    expect(stayBookingStyle(JSON.stringify([{ bookingMode: "ENTIRE_UNIT", unitStyle: "UNIT" }]))).toBe("UNITS");
    expect(stayBookingStyle({ rooms: [{ bookingMode: "ENTIRE_UNIT" }] })).toBe("ENTIRE");
    expect(stayBookingStyle(null)).toBe("ROOM");
    expect(stayBookingStyle("not json")).toBe("ROOM");
  });

  it("words the booked count for each style", () => {
    expect(stayCountRow("ROOM", 2)).toEqual(["Rooms", "2"]);
    expect(stayCountRow(undefined, null)).toEqual(["Rooms", "1"]);
    expect(stayCountRow("UNITS", 1)).toEqual(["Units", "1 whole unit"]);
    expect(stayCountRow("UNITS", 3)).toEqual(["Units", "3 whole units"]);
    expect(stayCountRow("ENTIRE", 1)).toEqual(["Stay", "Entire place"]);
    expect(staySpaceWord("UNITS")).toBe("unit");
    expect(staySpaceWord("ENTIRE")).toBe("place");
    expect(staySpaceWord(null)).toBe("room");
  });
});
