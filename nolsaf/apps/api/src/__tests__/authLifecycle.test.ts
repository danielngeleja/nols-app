import express from "express";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  users: [] as Array<Record<string, any>>,
  nextUserId: 1,
  sentMail: vi.fn(async (_to: string, _subject: string, _html: string) => ({
    success: true,
    provider: "test",
    messageId: "test-message",
  })),
  passwordHistory: vi.fn(async () => undefined),
  invalidateSession: vi.fn(async () => undefined),
  strictAudit: vi.fn(async () => undefined),
}));

vi.mock("@nolsaf/prisma", () => {
  const findMatchingUser = (where: Record<string, any> | undefined) => {
    if (!where) return null;

    const matches = (user: Record<string, any>, condition: Record<string, any>) => {
      if (typeof condition.email === "string" && user.email === condition.email) return true;
      if (typeof condition.phone === "string" && user.phone === condition.phone) return true;
      if (typeof condition.name === "string" && user.name === condition.name) return true;
      if (typeof condition.resetPasswordToken === "string" && user.resetPasswordToken === condition.resetPasswordToken) return true;
      return false;
    };

    if (Array.isArray(where.OR)) {
      return authState.users.find((user) => where.OR.some((condition: Record<string, any>) => matches(user, condition))) ?? null;
    }

    return authState.users.find((user) => matches(user, where)) ?? null;
  };

  return {
    prisma: {
      user: {
        findFirst: vi.fn(async ({ where }: { where?: Record<string, any> }) => findMatchingUser(where)),
        findUnique: vi.fn(async ({ where }: { where: { id: number | string } }) => (
          authState.users.find((user) => String(user.id) === String(where.id)) ?? null
        )),
        create: vi.fn(async ({ data }: { data: Record<string, any> }) => {
          const user = {
            id: authState.nextUserId++,
            role: "CUSTOMER",
            emailVerifiedAt: null,
            phoneVerifiedAt: null,
            suspendedAt: null,
            isDisabled: false,
            twoFactorEnabled: false,
            twoFactorMethod: null,
            totpSecretEnc: null,
            kycStatus: null,
            kycNote: null,
            resetPasswordToken: null,
            resetPasswordExpires: null,
            tokensValidAfter: null,
            ...data,
          };
          authState.users.push(user);
          return user;
        }),
        update: vi.fn(async ({ where, data }: { where: { id: number | string }; data: Record<string, any> }) => {
          const user = authState.users.find((candidate) => String(candidate.id) === String(where.id));
          if (!user) throw new Error("Test user not found");
          Object.assign(user, data);
          return user;
        }),
      },
      systemSetting: {
        findUnique: vi.fn(async () => ({
          minPasswordLength: 8,
          requirePasswordUppercase: true,
          requirePasswordLowercase: true,
          requirePasswordNumber: true,
          requirePasswordSpecial: true,
          sessionIdleMinutes: 30,
          maxSessionDurationHours: 24,
        })),
      },
      notification: { create: vi.fn(async () => ({})) },
      $transaction: vi.fn(async (run: (tx: unknown) => Promise<void>) => {
        const snapshot = authState.users.map((user) => ({ ...user }));
        try {
          await run({ user: { update: async ({ where, data }: { where: { id: number }; data: Record<string, any> }) => {
            const user = authState.users.find((candidate) => candidate.id === where.id);
            if (!user) throw new Error("Test user not found");
            Object.assign(user, data);
          } } });
        } catch (error) {
          authState.users.splice(0, authState.users.length, ...snapshot);
          throw error;
        }
      }),
    },
  };
});

vi.mock("../lib/mailer.js", () => ({
  SECURITY_EMAIL_FROM: "security@example.test",
  sendMail: authState.sentMail,
}));

vi.mock("../lib/sms.js", () => ({
  sendSms: vi.fn(async () => ({ success: true, provider: "test", messageId: "test-sms" })),
}));

