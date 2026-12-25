import { describe, expect, it, vi } from "vitest";
vi.mock("@nolsaf/prisma", () => ({ prisma: { systemSetting: { findUnique: async () => ({ sessionIdleMinutes: 30 }) } } }));
process.env.JWT_SECRET ||= "test-secret-for-admin-profile-0123456789";
import { uaHash } from "../lib/security/sessionBinding.js";
import { byDay, passkeyPlace, readAdminProfile } from "./adminProfile.js";

const now = new Date("2026-12-24T20:30:00Z"), WIN = "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36", MAC = "Mozilla/5.0 (Macintosh) Firefox/130.0";
const user = { fullName: null, name: "Admin One", email: "a@example.test", phone: null, address: null, avatarUrl: null, createdAt: now, emailVerifiedAt: now, phoneVerifiedAt: null, passwordHash: "secret-hash", twoFactorEnabled: true, twoFactorMethod: "SMS", tokensValidAfter: new Date("2026-12-24T10:00:00Z") };
const db = (over: any = {}) => ({
  user: { findUnique: vi.fn(async () => user), findMany: vi.fn(async () => []) }, property: { findMany: vi.fn(async () => []) }, agent: { findMany: vi.fn(async () => []) },
  passkey: { findMany: vi.fn(async () => [{ credentialId: "k1", transports: ["internal", "hybrid"], createdAt: now }]) },
  session: { findMany: vi.fn(async () => [
    { id: "s2", createdAt: new Date("2026-12-24T19:00:00Z"), lastSeenAt: now, bindUaHash: uaHash(MAC), movedAt: null },
    { id: "s3", createdAt: new Date("2026-12-24T09:00:00Z"), lastSeenAt: now, bindUaHash: null, movedAt: null },
    { id: "s1", createdAt: new Date("2026-12-24T18:00:00Z"), lastSeenAt: now, bindUaHash: null, movedAt: null },
  ]) },
  auditLog: { findMany: vi.fn(async ({ where }: any) => (where.action === "USER_LOGIN" ? [{ ua: MAC }] : [{ action: "USER_LOGIN", ua: MAC, afterJson: { success: false, email: "x" }, createdAt: now }])) },
  adminAudit: { findMany: vi.fn(async () => [{ adminId: 1, targetUserId: null, action: "REPORT_PRINT", details: null, createdAt: now }]) },
  ...over,
});

describe("the administrator's own account", () => {
  it("names this device and the others, puts this one first, and leaves out signed-out sessions", async () => {
    const out = (await readAdminProfile(db(), 1, { sessionId: "s1", ua: WIN }, now))!;
    expect(out.sessions.map((one) => [one.id, one.device, one.current])).toEqual([["s1", "Chrome on Windows", true], ["s2", "Firefox on Mac", false]]);
  });
  it("counts only an authenticator app, not SMS, and never sends hashes", async () => {
    const out = (await readAdminProfile(db(), 1, {}, now))!;
    expect(out.signIn).toMatchObject({ password: true, authenticator: false, keys: [{ id: "k1", place: "device" }] });
    expect(JSON.stringify(out)).not.toContain("secret-hash");
    expect(out.events[0]).toEqual({ what: "USER_LOGIN", ok: false, device: "Firefox on Mac", at: now });
  });
  it("reads only this administrator's own work", async () => {
    const fake = db();
    await readAdminProfile(fake, 1, {}, now);
    for (const [args] of fake.adminAudit.findMany.mock.calls as any[]) expect(args.where.adminId).toBe(1);
  });
  it("counts days on the East African calendar", () => {
    // 21:30 UTC is already the next day in Dar es Salaam.
    expect(byDay([new Date("2026-12-23T21:30:00Z"), new Date("2026-12-23T20:30:00Z"), new Date("2026-01-01T00:00:00Z")], now, 3)).toEqual([0, 1, 1]);
  });
  it("tells where a passkey lives", () => {
    expect([passkeyPlace(["hybrid"]), passkeyPlace(["usb"]), passkeyPlace(null)]).toEqual(["phone", "key", null]);
  });
});
