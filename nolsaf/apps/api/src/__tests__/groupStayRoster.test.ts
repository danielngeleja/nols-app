import { describe, expect, it } from "vitest";
import { CreateGroupBookingInput } from "../schemas/groupBookingSchemas.js";
import { plainCell, toCsv } from "../lib/csv.js";

const request = (roster: unknown[]) => ({
  groupType: "team", toRegion: "ARUSHA", accommodationType: "lodge", headcount: 4, roomSize: 2, roomsNeeded: 2, useDates: false, arrangements: {}, roster,
});

describe("the passenger list, whatever the page sent", () => {
  it("is saved as plain text with only its own fields", () => {
    const roster = CreateGroupBookingInput.parse(request([
      { firstname: '=HYPERLINK("http://bad.test")', lastname: "-", phone: "+255 712<b>", age: "x1", nationality: "<script>TZ\u202e", isAdmin: true },
      { firstname: "Asha", lastname: "@SUM(1)" },
    ])).roster;
    expect(roster).toEqual([
      { firstname: 'HYPERLINK("http://bad.test")', lastname: "-", phone: "+255 712", age: "", nationality: "scriptTZ" },
      { firstname: "Asha", lastname: "SUM(1)" },
    ]);
  });
  it("refuses a list without names or longer than our largest group", () => {
    expect(CreateGroupBookingInput.safeParse(request([{ firstname: " \u200b", lastname: "x" }])).success).toBe(false);
    expect(CreateGroupBookingInput.safeParse(request(Array(1001).fill({ firstname: "A", lastname: "B" }))).success).toBe(false);
  });
});

describe("files the team downloads", () => {
  it("never carry a formula a visitor typed, and keep numbers as they are", () => {
    for (const bad of ["=1+1", "+cmd|' /C calc'!A0", "@SUM(A1)", "-2+3+cmd|x", "\t=1", "\uff1d1"]) expect(plainCell(bad).startsWith("'")).toBe(true);
    for (const good of ["Asha", "+255 712 345 678", "-1500.50", "", null]) expect(plainCell(good)).toBe(good ?? "");
    expect(plainCell(-5)).toBe("-5");
    expect(toCsv([{ name: '=A1,"x"', total: -20 }])).toBe('name,total\n"\'=A1,""x""",-20');
  });
});
