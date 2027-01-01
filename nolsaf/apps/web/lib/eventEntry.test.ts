import { describe, expect, it } from "vitest";
import { cameForEvent, entryWord, holdLeft, keepRunners, missingFor, NOBODY, noteForEvent, phoneOnly, readRunners } from "./eventEntry";

const asha = { name: "Asha Juma", phone: "0712 345 678", emergencyPhone: "+255 713 000 111", shirt: "M" };
const box = () => { const kept = new Map<string, string>(); return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } }; };

describe("a runner", () => {
  it("is ready with a name, two different phones and a shirt", () => {
    expect(missingFor(asha)).toBeNull();
    expect(missingFor(NOBODY)).toBe("the full name");
    expect(missingFor({ ...asha, phone: "0712" })).toBe("a full phone number");
    expect(missingFor({ ...asha, emergencyPhone: "" })).toBe("someone to call");
    expect(missingFor({ ...asha, shirt: "" })).toBe("a shirt size");
  });
  it("needs whole phone numbers, with nothing else in them", () => {
    for (const phone of ["0765012370jjjgffdd", "07650123", "076501237012", "25571234567", "call me"]) expect(missingFor({ ...asha, emergencyPhone: phone })).toBe("the full phone number of someone to call");
    for (const phone of ["0765012370", "+255 765 012 370", "765012370", "+254 722 345 678", "+1 (202) 555-0147"]) expect(missingFor({ ...asha, emergencyPhone: phone })).toBeNull();
  });
  it("never lets letters into a phone box", () => {
    expect(phoneOnly("0765012370jjjgffdd")).toBe("0765012370"); expect(phoneOnly(" +255 765-012+370")).toBe("+255 765012370");
    expect(phoneOnly("1234567890123456789")).toBe("123456789012345"); expect(phoneOnly("abc")).toBe("");
  });
  it("cannot be their own person to call, however the number is written", () => {
    expect(missingFor({ ...asha, emergencyPhone: "+255712345678" })).toBe("another person's phone to call");
  });
});
describe("what this tab remembers", () => {
  it("keeps the runners of one stay apart from another's", () => {
    const store = box(); keepRunners("7:2027-02-06", [asha], store);
    expect(readRunners("7:2027-02-06", store)).toEqual([asha]); expect(readRunners("8:2027-02-06", store)).toBeNull();
  });
  it("ignores something broken", () => { const store = box(); store.setItem("nolsaf:runners:x", "{oops"); expect(readRunners("x", store)).toBeNull(); });
  it("knows the event the guest came from, and works without storage", () => {
    const store = box(); noteForEvent("hill-run", store);
    expect(cameForEvent("hill-run", store)).toBe(true); expect(cameForEvent("lake-run", store)).toBe(false); expect(cameForEvent("hill-run", null)).toBe(false);
  });
});
it("counts the hold down and then stops", () => {
  const now = Date.parse("2027-01-01T10:00:00Z");
  expect(holdLeft("2027-01-01T10:12:04Z", now)).toBe("12:04"); expect(holdLeft("2027-01-01T10:00:00Z", now)).toBeNull();
  expect([entryWord(1), entryWord(3)]).toEqual(["1 entry", "3 entries"]);
});
