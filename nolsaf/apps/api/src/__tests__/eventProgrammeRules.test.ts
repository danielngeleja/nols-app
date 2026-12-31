import { describe, expect, it } from "vitest";
import { STARTING_SETTINGS, programmeForOthers, roomsAsked, settingsOf, settingsSchema, sponsorSchema, unsignedSponsorIn, whyNotInviting } from "../lib/eventProgramme.js";

const event = { status: "DRAFT", startsOn: null, endsOn: null, slug: "tembea" };

describe("programme rules", () => {
  it("starts at nine months and fills in points that were never saved", () => {
    expect(settingsOf(null).routeMonths).toBe(9);
    expect(settingsOf({ wanted: 40 })).toEqual({ ...STARTING_SETTINGS, wanted: 40 });
    expect(settingsOf({ wanted: "many" })).toEqual(STARTING_SETTINGS);
  });

  it("refuses levels that do not rise and more loose entries than entries", () => {
    expect(settingsSchema.safeParse({ ...STARTING_SETTINGS, levels: [7, 5] }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...STARTING_SETTINGS, entries: 100, entryOnly: 200 }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...STARTING_SETTINGS, entries: 300, entryOnly: 50 }).success).toBe(true);
  });

  it("finds an unsigned sponsor's name, and lets a signed one through", () => {
    const crdb = { name: "CRDB Bank Plc", signedOn: null }, yas = { name: "Mixx by Yas", signedOn: null };
    expect(unsignedSponsorIn("TEMBEA USHINDE na CRDB MARATHON", [crdb])).toBe("CRDB Bank Plc");
    expect(unsignedSponsorIn("Yas city run", [yas])).toBe("Mixx by Yas");
    expect(unsignedSponsorIn("TEMBEA USHINDE", [crdb, yas])).toBeNull();
    expect(unsignedSponsorIn("Bank street run", [crdb])).toBeNull();
    // Nobody has listed the bank yet: its name is still kept away from owners.
    expect(unsignedSponsorIn("TEMBEA USHINDE NA CRDB", [])).toBe("CRDB"); expect(unsignedSponsorIn("Kili run by M-Pesa", [])).toBe("M-Pesa");
    expect(unsignedSponsorIn("TEMBEA USHINDE NA CRDB", [{ ...yas, signedOn: new Date() }])).toBe("CRDB");
    expect(unsignedSponsorIn("TEMBEA USHINDE na CRDB MARATHON", [{ ...crdb, signedOn: new Date() }])).toBeNull();
  });

  it("keeps payout places to the right kind of sponsor", () => {
    expect(sponsorSchema.safeParse({ name: "CRDB", role: "BANK", provider: "CRDB" }).success).toBe(true);
    expect(sponsorSchema.safeParse({ name: "CRDB", role: "WALLET", provider: "CRDB" }).success).toBe(false);
  });

  it("asks a small place for half its rooms", () => {
    expect([roomsAsked(2, 10), roomsAsked(2, 4), roomsAsked(2, 3), roomsAsked(2, 1), roomsAsked(5, 6)]).toEqual([2, 2, 2, 1, 3]);
  });

  it("says why owners cannot be asked yet", () => {
    const ok = { open: true, event, cities: 1, named: null };
    expect(whyNotInviting(ok)).toBeNull();
    expect(whyNotInviting({ ...ok, open: false })).toMatch(/not switched on/);
    expect(whyNotInviting({ ...ok, cities: 0 })).toMatch(/on the map/);
    expect(whyNotInviting({ ...ok, named: "CRDB" })).toMatch(/CRDB/);
    expect(whyNotInviting({ ...ok, event: { status: "LIVE", endsOn: "2020-01-01" } })).toMatch(/over/);
  });

  it("never shows owners an unsigned sponsor", () => {
    const seen = programmeForOthers({ publicKey: "a", title: "TEMBEA USHINDE", settings: null }, event, [{ name: "CRDB", role: "BANK", signedOn: null }, { name: "Yas", role: "WALLET", signedOn: new Date() }]);
    expect(JSON.stringify(seen)).not.toContain("CRDB");
    expect(seen.sponsors).toEqual([{ name: "Yas", role: "WALLET" }]);
    expect(seen.slug).toBeNull();
  });
});
