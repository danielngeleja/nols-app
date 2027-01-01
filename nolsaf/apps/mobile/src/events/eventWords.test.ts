import { describe, expect, it } from "vitest";

import { dayParts, entryWords, eventDays, kindOf, landOf, nextEvent, placesLine, programmeOf, toGo, todayEat } from "./eventWords";
import type { EventListItem, ProgrammeShort } from "./types";

const programme: ProgrammeShort = { stage: "SELLING", fee: 25000, organiser: null, sponsors: [] };
const event = (over: Partial<EventListItem> = {}): EventListItem => ({ slug: "a", name: "A", story: null, startsOn: "2027-02-07", endsOn: "2027-02-07", expected: null, places: [], programme: null, stays: null, ...over });

describe("events", () => {
  it("says when an event is", () => {
    expect(eventDays(event())).toBe("Sunday 7 February 2027");
    expect(eventDays(event({ startsOn: "2027-04-10", endsOn: "2027-04-11" }))).toBe("10 to 11 April 2027");
    expect(eventDays(event({ startsOn: "2027-06-29", endsOn: "2027-07-02" }))).toBe("29 June to 2 July 2027");
    expect(eventDays(event({ startsOn: null, endsOn: null, expected: "June 2027" }))).toBe("June 2027");
    expect(eventDays(event({ startsOn: null, endsOn: null }))).toBe("Dates to come");
    expect(dayParts("2027-02-07")).toMatchObject({ day: 7, short: "Feb", weekday: "Sunday" });
  });

  it("counts the days in Tanzania", () => {
    expect(todayEat(Date.parse("2026-12-31T21:30:00Z"))).toBe("2027-01-01");
    expect(toGo(event(), "2026-12-31")).toBe("38 days to go");
    expect(toGo(event(), "2027-02-06")).toBe("Tomorrow");
    expect(toGo(event(), "2027-02-07")).toBe("Today");
    expect(toGo(event({ endsOn: "2027-02-09" }), "2027-02-08")).toBe("On now");
    expect(toGo(event({ startsOn: null }), "2027-02-08")).toBeNull();
  });

  it("draws each kind on its own land", () => {
    expect(kindOf("Kilimanjaro Marathon")).toBe("ROAD");
    expect(kindOf("KIMBIA NA NoLSAF")).toBe("ROAD");
    expect(kindOf("Sauti za Busara")).toBe("STAGE");
    expect(kindOf("Family day")).toBe("GATHERING");
    expect(landOf("Dar es Salaam", "ROAD")).toEqual({ land: "WATER", city: true });
    expect(landOf("Kilimanjaro", "ROAD")).toEqual({ land: "MOUNTAIN", city: false });
  });

  it("names the places shortly", () => {
    const at = (region: string) => ({ region, countryName: "Tanzania" });
    expect(placesLine([at("Dodoma")])).toBe("Dodoma, Tanzania");
    expect(placesLine([at("Dodoma"), at("Arusha")])).toBe("Dodoma and Arusha");
    expect(placesLine([at("Dodoma"), at("Arusha"), at("Moshi")])).toBe("Dodoma, Arusha and 1 more");
  });

  it("says a price only while entries are sold", () => {
    expect(entryWords(programme)).toMatchObject({ state: "open", note: "TSh 25,000" });
    expect(entryWords({ stage: "COMING", fee: null }).state).toBe("soon");
    expect(entryWords({ stage: "DONE", fee: null }).state).toBe("shut");
    expect(programmeOf({ programme: { ...programme, stage: "OFF" } })).toBeNull();
  });

  it("puts the soonest programme on the home page, else the soonest event", () => {
    const race = event({ slug: "race" }), sold = event({ slug: "sold", programme });
    expect(nextEvent([race, sold])?.slug).toBe("sold");
    expect(nextEvent([event({ slug: "none", startsOn: null }), race])?.slug).toBe("race");
    expect(nextEvent([])).toBeNull();
  });
});
