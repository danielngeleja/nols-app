import { beforeEach, describe, expect, it, vi } from "vitest";
const findMany = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/prisma", () => ({ prisma: { paymentEvent: { findMany } } }));
import { lastRefusal, notPaid, providerRefused, refusalCode } from "./payRefusal.js";

const one = (status: string, ago: number, more = {}) => ({ status, createdAt: new Date(Date.now() - ago), updatedAt: new Date(), rawStatus: null, payload: null, ...more });
beforeEach(() => { findMany.mockReset(); });

describe("why a payment did not go through", () => {
  it.each([["Insufficient balance", "NO_MONEY"], ["Request cancelled by user", "CANCELLED"], ["Invalid PIN entered", "WRONG_PIN"], ["The initiator information is invalid.", "WRONG_PIN"], ["Invalid OTP", "WRONG_OTP"], ["DS timeout user cannot be reached", "EXPIRED"], ["Expired card", "CARD_PROBLEM"], ["Daily limit exceeded", "OVER_LIMIT"], ["Invalid msisdn", "WRONG_NUMBER"], ["failure", "OTHER"], [undefined, "OTHER"]])("%s", (said, code) => expect(refusalCode(said)).toBe(code));
  it("the card network's number wins", () => expect(refusalCode("Declined", "51")).toBe("NO_MONEY"));
  it("never repeats what the provider said", () => expect(JSON.stringify(providerRefused("ERR 0xA Reference Id: 99 insufficient"))).not.toMatch(/0xA|99/));
  it("says nothing about our set-up", () => expect(notPaid("WAY_CLOSED").message).not.toMatch(/configur/i));
});

describe("the newest try", () => {
  it("is told with its reason", async () => { findMany.mockResolvedValue([one("FAILED", 9e3, { payload: { refusal: "NO_MONEY" } })]); expect(await lastRefusal({ invoiceId: 1 })).toMatchObject({ reason: "NO_MONEY" }); });
  it("is silent while a later try is open", async () => { findMany.mockResolvedValue([one("PENDING", 1e3), one("FAILED", 9e4)]); expect(await lastRefusal({ invoiceId: 1 })).toBeNull(); });
  it("is silent when it is not clear which try failed", async () => { findMany.mockResolvedValue([one("FAILED", 1e3), one("PENDING", 5e3), one("PENDING", 6e4)]); expect(await lastRefusal({ invoiceId: 1 })).toBeNull(); });
  it("is silent when money arrived", async () => { findMany.mockResolvedValue([one("FAILED", 1e3), one("SUCCESS", 5e3)]); expect(await lastRefusal({ invoiceId: 1 })).toBeNull(); });
  it("never breaks the page", async () => { findMany.mockRejectedValue(new Error("down")); expect(await lastRefusal({ invoiceId: 1 })).toBeNull(); });
});
