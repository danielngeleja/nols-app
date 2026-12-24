import { describe, expect, it } from "vitest";
import { canRing, saysSomething, visitGaps } from "./visitRequest";

const empty = { contactName: "", contactPhone: "", contactEmail: "", propertyName: "", propertyType: "", estimatedRooms: "", regionCode: "", location: "", owns: false, consent: false };
const full = { ...empty, contactName: "Asha Mollel", contactPhone: "0754 210 936", propertyName: "Meru View", propertyType: "Lodge", estimatedRooms: "12", regionCode: "OTHER", location: "Usa River", owns: true, consent: true };

describe("visit request", () => {
  it("asks for everything that shows a real property", () => {
    expect(Object.keys(visitGaps(empty, 0))).toEqual(["propertyType", "propertyName", "estimatedRooms", "location", "regionCode"]);
    expect(Object.keys(visitGaps(empty, 2))).toEqual(["contactName", "contactPhone", "owns", "consent"]);
    expect([0, 1, 2].map((step) => visitGaps(full, step))).toEqual([{}, {}, {}]);
    expect(visitGaps({ ...full, contactEmail: "asha@" }, 2)).toEqual({ contactEmail: "Check the email" });
  });
  it("refuses words typed to get past a field", () => {
    expect(["aaaa", "test", "..", "123", "N/A", " "].map(saysSomething)).toEqual(Array(6).fill(false));
    expect(["Oa", "7 Eleven Lodge", "Mbezi", "Hoteli ya Bahari"].map(saysSomething)).toEqual(Array(4).fill(true));
  });
  it("only takes a number that can ring", () => {
    expect(["0754 210 936", "+255 754 210 936", "754210936"].map(canRing)).toEqual(Array(3).fill(true));
    expect(["0000000000", "0777777777", "0912345678", "0754 210", "07 call me", "123456789", "0222 114 512", "+254 722 000 111"].map(canRing)).toEqual(Array(8).fill(false));
  });
});
