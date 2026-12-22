import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: null as any,
  grant: true,
  revoke: vi.fn(async () => {}),
  sms: vi.fn(async (..._a: any[]) => ({ success: true })),
  mail: vi.fn(async (..._a: any[]) => ({ success: true })),
  notifyAdmins: vi.fn(async () => {}),
}));

vi.mock("@nolsaf/prisma", async () => {
  const { createFakeSecurityPrisma } = await import("../lib/testing/fakeSecurityPrisma.js");
  h.db = createFakeSecurityPrisma();
  return { prisma: h.db.prisma };
});
vi.mock("../middleware/auth.js", async (original) => ({
  ...(await original<any>()),
  requireAuth: (_q: any, _s: any, next: any) => next(),
  requireRole: () => (_q: any, _s: any, next: any) => next(),
  blockImpersonated: (_q: any, _s: any, next: any) => next(),
}));
vi.mock("../middleware/financeGrant.js", async (original) => ({
  ...(await original<any>()),
  requireAdminFinanceGrant: (_q: any, res: any, next: any) => (h.grant ? next() : res.status(403).json({ error: "OTP required", require2fa: true })),
}));
vi.mock("../lib/authorizationInvalidation.js", () => ({ revokeUserAuthorization: h.revoke }));
vi.mock("../lib/authSessionCache.js", async (original) => ({ ...(await original<any>()), invalidateAuthSessionCacheForUser: vi.fn(async () => {}) }));
vi.mock("../lib/sms.js", () => ({ sendSms: h.sms }));
vi.mock("../lib/mailer.js", () => ({ sendMail: h.mail, SECURITY_EMAIL_FROM: "security@example.test" }));
vi.mock("../lib/notifications.js", async (original) => ({ ...(await original<any>()), notifyAdmins: h.notifyAdmins }));

import usersRouter from "../routes/admin.users.js";
import { loadOwnerContact } from "../services/payouts/withdrawal.js";
import { securityWait } from "../services/payouts/securityWait.js";

const now = () => Math.floor(Date.now() / 1000);
const passkeyAdmin = { id: 1, role: "ADMIN", adminMethod: "passkey", authenticatedAt: now() - 30 };
function app(user: any = passkeyAdmin) {
  const a = express();
  a.use(express.json());
  a.use((req, _res, next) => { (req as any).user = user; next(); });
  a.use("/users", usersRouter);
  a.use((_err: any, _req: any, res: any, _next: any) => res.status(500).json({ error: "failed" }));
  return a;
}
const good = { checks: ["EMAIL_REPLY"], reason: "Lost phone, replied from email" };
const reset = (id: number, body: any = good) => request(app()).post(`/users/${id}/reset-sign-in`).send(body);
const owner = () => h.db.users.find((u: any) => u.id === 9);
const untouched = () => {
  expect(owner().twoFactorEnabled).toBe(true);
  expect(h.db.passkeys).toHaveLength(1);
  expect(h.revoke).not.toHaveBeenCalled();
};

beforeEach(() => {
  for (const k of ["users", "passkeys", "audits", "adminAudits", "payoutAccounts"]) h.db[k].length = 0;
  h.db.users.push(
    { id: 1, role: "ADMIN", name: "First", email: "first@example.test", isDisabled: false, suspendedAt: null, deletedAt: null },
    { id: 2, role: "ADMIN", name: "Second", email: "second@example.test", isDisabled: false, suspendedAt: null, deletedAt: null, twoFactorEnabled: true },
    { id: 9, role: "OWNER", name: "Owner", email: "owner@example.test", emailVerifiedAt: new Date(), phone: "+255700000009", phoneVerifiedAt: new Date(), twoFactorEnabled: true, totpSecretEnc: "enc", deletedAt: null },
  );
  h.db.passkeys.push({ id: 1, userId: 9 });
  h.db.payoutAccounts.push({ id: 1, userId: 9 });
  h.grant = true;
  h.revoke.mockClear();
  h.notifyAdmins.mockClear();
  h.sms.mockReset().mockResolvedValue({ success: true });
  h.mail.mockReset().mockResolvedValue({ success: true });
  delete process.env.PRIVILEGED_ADMIN_IDS;
});

