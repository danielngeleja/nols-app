// Route-level coverage for Goals and Route (docs/GOALS_AND_ROUTE.md). The real
// router runs over HTTP; the database, auth, the finance gate, the rate limit
// and the month figures (which read the whole finance stack) are stood in for.
import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  const db: any = {
    companyGoal: { count: fn(), findUnique: fn(), findMany: fn(), create: fn(), updateMany: fn() },
    companyGoalVersion: { findMany: fn(), findFirst: fn(), create: fn() },
    companyDeclaredFact: { findMany: fn(), create: fn() },
    companyMonthSeal: { findMany: fn(), findFirst: fn(), findUnique: fn(), create: fn() },
    companySignalAck: { findMany: fn(), create: fn() },
    companyMilestone: { findMany: fn(), findUnique: fn(), create: fn(), updateMany: fn() },
    companyMonthReconstruction: { findMany: fn(), create: fn() },
    systemSetting: { findUnique: fn(), upsert: fn() },
    user: { findMany: fn(), findUnique: fn() },
    auditLog: { create: fn(), findMany: fn() },
  };
  db.$transaction = vi.fn(async (operation: (tx: any) => unknown) => operation(db));
  return { db, monthFigures: vi.fn() };
});

vi.mock("@nolsaf/prisma", () => ({ prisma: h.db, typedPrisma: h.db }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    const id = Number(req.get("x-test-user-id"));
    if (!Number.isInteger(id) || id <= 0) return res.status(401).json({ error: "Unauthorized" });
    req.user = { id, role: req.get("x-test-role") || "ADMIN", imp: req.get("x-test-impersonated") === "true" };
    return next();
  },
  requireRole: (role: string) => (req: any, res: any, next: any) => (req.user?.role === role ? next() : res.status(403).json({ error: "Forbidden" })),
  blockImpersonated: (req: any, res: any, next: any) => (req.user?.imp ? res.status(403).json({ error: "Not during support session" }) : next()),
}));
vi.mock("../middleware/financeGrant.js", () => ({
  requireAdminFinanceGrant: (req: any, res: any, next: any) => (req.get("x-test-finance-grant") === "yes" ? next() : res.status(403).json({ error: "Finance verification required", require2fa: true })),
}));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_req: any, _res: any, next: any) => next() }));
vi.mock("../lib/companyMetrics.js", async (orig) => {
  const actual: any = await orig();
  return { ...actual, monthFigures: h.monthFigures };
});

import goalsRouter from "../routes/admin.goals.js";
import { sealHash } from "../lib/companyMetrics.js";

const app = express();
app.use(express.json());
app.use("/api/admin/goals", goalsRouter);

const admin = { "x-test-user-id": "1", "x-test-role": "ADMIN", "x-test-finance-grant": "yes" };
const figures = (month: string, revenue: number) => ({ month, live: false, values: { revenue: { value: revenue, basis: "RECORDED" }, net: { value: -100, basis: "ESTIMATED" } }, quality: [] });
const sealRow = (month: string, revenue: number) => {
  const snapshot = { month, figures: figures(month, revenue), goals: [], facts: [], restatements: [], generatedAt: "2026-12-03T00:00:00.000Z" };
  return { id: 1, month, snapshot, hash: sealHash(snapshot), reason: "Month closed", sealedById: 1, sealedAt: new Date("2026-12-03T08:00:00Z") };
};

beforeEach(() => {
  vi.clearAllMocks();
  h.db.$transaction.mockImplementation(async (operation: (tx: any) => unknown) => operation(h.db));
  h.db.companyMonthSeal.findMany.mockResolvedValue([]);
  h.db.companyGoal.findMany.mockResolvedValue([]);
  h.db.companyGoalVersion.findMany.mockResolvedValue([]);
  h.db.companyDeclaredFact.findMany.mockResolvedValue([]);
  h.db.companyGoal.count.mockResolvedValue(0);
  h.db.auditLog.create.mockResolvedValue({});
  h.db.auditLog.findMany.mockResolvedValue([]);
  h.db.companySignalAck.findMany.mockResolvedValue([]);
  h.db.companyMilestone.findMany.mockResolvedValue([]);
  h.db.companyMonthReconstruction.findMany.mockResolvedValue([]);
  h.db.companyMonthReconstruction.create.mockImplementation(async ({ data }: any) => ({ id: 9, ...data }));
  h.db.systemSetting.findUnique.mockResolvedValue(null);
  h.db.user.findMany.mockResolvedValue([]);
  h.monthFigures.mockImplementation(async (month: string) => figures(month, 5000));
});

