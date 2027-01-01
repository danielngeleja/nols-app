import { describe, expect, it } from "vitest";

import { groupSays, missingFor, seatsOf, splitTrips, tripDays } from "./travelGroup";

const full = { nationality: "Tanzanian", dateOfBirth: "1990-01-01", documentNumber: "A1", documentUrl: "x" }, named = { ...full, dateOfBirth: null };

describe("travel group", () => {
  it("names only what is missing", () => { expect(missingFor(named)).toEqual(["date of birth"]); expect(missingFor(full)).toEqual([]); });
  it("is not ready when a traveller is only named", () => {
    expect(groupSays(seatsOf([full, named], 2))).toEqual({ text: "1 to complete", done: false });
    expect(groupSays(seatsOf([full, full], 2))).toEqual({ text: "Ready", done: true });
    expect(groupSays(seatsOf([full], 4)).text).toBe("3 to add");
  });
  it("keeps a trip open until its last day has passed in East Africa", () => {
    const trip = (startDate: string | null, endDate: string | null = startDate) => ({ startDate, endDate, completedAt: null }), now = new Date("2027-01-10T20:30:00Z");
    const { ahead, over } = splitTrips([trip("2027-02-01"), trip("2027-01-08", "2027-01-10"), trip("2026-06-13"), trip("2026-06-19"), trip(null)], now);
    expect(ahead.map((one) => one.startDate)).toEqual(["2027-01-08", "2027-02-01", null]);
    expect(over.map((one) => one.startDate)).toEqual(["2026-06-19", "2026-06-13"]);
  });
  it("counts both ends of a trip", () => { expect(tripDays("2027-01-08", "2027-01-10")).toBe(3); expect(tripDays("2027-01-08", null)).toBeNull(); });
});
