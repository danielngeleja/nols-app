import { expect, it } from "vitest";
import { payoutPhoneInput, payoutWalletNumber } from "./payoutPhone";
it.each(["0712345678", "712345678", "255712345678", "+255712345678"])("normalizes %s to the same digit-only destination as web", input => { expect(payoutWalletNumber(input)).toBe("255712345678"); });
it("removes letters and non-phone characters from typed or pasted input", () => { expect(payoutPhoneInput("JKHGF8787")).toBe("8787"); expect(payoutPhoneInput("+255 712-345-678")).toBe("+255712345678"); expect(payoutPhoneInput("07+12+345678")).toBe("0712345678"); });
it("does not verify incomplete, non-mobile or malformed numbers", () => { for (const input of ["8787", "JKHGF8787", "25571234567", "+2550712345678", "07123456789", "0512345678", "07ABC12345678"]) expect(payoutWalletNumber(input)).toBeNull(); });
