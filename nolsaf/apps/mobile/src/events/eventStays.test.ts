import { describe, expect, it } from "vitest";

import { arrangeStays, chooseDay, distance, entryFee, eventAnswers, eventStrip, fewRooms, fitMap, inWords, nightsOf, onMap, readable, spreadPins } from "./eventStays";
import type { EventPage, EventProgramme, EventStay } from "./types";

const race = { startsOn: "2027-02-07", endsOn: "2027-02-07" }, cup = { startsOn: "2027-06-19", endsOn: "2027-07-17" }, today = "2026-12-31";
const now = { checkIn: "2027-02-06", checkOut: "2027-02-08" };
const stay = (over: Partial<EventStay>): EventStay => ({ slug: "a", title: "A", type: "HOTEL", area: "", image: null, km: 1, approximate: false, currency: "TZS", total: 1, ...over });
const programme: EventProgramme = { key: "k", title: "T", stage: "SELLING", places: 2, fee: 25000, soldOut: false, left: null, organiser: "CRDB BANK", sponsors: ["CRDB BANK", "Yas"], gives: "NOLSAF", refundWords: "24 January 2027", nameWords: "4 February 2027" };

describe("event stays", () => {
  it("moves the arrival and the leaving around a race", () => {
    expect(eventStrip(race, today)).toEqual(["2027-02-04", "2027-02-05", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09"]);
    expect(chooseDay("2027-02-04", now, race, today)).toEqual({ checkIn: "2027-02-04", checkOut: "2027-02-08" });
    expect(chooseDay("2027-02-07", now, race, today)).toEqual({ checkIn: "2027-02-06", checkOut: "2027-02-07" });
    // Touching the arrival again leaves out the night before.
    expect(chooseDay("2027-02-06", now, race, today)).toEqual({ checkIn: "2027-02-07", checkOut: "2027-02-08" });
    // It never leaves a stay without a night.
    expect(chooseDay("2027-02-06", { checkIn: "2027-02-06", checkOut: "2027-02-07" }, race, today)?.checkIn).toBe("2027-02-06");
    expect(chooseDay("2027-02-07", { checkIn: "2027-02-07", checkOut: "2027-02-08" }, race, today)).toBeNull();
    expect(chooseDay("2027-02-04", now, race, "2027-02-05")).toBeNull();
  });

  it("asks a long event for an arrival, then a leaving", () => {
    const first = chooseDay("2027-06-25", now, cup, today)!;
    expect(first).toEqual({ checkIn: "2027-06-25", checkOut: "2027-06-26" });
    expect(nightsOf(chooseDay("2027-06-28", first, cup, today, true)!)).toBe(3);
    expect(eventStrip(cup, "2027-07-01")[0]).toBe("2027-07-01");
  });

  it("says places shortly and in order", () => {
    expect(distance(stay({ km: 0 }))).toBe("next door");
    expect(distance(stay({ km: 1.8, approximate: true }))).toBe("about 1.8 km");
    expect(fewRooms({ left: 2, of: 5 })).toBe(true);
    expect(fewRooms({ left: 3, of: 3 })).toBe(false);
    expect(readable("UPANGA MASHARIKI, DAR ES SALAAM")).toBe("Upanga Mashariki, Dar es Salaam");
    expect(arrangeStays([stay({ slug: "b", total: 9 }), stay({ slug: "c", total: 3, km: 5 })], { near: false, cheap: true })[0].slug).toBe("c");
    expect(arrangeStays([stay({}), stay({ slug: "c", km: 5 })], { near: true, cheap: false })).toHaveLength(1);
  });

  it("adds an entry only where one is sold", () => {
    expect(entryFee(programme, { joined: true })).toBe(25000);
    expect(entryFee(programme, {})).toBe(0);
    expect(entryFee({ ...programme, soldOut: true }, { joined: true })).toBe(0);
    expect(entryFee({ ...programme, stage: "COMING" }, { joined: true })).toBe(0);
  });

  it("answers from what it knows and hides what is not a story", () => {
    const page: EventPage = { event: { slug: "e", name: "E", story: null, startsOn: null, endsOn: null, expected: null, officialUrl: null, ended: false, places: [{ slug: "d", country: "TZ", countryName: "Tanzania", region: "Dodoma", venue: "Jamhuri", open: true, days: [] }] }, city: "d", today, roomsOpenOn: null, dates: null, tours: [], programme };
    expect(eventAnswers(page).map((a) => a.about)).toEqual(["PLACE", "ENTRY", "CHANGE", "WHO"]);
    expect(eventAnswers(page)[3].say).toBe("Organised and sponsored by CRDB BANK, with Yas.");
    expect(eventAnswers({ ...page, programme: null })[1].say).toContain("From the organiser");
    expect(inWords("npx prisma db execute --file a.sql")).toBeNull();
  });

  it("holds every place on the map and keeps the pins apart", () => {
    const points: [number, number][] = [[39.28, -6.816], [39.2663, -6.8244], [39.21, -6.77]];
    const view = fitMap(points, 330, 340);
    for (const p of points) {
      const [x, y] = onMap(p, view, 330, 340);
      expect(x).toBeGreaterThan(40); expect(x).toBeLessThan(290);
      expect(y).toBeGreaterThan(40); expect(y).toBeLessThan(300);
    }
    expect(fitMap([points[0]], 330, 340).zoom).toBe(15);
    const [a, b] = spreadPins([[100, 100], [100, 100]], 40);
    expect(a).toEqual([100, 100]);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(40);
  });
});
