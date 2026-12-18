// Sign-in and Sales workspace checks run once per request.
//
// Every /api/sales router declares requireAuth and requireWorkspaceAccess and
// they share one mount, so one request used to repeat the session and
// entitlement queries a dozen times. These tests prove a request is now checked
// once, that every new request is still checked in full, and that a request
// whose user was swapped in between is checked again from the token.
import express, { Router, type RequestHandler } from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  process.env.JWT_SECRET = "test-secret-for-auth-once";
  const db: any = {
    session: { findFirst: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) },
    userWorkspaceAccess: { findUnique: vi.fn() },
    salesPartnerProfile: { findUnique: vi.fn() },
  };
  return { db };
});

vi.mock("@nolsaf/prisma", () => ({ prisma: h.db, typedPrisma: h.db }));
vi.mock("../lib/securitySettings.js", () => ({
  getRoleSessionMaxMinutes: vi.fn(async () => 600),
  getSessionIdleMinutes: vi.fn(async () => 30),
}));
vi.mock("../lib/sessionManager.js", () => ({ clearAuthCookie: vi.fn() }));
vi.mock("../lib/activePresence.js", () => ({ touchActiveUser: vi.fn() }));
vi.mock("../lib/accountMfaPolicy.js", () => ({ accountMfaSessionAllowed: () => true }));
vi.mock("../lib/supportImpersonation.js", () => ({ supportImpersonatorActive: vi.fn(async () => true) }));

import { requireAuth } from "../middleware/auth.js";
import { requireWorkspaceAccess, type SalesAuthedRequest } from "../middleware/salesWorkspace.js";

const DAY = 24 * 60 * 60 * 1000;
const token = (userId: number, sid = "sess-1") => jwt.sign({ sub: userId, sid }, process.env.JWT_SECRET!);

function session(userId: number) {
  return {
    id: "sess-1",
    lastSeenAt: new Date(),
    user: {
      id: userId, role: "USER", email: `u${userId}@example.test`, nrmsFinanceRole: "NONE",
      suspendedAt: null, isDisabled: false, tokensValidAfter: null,
      twoFactorEnabled: false, twoFactorMethod: null, totpSecretEnc: null, phone: null, agentProfile: null,
    },
  };
}

/** Three routers on one mount, each with the full gate, like /api/sales. */
function salesApp(between?: RequestHandler) {
  const app = express();
  const gate = [requireAuth as RequestHandler, requireWorkspaceAccess("SALES")];
  const first = Router();
  first.use(...gate);
  first.get("/first-only", (_req, res) => res.json({ ok: true }));
  const second = Router();
  second.use(...gate);
  if (between) second.use(between);
  const third = Router();
  third.use(...gate);
  third.get("/earnings", (req, res) => {
    const sales = req as SalesAuthedRequest;
    res.json({ userId: sales.user?.id, partnerId: sales.salesPartner?.partnerId ?? null });
  });
  app.use("/api/sales", first, second, third);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.db.session.findFirst.mockImplementation(async ({ where }: any) => session(where.userId));
  h.db.userWorkspaceAccess.findUnique.mockResolvedValue({ status: "ACTIVE", expiresAt: new Date(Date.now() + 100 * DAY) });
  h.db.salesPartnerProfile.findUnique.mockImplementation(async ({ where }: any) => ({
    id: where.userId + 1000, agentCode: "NSA-DAR-0001", status: "ACTIVE", level: "STARTER", region: "Dar es Salaam",
    contracts: [{ id: 1, status: "ACTIVE", startsAt: new Date(Date.now() - DAY), expiresAt: new Date(Date.now() + 100 * DAY), nrmsCommissionRate: 14, marketplaceRevenueRate: 20 }],
  }));
});

describe("checks run once per request", () => {
  it("a request through three gated routers reads the session and the entitlement once", async () => {
    const res = await request(salesApp()).get("/api/sales/earnings").set("Authorization", `Bearer ${token(7)}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: 7, partnerId: 1007 });
    expect(h.db.session.findFirst).toHaveBeenCalledTimes(1);
    expect(h.db.userWorkspaceAccess.findUnique).toHaveBeenCalledTimes(1);
    expect(h.db.salesPartnerProfile.findUnique).toHaveBeenCalledTimes(1);
  });

  it("every new request is checked in full again", async () => {
    const app = salesApp();
    await request(app).get("/api/sales/earnings").set("Authorization", `Bearer ${token(7)}`);
    await request(app).get("/api/sales/earnings").set("Authorization", `Bearer ${token(7)}`);
    expect(h.db.session.findFirst).toHaveBeenCalledTimes(2);
    expect(h.db.userWorkspaceAccess.findUnique).toHaveBeenCalledTimes(2);
  });

  it("a revoked session is still refused at the first gate", async () => {
    h.db.session.findFirst.mockResolvedValue(null);
    const res = await request(salesApp()).get("/api/sales/earnings").set("Authorization", `Bearer ${token(7)}`);
    expect(res.status).toBe(401);
    expect(h.db.userWorkspaceAccess.findUnique).not.toHaveBeenCalled();
  });

  it("no token is refused, whatever the request carries", async () => {
    const res = await request(salesApp()).get("/api/sales/earnings").set("x-verified", "1");
    expect(res.status).toBe(401);
    expect(h.db.session.findFirst).not.toHaveBeenCalled();
  });

  it("a partner without the entitlement is refused and never reaches the route", async () => {
    h.db.userWorkspaceAccess.findUnique.mockResolvedValue(null);
    const res = await request(salesApp()).get("/api/sales/earnings").set("Authorization", `Bearer ${token(7)}`);
    expect(res.status).toBe(403);
  });

  it("if anything swaps req.user mid-request, the next gate verifies again from the token", async () => {
    const swap: RequestHandler = (req, _res, next) => {
      (req as any).user = { id: 999, role: "ADMIN" };
      next();
    };
    const res = await request(salesApp(swap)).get("/api/sales/earnings").set("Authorization", `Bearer ${token(7)}`);
    expect(res.status).toBe(200);
    // The swapped admin identity never survives: the token's user is restored.
    expect(res.body.userId).toBe(7);
    expect(h.db.session.findFirst).toHaveBeenCalledTimes(2);
    // The token restored user 7, whose entitlement was already checked in this request.
    expect(h.db.userWorkspaceAccess.findUnique).toHaveBeenCalledTimes(1);
  });
});
