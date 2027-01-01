import { describe, expect, it } from "vitest";
import { isFullPhone, numberFits, PAYMENT_METHODS, walletOfNumber } from "./methods";

const wallet = (id: string) => PAYMENT_METHODS.find((m) => m.id === id)!;
describe("paying by mobile money", () => {
  it("finds the wallet a number belongs to", () => {
    expect(walletOfNumber("0787 678 956")?.id).toBe("Airtel");
    expect(walletOfNumber("+255712000003")?.id).toBe("Tigo");
    expect(walletOfNumber("0")).toBeNull();
  });
  it("stops a number of another network, and one it does not know", () => {
    expect(numberFits(wallet("Airtel"), "0787678956")).toBe("OK");
    expect(numberFits(wallet("Tigo"), "0787678956")).toBe("OTHER");
    expect(numberFits(wallet("Tigo"), "0100000000")).toBe("UNKNOWN");
    expect(numberFits(wallet("Azampesa"), "0787678956")).toBe("OK");
    expect(numberFits(null, "0787678956")).toBe("OK");
  });
  it("takes only a full number", () => {
    expect(["0787678956", "255787678956", "+255 787 678 956"].every(isFullPhone)).toBe(true);
    expect(["078767895", "255787678", "07876789561", ""].some(isFullPhone)).toBe(false);
  });
});
