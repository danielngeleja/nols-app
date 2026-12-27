import { describe, expect, it } from "vitest";

import { barDay, barNights, barWords, stayBarState } from "./stayBar";
import { trustChecks } from "./stayTrust";

describe("trust checks", () => {
  it("shows the standard reviews when nothing is recorded, and claims no visit", () => {
    const stops = trustChecks([]);
    expect(stops.map((stop) => stop.label)).toEqual(["Details", "Location", "Photos", "Host"]);
    expect(stops.map((stop) => stop.text).join(" ")).not.toMatch(/visit|site/i);
  });
  it("joins two checks about one subject and keeps every recorded word", () => {
    expect(trustChecks(["Photos reviewed", "Photo dates checked.", " ", "Rooms and amenities checked"])).toEqual([
      { topic: "photos", label: "Photos", text: "Photos reviewed. Photo dates checked." },
      { topic: "rooms", label: "Rooms", text: "Rooms and amenities checked." }
    ]);
  });
});

describe("booking bar", () => {
  it("moves through its moments", () => {
    expect(stayBarState("", "", false, 3)).toBe("none");
    expect(stayBarState("2027-01-08", "2027-01-11", false, undefined)).toBe("checking");
    expect(stayBarState("2027-01-08", "2027-01-11", true, 2)).toBe("checking");
    expect(stayBarState("2027-01-08", "2027-01-11", false, 0)).toBe("taken");
    expect(stayBarState("2027-01-08", "2027-01-11", false, null)).toBe("unknown");
    expect(stayBarState("2027-01-08", "2027-01-11", false, 1)).toBe("free");
  });
  it("names days and counts nights, across a month too", () => {
    expect(barDay("2027-01-08")).toBe("Fri 8 Jan");
    expect(barDay("")).toBe("Add date");
    expect(barNights("2027-01-08", "2027-01-11")).toBe(3);
    expect(barNights("2027-02-27", "2027-03-01")).toBe(2);
  });
  it("counts rooms but not a whole place", () => {
    expect(barWords("free", 3, 1, true)).toBe("3 nights, free");
    expect(barWords("free", 1, 2, false)).toBe("1 night, 2 left");
    expect(barWords("checking", 3, undefined, false)).toBe("3 nights");
  });
});
