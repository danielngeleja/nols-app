import { describe, expect, it, vi } from "vitest";
import { lastMonths, monthRangeFromKey, reconcilePayouts, statementCsv } from "./salesFinanceOverview.js";

const NOW = new Date("2026-12-18T10:00:00Z");
const DAY = 86_400_000;

describe("sales finance overview", () => {
  it("months are EAT months, oldest first", () => {
    expect(lastMonths(NOW, 3)).toEqual(["2026-10", "2026-11", "2026-12"]);
    // 31 Dec 22:00 UTC is already 1 Jan in Dar es Salaam.
    expect(lastMonths(new Date("2026-12-31T22:00:00Z"), 1)).toEqual(["2027-01"]);
    expect(monthRangeFromKey("2026-12")!.start.toISOString()).toBe("2026-11-30T21:00:00.000Z");
    expect(monthRangeFromKey("2026-13")).toBeNull();
    expect(monthRangeFromKey("bad")).toBeNull();
  });

  it("reconciliation flags every way a payout and its AzamPay transfer can disagree", async () => {
    const old = new Date(NOW.getTime() - 5 * DAY);
    const db = {
      salesPayoutRequest: { findMany: vi.fn(async () => [
        { id: 1, referenceNumber: "SPR-1", status: "PAID", netPaidAmount: "50000", approvedAt: old },
        { id: 2, referenceNumber: "SPR-2", status: "PAID", netPaidAmount: "40000", approvedAt: old },
        { id: 3, referenceNumber: "SPR-3", status: "APPROVED", netPaidAmount: "30000", approvedAt: old },
        { id: 4, referenceNumber: "SPR-4", status: "PROCESSING", netPaidAmount: "20000", approvedAt: old },
        { id: 5, referenceNumber: "SPR-5", status: "PAID", netPaidAmount: "10000", approvedAt: old },
      ]) },
      disbursement: { findMany: vi.fn(async () => [
        { sourceId: 1, status: "PAID", amount: "50000" },
        { sourceId: 2, status: "PROCESSING", amount: "40000" },
        { sourceId: 4, status: "PAID", amount: "20000" },
        { sourceId: 5, status: "PAID", amount: "9000" },
      ]) },
    };
    const result = await reconcilePayouts(db, NOW);
    expect(result.checked).toBe(5);
    expect(result.issues.map((i) => `${i.referenceNumber}:${i.kind}`)).toEqual([
      "SPR-2:PAID_WITHOUT_TRANSFER",
      "SPR-3:NO_TRANSFER",
      "SPR-4:TRANSFER_NOT_RECORDED",
      "SPR-5:AMOUNT_MISMATCH",
    ]);
  });

  it("the CSV cannot carry a spreadsheet formula", () => {
    const totals = { earned: 1, reversed: 0, adjustments: -500, paidGross: 0, deductions: 0, withholdingTax: 0, paidNet: 0 };
    const csv = statementCsv({ month: "2026-12", rows: [{ agentCode: "NSA-DAR-0001", name: "=HYPERLINK(\"x\")", ...totals }], totals });
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(",-500,");
    expect(csv.split("\n")[0]).toBe("NoLSAF sales partner statement,2026-12 (EAT),TZS");
  });
});
