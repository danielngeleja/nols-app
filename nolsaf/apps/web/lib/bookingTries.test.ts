import { describe, expect, it } from "vitest";
import { endInWords, helpMessage, initials, needsHelp, triesInWords, whatsappPhone, type BookingTry } from "./bookingTries";

const one = (over: Partial<BookingTry> = {}): BookingTry => ({ ref: "bk", name: "Asha Test", country: null, stay: "Lodge", spot: 1, end: "FAILED", method: "MNO", times: 1, paidLater: false, createdAt: "2026-12-21T16:42:00Z", checkIn: "2026-12-30T12:00:00Z", nights: 2, amount: 1, ...over });

describe("booking tries in words", () => {
  it("says what happened and where guests are lost", () => {
    expect(triesInWords([1, 1, 0, 0], [one()])).toEqual({ said: "1 guest tried to book.", lost: "Their payment failed." });
    expect(triesInWords([1, 1, 1, 0], [one({ end: "COMING" })]).lost).toBeNull();
    expect(triesInWords([9, 7, 4, 2], [])).toEqual({ said: "9 tries, 4 paid.", lost: "Most who stopped were already at payment." });
    expect(triesInWords([9, 7, 4, 2], [one({ spot: 2, end: "CANCELLED" })]).said).toBe("9 tries, 4 paid, 1 of them cancelled.");
    expect(triesInWords([5, 1, 0, 0], []).lost).toBe("Most who stopped never reached payment.");
    expect(triesInWords([3, 3, 3, 1], []).lost).toBeNull();
  });
  it("offers help only to a guest who stopped and did not pay later", () => {
    expect([one(), one({ paidLater: true }), one({ end: "PAYING" }), one({ end: "CANCELLED" })].map(needsHelp)).toEqual([true, false, false, false]);
  });
  it("writes the end, the initials and a message without a dash", () => {
    expect(endInWords(one({ end: "COMING" }))).toBe("Arrives 30 Dec");
    expect([initials("asha juma ali"), initials(null)]).toEqual(["AJ", "?"]);
    expect(helpMessage(one())).toMatch(/^Hello Asha, this is NoLSAF\..*did not go through/);
    expect(["0712 345 678", "+255 712 345 678", "00254 700 000 000"].map(whatsappPhone)).toEqual(["255712345678", "255712345678", "254700000000"]);
  });
});
