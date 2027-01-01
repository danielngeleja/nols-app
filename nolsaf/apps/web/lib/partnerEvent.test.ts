import { describe, expect, it } from "vitest";
import { linkFor, shareWords, stepInWords } from "./partnerEvent";

const event: any = { name: "Kili run", startsOn: "2027-02-28", endsOn: "2027-02-28", expected: null, places: [] };
describe("a partner's event", () => {
  it("keeps the partner's code whatever is added to the link", () => {
    expect(linkFor("https://x.test/e?by=abc", "dar-es-salaam", "whatsapp")).toBe("https://x.test/e?by=abc&city=dar-es-salaam&channel=whatsapp");
    expect(linkFor("https://x.test/e?by=abc", "")).toBe("https://x.test/e?by=abc");
  });
  it("writes to guests and owners in both languages, and promises nothing", () => {
    for (const who of ["guests", "owners"] as const) for (const tongue of ["en", "sw"] as const) for (const region of ["Arusha", null]) {
      const words = shareWords(who, tongue, event, region);
      expect(words).toContain("Kili run"); expect(words).toContain("NoLSAF"); expect(words).not.toMatch(/undefined|null|—|guarantee|official/);
    }
  });
  it("shares a programme as one: race number and bed together", () => {
    const words = (stage: any, tongue: "en" | "sw") => shareWords("guests", tongue, event, "Arusha", { stage, fee: null, organiser: null, sponsors: [] });
    expect(words("SELLING", "en")).toContain("in one payment"); expect(words("SELLING", "sw")).toContain("malipo mamoja");
    expect(words("COMING", "en")).toContain("Entries open soon"); expect(words("DONE", "en")).toBe(shareWords("guests", "en", event, "Arusha"));
  });
  it("says one and many correctly", () => {
    expect(stepInWords({ kind: "ROOMS", count: 1, city: "a", region: "A" }).title).toBe("1 place of yours has no free room");
    expect(stepInWords({ kind: "OWNERS", count: 14, city: "a", region: "Arusha" })).toMatchObject({ title: "Arusha needs 14 more places", part: "owners" });
  });
});
