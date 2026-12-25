import { describe, expect, it } from "vitest";
import { firstView, inWords, kindInWords, methodInWords, money, needsYou, payoutLink, sums } from "./paymentDesk";

const base = { from: "PAYMENT" as const, amount: 900, currency: "TZS", expected: null, owner: null, who: "Asha" };
describe("payments in words", () => {
  it("never adds dollars to shillings", () => {
    expect(sums({ count: 2, money: { TZS: 1500, USD: 40.5 } })).toEqual({ main: "TSh 1,500", more: "and USD 40.5" });
    expect(sums({ count: 0, money: {} })).toEqual({ main: "TSh 0", more: null });
    expect(money(1234.6)).toBe("TSh 1,235");
  });
  it("tells a held payment from a small accepted difference", () => {
    expect(inWords({ ...base, state: "WRONG_AMOUNT", expected: 1000 })).toContain("not confirmed");
    expect(inWords({ ...base, state: "RECEIVED", expected: 1000 })).toContain("TSh 100 less");
    expect(inWords({ ...base, from: "CLAIM", state: "BY_HAND" })).toContain("No transfer");
  });
  it("opens on what needs a person", () => {
    const n = (count: number) => ({ count, money: {} }), line = (lost: number, send: number) => ({ IN: n(9), SEND: n(send), SENT: n(9), LOST: n(lost) });
    expect([firstView(line(1, 1)), firstView(line(0, 2)), firstView(line(0, 0))]).toEqual(["LOST", "SEND", "IN"]);
    expect([needsYou("REQUESTED"), needsYou("PROCESSING"), needsYou("PAID")]).toEqual([true, false, false]);
    expect(needsYou("NOT_SETTLED")).toBe(true);
  });
  it("names kinds, methods and links", () => {
    expect([kindInWords("TENANCY"), kindInWords("PLAN"), kindInWords("X")]).toEqual(["Landlord", "NoLSAF plan", "Not known"]);
    expect([methodInWords("MNO"), methodInWords("TIGO_PESA"), methodInWords(null)]).toEqual(["Mobile money", "Tigo pesa", "Not saved"]);
    expect(payoutLink({ from: "PAYOUT", id: 3, reference: "D 1" })).toBe("/admin/disbursements?q=D%201");
  });
});