describe("goals: access", () => {
  it("needs the finance grant", async () => {
    const res = await request(app).get("/api/admin/goals/catalogue").set({ "x-test-user-id": "1", "x-test-role": "ADMIN" });
    expect(res.status).toBe(403);
  });
  it("refuses writes in an impersonated session", async () => {
    const res = await request(app).post("/api/admin/goals/facts").set({ ...admin, "x-test-impersonated": "true" }).send({});
    expect(res.status).toBe(403);
  });
});

describe("goals: targets are typed, actuals never are", () => {
  it("takes the baseline from the latest seal and ignores a typed actual or status", async () => {
    h.db.companyMonthSeal.findFirst.mockResolvedValue(sealRow("2026-11", 7000));
    h.db.companyGoal.create.mockImplementation(async ({ data }: any) => ({ id: 9, ...data }));
    const res = await request(app).post("/api/admin/goals/goals").set(admin).send({
      metricKey: "revenue", title: "Grow revenue", target: 20000, deadlineMonth: "2099-12",
      actual: 999999, baselineValue: 1, status: "MET", progress: 1,
    });
    expect(res.status).toBe(201);
    const data = h.db.companyGoal.create.mock.calls[0][0].data;
    expect(data.baselineValue).toBe("7000.0000");
    expect(data.baselineMonth).toBe("2026-11");
    expect(data.status).toBeUndefined();
    expect(data.direction).toBe("AT_LEAST");
    expect(h.db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "COMPANY_GOAL_CREATED" }) }));
  });

  it("refuses a metric outside the catalogue, a past deadline and a valuation goal", async () => {
    const base = { title: "Something", target: 1 };
    expect((await request(app).post("/api/admin/goals/goals").set(admin).send({ ...base, metricKey: "madeUp", deadlineMonth: "2099-01" })).status).toBe(400);
    expect((await request(app).post("/api/admin/goals/goals").set(admin).send({ ...base, metricKey: "revenue", deadlineMonth: "2020-01" })).status).toBe(400);
    expect((await request(app).post("/api/admin/goals/goals").set(admin).send({ ...base, metricKey: "valuation", deadlineMonth: "2099-01" })).status).toBe(400);
    expect(h.db.companyGoal.create).not.toHaveBeenCalled();
  });

  it("moves a target only with a reason, as a new version", async () => {
    h.db.companyGoal.findUnique.mockResolvedValue({ id: 9, ref: "gl_x", status: "ACTIVE" });
    expect((await request(app).post("/api/admin/goals/goals/gl_x/target").set(admin).send({ target: 5, deadlineMonth: "2099-01" })).status).toBe(400);
    const ok = await request(app).post("/api/admin/goals/goals/gl_x/target").set(admin).send({ target: 5, deadlineMonth: "2099-01", reason: "Board approved" });
    expect(ok.status).toBe(200);
    expect(h.db.companyGoalVersion.create).toHaveBeenCalledTimes(1);
  });
});

describe("goals: declared facts", () => {
  it("needs evidence and a sane value", async () => {
    const day = "2026-12-01";
    h.db.companyDeclaredFact.create.mockResolvedValue({ id: 7 });
    expect((await request(app).post("/api/admin/goals/facts").set(admin).send({ kind: "CASH", value: -5, asOf: day, evidence: "CRDB statement", reason: "Month end" })).status).toBe(400);
    expect((await request(app).post("/api/admin/goals/facts").set(admin).send({ kind: "VALUATION_MULTIPLE", low: 10, high: 5, asOf: day, evidence: "Adviser", reason: "Set range" })).status).toBe(400);
    expect((await request(app).post("/api/admin/goals/facts").set(admin).send({ kind: "CASH", value: 5000, asOf: day, evidence: "", reason: "Month end" })).status).toBe(400);
    const ok = await request(app).post("/api/admin/goals/facts").set(admin).send({ kind: "CASH", value: 5000, asOf: day, evidence: "CRDB statement", reason: "Month end" });
    expect(ok.status).toBe(201);
  });
});

