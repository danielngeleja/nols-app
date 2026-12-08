import { describe, expect, it } from "vitest";
import { darDay, isStayDay, stayDateWindow } from "./longStayDates";

describe("Long-stay move-in dates", () => {
  it("uses Dar es Salaam’s calendar day when UTC is still the previous day", () => {
    const evening = new Date("2026-12-06T21:00:00Z");
    expect(darDay(evening)).toBe("2026-12-07");
    expect(stayDateWindow("2026-12-06", evening)).toEqual({ first: "2026-12-09", last: "2027-02-05" });
  });

  it("honours the listing’s first available day and leaves impossible windows closed", () => {
    const now = new Date("2026-12-07T09:00:00Z");
    expect(stayDateWindow("2026-12-12", now).first).toBe("2026-12-12");
    const unavailable = stayDateWindow("2027-02-06", now);
    expect(unavailable.first > unavailable.last).toBe(true);
  });

  it("rejects dates that roll over silently", () => {
    expect(isStayDay("2027-02-29")).toBe(false);
    expect(isStayDay("2028-02-29")).toBe(true);
    expect(isStayDay("2028-2-29")).toBe(false);
  });
});
