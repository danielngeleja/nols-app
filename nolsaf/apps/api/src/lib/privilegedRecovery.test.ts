import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { approveRecovery, finishRecovery } from "./privilegedRecovery";
const m = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  session: { updateMany: vi.fn() },
  adminOtp: { create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
  audit: vi.fn(), mail: vi.fn(),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: { $transaction: (fn: any) => fn(m) } }));
vi.mock("./audit.js", () => ({ auditOrThrow: m.audit }));
vi.mock("./mailer.js", () => ({ sendMail: m.mail, SECURITY_EMAIL_FROM: "security@example.test" }));
vi.mock("./authEmailTemplates.js", () => ({ getPasswordResetEmail: (_: string, url: string) => ({ subject: "reset", html: url }) }));

const request = () => ({ user: { id: 1, role: "ADMIN", adminMethod: "passkey", authenticatedAt: Math.floor(Date.now()/1000) } }) as any;
beforeEach(() => {
  vi.stubEnv("PRIVILEGED_ADMIN_IDS", "1,2");
  vi.stubEnv("WEB_ORIGIN", "https://example.test");
  vi.resetAllMocks();
  m.user.findUnique.mockResolvedValue({ role: "ADMIN", isDisabled: false, email: "two@example.test", emailVerifiedAt: new Date() });
});
afterEach(() => vi.unstubAllEnvs());

it("disallows self approval, weak authentication and an unlisted recipient", async () => {
  const req = request();
  expect(await approveRecovery(req, 1)).toBe(false);
  expect(await approveRecovery(req, 3)).toBe(false);
  req.user.adminMethod = "totp";
  expect(await approveRecovery(req, 2)).toBe(false);
  expect(m.mail).not.toHaveBeenCalled();
});
it("uses a verified recipient, one approval and session revocation", async () => {
  expect(await approveRecovery(request(), 2)).toBe(true);
  expect(m.mail.mock.calls[0][0]).toBe("two@example.test");
  const raw = new URL(m.mail.mock.calls[0][2]).searchParams.get("token")!;
  const hash = createHash("sha256").update(raw).digest("hex");
  expect(m.user.update.mock.calls[0][0].data.resetPasswordToken).toBe(hash);
  const approval = m.adminOtp.create.mock.calls[0][0].data;
  m.adminOtp.findFirst.mockImplementation(({where}) => where.codeHash === approval.codeHash ? { ...approval, id: 30 } : null);
  m.adminOtp.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
  m.user.updateMany.mockResolvedValue({ count: 1 });
  expect(await finishRecovery(request(), 2, "wrong", "newHash")).toBe(false);
  expect(await finishRecovery(request(), 2, hash, "newHash")).toBe(true);
  expect(await finishRecovery(request(), 2, hash, "newHash")).toBe(false);
  expect(m.user.updateMany).toHaveBeenCalledOnce();
  expect(m.session.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 2, revokedAt: null } }));
  expect(m.audit).toHaveBeenCalledTimes(2);
});
it("refuses delivery until the recipient email is verified", async () => {
  m.user.findUnique.mockResolvedValue({ role: "ADMIN", isDisabled: false, email: "unverified@example.test" });
  expect(await approveRecovery(request(), 2)).toBe(false);
  expect(m.mail).not.toHaveBeenCalled();
});
