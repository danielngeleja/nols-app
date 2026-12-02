import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: {
    payoutWithdrawalChallenge: { findUnique: vi.fn() },
  },
  codeMatches: vi.fn(),
  recordWrong: vi.fn(),
  verifyPasskey: vi.fn(),
  passkeyOptions: vi.fn(),
}));

vi.mock("@nolsaf/prisma", () => ({ prisma: m.prisma }));
vi.mock("./ledger.js", () => ({ requestDisbursement: vi.fn(), approveDisbursementAutomatically: vi.fn() }));
vi.mock("./autoLane.js", () => ({ decideOwnerPayoutLane: vi.fn(), loadOwnerPayoutPolicy: vi.fn() }));
vi.mock("./recovery.js", () => ({ openRecoveryTotal: vi.fn(), ensureRecoveryDeduction: vi.fn(), recoveredFromClaim: vi.fn() }));
vi.mock("./senderSwitch.js", () => ({ disbursementSendingEnabled: () => true }));
vi.mock("./ownerPayoutControl.js", () => ({
  HOLD_OWNER_MESSAGE: "Withdrawals are paused",
  loadOwnerPayoutControl: vi.fn(async () => ({ available: true, hold: null, alwaysReview: null })),
}));
vi.mock("../../lib/notifications.js", () => ({ notifyAdmins: vi.fn(), notifyOwner: vi.fn() }));
vi.mock("../../lib/passkeyAssertion.js", () => ({
  passkeyConfirmOptions: m.passkeyOptions,
  verifyPasskeyConfirmation: m.verifyPasskey,
}));
vi.mock("./withdrawal.js", () => ({
  assertWithdrawalOtpUnlocked: vi.fn(), codeMatches: m.codeMatches, deliverCode: vi.fn(), loadOwnerContact: vi.fn(),
  maskDestination: vi.fn(), recordWrongWithdrawalCode: m.recordWrong, withdrawalAccountFingerprint: () => "fp",
  WithdrawalError: class extends Error {
    constructor(readonly code: string, message: string, readonly httpStatus = 409, readonly extra: Record<string, unknown> = {}) { super(message); }
  },
}));
vi.mock("./release.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./release.js")>()),
  payoutReleaseEnabled: () => true,
  verifiedPayoutAccounts: vi.fn(async () => []),
}));

import { confirmAmountWithdrawal } from "./partialWithdrawal.js";

const NOW = new Date("2026-12-02T09:00:00Z");
const ASSERTION = { id: "cred", rawId: "cred", type: "public-key", response: { clientDataJSON: "x", authenticatorData: "y", signature: "z" } };

function challenge(channel: "PASSKEY" | "SMS") {
  // An empty plan stops confirmation right after the proof check, which is
  // exactly the boundary these tests are about.
  m.prisma.payoutWithdrawalChallenge.findUnique.mockResolvedValue({
    id: 31, userId: 5, planVersion: 2, usedAt: null, expiresAt: new Date(NOW.getTime() + 60_000), attempts: 0,
    channel, codeHash: "stored-hash", totalAmount: 80_000, allocationPlan: [], accountFingerprint: "fp", payoutAccountId: 7,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.recordWrong.mockResolvedValue(1);
});

describe("owner withdrawal confirmed with a passkey", () => {
  it("accepts a verified passkey signature over the stored challenge", async () => {
    challenge("PASSKEY");
    m.verifyPasskey.mockResolvedValue(true);
    // Passes the proof check and reaches the plan check (CHANGED here, by design of the fixture).
    await expect(confirmAmountWithdrawal(5, "wd_reference_x", { passkey: ASSERTION }, NOW)).rejects.toMatchObject({ code: "CHANGED" });
    expect(m.verifyPasskey).toHaveBeenCalledWith(5, "stored-hash", ASSERTION);
    expect(m.recordWrong).not.toHaveBeenCalled();
    expect(m.codeMatches).not.toHaveBeenCalled();
  });

  it("counts a failed passkey signature toward the three-strike lock", async () => {
    challenge("PASSKEY");
    m.verifyPasskey.mockResolvedValue(false);
    await expect(confirmAmountWithdrawal(5, "wd_reference_x", { passkey: ASSERTION }, NOW)).rejects.toMatchObject({
      code: "INVALID_CODE", extra: { attemptsRemaining: 2 },
    });
    expect(m.recordWrong).toHaveBeenCalledWith(5, 31, NOW);
  });

  it("locks withdrawals on the third failure, the same as wrong codes", async () => {
    challenge("PASSKEY");
    m.verifyPasskey.mockResolvedValue(false);
    m.recordWrong.mockResolvedValue(3);
    await expect(confirmAmountWithdrawal(5, "wd_reference_x", { passkey: ASSERTION }, NOW)).rejects.toMatchObject({ code: "OTP_LOCKED" });
  });

  it("never accepts a code for a passkey withdrawal", async () => {
    challenge("PASSKEY");
    await expect(confirmAmountWithdrawal(5, "wd_reference_x", "123456", NOW)).rejects.toMatchObject({
      code: "INVALID_CODE", extra: { method: "PASSKEY" },
    });
    expect(m.codeMatches).not.toHaveBeenCalled();
    expect(m.verifyPasskey).not.toHaveBeenCalled();
  });

  it("never accepts a passkey for a code withdrawal", async () => {
    challenge("SMS");
    await expect(confirmAmountWithdrawal(5, "wd_reference_x", { passkey: ASSERTION }, NOW)).rejects.toMatchObject({
      code: "INVALID_CODE", extra: { method: "CODE" },
    });
    expect(m.verifyPasskey).not.toHaveBeenCalled();
  });

  it("still checks codes for owners without a passkey", async () => {
    challenge("SMS");
    m.codeMatches.mockReturnValue(true);
    await expect(confirmAmountWithdrawal(5, "wd_reference_x", "123456", NOW)).rejects.toMatchObject({ code: "CHANGED" });
    expect(m.codeMatches).toHaveBeenCalledWith("123456", "stored-hash");
    expect(m.verifyPasskey).not.toHaveBeenCalled();
  });
});
