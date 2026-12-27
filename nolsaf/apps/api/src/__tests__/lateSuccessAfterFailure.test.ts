import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  transaction: vi.fn(),
  findUnique: vi.fn(),
  findMany: vi.fn(),
  notifyAdmins: vi.fn(),
}));

vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    disbursement: { findUnique: m.findUnique, findMany: m.findMany },
    $transaction: m.transaction,
  },
}));
vi.mock("../services/azampay/disbursement/client.js", () => ({ azamPayDisburse: vi.fn() }));
vi.mock("../lib/notifications.js", () => ({ notifyUser: vi.fn(), notifyOwner: vi.fn(), notifyAdmins: m.notifyAdmins }));
vi.mock("../lib/mailer.js", () => ({ sendMail: vi.fn() }));
vi.mock("../lib/pdfDocuments.js", () => ({ generateOwnerDisbursementPdf: vi.fn() }));
vi.mock("../lib/bookingEmailTemplates.js", () => ({ getOwnerDisbursementEmail: vi.fn(() => ({ subject: "", html: "" })) }));

import { applyProviderEvent } from "../services/payouts/ledger";

/**
 * Withdrawal #3 to Ester failed and released her balance; she withdrew again
 * (#4). If AzamPay later reports #3 as PAID, #4 must not go out.
 */
function setup(replacements: Array<{ id: number; status: string; pgReferenceId: string | null }>) {
  let failed: any = {
    id: 3, externalReferenceId: "NoLSAF-W-2611251933-F7Z0YB", pgReferenceId: "PG-3", amount: 80000, currency: "TZS",
    status: "FAILED", bankName: "vodacom", sourceType: "OWNER_WITHDRAWAL", securityReviewReason: null,
  };
  const states = new Map(replacements.map((row) => [row.id, { ...row }]));
  const events: any[] = [];
  const tx = {
    disbursement: {
      findUnique: vi.fn(async () => ({ ...failed })),
      update: vi.fn(async ({ data }: any) => { failed = { ...failed, ...data }; return { ...failed }; }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const row = states.get(where.id);
        if (!row || !where.status.in.includes(row.status) || row.pgReferenceId) return { count: 0 };
        states.set(where.id, { ...row, ...data });
        return { count: 1 };
      }),
    },
    disbursementEvent: {
      createMany: vi.fn(async () => ({ count: 1 })),
      create: vi.fn(async ({ data }: any) => { events.push(data); return data; }),
    },
  };
  m.transaction.mockImplementation(async (callback: any) => callback(tx));
  m.findUnique.mockImplementation(async ({ select }: any) =>
    select?.payoutAccount
      ? { id: 3, externalReferenceId: failed.externalReferenceId, payoutAccount: { userId: 44 } }
      : { amount: 80000, currency: "TZS", sourceType: "OWNER_WITHDRAWAL" }
  );
  m.findMany.mockResolvedValue(replacements.map((row) => ({ ...row })));
  return { states, events, failed: () => failed };
}

const lateSuccess = {
  eventType: "STATUS_POLL" as const,
  callback: {
    initiatorReferenceId: "", fspReferenceId: "MO261202.0900.A1", pgReferenceId: "PG-3",
    amount: "80000", status: "success", message: "Paid", operator: "Vodacom",
  },
};

describe("a FAILED payout later reported PAID", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.notifyAdmins.mockResolvedValue(undefined);
  });

  it("keeps the old payout FAILED, holds the replacement, and raises a critical alert", async () => {
    const { states, events, failed } = setup([{ id: 4, status: "BATCHED", pgReferenceId: null }]);

    await applyProviderEvent(3, lateSuccess);

    expect(failed().status).toBe("FAILED");
    expect(failed().securityReviewReason).toContain("Conflicting provider event attempted PAID");
    expect(states.get(4)).toMatchObject({ status: "SECURITY_REVIEW" });
    expect(String((states.get(4) as any).securityReviewReason)).toContain("FAILED, then PAID");
    expect(events).toEqual([expect.objectContaining({ disbursementId: 4, eventType: "SECURITY_REVIEW" })]);
    // The search covers every payout to the same payee, not just the same account.
    expect(m.findMany.mock.calls[0][0].where).toMatchObject({ payoutAccount: { is: { userId: 44 } } });
    expect(m.notifyAdmins).toHaveBeenCalledWith("payout_failed_then_paid", expect.objectContaining({ frozenCount: 1, inFlightCount: 0 }));
  });

  it("names a replacement that is already with AzamPay instead of pretending it was stopped", async () => {
    const { states } = setup([
      { id: 4, status: "PROCESSING", pgReferenceId: "PG-4" },
      { id: 5, status: "AUTHORIZED", pgReferenceId: null },
    ]);

    await applyProviderEvent(3, lateSuccess);

    expect(states.get(4)).toMatchObject({ status: "PROCESSING" });
    expect(states.get(5)).toMatchObject({ status: "SECURITY_REVIEW" });
    expect(m.notifyAdmins).toHaveBeenCalledWith("payout_failed_then_paid", expect.objectContaining({
      frozenCount: 1, inFlightCount: 1, frozenIds: [5], inFlightIds: [4],
    }));
  });

  it("does nothing extra for a repeated failure on a FAILED payout", async () => {
    setup([{ id: 4, status: "BATCHED", pgReferenceId: null }]);
    await applyProviderEvent(3, { ...lateSuccess, callback: { ...lateSuccess.callback, status: "failure" } });
    expect(m.findMany).not.toHaveBeenCalled();
    expect(m.notifyAdmins).not.toHaveBeenCalledWith("payout_failed_then_paid", expect.anything());
  });
});
