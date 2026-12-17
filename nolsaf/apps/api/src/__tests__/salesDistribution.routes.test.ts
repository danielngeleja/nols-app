import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: null as any,
  partner: { id: 3, region: "Arusha", distributionNameStyle: "FULL", distributionNote: null, user: { id: 50, name: "Asha Mollel", fullName: "Asha Mollel" } } as any,
  visit: null as any,
  db: {} as any,
}));

vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../middleware/auth.js", () => ({
  maybeAuth: (req: any, _res: any, next: any) => { if (h.user) req.user = h.user; next(); },
  requireAuth: (req: any, res: any, next: any) => { if (!h.user) return res.sendStatus(401); req.user = h.user; next(); },
  requireRole: (role: string) => (req: any, res: any, next: any) => (req.user?.role === role ? next() : res.sendStatus(403)),
  blockImpersonated: (req: any, res: any, next: any) => (req.user?.imp ? res.status(403).json({ error: "Not while impersonating" }) : next()),
}));
vi.mock("../middleware/salesWorkspace.js", () => ({
  requireWorkspaceAccess: () => (_req: any, _res: any, next: any) => next(),
  requireActivePartnerContract: (_req: any, _res: any, next: any) => next(),
  partnerIdFor: () => 3,
}));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_req: any, _res: any, next: any) => next() }));
vi.mock("../middleware/rateLimit.js", () => ({ limitSalesAdminRead: (_q: any, _s: any, n: any) => n(), limitSalesAdminWrite: (_q: any, _s: any, n: any) => n() }));
vi.mock("../lib/audit.js", () => ({ audit: vi.fn() }));
vi.mock("../lib/notifications.js", () => ({ notifyUser: vi.fn().mockResolvedValue(undefined) }));

import { publicSalesDistributionRouter, salesDistributionRouter } from "../routes/sales.distribution.js";
import adminRouter from "../routes/admin.sales.distribution.js";

const app = express();
app.use(express.json());
app.use("/api/public/sales-portfolios", publicSalesDistributionRouter);
app.use("/api/sales", salesDistributionRouter);
app.use("/api/admin/sales", adminRouter);

const BROWSER = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36";
const CODE = "a".repeat(20);
const TOKEN = "b".repeat(32);

beforeEach(() => {
  vi.clearAllMocks();
  h.user = null;
  h.visit = null;
  Object.assign(h.db, {
    salesPartnerProfile: {
      findFirst: vi.fn(async () => h.partner),
      findUnique: vi.fn(async () => ({ id: 3, userId: 50, agentCode: "NSA-ARU-0001", distributionPausedAt: null, distributionPauseReason: null })),
      update: vi.fn(async () => ({})),
    },
    salesPortfolioVisit: {
      findUnique: vi.fn(async () => h.visit),
      create: vi.fn(async ({ data }: any) => ({ id: 9, ...data })),
      update: vi.fn(async () => ({})),
    },
    salesPortfolioOpen: { create: vi.fn(async () => ({})) },
    salesPortfolioPropertyOpen: { findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})) },
    salesPortfolioItem: { findUnique: vi.fn(async () => null), findMany: vi.fn(async () => []), count: vi.fn(async () => 0), upsert: vi.fn(async () => ({})) },
    property: { findFirst: vi.fn(async () => ({ id: 42 })), findMany: vi.fn(async () => [{ id: 42 }]), findUnique: vi.fn(async () => ({ owner: { id: 800, email: "owner@example.com", phone: "0700000800" } })) },
    propertyReview: { groupBy: vi.fn(async () => []) },
    payoutAccount: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(async (arg: any) => (typeof arg === "function" ? arg(h.db) : Promise.all(arg))),
  });
});

