// The landlord's transfer and the tenancy must never disagree: a problem or a
// refund stops unsent money, sent money blocks a refund, and refunds close once.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { stopUnsentTransfer, withPayoutHeld } from "./payoutStop.js";
import { completeRefund } from "./refund.js";
import { refundDueOf } from "./revenueFigures.js";
import { tenancySendRefusal } from "./payout.js";

const transfer = (over: any = {}) => ({ id: 77, status: "APPROVED", pgReferenceId: null, submittedAt: null, externalReferenceId: "NoLSAF-T-1", batchId: null, batch: null, ...over });

function fake(row: any, over: any = {}) {
  const tx: any = {
    $queryRaw: vi.fn(async () => [{ id: 1 }]),
    disbursement: { findFirst: vi.fn(async () => row), updateMany: vi.fn(async () => ({ count: 1 })), count: vi.fn(async () => 0) },
    disbursementBatch: { updateMany: vi.fn(async () => ({ count: 1 })) },
    disbursementEvent: { create: vi.fn() },
    auditLog: { create: vi.fn() },
    tenancy: { findUnique: vi.fn(async () => ({ payoutDeduction: 0 })), updateMany: vi.fn(async () => ({ count: 1 })) },
    tenancyEvent: { create: vi.fn(), findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
    tenancyClaim: { findMany: vi.fn(async () => []), update: vi.fn() },
    ...over,
  };
  tx.$transaction = vi.fn(async (work: any) => work(tx));
  return tx;
}

describe("stopping a landlord transfer", () => {
  it.each(["REQUESTED", "APPROVED", "AUTHORIZED", "SECURITY_REVIEW"])("closes a %s transfer that was never sent and frees its source", async (status) => {
    const tx = fake(transfer({ status }));
    expect(await stopUnsentTransfer(tx, 1, "keys not given", 20, "TENANT")).toEqual({ outcome: "STOPPED", batchReopened: false });
    expect(tx.disbursement.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 77, status, pgReferenceId: null, submittedAt: null }, data: { status: "FAILED", activeSourceKey: null },
    });
  });

  it.each([{ status: "SUBMITTED" }, { status: "PROCESSING" }, { status: "PAID" }, { status: "SECURITY_REVIEW", submittedAt: new Date() }, { status: "SECURITY_REVIEW", pgReferenceId: "PG1" }])("leaves a transfer AzamPay may have alone: %o", async (over) => {
    const tx = fake(transfer(over));
    expect((await stopUnsentTransfer(tx, 1, "x", 20, "TENANT")).outcome).toBe("SENT");
    expect(tx.disbursement.updateMany).not.toHaveBeenCalled();
    expect(tx.tenancy.updateMany).not.toHaveBeenCalled();
  });

  it("closes a draft batch and returns the other payouts to approved", async () => {
    const tx = fake(transfer({ status: "BATCHED", batchId: 5, batch: { id: 5, status: "DRAFT" } }));
    tx.disbursement.updateMany.mockResolvedValueOnce({ count: 2 });
    expect(await stopUnsentTransfer(tx, 1, "x", 20, "TENANT")).toEqual({ outcome: "STOPPED", batchReopened: true });
    expect(tx.disbursementBatch.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 5, status: "DRAFT" }, data: { status: "ABANDONED" } });
    expect(tx.disbursement.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: { not: 77 } }, data: { status: "APPROVED", batchId: null } });
  });

  it("refuses when the worker sent it at the same moment", async () => {
    const tx = fake(transfer({ status: "AUTHORIZED" }));
    tx.disbursement.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(stopUnsentTransfer(tx, 1, "x", 20, "TENANT")).rejects.toMatchObject({ status: 409 });
  });

  it("returns recovered claims that are still open, and keeps the rest deducted", async () => {
    const tx = fake(transfer());
    tx.tenancyEvent.findFirst.mockResolvedValue({ type: "PAYOUT_DEDUCTION", data: { allocations: [{ claimId: 4, amount: 100 }, { claimId: 5, amount: 40 }] } });
    tx.tenancyClaim.findMany.mockResolvedValue([{ id: 4 }]);
    tx.tenancy.findUnique.mockResolvedValue({ payoutDeduction: 140 });
    await stopUnsentTransfer(tx, 1, "x", 20, "TENANT");
    expect(tx.tenancyClaim.update).toHaveBeenCalledTimes(1);
    expect(tx.tenancyClaim.update.mock.calls[0][0]).toMatchObject({ where: { id: 4 } });
    expect(tx.tenancy.updateMany.mock.calls[0][0].data).toEqual({ payoutDeduction: 40 });
  });
});

