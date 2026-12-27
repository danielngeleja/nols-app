import { describe, expect, it } from "vitest";
import { COUNTRIES } from "../lib/countries";
import { CARD_COUNTRIES, IdentityDraft, identityProblems } from "./identityCheck";

const now = new Date("2026-12-27T09:00:00Z");
const draft: IdentityDraft = { idType: "NATIONAL_ID", country: "TZ", nationality: "", number: "19900101-11111-00001-23", name: " Asha  Juma ", born: "1990-01-01", expires: "2030-01-01" };
const wrong = (over: Partial<IdentityDraft>) => Object.keys(identityProblems({ ...draft, ...over }, now));

describe("ID details", () => {
  it("accepts a real card and a passport", () => {
    expect(wrong({})).toEqual([]);
    expect(wrong({ idType: "PASSPORT", country: "KE", nationality: "KE", number: "ak123456" })).toEqual([]);
  });

  it("names the one part that is wrong", () => {
    expect(wrong({ number: "1234" })).toEqual(["number"]);
    expect(wrong({ name: "A1" })).toEqual(["name"]);
    expect(wrong({ born: "1990-02-30" })).toEqual(["born"]);
    expect(wrong({ expires: "2027-01-10" })).toEqual(["expires"]);
    expect(wrong({ idType: "PASSPORT", nationality: "KE", number: "ABCDEFG" })).toEqual(["number"]);
  });

  it("turns 18 on the birthday, not before", () => {
    expect(wrong({ born: "2008-12-27" })).toEqual([]);
    expect(identityProblems({ ...draft, born: "2008-12-28" }, now).born).toMatch(/18/);
  });

  it("sends Tanzanians away from a residence permit", () => {
    expect(wrong({ idType: "RES_PERMIT", nationality: "TZ", number: "RP123456" })).toEqual(["nationality"]);
  });
});

describe("country names", () => {
  it("has one name for each code and every card country", () => {
    expect(new Set(COUNTRIES.map((country) => country.code)).size).toBe(COUNTRIES.length);
    expect(COUNTRIES.every((country) => /^[A-Z]{2}$/.test(country.code) && country.name.length > 2)).toBe(true);
    for (const code of CARD_COUNTRIES) expect(COUNTRIES.some((country) => country.code === code)).toBe(true);
  });
});
