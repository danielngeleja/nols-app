import { describe, expect, it } from "vitest";

import { cancelDay, cancelSays, cancelStage, cancelWord, isOver, quoteOf, refundParts, tidyTitle } from "./words";

const money = { paid: 100000, percent: 50, refund: 50000, card: 0, admin: 5000, back: 45000, transferFee: true };
const claim = { decisionNote: null, money, refundProvider: null, refundReference: null };

describe("cancellation words", () => {
  it("never shows an approved or refunding request as just sent", () => {
    expect(["SUBMITTED", "APPROVED", "REFUND_PENDING", "WITHDRAWN", "PROCESSING"].map(cancelWord)).toEqual(["Sent to NoLSAF", "Approved", "Refund on its way", "Taken back", "Refund on its way"]);
    expect(["SUBMITTED", "NEED_INFO", "APPROVED", "REFUND_PENDING", "REFUNDED"].map(cancelStage)).toEqual([0, 1, 2, 3, 4]);
  });
  it("does not name a state it does not know", () => expect(cancelWord("SOMETHING_NEW")).toBe("With NoLSAF"));
  it("knows when there is nothing left to do", () => expect(["REFUNDED", "REJECTED", "WITHDRAWN", "APPROVED"].map(isOver)).toEqual([true, true, true, false]));
  it("says the money that arrives, not the share", () => {
    expect(cancelSays({ ...claim, status: "APPROVED" })).toContain("TZS 45,000");
    expect(cancelSays({ ...claim, status: "REFUNDED", refundProvider: "M-Pesa", refundReference: "AB1" })).toBe("TZS 45,000 went back by M-Pesa, reference AB1.");
  });
  it("tells a guest who checked in from one who changed their mind", () => {
    expect(cancelSays({ ...claim, status: "WITHDRAWN" })).toContain("still works");
    expect(cancelSays({ ...claim, status: "WITHDRAWN", decisionNote: "closed" })).toContain("checked in");
  });
  it("lights the part of the refund the guest stands in", () => {
    const until = { full: "2027-01-02T10:00:00Z", half: "2027-01-10T10:00:00Z" }, checkIn = "2027-01-14T10:00:00Z";
    const now = (at: string) => refundParts(until, checkIn, Date.parse(at)).find((part) => part.now)?.percent;
    expect([now("2027-01-01T00:00:00Z"), now("2027-01-05T00:00:00Z"), now("2027-01-12T00:00:00Z")]).toEqual([100, 50, 0]);
    // Booked four days before: the full refund outlasts the half.
    expect(refundParts({ full: "2027-01-11T10:00:00Z", half: "2027-01-10T10:00:00Z" }, checkIn, 0).map((part) => part.percent)).toEqual([100, 0]);
  });
  it("does not guess the money of a stay found by its code", () => {
    const found = { booking: { checkIn: "a", checkOut: "b", property: { title: "X" } }, eligibility: { eligible: true }, existingRequest: null };
    expect(quoteOf(found)).toBeNull();
    expect(quoteOf({ ...found, money })?.back).toBe(45000);
  });
  it("reads dates in East Africa", () => { expect(cancelDay("2027-01-01T22:00:00Z")).toBe("2 Jan"); expect(cancelDay(null)).toBe(""); });
  it("calms a shouting name", () => { expect(tidyTitle("SHERATON HOTEL")).toBe("Sheraton Hotel"); expect(tidyTitle("LaVilla")).toBe("LaVilla"); });
});
