import express from "express";
import request from "supertest";
import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ redis: null as any, user: null as any, sms: vi.fn(), sign: vi.fn(), cookie: vi.fn(), audit: vi.fn(), record: vi.fn(), update: vi.fn(), nextId: 1000 }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { user: { findUnique: vi.fn(async () => h.user), updateMany: h.update }, agentProfile: { findUnique: vi.fn(async () => ({ status: "ACTIVE" })) } } }));
vi.mock("../lib/redis.js", () => ({ getRedis: () => h.redis }));
vi.mock("../lib/sms.js", () => ({ sendSms: h.sms }));
vi.mock("../lib/newSignInAlert.js", () => ({ recordSuccessfulSignIn: h.record }));
vi.mock("../lib/audit.js", () => ({ audit: h.audit }));
vi.mock("../lib/sessionManager.js", () => ({ signUserJwt: h.sign, setAuthCookie: h.cookie }));
vi.mock("../middleware/rateLimit.js", () => ({ limitOtpVerify: (_q: any, _s: any, next: any) => next() }));
vi.mock("../lib/totp.js", () => ({ verifyTotp: (code: string) => code === "123456", backupCodeCandidates: (code: string) => [code] }));
vi.mock("../lib/crypto.js", () => ({ decrypt: (s: string) => s, verifyCode: async (hash: string, code: string) => hash === code }));
import { accountMfaRouter, beginAccountMfaChallenge } from "../routes/auth.accountMfa";
import { accountMfaBinding, accountMfaSessionAllowed, requiresAccountMfa } from "../lib/accountMfaPolicy";
function app() { const a = express(); a.use(express.json()); a.post("/begin", (q, s) => beginAccountMfaChallenge(q, s, h.user.id)); a.post("/begin-passkey", (q, s) => beginAccountMfaChallenge(q, s, h.user.id, "passkey")); a.use(accountMfaRouter); return a; }
beforeEach(() => {
  vi.clearAllMocks(); h.redis = null; h.user = { id: h.nextId++, role: "OWNER", phone: "+255700000001", twoFactorEnabled: true, twoFactorMethod: "SMS", passwordHash: "hash", totpSecretEnc: null };
  h.sms.mockResolvedValue({ success: true }); h.sign.mockResolvedValue("verified-token"); h.cookie.mockResolvedValue(undefined); h.audit.mockResolvedValue(undefined); h.update.mockResolvedValue({ count: 1 });
});
async function begin() { const res = await request(app()).post("/begin"); expect(res.status).toBe(202); return res.body; }
function smsCode() { return h.sms.mock.calls.at(-1)![1].match(/\b(\d{6})\b/)[1]; }
it("requires real SMS proof before issuing a sign-in session", async () => {
  const start = await begin(); expect(start).toMatchObject({ mfaRequired: true, method: "SMS", phoneMasked: expect.stringContaining("001") });
  expect(start.token).toBeUndefined(); expect(start.smsCodeHash).toBeUndefined(); expect(h.sign).not.toHaveBeenCalled();
  const result = await request(app()).post("/mfa/verify").send({ challengeId: start.challengeId, code: smsCode() });
  expect(result.status).toBe(200); expect(result.body.token).toBe("verified-token");
  expect(h.sign).toHaveBeenCalledWith(expect.anything(), { accountMfa: { method: "sms", binding: accountMfaBinding(h.user) } });
  expect((await request(app()).post("/mfa/verify").send({ challengeId: start.challengeId, code: smsCode() })).status).toBe(401);
});
it("keeps verified passkey assurance through the SMS second step", async () => {
  const start = await request(app()).post("/begin-passkey");
  expect(start.status).toBe(202);
  expect(h.sign).not.toHaveBeenCalled();
  const result = await request(app()).post("/mfa/verify").send({ challengeId: start.body.challengeId, code: smsCode() });
  expect(result.status).toBe(200);
  expect(h.sign).toHaveBeenCalledWith(expect.anything(), { accountMfa: { method: "sms", binding: accountMfaBinding(h.user) }, passkey: true });
  expect(h.record).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.anything(), expect.objectContaining({ method: "passkey+sms" }));
});
it("does not issue a challenge or session after SMS delivery fails", async () => {
  h.sms.mockResolvedValue({ success: false }); const res = await request(app()).post("/begin"); expect(res.status).toBe(503); expect(res.body.challengeId).toBeUndefined(); expect(h.sign).not.toHaveBeenCalled();
});
it("throttles repeated sign-in SMS sends", async () => { await begin(); expect((await request(app()).post("/begin")).status).toBe(429); expect(h.sms).toHaveBeenCalledTimes(1); });
it("rejects backup codes on SMS accounts and does not mint credentials", async () => {
  const start = await begin(); expect((await request(app()).post("/mfa/verify").send({ challengeId: start.challengeId, code: smsCode(), useBackupCode: true })).status).toBe(400); expect(h.sign).not.toHaveBeenCalled();
});
it("invalidates the challenge when account settings change", async () => {
  const start = await begin(); const code = smsCode(); h.user.phone = "+255700000002";
  expect((await request(app()).post("/mfa/verify").send({ challengeId: start.challengeId, code })).status).toBe(403); expect(h.sign).not.toHaveBeenCalled();
});
it("limits incorrect SMS codes and expires the challenge", async () => {
  const start = await begin(); const right = smsCode(), wrong = right === "111111" ? "222222" : "111111";
  for (let i = 0; i < 5; i++) expect((await request(app()).post("/mfa/verify").send({ challengeId: start.challengeId, code: wrong })).status).toBe(400);
  expect((await request(app()).post("/mfa/verify").send({ challengeId: start.challengeId, code: right })).status).toBe(401); expect(h.sign).not.toHaveBeenCalled();
});
it("keeps authenticator sign-in working without sending SMS", async () => {
  h.user.twoFactorMethod = "TOTP"; h.user.totpSecretEnc = "secret"; const start = await begin(); expect(start.method).toBe("TOTP"); expect(h.sms).not.toHaveBeenCalled();
  expect((await request(app()).post("/mfa/verify").send({ challengeId: start.challengeId, code: "123456" })).status).toBe(200);
  expect(h.sign).toHaveBeenCalledWith(expect.anything(), { accountMfa: { method: "totp", binding: accountMfaBinding(h.user) } });
});
it("rejects password-only and wrong-method sessions for enabled SMS accounts", () => {
  expect(requiresAccountMfa(h.user)).toBe(true); expect(accountMfaSessionAllowed(h.user, {})).toBe(false);
  expect(accountMfaSessionAllowed(h.user, { mfa: "totp", mfaBinding: accountMfaBinding(h.user) })).toBe(false);
  const claims = { mfa: "sms", mfaBinding: accountMfaBinding(h.user) }; expect(accountMfaSessionAllowed(h.user, claims)).toBe(true);
  h.user.phone = "+255700000003"; expect(accountMfaSessionAllowed(h.user, claims)).toBe(false);
  expect(requiresAccountMfa({ ...h.user, role: "ADMIN" })).toBe(false);
});

it("uses the development fallback when Redis is closed and retains the challenge across reconnect", async () => {
  const previousEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  try {
    h.redis = { status: "end", set: vi.fn().mockRejectedValue(new Error("Connection is closed")) };
    const start = await begin(); const code = smsCode(); expect(h.redis.set).not.toHaveBeenCalled();
    h.redis = { status: "ready", eval: vi.fn().mockResolvedValue(1), del: vi.fn(), set: vi.fn() };
    const result = await request(app()).post("/mfa/verify").send({ challengeId: start.challengeId, code });
    expect(result.status).toBe(200); expect(h.redis.del).not.toHaveBeenCalled();
  } finally { process.env.NODE_ENV = previousEnv; }
});
it("continues to refuse verification in production when Redis is unavailable", async () => {
  const previousEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    h.redis = { status: "end", set: vi.fn() };
    const result = await request(app()).post("/begin"); expect(result.status).toBe(503);
    expect(h.sign).not.toHaveBeenCalled(); expect(h.sms).not.toHaveBeenCalled();
  } finally { process.env.NODE_ENV = previousEnv; }
});
