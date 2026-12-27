import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  transaction: vi.fn(),
  auditCount: vi.fn(),
  auditCreate: vi.fn(),
  otpUpdateMany: vi.fn(),
  otpFindFirst: vi.fn(),
  otpCreate: vi.fn(),
  passkeyCount: vi.fn(),
  passkeyFindMany: vi.fn(),
  passkeyFindFirst: vi.fn(),
  passkeyUpdate: vi.fn(),
  userFind: vi.fn(),
  sendMail: vi.fn(),
  verifyAuth: vi.fn(),
}));

vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    $transaction: m.transaction,
    auditLog: { count: m.auditCount, create: m.auditCreate },
    adminOtp: { updateMany: m.otpUpdateMany, findFirst: m.otpFindFirst, create: m.otpCreate },
    passkey: { count: m.passkeyCount, findMany: m.passkeyFindMany, findFirst: m.passkeyFindFirst, update: m.passkeyUpdate },
    user: { findUnique: m.userFind },
  },
}));
vi.mock("../lib/otp.js", () => ({ generate6: () => "123456" }));
vi.mock("../lib/mailer.js", () => ({ sendMail: m.sendMail, SECURITY_EMAIL_FROM: "security@example.com" }));
vi.mock("../lib/sms.js", () => ({ sendSms: vi.fn() }));
vi.mock("../lib/emailBase.js", () => ({ proEmail: () => "", proNoteCard: () => "", proReferenceCard: () => "" }));
vi.mock("../lib/webauthnRp.js", () => ({ getWebAuthnRp: () => ({ rpID: "nolsaf.test", expectedOrigins: ["https://nolsaf.test"] }) }));
vi.mock("@simplewebauthn/server", () => ({
  generateAuthenticationOptions: vi.fn(async (opts: any) => ({
    challenge: Buffer.from(opts.challenge).toString("base64url"),
    allowCredentials: opts.allowCredentials,
    rpId: opts.rpID,
  })),
  verifyAuthenticationResponse: m.verifyAuth,
}));

import {
  consumeBatchReleaseChallenge,
  consumePasskeyRelease,
  issueBatchReleaseChallenge,
  issuePasskeyReleaseOptions,
  passkeyChallengePurpose,
  releaseChallengePurpose,
  releaseDigest,
  ReleaseChallengeError,
} from "../services/payouts/releaseChallenge";

const BATCH = { id: 5, batchReference: "BATCH-2612011214-DS0LP", itemCount: 1, totalAmount: "80000", currency: "TZS" };
const FP = "abcdef1234567890";

function assertion(challenge: string) {
  const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge })).toString("base64url");
  return { id: "cred-1", rawId: "cred-1", type: "public-key", response: { authenticatorData: "a", clientDataJSON, signature: "s" } };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("JWT_SECRET", "test-secret");
  m.auditCount.mockResolvedValue(0);
  m.auditCreate.mockResolvedValue({});
  m.otpUpdateMany.mockResolvedValue({ count: 0 });
  m.passkeyCount.mockResolvedValue(0);
  m.userFind.mockResolvedValue({ email: "admin@example.com", phone: null });
  m.transaction.mockImplementation(async (callback: any) =>
    callback({ adminOtp: { findFirst: m.otpFindFirst, updateMany: m.otpUpdateMany, create: m.otpCreate } })
  );
});

describe("release code", () => {
  it("lets only one concurrent authorization spend a release code", async () => {
    const purpose = releaseChallengePurpose(5, FP);
    let used = false;
    m.otpFindFirst.mockImplementation(async ({ where }: any) =>
      !used && where.purpose === purpose && where.codeHash === releaseDigest(9, purpose, "123456") ? { id: 91 } : null
    );
    m.otpUpdateMany.mockImplementation(async () => {
      if (used) return { count: 0 };
      used = true;
      return { count: 1 };
    });

    const results = await Promise.allSettled([
      consumeBatchReleaseChallenge(9, { id: 5 }, FP, "123456"),
      consumeBatchReleaseChallenge(9, { id: 5 }, FP, "123456"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  });

  it("cannot spend a code against a different batch fingerprint", async () => {
    m.otpFindFirst.mockResolvedValue(null);
    await expect(consumeBatchReleaseChallenge(19, { id: 8 }, "different-fingerprint", "123456")).rejects.toBeInstanceOf(ReleaseChallengeError);
    expect(m.otpFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ purpose: releaseChallengePurpose(8, "different-fingerprint") }) })
    );
  });

  it("stores a keyed hash that a database reader cannot reverse", async () => {
    m.otpFindFirst.mockResolvedValue(null);
    await issueBatchReleaseChallenge(9, BATCH, FP);
    const stored = m.otpCreate.mock.calls[0][0].data.codeHash as string;
    const plain = createHash("sha256").update("123456").digest("hex");
    expect(stored).not.toBe(plain);
    // Bound to the admin and the batch, and to the server key.
    expect(stored).not.toBe(releaseDigest(10, releaseChallengePurpose(5, FP), "123456"));
    vi.stubEnv("JWT_SECRET", "another-secret");
    expect(stored).not.toBe(releaseDigest(9, releaseChallengePurpose(5, FP), "123456"));
  });

  it("locks after five failures counted in the database, and retires live codes", async () => {
    m.otpFindFirst.mockResolvedValue(null);
    // Four earlier failures; this wrong guess is the fifth.
    m.auditCount.mockResolvedValueOnce(4).mockResolvedValueOnce(4).mockResolvedValueOnce(5).mockResolvedValueOnce(5);
    await expect(consumeBatchReleaseChallenge(9, { id: 5, batchReference: BATCH.batchReference }, FP, "000000")).rejects.toMatchObject({ reason: "INVALID" });
    expect(m.auditCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ entity: "BATCH_RELEASE_CHALLENGE", entityId: 5 }) }));
    expect(m.otpUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ adminId: 9, usedAt: null }) }));
    expect(m.sendMail).toHaveBeenCalled();

    // Now even the right code is refused without being checked.
    m.auditCount.mockResolvedValue(5);
    m.otpFindFirst.mockClear();
    await expect(consumeBatchReleaseChallenge(9, { id: 5 }, FP, "123456")).rejects.toMatchObject({ reason: "LOCKED" });
    expect(m.otpFindFirst).not.toHaveBeenCalled();
  });

  it("refuses the emailed code to an admin who has a passkey", async () => {
    m.passkeyCount.mockResolvedValue(1);
    await expect(issueBatchReleaseChallenge(9, BATCH, FP)).rejects.toMatchObject({ reason: "PASSKEY_REQUIRED" });
    await expect(consumeBatchReleaseChallenge(9, { id: 5 }, FP, "123456")).rejects.toMatchObject({ reason: "PASSKEY_REQUIRED" });
    expect(m.otpCreate).not.toHaveBeenCalled();
  });
});