describe("goals: sealing", () => {
  it("refuses a month that has not ended and months out of order", async () => {
    const current = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
    expect((await request(app).post(`/api/admin/goals/months/${current}/seal`).set(admin).send({ reason: "Closing" })).status).toBe(409);
    h.db.companyMonthSeal.findMany.mockResolvedValue([sealRow("2020-01", 1)]);
    const res = await request(app).post("/api/admin/goals/months/2020-05/seal").set(admin).send({ reason: "Closing" });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Seal 2020-02 first/);
    expect(h.db.companyMonthSeal.create).not.toHaveBeenCalled();
  });

  it("freezes the month with the hash of its snapshot and settles goals due that month", async () => {
    h.db.companyMonthSeal.findMany.mockResolvedValue([sealRow("2020-01", 1)]);
    h.db.companyGoal.findMany.mockResolvedValue([{ id: 9, ref: "gl_due", metricKey: "revenue", direction: "AT_LEAST", title: "Revenue", parentId: null, baselineValue: null, baselineMonth: null, status: "ACTIVE" }]);
    h.db.companyGoalVersion.findMany.mockResolvedValue([{ goalId: 9, target: 4000, deadlineMonth: "2020-02" }]);
    h.db.companyMonthSeal.create.mockImplementation(async ({ data }: any) => ({ id: 2, ...data }));
    const res = await request(app).post("/api/admin/goals/months/2020-02/seal").set(admin).send({ reason: "Closing" });
    expect(res.status).toBe(201);
    const data = h.db.companyMonthSeal.create.mock.calls[0][0].data;
    expect(data.hash).toBe(sealHash(data.snapshot));
    // Phase 2: the seal keeps the route, the signals and the thresholds it was judged by.
    expect(Array.isArray(data.snapshot.routes)).toBe(true);
    expect(data.snapshot.signals.map((s: any) => s.key)).toContain("cashNotDeclared");
    expect(data.snapshot.thresholds.runwayHighMonths).toBe(6);
    expect(h.db.companyGoal.updateMany).toHaveBeenCalledWith({ where: { ref: "gl_due", status: "ACTIVE" }, data: { status: "MET", resultMonth: "2020-02" } });
  });
});

describe("goals: signals", () => {
  it("lists the live month's signals as provisional, with no forecast before 4 seals", async () => {
    const res = await request(app).get("/api/admin/goals/signals").set(admin);
    expect(res.status).toBe(200);
    expect(res.body.provisional.map((s: any) => s.key)).toContain("cashNotDeclared");
    expect(res.body.sealed).toBeNull();
    expect(res.body.thresholds.runwayHighMonths).toBe(6);
  });

  it("acknowledges only a signal that is raised now, with a note", async () => {
    h.db.companySignalAck.create.mockResolvedValue({ id: 3 });
    expect((await request(app).post("/api/admin/goals/signals/ack").set(admin).send({ key: "cashNotDeclared", note: "" })).status).toBe(400);
    expect((await request(app).post("/api/admin/goals/signals/ack").set(admin).send({ key: "revenueFalling", note: "Looking into it" })).status).toBe(409);
    const ok = await request(app).post("/api/admin/goals/signals/ack").set(admin).send({ key: "cashNotDeclared", note: "Statement due Friday" });
    expect(ok.status).toBe(201);
    expect(h.db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "COMPANY_SIGNAL_ACKNOWLEDGED" }) }));
  });

  it("changes thresholds only inside their range, with a reason, audited", async () => {
    expect((await request(app).post("/api/admin/goals/thresholds").set(admin).send({ values: { runwayHighMonths: 9 } })).status).toBe(400);
    expect((await request(app).post("/api/admin/goals/thresholds").set(admin).send({ values: { madeUp: 1 }, reason: "Tune" })).status).toBe(400);
    expect((await request(app).post("/api/admin/goals/thresholds").set(admin).send({ values: { streamConcentrationPercent: 500 }, reason: "Tune" })).status).toBe(400);
    expect((await request(app).post("/api/admin/goals/thresholds").set(admin).send({ values: { runwayCriticalMonths: 8 }, reason: "Tune" })).status).toBe(400);
    const ok = await request(app).post("/api/admin/goals/thresholds").set(admin).send({ values: { runwayHighMonths: 9 }, reason: "Board asked for more margin" });
    expect(ok.status).toBe(200);
    expect(ok.body.values.runwayHighMonths).toBe(9);
    expect(h.db.systemSetting.upsert).toHaveBeenCalledTimes(1);
    expect(h.db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "COMPANY_SIGNAL_THRESHOLDS_CHANGED" }) }));
  });
});

