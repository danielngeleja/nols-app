import { describe, expect, it, vi } from "vitest";
import { loadOperatorCaseFinancials, projectCaseFinancial } from "./operatorCaseFinancials.js";
const row = (overrides: Record<string, unknown> = {}) => ({ id: 1, tourBookingId: 9, kind: "PAYOUT_RECOVERY", status: "PENDING", currency: "USD", amount: "100.50", reference: null, metadata: { caseId: 5, offsetApplied: 30 }, updatedAt: new Date("2026-12-12T10:00:00Z"), ...overrides });
describe("operator case settlement projection", () => {
  it("shows only authorized booking and delivered case financials, never other payouts or raw metadata", async () => {
    const findMany = vi.fn().mockResolvedValue([row(), row({ id: 2, tourBookingId: 10 }), row({ id: 3, metadata: { caseId: 6 } }), row({ id: 4, kind: "PAYOUT" })]);
    const result = await loadOperatorCaseFinancials({ tourFinancialTransaction: { findMany } }, 9, [5]);
    expect([...result.keys()]).toEqual([5]); expect(result.get(5)).toHaveLength(1);
    expect(result.get(5)?.[0]).toMatchObject({ amount: 100.5, offsetApplied: 30, outstanding: 70.5 });
    expect(result.get(5)?.[0]).not.toHaveProperty("metadata");
    expect(findMany.mock.calls[0][0].where.tourBookingId).toBe(9);
  });
  it("keeps an approved refund separate from sent money and a recovered debt settled", () => {
    expect(projectCaseFinancial(row({ status: "RECOVERED" })).outstanding).toBe(0);
    const refund = projectCaseFinancial(row({ kind: "REFUND", status: "APPROVED" }));
    expect(refund.status).toBe("APPROVED"); expect(refund).not.toHaveProperty("outstanding");
  });
  it("does not query for invisible cases and refuses malformed financial data", async () => {
    const findMany = vi.fn(); expect((await loadOperatorCaseFinancials({ tourFinancialTransaction: { findMany } },9,[])).size).toBe(0); expect(findMany).not.toHaveBeenCalled();
    expect(()=>projectCaseFinancial(row({ amount: "broken" }))).toThrow();
  });
});