describe("staff resetting someone's two-step sign-in", () => {
  it("removes every factor, tells the holder on both contacts, and pauses withdrawals", async () => {
    const res = await reset(9).expect(200);
    expect(res.body).toMatchObject({ ok: true, passkeysRemoved: 1, payoutsPausedHours: 72, noticeFailed: false });
    expect(owner()).toMatchObject({ twoFactorEnabled: false, totpSecretEnc: null });
    expect(h.db.passkeys).toHaveLength(0);
    expect(h.revoke).toHaveBeenCalledTimes(1);
    expect(h.sms.mock.calls[0][0]).toBe("+255700000009");
    expect(h.sms.mock.calls[0][1]).toContain("If you did not ask for this");
    expect(h.mail.mock.calls[0][0]).toBe("owner@example.test");
    expect(h.db.adminAudits[0]).toMatchObject({ action: "RESET_2FA", adminId: 1, targetUserId: 9, details: good });

    // The attack: the reset worked, now take the money.
    const contact = await loadOwnerContact(9);
    expect(securityWait(contact!, 72, new Date())).toMatchObject({ why: "SIGN_IN_RESET" });
    expect(securityWait(contact!, 72, new Date(Date.now() + 73 * 3_600_000))).toBeNull();
  });

  it.each([
    ["a phone call alone", { ...good, checks: ["PHONE_CALLBACK"] }],
    ["no identity check", { ...good, checks: [] }],
    ["no real reason", { ...good, reason: "lost" }],
  ])("refuses %s", async (_name, body) => {
    await reset(9, body).expect(400);
    untouched();
  });

  it("refuses an email check when the account has no verified email", async () => {
    owner().emailVerifiedAt = null;
    await reset(9).expect(400);
    untouched();
  });

  it("refuses admins, the acting admin, and a missing finance code", async () => {
    await reset(2).expect(400);
    await reset(1).expect(400);
    h.grant = false;
    await reset(9).expect(403);
    untouched();
  });

  it("does nothing when it cannot be recorded", async () => {
    const create = h.db.prisma.adminAudit.create;
    h.db.prisma.adminAudit.create = async () => { throw new Error("db down"); };
    try { await reset(9).expect(500); } finally { h.db.prisma.adminAudit.create = create; }
    untouched();
    expect(h.sms).not.toHaveBeenCalled();
  });

  it("says so when a notice does not arrive", async () => {
    h.sms.mockRejectedValue(new Error("provider down"));
    expect((await reset(9).expect(200)).body.noticeFailed).toBe(true);
    expect(h.db.adminAudits.map((a: any) => a.action)).toContain("SIGN_IN_RESET_NOTICE_FAILED");
  });

  it("cannot be done through the old edit request", async () => {
    await request(app()).patch("/users/9").send({ reset2FA: true }).expect(400);
    untouched();
  });
});

describe("making someone an admin", () => {
  const body = { confirm: true, reason: "Joining the support team" };
  const promote = (user: any, sent: any = body) => request(app(user)).post("/users/9/promote-admin").send(sent);

  it("records who and why, and tells the other admins", async () => {
    await promote(passkeyAdmin).expect(200);
    expect(owner().role).toBe("ADMIN");
    expect(h.db.audits[0]).toMatchObject({ action: "ADMIN_USER_PROMOTED_TO_ADMIN" });
    expect(h.notifyAdmins).toHaveBeenCalledWith("admin_access_granted", expect.objectContaining({ reason: body.reason }));
    expect(h.mail.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(["first@example.test", "second@example.test"]));
  });

  it("refuses without a fresh passkey, a reason, or a privileged admin once those are named", async () => {
    await promote({ ...passkeyAdmin, authenticatedAt: now() - 900 }).expect(403);
    await promote({ ...passkeyAdmin, adminMethod: "otp" }).expect(403);
    await promote(passkeyAdmin, { confirm: true }).expect(400);
    process.env.PRIVILEGED_ADMIN_IDS = "2";
    await promote(passkeyAdmin).expect(403);
    expect(owner().role).toBe("OWNER");
  });

  it("does not happen when it cannot be recorded", async () => {
    const create = h.db.prisma.auditLog.create;
    h.db.prisma.auditLog.create = async () => { throw new Error("db down"); };
    try { expect((await promote(passkeyAdmin)).status).toBeGreaterThanOrEqual(500); } finally { h.db.prisma.auditLog.create = create; }
    expect(owner().role).toBe("OWNER");
  });
});