vi.mock("../lib/audit.js", () => ({ audit: vi.fn(async () => undefined), auditOrThrow: authState.strictAudit }));
vi.mock("../lib/redis.js", () => ({ getRedis: vi.fn(() => null) }));
vi.mock("../lib/authSessionCache.js", () => ({
  invalidateAuthSessionCacheForToken: vi.fn(async () => undefined),
  invalidateAuthSessionCacheForUser: authState.invalidateSession,
}));
vi.mock("../lib/loginAttemptTracker.js", () => ({
  isEmailLocked: vi.fn(async () => ({ locked: false, lockedUntil: null })),
  recordFailedAttempt: vi.fn(async () => undefined),
  clearFailedAttempts: vi.fn(async () => undefined),
}));
vi.mock("../lib/sessionManager.js", () => ({
  signUserJwt: vi.fn(async ({ id }: { id: number }) => `test-token-${id}-${Date.now()}`),
  setAuthCookie: vi.fn(async () => undefined),
  clearAuthCookie: vi.fn(() => undefined),
}));
vi.mock("../routes/auth.adminMfa.js", () => ({
  beginAdminMfaChallenge: vi.fn(async (_req: unknown, res: express.Response) => res.status(500).json({ error: "unexpected_admin_flow" })),
}));
vi.mock("../lib/security.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/security.js")>();
  return {
    ...actual,
    addPasswordToHistory: authState.passwordHistory,
    getPasswordChangeCooldownRemaining: vi.fn(() => 0),
    isPasswordReused: vi.fn(async () => false),
    recordPasswordChangeSuccess: vi.fn(() => undefined),
  };
});

let app: express.Express;

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  const { default: authRouter } = await import("../routes/auth.js");
  app = express();
  app.use(express.json());
  app.use("/api/auth", authRouter);
});

beforeEach(() => {
  authState.users.length = 0;
  authState.nextUserId = 1;
  authState.sentMail.mockClear();
  authState.passwordHistory.mockClear();
  authState.invalidateSession.mockClear();
  authState.strictAudit.mockClear();
});

/** An account that already exists; sign-up itself goes through the code routes. */
async function seedAccount(email: string, name: string, phone: string, password: string) {
  const { hashPassword } = await import("../lib/crypto.js");
  const user = {
    id: authState.nextUserId++, email, name, phone, role: "CUSTOMER", passwordHash: await hashPassword(password),
    emailVerifiedAt: new Date(), phoneVerifiedAt: null, suspendedAt: null, isDisabled: false,
    twoFactorEnabled: false, twoFactorMethod: null, totpSecretEnc: null, kycStatus: null, kycNote: null,
    resetPasswordToken: null, resetPasswordExpires: null, tokensValidAfter: null,
  };
  authState.users.push(user);
  return user;
}

