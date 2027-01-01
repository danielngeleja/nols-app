import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ prisma: {} as any }));
vi.mock("@nolsaf/prisma", () => db);

import { allocateWithdrawal, amountWithdrawalFingerprint, resolveAmountWithdrawalHandoff } from "./partialWithdrawal.js";

describe("booking portions in one owner withdrawal", () => {
  it("leaves the rest of a large booking for another day", () => {
    const first = allocateWithdrawal([
      { releaseId: 1, invoiceId: 10, remaining: 12_000_000, alreadyRecovered: 0 },
    ], 10_000_000, 0);
    expect(first).toEqual([{ releaseId: 1, invoiceId: 10, grossAmount: 10_000_000, recoveryDeduction: 0, recoveryTarget: 0 }]);
    const later = allocateWithdrawal([
      { releaseId: 1, invoiceId: 10, remaining: 2_000_000, alreadyRecovered: 0 },
    ], 2_000_000, 0);
    expect(later[0].grossAmount).toBe(2_000_000);
  });

  it("combines three bookings, taking only the required part of the last one", () => {
    const plan = allocateWithdrawal([1, 2, 3].map((id) => ({
      releaseId: id, invoiceId: id + 10, remaining: 4_000_000, alreadyRecovered: 0,
    })), 10_000_000, 0);
    expect(plan.map((row) => row.grossAmount)).toEqual([4_000_000, 4_000_000, 2_000_000]);
  });

  it("reserves recovery first and binds the exact deduction", () => {
    const plan = allocateWithdrawal([
      { releaseId: 1, invoiceId: 10, remaining: 100_000, alreadyRecovered: 10_000 },
    ], 50_000, 30_000);
    expect(plan).toEqual([{ releaseId: 1, invoiceId: 10, grossAmount: 80_000, recoveryDeduction: 30_000, recoveryTarget: 40_000 }]);
    const base = amountWithdrawalFingerprint({ ownerId: 5, amount: 50_000, plan, openDebt: 30_000, accountFingerprint: "wallet-a" });
    expect(base).not.toBe(amountWithdrawalFingerprint({ ownerId: 5, amount: 50_000, plan, openDebt: 30_000, accountFingerprint: "wallet-b" }));
    expect(base).not.toBe(amountWithdrawalFingerprint({ ownerId: 5, amount: 49_999, plan, openDebt: 30_000, accountFingerprint: "wallet-a" }));
  });

  it("refuses to reserve more than the booking balance", () => {
    expect(() => allocateWithdrawal([
      { releaseId: 1, invoiceId: 10, remaining: 8_000_000, alreadyRecovered: 0 },
    ], 10_000_000, 0)).toThrow(/ready booking balance changed/);
  });
});

describe("two admins deciding on one stopped withdrawal", () => {
  it("refuses the second decision, so a returned balance is never also paid", async () => {
    const audit = vi.fn(), taken = vi.fn().mockResolvedValue({ count: 0 });
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 5 }]),
      payoutWithdrawalChallenge: { findUnique: vi.fn().mockResolvedValue({ id: 9, userId: 5, planVersion: 2, handoffStatus: "REVIEW_REQUIRED" }), updateMany: taken },
      auditLog: { create: audit },
    };
    db.prisma.$transaction = async (run: any) => run(tx);
    await expect(resolveAmountWithdrawalHandoff({ challengeId: 9, action: "RETRY", adminId: 8, note: "Checked with the provider first." })).rejects.toMatchObject({ code: "CHANGED" });
    expect(taken).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 9, handoffStatus: "REVIEW_REQUIRED" } }));
    expect(audit).not.toHaveBeenCalled();
  });
});
