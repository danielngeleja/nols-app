import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  eventCreate: vi.fn(),
  status: vi.fn(),
  applyProviderEvent: vi.fn(),
  divert: vi.fn(),
  freeze: vi.fn(),
}));

vi.mock("@nolsaf/prisma", () => ({
  prisma: { disbursement: { findMany: m.findMany }, disbursementEvent: { create: m.eventCreate } },
}));
vi.mock("../services/azampay/disbursement/client.js", () => ({ azamPayTransactionStatus: m.status }));
vi.mock("../services/payouts/ledger.js", () => {
  class PayoutStateError extends Error {
    constructor(message: string) {
      super(message);
      this.name = "PayoutStateError";
    }
  }
  return { applyProviderEvent: m.applyProviderEvent, divertToSecurityReview: m.divert, freezeReplacementsAfterLateSuccess: m.freeze, PayoutStateError };
});

import { assertPriorFailuresConfirmed, FAILURE_RECONFIRMED_EVENT } from "../services/payouts/failedPayoutGuard";

// Withdrawal #3 failed ("Balance can not be negative"); #4 is the replacement to the same owner.
const PRIOR = { id: 3, externalReferenceId: "NoLSAF-W-2611251933-F7Z0YB", pgReferenceId: "pg-3", bankName: "vodacom", amount: 80000 };
const REPLACEMENT = { id: 4 };
const OWNER = 41;

beforeEach(() => {
  vi.clearAllMocks();
  m.findMany.mockResolvedValue([PRIOR]);
  m.eventCreate.mockResolvedValue({});
});

describe("re-confirming an earlier failure before a replacement is sent", () => {
  it("only looks at this payee's failures that reached AzamPay and are not yet re-confirmed", async () => {
    m.findMany.mockResolvedValue([]);
    await assertPriorFailuresConfirmed(REPLACEMENT, OWNER);
    const where = m.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      id: { not: 4 },
      status: "FAILED",
      pgReferenceId: { not: null },
      payoutAccount: { is: { userId: OWNER } },
      events: { none: { eventType: FAILURE_RECONFIRMED_EVENT } },
    });
    expect(m.status).not.toHaveBeenCalled();
  });

  it("lets the replacement go when AzamPay still says the earlier one failed, and records that once", async () => {
    m.status.mockResolvedValue({ status: "failure", pgReferenceId: "pg-3", message: "Balance can not be negative" });
    await expect(assertPriorFailuresConfirmed(REPLACEMENT, OWNER)).resolves.toBeUndefined();
    expect(m.eventCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ disbursementId: 3, eventType: FAILURE_RECONFIRMED_EVENT, eventHash: "failure-reconfirmed-3" }),
    }));
    expect(m.divert).not.toHaveBeenCalled();
  });

  it("holds the replacement and runs the late success through the ledger when AzamPay now says paid", async () => {
    m.status.mockResolvedValue({ status: "success", pgReferenceId: "pg-3", amount: "80000", operator: "Vodacom", message: "ok" });
    await expect(assertPriorFailuresConfirmed(REPLACEMENT, OWNER)).rejects.toMatchObject({ name: "PayoutStateError" });
    expect(m.applyProviderEvent).toHaveBeenCalledWith(3, expect.objectContaining({
      eventType: "STATUS_POLL",
      callback: expect.objectContaining({ status: "success", pgReferenceId: "pg-3" }),
    }));
    expect(m.divert).toHaveBeenCalledWith(4, expect.stringContaining("FAILED, then PAID"));
    expect(m.freeze).toHaveBeenCalledWith(3);
    expect(m.eventCreate).not.toHaveBeenCalled();
  });

  it("still holds every replacement when the status reply omits the provider reference", async () => {
    m.status.mockResolvedValue({ status: "success", amount: "80000", message: "ok" });
    await expect(assertPriorFailuresConfirmed(REPLACEMENT, OWNER)).rejects.toMatchObject({ name: "PayoutStateError" });
    expect(m.applyProviderEvent).toHaveBeenCalledWith(3, expect.objectContaining({
      callback: expect.objectContaining({ pgReferenceId: "pg-3" }),
    }));
    expect(m.freeze).toHaveBeenCalledWith(3);
    expect(m.divert).toHaveBeenCalledWith(4, expect.stringContaining("FAILED, then PAID"));
  });

  it("holds the replacement when AzamPay answers without a final status", async () => {
    m.status.mockResolvedValue({ status: "", pgReferenceId: "pg-3", message: "Pending" });
    await expect(assertPriorFailuresConfirmed(REPLACEMENT, OWNER)).rejects.toMatchObject({ name: "PayoutStateError" });
    expect(m.divert).toHaveBeenCalledWith(4, expect.stringContaining("could not be re-confirmed"));
  });

  it("changes nothing when AzamPay cannot be reached, so the worker retries", async () => {
    m.status.mockRejectedValue(new Error("ETIMEDOUT"));
    await expect(assertPriorFailuresConfirmed(REPLACEMENT, OWNER)).rejects.toMatchObject({ name: "PayoutStateError" });
    expect(m.divert).not.toHaveBeenCalled();
    expect(m.applyProviderEvent).not.toHaveBeenCalled();
  });
});
