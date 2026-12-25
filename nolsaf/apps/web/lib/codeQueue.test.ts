import { describe, expect, it } from "vitest";
import { actsOf, doneInWords, isLate, problemOf, recordOf, waited, whyInWords, type Why } from "./codeQueue";

const NOW = Date.parse("2026-12-28T12:00:00Z");
describe("guests waiting for a code, in words", () => {
  it("offers sending only where a code may really be sent", () => {
    const acts = (why: Why) => actsOf(why).map((one) => one.act);
    expect(acts("PAYMENT")).toEqual(["check-payment"]);
    expect(acts("NOT_MADE")).toEqual(["repair"]);
    expect(acts("SAME_CONTACT")).toEqual(["SEND", "CLOSE"]);
    expect(acts("OVER")).toEqual(["CLOSE"]);
    for (const why of ["ROOM", "REFUND", "STAY_ENDED", "WORKING", "SENT", "NOT_PAID", "CLOSED"] as Why[]) expect(acts(why)).toEqual([]);
  });
  it("names the owner, the note and where a code went", () => {
    expect(whyInWords({ kind: "ASK", why: "UNREACHABLE", owner: "Juma" })).toContain("Juma asked");
    expect(whyInWords({ kind: "ASK", why: "CLOSED", note: "Guest has it" })).toBe("Closed without sending: Guest has it");
    expect(whyInWords({ kind: "ASK", why: "SENT", channel: "SMS", sentTo: "*** 123" })).toBe("Sent to the guest by SMS, *** 123.");
    expect(whyInWords({ kind: "CASE", why: "ROOM" })).toContain("another stay or a refund");
  });
  it("counts the wait and opens the right record", () => {
    expect(waited("2026-12-28T11:20:00Z", NOW)).toBe("40 min");
    expect(waited("2026-12-25T12:00:00Z", NOW)).toBe("3 days");
    expect(isLate("2026-12-27T11:00:00Z", NOW)).toBe(true);
    expect(recordOf({ kind: "CASE", key: "pc_a", bookingRef: "bk_b" })).toBe("/admin/payment-cases/pc_a");
    expect(recordOf({ kind: "ASK", key: "4", bookingRef: "bk_b" })).toBe("/admin/bookings/bk_b");
  });
  it("never says a code arrived when it did not", () => {
    expect(doneInWords("repair", { deliveredVia: [] })).toContain("did not reach");
    expect(doneInWords("resend", { deliveredVia: ["SMS"] })).toBe("The code was sent by SMS.");
    expect(problemOf({ response: { data: { require2fa: true } } })).toContain("finance code");
  });
});
