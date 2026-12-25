import { describe, expect, it, vi } from "vitest";
import { answerWithoutDashes, plainDashes } from "./plainDashes.js";

describe("plain dashes", () => {
  it("reads naturally without a dash", () => {
    expect(plainDashes("Peak beach season December–February. Hotels fill quickly — book early.")).toBe("Peak beach season December to February. Hotels fill quickly, book early.");
    expect(plainDashes("Kilimanjaro Trek – Marangu Route (5 days)")).toBe("Kilimanjaro Trek, Marangu Route (5 days)");
    expect(plainDashes("$20 – $30, 5–7 nights")).toBe("$20 to $30, 5 to 7 nights");
    expect(plainDashes("—")).toBe("");
  });
  it("leaves codes, links and hyphens alone", () => {
    for (const one of ["DAR_ES_SALAAM", "e-visa", "2026-12-25T10:00:00.000Z", "https://www.nolsaf.com/a-b"]) expect(plainDashes(one)).toBe(one);
  });
  it("cleans every text in an answer and keeps numbers and dates", () => {
    const json = vi.fn(), res = { json } as any, next = vi.fn();
    answerWithoutDashes({} as any, res, next);
    res.json({ total: 5, at: new Date(0), rows: [{ note: "Single entry — e-visa" }], none: null });
    expect(next).toHaveBeenCalled();
    expect(json).toHaveBeenCalledWith({ total: 5, at: "1970-01-01T00:00:00.000Z", rows: [{ note: "Single entry, e-visa" }], none: null });
  });
});
