import { describe, expect, it } from "vitest";
import { followedBasePrice, planAdminPricing } from "./adminPricing.js";

const home = { rentalMode: "NIGHTLY", basePrice: 80000, services: { pool: true, commissionPercent: 12, discountRules: [{ minDays: 7 }] }, roomsSpec: [{ code: "D", roomType: "Deluxe", pricePerNight: 80000, price: 80000, discountPercent: 10 }, { code: "S", roomType: "Suite", pricePerNight: "150,000" }] };
const plan = (body: any, property: any = home) => planAdminPricing(property, body) as any;

describe("planAdminPricing", () => {
  it("never turns an empty base price into zero", () => {
    for (const basePrice of [null, undefined, "", 0]) expect(plan({ basePrice }, { ...home, basePrice: null }).data).toEqual({});
    expect(plan({ basePrice: 0 })).toMatchObject({ ok: false });
    expect(plan({ basePrice: 90000 }).data).toEqual({ basePrice: 90000 });
  });
  it("keeps every other service when the percent changes, and refuses nonsense", () => {
    expect(plan({ commissionPercent: null }).data.services).toEqual({ pool: true, discountRules: [{ minDays: 7 }] });
    expect(plan({ commissionPercent: 15 }, { ...home, services: ["Pool"] }).data.services).toEqual({ tags: ["Pool"], commissionPercent: 15 });
    for (const commissionPercent of [-1, 101, NaN, "15", {}]) expect(plan({ commissionPercent })).toMatchObject({ ok: false, status: 400 });
  });
  it("changes only the room asked for, records it, and moves the from price with it", () => {
    const { data, rooms } = plan({ priceReason: "Owner asked by phone", roomPrices: [{ index: 0, was: 80000, price: 70000, roomType: "Deluxe" }] });
    expect(data.roomsSpec[0]).toMatchObject({ pricePerNight: 70000, price: 70000, discountPercent: 10 });
    expect(data.roomsSpec[1]).toBe(home.roomsSpec[1]);
    expect(data.basePrice).toBe(70000);
    expect(rooms).toEqual([{ roomKey: "D", roomType: "Deluxe", before: 80000, after: 70000, discount: 10, changePercent: -12.5 }]);
  });
  it("refuses a price that changed meanwhile, a likely typo, and a change without a reason", () => {
    const at = (line: any, priceReason = "Owner asked") => plan({ priceReason, roomPrices: [{ index: 0, was: 80000, price: 70000, ...line }] });
    expect(at({ was: 60000 })).toMatchObject({ ok: false, status: 409 });
    expect(at({ roomType: "Suite" })).toMatchObject({ ok: false, status: 409 });
    expect(at({ price: 7000 }).error).toMatch(/typing mistake/);
    expect(at({ price: 0 })).toMatchObject({ ok: false });
    expect(at({ index: 5 })).toMatchObject({ ok: false });
    expect(at({}, "")).toMatchObject({ ok: false });
  });
  it("leaves a monthly home alone", () => {
    const monthly = { ...home, rentalMode: "LONG_STAY" };
    expect(plan({ commissionPercent: 20 }, monthly)).toMatchObject({ ok: false, status: 409 });
    expect(plan({ title: "New title", basePrice: null }, monthly).data).toEqual({});
  });
  it("does not touch a base price the owner set apart from the rooms", () => {
    expect(followedBasePrice(50000, home.roomsSpec, [{ pricePerNight: 70000 }])).toBeUndefined();
  });
});
