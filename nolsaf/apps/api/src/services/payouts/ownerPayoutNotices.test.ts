import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ many: vi.fn(), one: vi.fn(), marks: vi.fn(), mark: vi.fn(), account: vi.fn(), event: vi.fn(), notifyOwner: vi.fn(async () => {}) }));
vi.mock("@nolsaf/prisma", () => ({ prisma: {
  disbursement: { findMany: m.many, findUnique: m.one }, auditLog: { findMany: m.marks, create: m.mark },
  payoutAccount: { findUnique: m.account }, eventHireTransfer: { findUnique: m.event },
} }));
vi.mock("../../lib/notifications.js", () => ({ notifyOwner: m.notifyOwner }));
vi.mock("./autoLane.js", () => ({ loadOwnerPayoutPolicy: async () => ({ reviewAlertHours: 4 }) }));
import { notifyEventHirePaid, notifyOwnerPayoutNotSent, tellOwnersOfDelayedPayouts } from "./ownerPayoutNotices.js";

const NOW = new Date("2026-12-30T12:00:00Z");
const row = (o: object = {}): any => ({ status: "PROCESSING", amount: "80000.00", currency: "TZS", sourceType: "OWNER_WITHDRAWAL", sourceId: 9, payoutAccountId: 5, ...o });
beforeEach(() => { vi.resetAllMocks(); m.marks.mockResolvedValue([]); m.mark.mockResolvedValue({}); m.account.mockResolvedValue({ userId: 44 }); });

describe("owner payout notices", () => {
  it("looks only at owner payouts, each stage with its own wait", async () => {
    m.many.mockResolvedValue([]);
    expect(await tellOwnersOfDelayedPayouts(NOW)).toBe(0);
    const { where } = m.many.mock.calls[0][0];
    expect(where.sourceType.in).not.toContain("SALES_PAYOUT");
    expect(where.OR[1].createdAt.lte).toEqual(new Date("2026-12-30T08:00:00Z"));
    expect(where.OR[2].submittedAt.lte).toEqual(new Date("2026-12-30T11:00:00Z"));
  });
  it("says what is happening, once, and never the reason for a check", async () => {
    m.many.mockResolvedValue([{ id: 1 }, { id: 2 }, { id: 3 }]);
    m.marks.mockResolvedValue([{ entityId: 3 }]);
    m.one.mockResolvedValueOnce(row()).mockResolvedValueOnce(row({ status: "SECURITY_REVIEW", securityReviewReason: "risk" }));
    expect(await tellOwnersOfDelayedPayouts(NOW)).toBe(2);
    expect(m.notifyOwner.mock.calls).toEqual([
      [44, "owner_payout_delayed", { amountText: "TZS 80,000", source: "OWNER_WITHDRAWAL", stage: "CONFIRMING" }],
      [44, "owner_payout_delayed", { amountText: "TZS 80,000", source: "OWNER_WITHDRAWAL", stage: "CHECKING" }],
    ]);
    expect(m.mark).toHaveBeenCalledTimes(2);
  });
  it("stays quiet when it was paid a moment ago", async () => {
    m.many.mockResolvedValue([{ id: 1 }]);
    m.one.mockResolvedValue(row({ status: "PAID" }));
    expect(await tellOwnersOfDelayedPayouts(NOW)).toBe(0);
    expect(m.mark).not.toHaveBeenCalled();
  });
  it("tells the owner when a transfer failed", async () => {
    await notifyOwnerPayoutNotSent(row({ sourceType: "OWNER_INVOICE", amount: "50000" }));
    expect(m.notifyOwner).toHaveBeenCalledWith(44, "owner_payout_not_sent", { amountText: "TZS 50,000", source: "OWNER_INVOICE" });
  });
  it("announces hired-event money to the owner, never a client's refund", async () => {
    m.event.mockResolvedValueOnce({ kind: "DEPOSIT_REFUND", payeeUserId: 7 }).mockResolvedValueOnce({ kind: "OWNER_PAYOUT", payeeUserId: 44 });
    await notifyEventHirePaid(row({ sourceType: "EVENT_HIRE" }));
    expect(m.notifyOwner).not.toHaveBeenCalled();
    await notifyEventHirePaid(row({ sourceType: "EVENT_HIRE" }));
    expect(m.notifyOwner).toHaveBeenCalledWith(44, "owner_payout_event_paid", { amountText: "TZS 80,000", source: "EVENT_HIRE" });
  });
});
