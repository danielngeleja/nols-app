/**
 * Every sales router is mounted on the same /api/sales path, so a path-less
 * router.use() runs for every later sales request too. The leaderboard's
 * 30/min limiter, the property limiter and the payouts impersonation block
 * used to do exactly that, and the 429/403 they returned hid Agency Desk (and
 * My team, My region) from partners who had them.
 *
 * Here each real router is mounted first, its limiters and block are made to
 * always refuse, and a later "agency status" route must still be reached.
 */
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

const refused = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));
vi.mock("../middleware/rateLimit.js", () => {
  const refuse = (name: string) => (_req: any, res: any) => {
    refused.calls.push(name);
    res.status(429).json({ error: `limited by ${name}` });
  };
  // Every limiter the routers import, each one always refusing.
  const isLimiter = (key: PropertyKey) => typeof key === "string" && /^limit[A-Z]/.test(key);
  return new Proxy({}, {
    has: (_target, key) => isLimiter(key),
    get: (_target, key) => (isLimiter(key) ? refuse(key as string) : undefined),
  });
});
vi.mock("../middleware/auth.js", () => {
  const pass = (_req: any, _res: any, next: any) => next();
  return {
    requireAuth: (req: any, _res: any, next: any) => { req.user = { id: 7, role: "USER", imp: true }; next(); },
    requireRole: () => pass,
    blockImpersonated: (_req: any, res: any) => {
      refused.calls.push("blockImpersonated");
      res.status(403).json({ error: "blocked while impersonating" });
    },
  };
});
vi.mock("../middleware/salesWorkspace.js", () => {
  const pass = (_req: any, _res: any, next: any) => next();
  return {
    requireWorkspaceAccess: () => (req: any, _res: any, next: any) => { req.salesPartner = { partnerId: 3 }; next(); },
    requireActivePartnerContract: pass,
    partnerIdFor: (req: any) => req.salesPartner?.partnerId ?? null,
  };
});

async function reachesLaterRouter(routerModule: string) {
  const mod = await import(routerModule);
  const router = mod.default ?? mod.router;
  const app = express();
  app.use("/api/sales", router);
  // Stands in for the Agency Desk router, mounted after the others in routes/sales.ts.
  const later = express.Router();
  later.get("/agency/status", (_req, res) => { res.json({ reached: true }); });
  app.use("/api/sales", later);
  refused.calls.length = 0;
  return request(app).get("/api/sales/agency/status");
}

describe("sales routers keep their limits and blocks to their own paths", () => {
  it.each([
    ["../routes/sales.leaderboard.js"],
    ["../routes/sales.properties.js"],
    ["../routes/sales.earnings.js"],
    ["../routes/sales.payouts.js"],
  ])("%s does not stop a later sales route", async (routerModule) => {
    const res = await reachesLaterRouter(routerModule);
    expect(refused.calls).toEqual([]);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reached: true });
  });

  it("still limits the leaderboard's own routes", async () => {
    const mod = await import("../routes/sales.leaderboard.js");
    const app = express();
    app.use("/api/sales", mod.default);
    refused.calls.length = 0;
    expect((await request(app).get("/api/sales/team/status")).status).toBe(429);
    expect((await request(app).get("/api/sales/leaderboard")).status).toBe(429);
  });

  it("still blocks impersonated access to payouts", async () => {
    const mod = await import("../routes/sales.payouts.js");
    const app = express();
    app.use("/api/sales", (mod as any).default ?? (mod as any).router);
    refused.calls.length = 0;
    expect((await request(app).get("/api/sales/payouts")).status).toBe(403);
    expect(refused.calls).toContain("blockImpersonated");
  });
});
