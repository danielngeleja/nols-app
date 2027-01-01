import { describe, expect, it } from "vitest";
import { clock, dialParts, payDays, payMoney, timeLeft } from "./payWords";

describe("words of the payment page", () => {
  it("says money, time and days", () => {
    expect(payMoney(180000, "TZS")).toBe("TSh 180,000");
    expect(payMoney(75.5, "USD")).toBe("USD 75.5");
    expect(clock(187)).toBe("3:07");
    expect(clock(-4)).toBe("0:00");
    expect(timeLeft(200 * 60_000)).toBe("3 h 20 min");
    expect(timeLeft(30_000)).toBe("1 min");
  });
  it("counts the day in Tanzania", () => {
    expect(payDays("2027-02-05T21:00:00Z", "2027-02-08T00:00:00Z")).toBe("6 to 8 Feb");
    expect(payDays("2027-01-30", "2027-02-02")).toBe("30 Jan to 2 Feb");
    expect(payDays(null, null)).toBe("");
  });
  it("finds the code to dial in a step", () => {
    expect(dialParts("Dial *150*66#.")).toEqual([{ text: "Dial ", dial: false }, { text: "*150*66#", dial: true }, { text: ".", dial: false }]);
  });
});