describe("goals: milestones", () => {
  it("takes only a fixed rule shape, never a met status", async () => {
    h.db.companyMilestone.create.mockImplementation(async ({ data }: any) => ({ id: 4, ...data }));
    expect((await request(app).post("/api/admin/goals/milestones").set(admin).send({ name: "Ticked", rule: { shape: "TICKED", metric: "revenue", op: "GTE", value: 1 } })).status).toBe(400);
    const ok = await request(app).post("/api/admin/goals/milestones").set(admin).send({ name: "Covers its costs", status: "MET", metMonth: "2026-01", rule: { shape: "CONSECUTIVE", metric: "coverage", op: "GTE", value: 100, months: 3 } });
    expect(ok.status).toBe(201);
    const data = h.db.companyMilestone.create.mock.calls[0][0].data;
    expect(data.status).toBeUndefined();
    expect(data.metMonth).toBeUndefined();
    expect(data.ref).toMatch(/^ms_/);
  });

  it("is met by the seal whose figures prove it", async () => {
    h.db.companyMonthSeal.findMany.mockResolvedValue([sealRow("2020-01", 1)]);
    h.db.companyMilestone.findMany.mockResolvedValue([
      { id: 1, ref: "ms_hit", name: "Revenue 4,000", rule: { shape: "AT_SEAL", metric: "revenue", op: "GTE", value: 4000 }, status: "ACTIVE" },
      { id: 2, ref: "ms_far", name: "Revenue 1M", rule: { shape: "AT_SEAL", metric: "revenue", op: "GTE", value: 1_000_000 }, status: "ACTIVE" },
    ]);
    h.db.companyMonthSeal.create.mockImplementation(async ({ data }: any) => ({ id: 2, ...data }));
    const res = await request(app).post("/api/admin/goals/months/2020-02/seal").set(admin).send({ reason: "Closing" });
    expect(res.status).toBe(201);
    expect(res.body.milestonesMet).toBe(1);
    expect(h.db.companyMilestone.updateMany).toHaveBeenCalledTimes(1);
    expect(h.db.companyMilestone.updateMany.mock.calls[0][0].where).toEqual({ ref: "ms_hit", status: "ACTIVE" });
    const snap = h.db.companyMonthSeal.create.mock.calls[0][0].data.snapshot;
    expect(snap.milestones.map((m: any) => m.met)).toEqual([true, false]);
    expect(snap.forecasts).toEqual({});
  });

  it("cannot retire a met milestone", async () => {
    h.db.companyMilestone.findUnique.mockResolvedValue({ id: 1, ref: "ms_hit", status: "MET" });
    h.db.companyMilestone.updateMany.mockResolvedValue({ count: 0 });
    expect((await request(app).post("/api/admin/goals/milestones/ms_hit/retire").set(admin).send({ reason: "Changed plan" })).status).toBe(409);
  });
});

const reconRow = (month: string, revenue: number) => ({ id: 1, month, figures: figures(month, revenue), hash: "x".repeat(64), reason: "Start forecasts", builtById: 1, builtAt: new Date("2026-12-18T08:00:00Z") });