describe("passkey release", () => {
  beforeEach(() => {
    m.passkeyCount.mockResolvedValue(1);
    m.passkeyFindMany.mockResolvedValue([{ credentialId: "cred-1", transports: ["internal"] }]);
    m.passkeyFindFirst.mockResolvedValue({ credentialId: "cred-1", publicKey: "AAAA", signCount: 3 });
    m.verifyAuth.mockResolvedValue({ verified: true, authenticationInfo: { newCounter: 4 } });
  });

  it("issues a fresh, batch-bound challenge each time and stores only its keyed hash", async () => {
    const first = await issuePasskeyReleaseOptions(9, BATCH, FP);
    const second = await issuePasskeyReleaseOptions(9, BATCH, FP);
    expect(first.publicKey.challenge).not.toBe(second.publicKey.challenge);
    const purpose = passkeyChallengePurpose(5, FP);
    expect(m.otpCreate.mock.calls[0][0].data).toMatchObject({ adminId: 9, purpose, codeHash: releaseDigest(9, purpose, first.publicKey.challenge) });
  });

  it("accepts a verified assertion once, and never replays it", async () => {
    const { publicKey } = await issuePasskeyReleaseOptions(9, BATCH, FP);
    const purpose = passkeyChallengePurpose(5, FP);
    let used = false;
    m.otpFindFirst.mockImplementation(async ({ where }: any) =>
      !used && where.codeHash === releaseDigest(9, purpose, publicKey.challenge) ? { id: 7 } : null
    );
    m.otpUpdateMany.mockImplementation(async ({ where }: any) => {
      if (where.id !== 7) return { count: 0 };
      if (used) return { count: 0 };
      used = true;
      return { count: 1 };
    });

    await expect(consumePasskeyRelease(9, { id: 5 }, FP, assertion(publicKey.challenge))).resolves.toEqual({ credentialId: "cred-1" });
    expect(m.verifyAuth).toHaveBeenCalledWith(expect.objectContaining({ expectedChallenge: publicKey.challenge, requireUserVerification: true }));
    expect(m.passkeyUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: { signCount: 4 } }));

    await expect(consumePasskeyRelease(9, { id: 5 }, FP, assertion(publicKey.challenge))).rejects.toMatchObject({ reason: "INVALID" });
  });

  it("refuses a challenge issued for another batch, before checking any signature", async () => {
    m.otpFindFirst.mockResolvedValue(null);
    await expect(consumePasskeyRelease(9, { id: 6 }, FP, assertion("challenge-for-batch-5"))).rejects.toMatchObject({ reason: "INVALID" });
    expect(m.verifyAuth).not.toHaveBeenCalled();
    expect(m.auditCreate).toHaveBeenCalled();
  });

  it("refuses a passkey that belongs to someone else, and burns the challenge", async () => {
    m.otpFindFirst.mockResolvedValue({ id: 7 });
    m.otpUpdateMany.mockResolvedValue({ count: 1 });
    m.passkeyFindFirst.mockResolvedValue(null);
    await expect(consumePasskeyRelease(9, { id: 5 }, FP, assertion("x"))).rejects.toMatchObject({ reason: "INVALID" });
    expect(m.otpUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 7, usedAt: null } }));
    expect(m.verifyAuth).not.toHaveBeenCalled();
  });

  it("refuses a bad signature", async () => {
    m.otpFindFirst.mockResolvedValue({ id: 7 });
    m.otpUpdateMany.mockResolvedValue({ count: 1 });
    m.verifyAuth.mockResolvedValue({ verified: false });
    await expect(consumePasskeyRelease(9, { id: 5 }, FP, assertion("x"))).rejects.toMatchObject({ reason: "INVALID" });
    expect(m.passkeyUpdate).not.toHaveBeenCalled();
  });
});
