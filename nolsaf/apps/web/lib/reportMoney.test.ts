import { describe, expect, it } from "vitest";
import { abroadSays, againstBefore, bookingSteps, eatDay, incomeOf, NO_MONEY, paidBy, sumMoney } from "./reportMoney";

describe("report money", () => {
  const day = { paid: { ...NO_MONEY.paid, stays: 100, eventHire: 20, plans: 5 }, income: { ...NO_MONEY.income, stays: 10, eventHire: 3, plans: 5 } };
  it("adds every source, and never counts what customers paid as income", () => {
    const total = sumMoney([day, day]);
    expect([paidBy(total), incomeOf(total)]).toEqual([250, 36]);
  });
  it("names tours paid in other money", () => expect([abroadSays([]), abroadSays([{ currency: "USD", paid: 1240.5, income: 99 }])]).toEqual(["", "Tours include USD 1,240.5, counted here in TSh."]));
  it("uses the day in Dar es Salaam", () => expect(eatDay(1, new Date("2026-12-23T22:00:00Z"))).toBe("2026-12-23"));
  it("compares with the days before", () => {
    expect([againstBefore(120, 100, 30), againstBefore(50, 100, 30), againstBefore(5, 0, 30), againstBefore(0, 0, 30)]).toEqual(["Up 20% on the 30 days before", "Down 50% on the 30 days before", "Nothing in the 30 days before", ""]);
  });
  it("gives an unknown status its own step and puts the ended ones last", () => {
    const steps = bookingSteps([{ key: "NEW", label: "New" }, { key: "CANCELED", label: "Canceled" }], { NEW: 2, CANCELED: 1, ON_HOLD: 3, OTHER: 0 });
    expect(steps.map((s) => [s.label, s.count, s.off])).toEqual([["New", 2, false], ["On hold", 3, false], ["Canceled", 1, true]]);
  });
});
