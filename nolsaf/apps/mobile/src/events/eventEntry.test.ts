import { describe, expect, it } from "vitest";

import { eventBill, holdLeft, missingFor, mostRunners, nightsInWords, NOBODY, overlaps, phoneOnly, readyRunner } from "./eventEntry";

const asha = { name: "Asha Juma", phone: "0712 345 678", emergencyPhone: "+255 713 345 678", shirt: "M" };

describe("entries with a stay", () => {
  it("says what a runner still needs, one thing at a time", () => {
    expect(missingFor(NOBODY)?.field).toBe("name");
    expect(missingFor({ ...asha, phone: "0712" })?.field).toBe("phone");
    expect(missingFor({ ...asha, emergencyPhone: "" })?.words).toBe("someone to call");
    expect(missingFor({ ...asha, emergencyPhone: "+255712345678" })?.words).toContain("another person");
    expect(missingFor({ ...asha, shirt: "" })?.field).toBe("shirt");
    expect(missingFor({ ...asha, name: "<b>Asha" })?.field).toBe("name");
    expect(missingFor(asha)).toBeNull();
    // A runner from another country.
    expect(missingFor({ ...asha, phone: "+44 7911 123456" })).toBeNull();
  });

  it("keeps a phone a phone", () => {
    expect(phoneOnly("07a12-34 5+")).toBe("071234 5");
    expect(phoneOnly("+255 712 345 678 999 999").trim()).toBe("+255 712 345 678 999");
    expect(readyRunner({ ...asha, name: "  Asha   Juma " }).name).toBe("Asha Juma");
  });

  it("adds entries beside the stay and never raises the stay", () => {
    expect(eventBill({ stay: 200000, fee: 25000 }, 264000, 2)).toEqual({ stay: 200000, saving: 64000, entries: 50000 });
    expect(eventBill({ stay: 264000, fee: 25000 }, 264000, 0)).toEqual({ stay: 264000, saving: 0, entries: 0 });
    expect(mostRunners({ soldOut: false, left: 3 })).toBe(3);
    expect(mostRunners({ soldOut: false, left: null })).toBe(10);
    expect(mostRunners({ soldOut: true, left: 0 })).toBe(0);
  });

  it("counts the hold down", () => {
    const now = Date.parse("2027-01-01T10:00:00Z");
    expect(holdLeft("2027-01-01T10:12:04Z", now)).toBe("12:04");
    expect(holdLeft("2027-01-01T09:59:59Z", now)).toBeNull();
  });
});

describe("the event on a place's page", () => {
  it("says the nights shortly, and knows when the chosen stay covers one of them", () => {
    const event = { checkIn: "2027-02-06", checkOut: "2027-02-08" };
    expect(nightsInWords(event)).toBe("6 to 8 Feb");
    expect(nightsInWords({ checkIn: "2027-01-30", checkOut: "2027-02-02" })).toBe("30 Jan to 2 Feb");
    expect(overlaps({ checkIn: "2027-02-07", checkOut: "2027-02-10" }, event)).toBe(true);
    expect(overlaps({ checkIn: "2027-02-08", checkOut: "2027-02-10" }, event)).toBe(false);
    expect(overlaps({ checkIn: "", checkOut: "" }, event)).toBe(false);
  });
});
