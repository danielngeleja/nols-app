import { describe, expect, it, vi } from "vitest";

vi.mock("./fx.js", async (orig) => {
  const actual: any = await orig();
  return { ...actual, getFxRates: vi.fn(async () => ({ tzsPerUnit: { TZS: 1, USD: 2500 } })) };
});

import { ExpenseRateError, expenseTzs, lockExpenseRate, tzsLock } from "./expenseFx.js";

describe("expense rate lock", () => {
  it("TZS locks at 1", async () => {
    const r = await lockExpenseRate(150_000, "TZS", 9999);
    expect(r.fxTzsPerUnit).toBe(1);
    expect(r.tzsAmount).toBe(150_000);
  });

  it("USD locks at today's rate when none is given", async () => {
    const r = await lockExpenseRate(100, "USD");
    expect(r.fxTzsPerUnit).toBe(2500);
    expect(r.tzsAmount).toBe(250_000);
  });

  it("USD locks at the bank's rate, never USD as TZS", async () => {
    const r = await lockExpenseRate(500, "USD", 2580.5);
    expect(r.tzsAmount).toBe(1_290_250);
  });

  it("refuses a rate outside the sane range or the 20% band", async () => {
    await expect(lockExpenseRate(100, "USD", 1)).rejects.toBeInstanceOf(ExpenseRateError);
    await expect(lockExpenseRate(100, "USD", 3200)).rejects.toBeInstanceOf(ExpenseRateError);
    await expect(lockExpenseRate(100, "USD", 2900)).resolves.toMatchObject({ tzsAmount: 290_000 });
  });

  it("reads the locked value first, the live rate only for unlocked rows", () => {
    const rates = { TZS: 1, USD: 2700 };
    expect(expenseTzs({ amount: 100, currency: "USD", tzsAmount: 250_000 }, rates)).toEqual({ tzs: 250_000, locked: true });
    expect(expenseTzs({ amount: 100, currency: "USD", tzsAmount: null }, rates)).toEqual({ tzs: 270_000, locked: false });
    expect(expenseTzs({ amount: 5000, currency: "TZS", tzsAmount: null }, rates)).toEqual({ tzs: 5000, locked: true });
    expect(expenseTzs({ amount: 100, currency: "XYZ" }, rates)).toEqual({ tzs: 0, locked: false });
  });

  it("platform rows in TZS lock at 1", () => {
    expect(tzsLock(1234.567)).toMatchObject({ fxTzsPerUnit: 1, tzsAmount: "1234.57" });
  });
});
