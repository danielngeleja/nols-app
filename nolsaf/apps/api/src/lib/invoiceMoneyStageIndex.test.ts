import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  invoice: { findMany: vi.fn() },
  disbursement: { findMany: vi.fn() },
  payoutWithdrawalAllocation: { findMany: vi.fn() },
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));

import { indexMoneyStages, loadOwnerInvoiceDisbursements } from "./invoiceMoneyStageIndex.js";

const guest = { id: 1, bookingId: 49, status: "PAID", invoiceNumber: "INV-202611-000049-0049", total: 89600, netPayable: 80000, commissionAmount: 9600 };
const claim = (status: string) => ({ id: 2, bookingId: 49, status, invoiceNumber: "OINV-202611-000049-0001", total: 80000, netPayable: 80000, commissionAmount: 0 });

function withdrawals(rows: Array<{ id: number; status: string }>) {
  db.payoutWithdrawalAllocation.findMany.mockResolvedValue([{ invoiceId: 2, challengeId: 7 }]);
  db.disbursement.findMany.mockImplementation(async ({ where }: any) =>
    where.sourceType === "OWNER_WITHDRAWAL" ? rows.map((r) => ({ ...r, sourceId: 7, paidAt: r.status === "PAID" ? new Date() : null, provider: "AZAMPAY" })) : []);
}

const stage = (totals: any[], key: string) => totals.find((t) => t.stage === key);

beforeEach(() => vi.resetAllMocks());

describe("money stage index", () => {
  it("reads amount withdrawals against the owner claim, newest first", async () => {
    withdrawals([{ id: 10, status: "FAILED" }, { id: 11, status: "PAID" }]);
    const map = await loadOwnerInvoiceDisbursements([2]);
    expect(map.get(2)?.map((d) => d.status)).toEqual(["PAID", "FAILED"]);
  });

  it("counts a paid booking once, as disbursed, after a failed then successful withdrawal", async () => {
    db.invoice.findMany.mockResolvedValue([guest, claim("PAID")]);
    withdrawals([{ id: 10, status: "FAILED" }, { id: 11, status: "PAID" }]);
    const { totals, byId } = await indexMoneyStages();
    expect(stage(totals, "DISBURSED")).toMatchObject({ count: 1, netPayable: 80000, total: 89600, commission: 9600 });
    expect(stage(totals, "GUEST_PAID").count).toBe(0);
    expect(stage(totals, "FAILED").count).toBe(0);
    expect(byId.get(1)?.stage).toBe("DISBURSED");
  });

  it("shows an unpaid claim whose only withdrawal failed as failed", async () => {
    db.invoice.findMany.mockResolvedValue([guest, claim("APPROVED")]);
    withdrawals([{ id: 10, status: "FAILED" }]);
    const { totals } = await indexMoneyStages();
    expect(stage(totals, "FAILED")).toMatchObject({ count: 1, netPayable: 80000, commission: 9600 });
    expect(stage(totals, "GUEST_PAID").count).toBe(0);
  });

  it("keeps a guest payment with no claim yet as guest paid", async () => {
    db.invoice.findMany.mockResolvedValue([guest]);
    db.payoutWithdrawalAllocation.findMany.mockResolvedValue([]);
    db.disbursement.findMany.mockResolvedValue([]);
    const { totals } = await indexMoneyStages();
    expect(stage(totals, "GUEST_PAID")).toMatchObject({ count: 1, netPayable: 80000, commission: 9600 });
  });
});