describe("account authentication lifecycle", () => {
  it.each(["traveller", "OWNER", "DRIVER", undefined])("never creates an account without a code (role %s)", async (role) => {
    const { prisma } = await import("@nolsaf/prisma");
    vi.mocked(prisma.user.create).mockClear();
    const body = { email: "probe@example.test", name: "Probe", phone: "+255700000009", password: "Start@2026Safe", role };
    const refused = await request(app).post("/api/auth/register").send(body).expect(410);
    expect(refused.body).toMatchObject({ ok: false, code: "SIGNUP_CODE_REQUIRED" });
    expect(refused.body.message).toMatch(/code/i);
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(authState.users).toHaveLength(0);
    await request(app).post("/api/auth/login-password").send({ email: body.email, password: body.password }).expect(401);
  });

  it("logs in, resets its password, and rejects the old password", async () => {
    const email = "auth.lifecycle@example.test";
    const originalPassword = "Start@2026Safe";
    const replacementPassword = "Changed@2026Safe";

    await seedAccount(email, "Auth Lifecycle Test", "+255700000001", originalPassword);

    await request(app)
      .post("/api/auth/login-password")
      .send({ email, password: "Wrong@2026Password" })
      .expect(401)
      .expect(({ body }) => expect(body.error).toBe("invalid_credentials"));

    await request(app)
      .post("/api/auth/login-password")
      .send({ email, password: originalPassword })
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ ok: true, user: { id: 1, email, role: "CUSTOMER" } }));

    await request(app)
      .post("/api/auth/forgot-password")
      .send({ email })
      .expect(200)
      .expect(({ body }) => expect(body.ok).toBe(true));

    const resetMailCall = [...authState.sentMail.mock.calls]
      .reverse()
      .find((call) => String(call[2]).includes("/account/reset-password?token="));
    expect(resetMailCall, "forgot-password should send a reset link").toBeDefined();

    const resetHtml = String(resetMailCall?.[2] ?? "");
    // The link carries only the token: no user id and no email in the address.
    const resetLinkMatch = resetHtml.match(/\/account\/reset-password\?token=([a-f0-9]+)/i);
    expect(resetLinkMatch, "reset email should contain a token").not.toBeNull();
    const [, resetToken] = resetLinkMatch!;

    await request(app)
      .post("/api/auth/reset-password")
      .send({ token: resetToken, password: originalPassword })
      .expect(400)
      .expect(({ body }) => expect(body.message).toBe("password_reused"));

    await request(app)
      .post("/api/auth/reset-password")
      .send({ token: resetToken, password: replacementPassword })
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ ok: true, message: "password reset" }));

    expect(authState.invalidateSession).toHaveBeenCalledWith(1);
    expect(authState.users[0].resetPasswordToken).toBeNull();
    expect(authState.users[0].resetPasswordExpires).toBeNull();
    expect(authState.users[0].tokensValidAfter).toBeInstanceOf(Date);

    await request(app)
      .post("/api/auth/login-password")
      .send({ email, password: originalPassword })
      .expect(401);

    await request(app)
      .post("/api/auth/login-password")
      .send({ email, password: replacementPassword })
      .expect(200)
      .expect(({ body }) => expect(body.ok).toBe(true));

    await request(app)
      .post("/api/auth/reset-password")
      .send({ token: resetToken, password: "Another@2026Safe" })
      .expect(400);
  }, 30_000);

  it("keeps an owner's reset link usable when the audit write fails", async () => {
    const email = "owner.reset@example.test";
    await seedAccount(email, "Owner Reset", "+255700000004", "Start@2026Safe");
    authState.users[0].role = "OWNER";
    const oldHash = authState.users[0].passwordHash;
    await request(app).post("/api/auth/forgot-password").send({ email }).expect(200);
    const html = String([...authState.sentMail.mock.calls].reverse().find((call) => String(call[2]).includes("token="))?.[2] ?? "");
    const token = html.match(/token=([a-f0-9]+)/i)![1];

    authState.strictAudit.mockRejectedValueOnce(new Error("Audit unavailable"));
    await request(app).post("/api/auth/reset-password").send({ token, password: "Changed@2026Safe" }).expect(503);
    expect(authState.users[0]).toMatchObject({ passwordHash: oldHash });
    expect(authState.invalidateSession).not.toHaveBeenCalled();

    await request(app).post("/api/auth/reset-password").send({ token, password: "Changed@2026Safe" }).expect(200);
    expect(authState.strictAudit).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), "ACCOUNT_PASSWORD_RESET", "user:1", null, { via: "emailed_link" }, 1);
  });

  it("checks a link before use, masks the login, and still accepts links that carry a user id", async () => {
    const email = "link.check@example.test";
    await seedAccount(email, "Link Check", "+255700000003", "Start@2026Safe");

    await request(app).post("/api/auth/forgot-password").send({ email }).expect(200);
    const html = String([...authState.sentMail.mock.calls].reverse().find((call) => String(call[2]).includes("token="))?.[2] ?? "");
    expect(html).not.toMatch(/reset-password\?[^"']*[?&]id=/);
    expect(html).not.toContain(encodeURIComponent(email));
    const token = html.match(/token=([a-f0-9]+)/i)![1];

    const valid = await request(app).post("/api/auth/reset-password/check").send({ token }).expect(200);
    expect(valid.body).toMatchObject({ valid: true, firstPassword: false });
    expect(valid.body.login).not.toBe(email);
    expect(valid.body.login).toMatch(/^li.+@example\.test$/);
    expect(valid.body).not.toHaveProperty("id");

    const wrong = await request(app).post("/api/auth/reset-password/check").send({ token: "a".repeat(48) }).expect(200);
    expect(wrong.body).toMatchObject({ valid: false, reason: "invalid" });

    // A token that matches nobody is refused.
    await request(app)
      .post("/api/auth/reset-password")
      .send({ token: "b".repeat(48), password: "Changed@2026Safe" })
      .expect(400);

    // Links sent before the change carry the user id too; they keep working.
    await request(app)
      .post("/api/auth/reset-password")
      .send({ token, userId: String(authState.users[0].id), password: "Changed@2026Safe" })
      .expect(200);

    // Used once, the link is gone.
    const used = await request(app).post("/api/auth/reset-password/check").send({ token }).expect(200);
    expect(used.body).toMatchObject({ valid: false, reason: "invalid" });
  }, 30_000);
});
