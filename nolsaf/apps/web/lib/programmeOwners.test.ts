import { describe, expect, it } from "vitest";
import { ago, eatDay, eventNightsOf, meetingWords, proper } from "../app/(admin)/admin/sales/events/programmes/model";

describe("the owners list", () => {
  it("counts days in Tanzania, not in UTC", () => expect(eatDay("2026-12-30T21:30:00Z")).toBe("2026-12-31"));
  it("says how long ago", () => expect(["2026-12-31", "2026-12-30", "2026-12-26"].map((d) => ago(d, "2026-12-31"))).toEqual(["today", "yesterday", "5 days ago"]));
  it("reads capitals as a name and leaves the rest", () => expect(["UPANGA MASHARIKI", "DAR ES SALAAM", "NoLSAF VILLA"].map(proper)).toEqual(["Upanga Mashariki", "Dar es Salaam", "NoLSAF VILLA"]));
  it("tells a sponsor the totals and names nobody", () => {
    const host = (title: string, area: string, rooms: number, price: number) => ({ title, owner: "Secret Owner", area, city: "Dar es Salaam", state: "INTERESTED", rooms, percent: null, price });
    const data = { programme: { title: "TEMBEA USHINDE", settings: { levels: [5] } }, event: { where: "Dar es Salaam", dates: "7 February 2027" }, firstDay: "2027-02-07", lastDay: "2027-02-07", owners: [host("Hidden One", "MBURAHATI", 16, 60000), host("Hidden Two", "UPANGA MASHARIKI", 13, 120000)] } as any;
    expect(eventNightsOf(data)).toBe(2);
    const words = meetingWords(data);
    expect(words).toContain("TSh 2,520,000 a night at the owners' own prices, and TSh 5,040,000 for the 2 event nights");
    expect(words).toContain("Mburahati (16 rooms), Upanga Mashariki (13 rooms)");
    expect(words).not.toMatch(/Hidden|Secret/);
  });
});
