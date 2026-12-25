import { describe, expect, it } from "vitest";
import { accountCell, kycCell, ownerName, paymentCell, phoneCell, roadOf, type OwnerRow } from "./ownersSheet";

const owner = (over: Partial<OwnerRow> = {}): OwnerRow => ({ id: 1, name: "Asha", email: null, phone: null, createdAt: "2026-01-01", suspendedAt: null, deleted: false, kycStatus: null, _count: { properties: 0 }, nrmsActive: false, paymentsActive: false, ...over });
describe("an owner in the sheet", () => {
  it("marks only what an admin should act on", () => {
    expect(paymentCell(owner({ nrmsActive: true })).tone).toBe("need");
    expect(paymentCell(owner()).tone).toBe("no");
    expect([kycCell(owner({ kycStatus: "PENDING_KYC" })).tone, kycCell(owner()).tone]).toEqual(["need", "no"]);
  });
  it("never shows a deleted owner as active", () => {
    expect(accountCell(owner({ deleted: true })).text).toBe("Deleted");
    expect(ownerName(owner({ deleted: true, name: "Deleted Account" }))).toBe("Deleted owner");
  });
  it("walks the road in one order", () => {
    const road = roadOf(owner({ nrmsActive: true, kycStatus: "APPROVED_KYC", _count: { properties: 1 } }));
    expect(road.map(({ key, text, tone }) => `${key} ${text} ${tone}`)).toEqual(["account Active yes", "kyc Approved yes", "properties 1 place yes", "nrms On yes", "payments None need"]);
  });
  it("spaces a phone and marks one that cannot be called", () => {
    expect(phoneCell("+255712345678")).toEqual({ text: "+255 712 345 678", wrong: false });
    expect(phoneCell("+2550712345678")?.wrong).toBe(true);
    expect(phoneCell(null)).toBeNull();
    expect(phoneCell("+44 20 7946 0000")).toEqual({ text: "+44 20 7946 0000", wrong: false });
  });
});
