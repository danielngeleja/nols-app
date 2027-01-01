import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));
import { STARTING_SETTINGS } from "../lib/eventProgramme.js";
import { programmeForGuests, programmeOnPage, programmesOn, stageOf } from "../lib/eventProgrammeSell.js";

const day = (from: number) => new Date(Date.parse(new Date().toISOString().slice(0, 10)) + from * 86_400_000);
const settings = { ...STARTING_SETTINGS, entryFee: 35_000, entries: 50, organiser: { kind: "PARTNER" as const, name: "Sample Runners", contact: "0712000000" } };
const event = (more = {}) => ({ id: 7, kind: "PROGRAMME", status: "LIVE", startsOn: day(60), endsOn: day(61), ...more });
const programme = (more = {}) => ({ id: 9, publicKey: "a".repeat(20), eventId: 7, title: "TEMBEA", status: "JOINING", sellingAt: null, calledOffAt: null, entriesTaken: 0, settings, ...more });

beforeEach(() => { process.env.PROGRAMMES_OPEN = "1"; });

describe("what guests are told of a programme, and when", () => {
  const stage = (p = {}, e = {}, signed = true) => stageOf(programme(p), event(e), settings, signed);
  it("says it is coming once a sponsor signed and owners are joining", () => {
    expect(stage()).toBe("COMING");
    expect(stage({}, {}, false)).toBe("OFF");
    for (const status of ["PREPARING", "INVITING", "CLOSED"]) expect(stage({ status })).toBe("OFF");
    expect(stage({}, { startsOn: null, endsOn: null })).toBe("OFF"); expect(stage({}, { status: "DRAFT" })).toBe("OFF");
    expect(stage({}, { startsOn: day(1), endsOn: day(1) })).toBe("OFF");
  });
  it("sells, then says entries are closed, and has nothing to offer once it was called off or switched off", () => {
    const sold = { status: "SELLING", sellingAt: day(-9) };
    expect(stage(sold)).toBe("SELLING");
    expect(stage(sold, { startsOn: day(1), endsOn: day(1) })).toBe("DONE");
    expect(stage({ ...sold, status: "CLOSED" }, { startsOn: day(-3), endsOn: day(-3) })).toBe("DONE");
    expect(stage({ ...sold, status: "CLOSED", calledOffAt: day(-1) })).toBe("OFF");
    process.env.PROGRAMMES_OPEN = "0"; expect(stage(sold)).toBe("OFF");
  });
});

describe("the event page", () => {
  const db = (p = {}, signedOn: Date | null = day(-3)) => {
    const sponsors = [{ id: 1, programmeId: 9, name: "Sample Bank", role: "BANK", provider: "CRDB", signedOn: day(-3) }, { id: 2, programmeId: 9, name: "Waiting Phones", role: "WALLET", provider: "yas", signedOn }];
    return {
      eventProgramme: { findUnique: async () => programme(p), findMany: async () => [programme(p)] },
      eventProgrammeSponsor: { findMany: async ({ where }: any) => { expect(where.signedOn).toEqual({ not: null }); return sponsors.filter((s) => s.signedOn); } },
      eventProgrammeProperty: { findMany: async () => [{ id: 3, programmeId: 9, propertyId: 1, percent: 5 }] },
    };
  };
  it("never says the fee, a sponsor who has not signed, the organiser's contact or an owner's percent before tickets open", async () => {
    const shown = await programmeOnPage(db({}, null), event()), told = programmeForGuests(shown!, event());
    expect(told).toMatchObject({ stage: "COMING", fee: 0, soldOut: false, left: null, places: 1, organiser: "Sample Runners", sponsors: ["Sample Bank"] });
    expect(JSON.stringify(told)).not.toMatch(/35000|Waiting|0712000000|percent/);
  });
  it("lists it in short, with the fee only while it sells", async () => {
    expect((await programmesOn(db(), [event()])).get(7)).toEqual({ key: "a".repeat(20), stage: "COMING", fee: null, organiser: "Sample Runners", sponsors: ["Sample Bank", "Waiting Phones"], places: 1, backers: [{ name: "Sample Bank", provider: "CRDB" }, { name: "Waiting Phones", provider: "yas" }] });
    expect((await programmesOn(db({ status: "SELLING", sellingAt: day(-1) }), [event()])).get(7)).toMatchObject({ stage: "SELLING", fee: 35_000 });
  });
  it("never falls back to an ordinary event, and names nobody while it has nothing to offer", async () => {
    for (const p of [{ status: "INVITING" }, { status: "CLOSED", calledOffAt: day(-1) }]) {
      expect((await programmesOn(db(p), [event()])).get(7)).toEqual({ key: "a".repeat(20), stage: "OFF", fee: null, organiser: null, sponsors: [], places: 0, backers: [] });
      const told = programmeForGuests((await programmeOnPage(db(p), event()))!, event());
      expect(told).toMatchObject({ stage: "OFF", fee: 0, places: 0, organiser: null, sponsors: [], calledOff: "calledOffAt" in p });
    }
  });
  it("is ordinary while only planned, whatever the plan says", async () => {
    const ordinary = event({ kind: "ORDINARY" });
    expect(await programmeOnPage(db(), ordinary)).toBeNull(); expect((await programmesOn(db(), [ordinary])).size).toBe(0);
  });
});