it("never gives back a deduction that a failed approval already reversed", async () => {
  const tx = fake(transfer());
  tx.tenancyEvent.findFirst.mockResolvedValue({ type: "PAYOUT_DEDUCTION", data: { allocations: [], total: 0, reversed: true } });
  await stopUnsentTransfer(tx, 1, "x", 20, "TENANT");
  expect(tx.tenancyClaim.update).not.toHaveBeenCalled();
});

describe("holding the payout when a problem is reported", () => {
  const run = async (payoutStatus: string, row: any) => {
    const change = vi.fn(async (_tx: any, hold: any) => hold);
    return withPayoutHeld(fake(row), { id: 1, payoutStatus }, "x", 20, "TENANT", change);
  };
  it("goes to review unless the money already left", async () => {
    expect(await run("READY", null)).toEqual({ payoutStatus: "REVIEW" });
    expect(await run("APPROVED", transfer({ status: "AUTHORIZED" }))).toEqual({ payoutStatus: "REVIEW" });
    expect(await run("APPROVED", transfer({ status: "PROCESSING" }))).toEqual({});
    expect(await run("RELEASED", null)).toEqual({});
  });
});

describe("the last check before sending", () => {
  const tenancy = {
    id: 1, publicRef: "tn_abcdefghijklmnopqrstuv", tenantId: 20, landlordId: 3, propertyId: 9, status: "ACTIVE", version: 9, currency: "TZS",
    monthlyRent: 1_500_000, paidAmount: 1_860_000, payoutStatus: "APPROVED", moveInConfirmedAt: new Date(), termsSnapshot: { landlordPayout: 1_050_000 },
  };
  const out = { sourceId: 1, amount: 1_050_000, currency: "TZS" };
  const withRow = (row: any, events: any[] = []) => fake(null, {
    tenancy: { findUnique: vi.fn(async () => row) }, tenancyEvent: { findMany: vi.fn(async ({ where }: any) => events.filter((e) => !where?.type || e.type === where.type)) },
  });
  it("allows an unchanged tenancy only", async () => {
    expect(await tenancySendRefusal(withRow(tenancy), out, 3)).toBeNull();
    expect(await tenancySendRefusal(withRow({ ...tenancy, status: "DISPUTED" }), out, 3)).toBeTruthy();
    expect(await tenancySendRefusal(withRow({ ...tenancy, payoutStatus: "REFUND_DUE" }), out, 3)).toBeTruthy();
    expect(await tenancySendRefusal(withRow(tenancy), out, 4)).toMatch(/changed/);
    expect(await tenancySendRefusal(withRow(tenancy), { ...out, amount: 1_000_000 }, 3)).toMatch(/changed/);
  });
  it("refuses while a danger report is open", async () => {
    const report = { id: 1, tenancyId: 1, type: "ISSUE_REPORTED", createdAt: new Date(), data: { ref: "r1", code: "TENANT_DANGER", note: "threatened", side: "TENANT", severity: "EMERGENCY" } };
    expect(await tenancySendRefusal(withRow(tenancy, [report]), out, 3)).toMatch(/danger/);
  });
});

describe("completing a refund", () => {
  const owed = { id: 1, version: 4, currency: "TZS", payoutStatus: "REFUND_DUE", paidAt: new Date(), paidAmount: 1_860_000, bookingAmount: 1_860_000, termsSnapshot: {} };
  let tx: any;
  beforeEach(() => { tx = fake(null); });

  it("owes the frozen cancellation share, otherwise everything paid", () => {
    expect(refundDueOf(owed)).toBe(1_860_000);
    expect(refundDueOf({ ...owed, termsSnapshot: { cancellation: { refundToTenant: 900_000 } } })).toBe(900_000);
  });
  it("closes the exact amount owed once", async () => {
    await completeRefund(tx, owed, 1, { amount: 1_860_000, reference: "RF-1001" });
    expect(tx.tenancy.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 1, version: 4, payoutStatus: "REFUND_DUE" }, data: { payoutStatus: "REFUNDED" } });
    expect(tx.tenancyEvent.create.mock.calls[0][0].data).toMatchObject({ type: "REFUND_COMPLETED", data: { reference: "RF-1001" } });
  });
  it("refuses another amount, a used reference, a live landlord transfer, or nothing owed", async () => {
    const input = { amount: 1_860_000, reference: "RF-1001" };
    await expect(completeRefund(tx, owed, 1, { ...input, amount: 1 })).rejects.toThrow(/amount/);
    await expect(completeRefund(tx, { ...owed, payoutStatus: "REFUNDED" }, 1, input)).rejects.toThrow(/no refund/);
    await expect(completeRefund(fake({ id: 77 }), owed, 1, input)).rejects.toThrow(/landlord has a transfer/);
    tx.tenancyEvent.findFirst.mockResolvedValue({ id: 2 });
    await expect(completeRefund(tx, owed, 1, input)).rejects.toThrow(/already recorded/);
    expect(tx.tenancy.updateMany).not.toHaveBeenCalled();
  });
});
