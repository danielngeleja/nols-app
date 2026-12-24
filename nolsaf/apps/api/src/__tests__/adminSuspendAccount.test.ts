import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const h = vi.hoisted(() => ({ db: null as any, revoke: vi.fn(async () => {}) }));
vi.mock("@nolsaf/prisma", async () => {
  const { createFakeSecurityPrisma } = await import("../lib/testing/fakeSecurityPrisma.js");
  h.db = createFakeSecurityPrisma();
  return { prisma: h.db.prisma };
});
vi.mock("../middleware/auth.js", async (original) => ({
  ...(await original<any>()),
  requireAuth: (_req: any, _res: any, next: any) => next(),
}));
vi.mock("../lib/authorizationInvalidation.js", () => ({ revokeUserAuthorization: h.revoke }));

import { router } from "../routes/admin.users.js";

const admin = (ageSeconds: number, extra: object = {}) => ({ id: 1, role: "ADMIN", adminMethod: "passkey", authenticatedAt: Math.floor(Date.now() / 1000) - ageSeconds, ...extra });
function app(user: object) {
  const a = express();
  a.use(express.json());
  a.use((req, _res, next) => { (req as any).user = user; next(); });
  a.use("/users", router);
  return a;
}
const target = () => h.db.users.find((u: any) => u.id === 116);
const body = { reason: "Suspected probe" };

beforeEach(() => {
  h.db.users.length = 0;
  h.db.adminAudits.length = 0;
  h.revoke.mockClear();
  h.db.users.push({ id: 116, role: "CUSTOMER", suspendedAt: null }, { id: 1, role: "ADMIN", suspendedAt: null });
});

describe("suspending an account", () => {
  it("suspends, ends sessions and records the reason with a fresh passkey", async () => {
    await request(app(admin(60))).post("/users/116/suspend").send(body).expect(200);
    expect(target().suspendedAt).toBeInstanceOf(Date);
    expect(h.revoke).toHaveBeenCalledWith(116);
    expect(h.db.adminAudits[0]).toMatchObject({ adminId: 1, targetUserId: 116, action: "SUSPEND_USER", details: "Suspected probe" });
  });

  it.each([
    ["a passkey older than 5 minutes", admin(301)],
    ["an authenticator code instead of a passkey", admin(10, { adminMethod: "totp" })],
  ])("refuses %s, for suspending and restoring", async (_name, user) => {
    for (const path of ["suspend", "unsuspend"]) {
      const res = await request(app(user)).post(`/users/116/${path}`).send(body).expect(403);
      expect(res.body.error).toBe("fresh_passkey_required");
    }
    expect(target().suspendedAt).toBeNull();
    expect(h.db.adminAudits).toHaveLength(0);
    expect(h.revoke).not.toHaveBeenCalled();
  });

  it("needs a reason, a real account, and never the admin's own", async () => {
    const a = app(admin(10));
    await request(a).post("/users/116/suspend").send({ reason: " x " }).expect(400);
    await request(a).post("/users/1/suspend").send(body).expect(400);
    await request(a).post("/users/999/suspend").send(body).expect(404);
    expect(h.db.adminAudits).toHaveLength(0);
  });

  it("restores an account", async () => {
    target().suspendedAt = new Date();
    await request(app(admin(10))).post("/users/116/unsuspend").send(body).expect(200);
    expect(target().suspendedAt).toBeNull();
  });
});