describe("goals: reconstructed history", () => {
  it("rebuilds every month before the first real seal, oldest first, and blanks today-only counts", async () => {
    h.db.companyMonthSeal.findMany.mockResolvedValue([sealRow("2026-05", 1)]);
    h.monthFigures.mockImplementation(async (month: string) => ({ ...figures(month, 5000), values: { ...figures(month, 5000).values, liveSupply: { value: 120, basis: "RECORDED" } } }));
    const res = await request(app).post("/api/admin/goals/reconstructions").set(admin).send({ from: "2026-01", reason: "Start forecasts at launch" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ built: 4, from: "2026-01", to: "2026-04" });
    const rows = h.db.companyMonthReconstruction.create.mock.calls.map((c: any) => c[0].data);
    expect(rows.map((r: any) => r.month)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04"]);
    expect(rows[0].figures.values.liveSupply).toMatchObject({ value: null, basis: "MISSING" });
    expect(rows[0].figures.quality[0].key).toBe("reconstructed");
    expect(rows[0].hash).toBe(sealHash(rows[0].figures));
    expect(h.db.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "COMPANY_HISTORY_RECONSTRUCTED" }) }));
  });

  it("never rebuilds a sealed month or one after it, and never twice", async () => {
    h.db.companyMonthSeal.findMany.mockResolvedValue([sealRow("2026-05", 1)]);
    expect((await request(app).post("/api/admin/goals/reconstructions").set(admin).send({ from: "2026-05", reason: "Try" })).status).toBe(400);
    h.db.companyMonthReconstruction.findMany.mockResolvedValue([reconRow("2026-04", 1)]);
    expect((await request(app).post("/api/admin/goals/reconstructions").set(admin).send({ from: "2026-04", reason: "Again" })).status).toBe(409);
    expect(h.db.companyMonthReconstruction.create).not.toHaveBeenCalled();
  });

  it("feeds a seal's forecasts but never its milestones", async () => {
    h.db.companyMonthReconstruction.findMany.mockResolvedValue(["2019-09", "2019-10", "2019-11", "2019-12"].map((m) => reconRow(m, 5000)));
    h.db.companyMilestone.findMany.mockResolvedValue([
      { id: 1, ref: "ms_run", name: "Three good months", rule: { shape: "CONSECUTIVE", metric: "revenue", op: "GTE", value: 4000, months: 3 }, status: "ACTIVE" },
    ]);
    h.db.companyMonthSeal.create.mockImplementation(async ({ data }: any) => ({ id: 2, ...data }));
    const res = await request(app).post("/api/admin/goals/months/2020-01/seal").set(admin).send({ reason: "First real seal" });
    expect(res.status).toBe(201);
    const snap = h.db.companyMonthSeal.create.mock.calls[0][0].data.snapshot;
    expect(snap.reconstructedMonths).toEqual(["2019-09", "2019-10", "2019-11", "2019-12"]);
    expect(Object.keys(snap.forecasts)).toContain("revenue");
    expect(snap.milestones[0].met).toBe(false);
    expect(h.db.companyMilestone.updateMany).not.toHaveBeenCalled();
  });

  it("backtests the forecast method on the history", async () => {
    h.db.companyMonthReconstruction.findMany.mockResolvedValue(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"].map((m, i) => reconRow(m, 1000 * (i + 1))));
    const res = await request(app).get("/api/admin/goals/accuracy").set(admin);
    expect(res.status).toBe(200);
    expect(res.body.backtest.months).toBe(6);
    expect(res.body.backtest.points).toBeGreaterThan(0);
    expect(res.body.backtest.metrics.find((m: any) => m.metricKey === "revenue").checked).toBeGreaterThan(0);
  });
});

describe("goals: the pack", () => {
  it("prints only a sealed month", async () => {
    h.db.companyMonthSeal.findUnique.mockResolvedValue(null);
    expect((await request(app).get("/api/admin/goals/months/2020-02/pack").set(admin)).status).toBe(404);
  });
  it("is not produced when the print cannot be recorded", async () => {
    h.db.companyMonthSeal.findUnique.mockResolvedValue(sealRow("2020-02", 10));
    h.db.auditLog.create.mockRejectedValue(new Error("audit down"));
    const res = await request(app).get("/api/admin/goals/months/2020-02/pack").set(admin);
    expect(res.status).toBe(503);
    expect(res.body.snapshot).toBeUndefined();
  });
  it("verifies the seal against its hash", async () => {
    h.db.companyMonthSeal.findUnique.mockResolvedValue(sealRow("2020-02", 10));
    const ok = await request(app).get("/api/admin/goals/months/2020-02/pack").set(admin);
    expect(ok.status).toBe(200);
    expect(ok.body.intact).toBe(true);
    const tampered = sealRow("2020-02", 10);
    (tampered.snapshot.figures.values.revenue as any).value = 99;
    h.db.companyMonthSeal.findUnique.mockResolvedValue(tampered);
    expect((await request(app).get("/api/admin/goals/months/2020-02/pack").set(admin)).body.intact).toBe(false);
  });
});
