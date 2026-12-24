import { describe, expect, it } from "vitest";
import { chargeRows, isZanzibar, tripCharges } from "./nolscopeCharges.js";

const island = { zanzibar: true, nights: 4 }, park = { zanzibar: false, nights: 3 };
const tax = { parkCode: "GOV_TAX_ZANZIBAR", adultForeignerFee: "5.00", childForeignerFee: null, isActive: true, lastVerified: new Date() };

describe("government charges", () => {
  it("counts each part of the country once for each person", () => {
    const both = tripCharges([], [park, island, park], "DE", 2, 1);
    expect(both.detail.map((one) => one.total)).toEqual([132, 110]);
    expect(both).toMatchObject({ total: 242, insured: true });
  });
  it("leaves out who does not pay", () => {
    expect(tripCharges([], [park], "KE", 2, 0)).toEqual({ total: 0, detail: [], insured: false, note: undefined });
    expect(tripCharges([], [island], "KE", 1, 0).total).toBe(44);
    expect(tripCharges([tax], [island, park], "TZ", 2, 0)).toMatchObject({ total: 0, note: undefined });
  });
  it("never guesses the nightly tax, and counts the nights once it is set", () => {
    expect(tripCharges([], [island], "DE", 1, 0).note).toMatch(/not in this total/);
    const set = tripCharges([tax], [island], "DE", 2, 0);
    expect(set.detail[1]).toMatchObject({ nights: 4, adult: 5, total: 40 });
    expect(set.note).toBeUndefined();
    expect(tripCharges([{ ...tax, isActive: false }], [island], "DE", 2, 0).detail).toHaveLength(1);
  });
  it("knows Zanzibar and shows every charge to admin", () => {
    expect([isZanzibar({ destinationCode: "PEMBA" }), isZanzibar({ destinationCode: "ARUSHA", region: "Northern Circuit" })]).toEqual([true, false]);
    expect(chargeRows([tax]).map((one) => [one.id, one.adultForeignerFee, one.isActive])).toEqual([[1, 44, true], [2, 44, true], [3, 5, true]]);
  });
});