describe("public collection tracking", () => {
  it("records a first open for a real browser", async () => {
    const res = await request(app).post(`/api/public/sales-portfolios/${CODE}/open`).set("User-Agent", BROWSER).send({ source: "instagram" });
    expect(res.status).toBe(201);
    expect(res.body.token).toMatch(/^[a-f0-9]{32}$/);
    expect(h.db.salesPortfolioOpen.create).toHaveBeenCalledTimes(1);
  });

  it("does not count the partner's own signed-in visit", async () => {
    h.user = { id: 50, role: "CUSTOMER" };
    const res = await request(app).post(`/api/public/sales-portfolios/${CODE}/open`).set("User-Agent", BROWSER).send({});
    expect(res.body).toEqual({ token: null, self: true });
    expect(h.db.salesPortfolioVisit.create).not.toHaveBeenCalled();
  });

  it("does not count link previews and crawlers", async () => {
    const res = await request(app).post(`/api/public/sales-portfolios/${CODE}/open`).set("User-Agent", "facebookexternalhit/1.1").send({});
    expect(res.body.token).toBeNull();
    expect(h.db.salesPortfolioVisit.create).not.toHaveBeenCalled();
  });

  it("treats a reopen within 30 minutes as the same look", async () => {
    h.visit = { id: 9, token: TOKEN, partnerId: 3, source: "whatsapp", firstOpenedAt: new Date(), lastOpenedAt: new Date(Date.now() - 5 * 60_000) };
    const res = await request(app).post(`/api/public/sales-portfolios/${CODE}/open`).set("User-Agent", BROWSER).send({ token: TOKEN });
    expect(res.body).toEqual({ token: TOKEN, counted: false });
    expect(h.db.salesPortfolioOpen.create).not.toHaveBeenCalled();
  });

  it("counts a later return as a new open on the same visit", async () => {
    h.visit = { id: 9, token: TOKEN, partnerId: 3, source: "whatsapp", firstOpenedAt: new Date(Date.now() - 86_400_000), lastOpenedAt: new Date(Date.now() - 3 * 3_600_000) };
    const res = await request(app).post(`/api/public/sales-portfolios/${CODE}/open`).set("User-Agent", BROWSER).send({ token: TOKEN });
    expect(res.body).toEqual({ token: TOKEN, counted: true });
    expect(h.db.salesPortfolioOpen.create).toHaveBeenCalledWith({ data: { visitId: 9, partnerId: 3, source: "whatsapp" } });
  });

  it("counts a property open once per 30 minutes per visit", async () => {
    h.visit = { id: 9, token: TOKEN, partnerId: 3, firstOpenedAt: new Date(), lastOpenedAt: new Date() };
    const slug = `sea-view-house-${"k".repeat(24)}`;
    const first = await request(app).post("/api/public/sales-portfolios/property-open").set("User-Agent", BROWSER).send({ token: TOKEN, slug });
    expect(first.body.counted).toBe(true);
    h.db.salesPortfolioPropertyOpen.findFirst.mockResolvedValueOnce({ id: 1 });
    const again = await request(app).post("/api/public/sales-portfolios/property-open").set("User-Agent", BROWSER).send({ token: TOKEN, slug });
    expect(again.body.counted).toBe(false);
    expect(h.db.salesPortfolioPropertyOpen.create).toHaveBeenCalledTimes(1);
  });
});

describe("partner collection controls", () => {
  beforeEach(() => { h.user = { id: 50, role: "CUSTOMER" }; });

  it("refuses a welcome note with a phone number", async () => {
    const res = await request(app).patch("/api/sales/distribution/settings").send({ note: "Call me on 0712 345 678 for a discount" });
    expect(res.status).toBe(400);
    expect(h.db.salesPartnerProfile.update).not.toHaveBeenCalled();
  });

  it("saves a clean note and name style", async () => {
    const res = await request(app).patch("/api/sales/distribution/settings").send({ note: "Places I checked in person around Arusha.", nameStyle: "FIRST" });
    expect(res.status).toBe(200);
    expect(h.db.salesPartnerProfile.update).toHaveBeenCalledWith({ where: { id: 3 }, data: { distributionNameStyle: "FIRST", distributionNote: "Places I checked in person around Arusha." } });
  });

  it("blocks changes during an impersonated session", async () => {
    h.user = { id: 1, role: "ADMIN", imp: true };
    const res = await request(app).post("/api/sales/distribution/rotate").send({});
    expect(res.status).toBe(403);
  });

  it("rejects a property reference that is not in the collection", async () => {
    const res = await request(app).put("/api/sales/distribution/items/pp_notmine").send({ pinned: true });
    expect(res.status).toBe(404);
  });

  it("refuses to add a pick that a partner signed or that is not open", async () => {
    h.db.property.findFirst.mockResolvedValueOnce(null);
    const res = await request(app).post("/api/sales/distribution/picks").send({ slug: `hotel-a-${"k".repeat(24)}` });
    expect(res.status).toBe(404);
    expect(h.db.salesPortfolioItem.upsert).not.toHaveBeenCalled();
  });

  it("stops at the pick limit", async () => {
    h.db.salesPortfolioItem.count.mockResolvedValueOnce(30);
    const res = await request(app).post("/api/sales/distribution/picks").send({ slug: `hotel-a-${"k".repeat(24)}` });
    expect(res.status).toBe(409);
    expect(h.db.salesPortfolioItem.upsert).not.toHaveBeenCalled();
  });
});

describe("admin distribution monitor", () => {
  it("is for administrators only", async () => {
    h.user = { id: 50, role: "CUSTOMER" };
    expect((await request(app).get("/api/admin/sales/distribution")).status).toBe(403);
  });

  it("needs a reason to pause a collection and records it", async () => {
    h.user = { id: 1, role: "ADMIN" };
    expect((await request(app).post("/api/admin/sales/distribution/NSA-ARU-0001/pause").send({ reason: "" })).status).toBe(400);
    const res = await request(app).post("/api/admin/sales/distribution/NSA-ARU-0001/pause").send({ reason: "Misleading prices in the post" });
    expect(res.status).toBe(200);
    expect(h.db.salesPartnerProfile.update).toHaveBeenCalledWith({ where: { id: 3 }, data: expect.objectContaining({ distributionPauseReason: "Misleading prices in the post" }) });
  });
});
