import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { STARTING_SETTINGS } from "../lib/eventProgramme.js";
import { addMonths, eventNights, joinChecks, joinOpen, roomPrices, sponsorOfAccount, termsFor } from "../lib/eventProgrammeJoin.js";

const TODAY = "2027-01-10";
const crdb = { name: "CRDB Bank", role: "BANK", provider: "CRDB", signedOn: "2027-01-02", contractEndsOn: "2028-06-30" };
const good = { event: { startsOn: "2027-07-10", endsOn: "2027-07-11" }, title: "TEMBEA USHINDE na CRDB", settings: { ...STARTING_SETTINGS, organiser: { kind: "PARTNER" as const, name: "Dodoma Runners", contact: null } }, joinBy: "2027-06-26", sponsors: [crdb] };
const undone = (change: any) => joinChecks({ ...good, ...change }, TODAY).filter((c) => !c.done).map((c) => c.key);

beforeEach(() => { process.env.PROGRAMMES_JOIN_FROM = "2027-01-01"; });
afterEach(() => { delete process.env.PROGRAMMES_JOIN_FROM; });

describe("when owners can join", () => {
  it("opens only when everything is in place", () => {
    expect(undone({})).toEqual([]);
    expect(undone({ event: { startsOn: null, endsOn: null } })).toEqual(["dates", "covers", "joinBy"]);
    expect(undone({ sponsors: [{ ...crdb, signedOn: null }] })).toEqual(["contract", "covers", "title"]);
    expect(undone({ sponsors: [{ ...crdb, contractEndsOn: "2028-04-10" }] })).toEqual(["covers"]);
    expect(undone({ joinBy: "2027-06-27" })).toEqual(["joinBy"]);
    expect(undone({ settings: STARTING_SETTINGS })).toEqual(["organiser"]);
    delete process.env.PROGRAMMES_JOIN_FROM; expect(undone({})).toEqual(["payouts"]);
    process.env.PROGRAMMES_JOIN_FROM = "2027-02-31"; expect(undone({})).toEqual(["payouts"]);
  });

  it("closes after the last day", () => {
    const programme = { status: "JOINING", joinBy: "2027-06-26" };
    expect([joinOpen(programme, "2027-06-26"), joinOpen(programme, "2027-06-27"), joinOpen({ ...programme, status: "INVITING" }, TODAY), joinOpen(programme, "2026-12-31")]).toEqual([true, false, false, false]);
  });
});

describe("dates and accounts", () => {
  it("counts months by the calendar and nights from the night before", () => {
    expect([addMonths("2027-07-11", 9), addMonths("2027-05-31", 9), addMonths("2027-12-31", 2), addMonths("2027-07-11", 0)]).toEqual(["2028-04-11", "2028-02-29", "2028-02-29", "2027-07-11"]);
    expect(eventNights({ startsOn: new Date("2027-07-10T00:00:00Z"), endsOn: null })).toEqual({ first: "2027-07-09", last: "2027-07-10", lastDay: "2027-07-10" });
  });

  it("accepts only an account with a signed sponsor", () => {
    const yas = { name: "Yas", role: "WALLET", provider: "yas", signedOn: "2027-01-02" };
    const at = (type: string, provider: string, sponsors: any[] = [crdb, yas]) => sponsorOfAccount({ type, provider }, sponsors)?.name ?? null;
    expect([at("BANK", "CRDB Bank PLC"), at("BANK", "NMB"), at("MOBILE_MONEY", "tigo"), at("MOBILE_MONEY", "vodacom"), at("MOBILE_MONEY", "CRDB"), at("BANK", "CRDB", [{ ...crdb, signedOn: null }])]).toEqual(["CRDB Bank", null, "Yas", null, null, null]);
  });
});

describe("the terms", () => {
  const input = { title: "TEMBEA USHINDE", property: "Karume", settings: STARTING_SETTINGS, nights: { first: "2027-07-09", last: "2027-07-11" }, rooms: 2, percent: 5, prices: [{ room: "Double", price: 80000 }], currency: "TZS", sponsor: "CRDB Bank", account: "CRDB ***456", routeEndsOn: "2028-04-11", waitHours: 72 };
  it("say the real numbers, and any change makes a new text", () => {
    const terms = termsFor(input);
    expect(terms.body).toMatch(/Double TSh 80,000/); expect(terms.body).toMatch(/I receive TSh 76,000/); expect(terms.body).toMatch(/until 11 April 2028/); expect(terms.body).toMatch(/9 July 2027/);
    expect(termsFor(input).hash).toBe(terms.hash);
    for (const change of [{ rooms: 3 }, { percent: 7 }, { prices: [{ room: "Double", price: 90000 }] }, { account: "CRDB ***457" }, { routeEndsOn: "2028-04-12" }]) expect(termsFor({ ...input, ...change }).hash).not.toBe(terms.hash);
  });
  it("read room prices from the rooms, or the one price", () => {
    expect(roomPrices({ roomsSpec: [{ roomType: "Twin", pricePerNight: "50000" }, { roomType: "Closed", price: 0 }], basePrice: 40000 })).toEqual([{ room: "Twin", price: 50000 }]);
    expect(roomPrices({ roomsSpec: null, basePrice: 40000 })).toEqual([{ room: "Every room", price: 40000 }]);
    expect(roomPrices({})).toEqual([]);
  });
});
