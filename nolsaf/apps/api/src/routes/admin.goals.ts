import { randomBytes } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { requireAdminFinanceGrant } from "../middleware/financeGrant.js";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { auditOrThrow } from "../lib/audit.js";
import {
  METRICS, METRIC_KEYS, MONTH, type MetricValue, type MonthFigures,
  declaredFactsAt, eatMonthOf, goalProgress, metricDef, monthFigures, monthsBetween, sealBlocker, sealHash, shiftMonth,
} from "../lib/companyMetrics.js";
import { monthBounds } from "../lib/payrollCoverage.js";
import {
  DEFAULT_THRESHOLDS, THRESHOLD_META, ackHolds, evaluateSignals, forecastSeries, goalRoutes, resolveThresholds,
  type ForecastPoint, type GoalRoute, type Signal, type SignalThresholds,
} from "../lib/companyRoute.js";
import { describeRule, evaluateMilestone, parseRule, type MilestoneRule } from "../lib/companyMilestones.js";
import { FORECAST_HORIZON, TRACKED_FORECASTS, forecastAccuracy, recommend, type Recommendation } from "../lib/companyAdvice.js";
import { MAX_RECONSTRUCTED_MONTHS, asReconstructed, backtest, historyWith, monthsToBuild, reconstructionWindow } from "../lib/companyReconstruction.js";

/**
 * Goals and Route (docs/GOALS_AND_ROUTE.md). Phase 1: goals with versioned
 * targets, declared facts, monthly seals and the performance pack. Phase 2:
 * forecasts with a range, route status, risk signals with acknowledgements,
 * and audited signal thresholds. Phase 3: milestones, recommendations and
 * forecast accuracy. Reconstructed history: past months rebuilt from today's
 * books (before the first real seal only) so forecasts can start at launch.
 *
 * - ADMIN with the finance verification grant, like the rest of finance.
 * - Targets are typed; actuals never are. There is no endpoint that accepts
 *   an actual, a progress figure or a MET status.
 * - Append only: targets, facts and seals are new rows; a seal is never changed.
 * - Every write is blocked for impersonated sessions, rate limited, needs a
 *   reason, and writes an audit row in the same transaction.
 */
export const router = Router();
router.use(requireAuth as unknown as RequestHandler, requireRole("ADMIN") as unknown as RequestHandler, requireAdminFinanceGrant as unknown as RequestHandler);

const writeLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: any) => (req?.user?.id ? `goals:${String(req.user.id)}` : req.ip || "unknown"),
  message: { error: "Too many changes. Please wait a minute and try again." },
});

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const adminIdOf = (req: any) => {
  const id = Number(req.user?.id);
  return Number.isInteger(id) ? id : null;
};
const newRef = () => `gl_${randomBytes(9).toString("base64url")}`;
const reason = z.string().trim().min(3, "Give a reason").max(300);

type SealSnapshot = {
  month: string;
  figures: MonthFigures;
  goals: Array<GoalLine>;
  facts: Array<{ kind: string; value: number | null; low: number | null; high: number | null; asOf: string; evidence: string }>;
  restatements: Array<{ month: string; key: string; label: string; sealed: number | null; now: number | null; difference: number }>;
  /** Phase 2: where each goal was heading when the month was sealed, kept so the forecast can be checked later. */
  routes?: GoalRoute[];
  /** Phase 2: the signals raised by the month, with the thresholds in force. */
  signals?: Signal[];
  thresholds?: SignalThresholds;
  /** Phase 3: rule-based recommendations attached to the signals. */
  recommendations?: Recommendation[];
  /** Phase 3: each active milestone judged at this seal. */
  milestones?: Array<{ ref: string; name: string; rule: MilestoneRule; description: string; met: boolean; evidence: Array<{ month: string; value: number | null }>; progress: string }>;
  /** Phase 3: the next months forecast for key metrics, kept to measure accuracy later. */
  forecasts?: Record<string, ForecastPoint[]>;
  /** Reconstructed months the forecasts and trends at this seal leaned on (never its milestones or goals). */
  reconstructedMonths?: string[];
  generatedAt: string;
};
type GoalLine = {
  ref: string;
  title: string;
  metricKey: string;
  metricLabel: string;
  unit: string;
  direction: string;
  target: number;
  deadlineMonth: string;
  baseline: number | null;
  baselineMonth: string | null;
  actual: number | null;
  actualBasis: string;
  progress: number | null;
  reached: boolean;
  monthsLeft: number;
  parentRef: string | null;
  status: string;
};

async function sealedRows() {
  return prisma.companyMonthSeal.findMany({ orderBy: { month: "asc" } });
}
const figuresOf = (seal: { snapshot: unknown }) => (seal.snapshot as SealSnapshot).figures;

/** Figures for a month: the seal when there is one, otherwise computed now (a draft). */
async function figuresFor(month: string, seals: Awaited<ReturnType<typeof sealedRows>>) {
  const seal = seals.find((s) => s.month === month);
  if (seal) return { figures: figuresOf(seal), sealed: true as const, seal };
  const prior = seals.filter((s) => s.month < month).slice(-2).map((s) => figuresOf(s).values);
  return { figures: await monthFigures(month, prior), sealed: false as const, seal: null };
}

async function loadGoals(includeRetired = false) {
  const goals = await prisma.companyGoal.findMany({ where: includeRetired ? {} : { status: { not: "RETIRED" } }, orderBy: [{ parentId: "asc" }, { id: "asc" }] });
  const versions = goals.length ? await prisma.companyGoalVersion.findMany({ where: { goalId: { in: goals.map((g) => g.id) } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }) : [];
  return { goals, versions };
}

function goalLines(goals: Awaited<ReturnType<typeof loadGoals>>["goals"], versions: Awaited<ReturnType<typeof loadGoals>>["versions"], values: Record<string, MetricValue>, month: string): GoalLine[] {
  const refById = new Map(goals.map((g) => [g.id, g.ref]));
  return goals.flatMap((g) => {
    const v = versions.filter((x) => x.goalId === g.id).pop();
    if (!v) return [];
    const def = metricDef(g.metricKey);
    const mv = values[g.metricKey];
    const actual = mv ? (mv.value ?? null) : null;
    const target = n(v.target);
    const baseline = g.baselineValue == null ? null : n(g.baselineValue);
    const { progress, reached } = goalProgress(g.direction, baseline, target, actual);
    return [{
      ref: g.ref,
      title: g.title,
      metricKey: g.metricKey,
      metricLabel: def?.label ?? g.metricKey,
      unit: def?.unit ?? "COUNT",
      direction: g.direction,
      target,
      deadlineMonth: v.deadlineMonth,
      baseline,
      baselineMonth: g.baselineMonth,
      actual,
      actualBasis: mv?.basis ?? "MISSING",
      progress,
      reached,
      monthsLeft: Math.max(0, monthsBetween(month, v.deadlineMonth)),
      parentRef: g.parentId ? refById.get(g.parentId) ?? null : null,
      status: g.status,
    }];
  });
}

// ── Phase 2: forecasts and signals ───────────────────────────────────────────

async function loadThresholds() {
  const row = await prisma.systemSetting.findUnique({ where: { id: 1 }, select: { companySignalThresholds: true } as any });
  return resolveThresholds((row as any)?.companySignalThresholds ?? null);
}

const sealedHistory = (seals: Awaited<ReturnType<typeof sealedRows>>) => seals.map((s) => ({ month: s.month, values: figuresOf(s).values }));

async function reconstructedRows() {
  return prisma.companyMonthReconstruction.findMany({ orderBy: { month: "asc" } });
}
type ReconRows = Awaited<ReturnType<typeof reconstructedRows>>;
const reconFigures = (r: ReconRows[number]) => r.figures as unknown as MonthFigures;

/**
 * History for forecasts, trends and signal comparisons: the reconstructed
 * months before the first seal, then the seals. Never used for milestones,
 * goal baselines or settling a goal; those read seals only.
 */
const fullHistory = (seals: Awaited<ReturnType<typeof sealedRows>>, recon: ReconRows) =>
  historyWith(recon.map((r) => ({ month: r.month, values: reconFigures(r).values })), sealedHistory(seals));

/** The MonthFigures behind fullHistory, oldest first, for rules that compare months. */
function priorFigures(seals: Awaited<ReturnType<typeof sealedRows>>, recon: ReconRows): MonthFigures[] {
  const first = seals[0]?.month;
  return [...recon.filter((r) => !first || r.month < first).map(reconFigures), ...seals.map(figuresOf)];
}

function routesFor(lines: GoalLine[], history: Array<{ month: string; values: Record<string, MetricValue> }>) {
  return goalRoutes(
    lines.map((l) => ({ ref: l.ref, metricKey: l.metricKey, direction: l.direction, target: l.target, deadlineMonth: l.deadlineMonth, status: l.status, actual: l.actual, parentRef: l.parentRef })),
    history,
  );
}

/**
 * The live month's signals, provisional until it is sealed. The months before
 * it are the seals, plus a draft of last month while it is not sealed yet, so
 * month-on-month rules never compare across a gap.
 */
async function liveSignals(seals: Awaited<ReturnType<typeof sealedRows>>, now: Date, live?: MonthFigures, recon: ReconRows = []) {
  const current = eatMonthOf(now);
  const prev = shiftMonth(current, -1);
  const [figures, { goals, versions }, facts, thresholds] = await Promise.all([
    live ? Promise.resolve(live) : figuresFor(current, seals).then((x) => x.figures),
    loadGoals(),
    declaredFactsAt(now),
    loadThresholds(),
  ]);
  let prior = priorFigures(seals, recon);
  if (!seals.some((s) => s.month === prev)) {
    const draft = (await figuresFor(prev, seals)).figures;
    prior = prior.length && prior[prior.length - 1].month === shiftMonth(current, -2) ? [...prior, draft] : [draft];
  }
  const latest = seals[seals.length - 1];
  const lines = goalLines(goals, versions, latest ? figuresOf(latest).values : {}, latest?.month ?? current);
  const routes = routesFor(lines, fullHistory(seals, recon));
  const history = [...prior.map((f) => ({ month: f.month, values: f.values })), { month: current, values: figures.values }];
  const signals = evaluateSignals({
    month: current,
    figures,
    prior,
    cashDeclaredAt: facts.get("CASH")?.asOf ?? null,
    goals: lines,
    routes,
    sealedMonths: seals.map((s) => s.month),
    thresholds,
    now,
  });
  const recommendations = recommend({ signals, goals: lines, history });
  return { current, signals, routes, lines, thresholds, recommendations };
}

async function activeMilestones() {
  return prisma.companyMilestone.findMany({ where: { status: "ACTIVE" }, orderBy: { id: "asc" } });
}

/** Forecasts for the next months of the tracked metrics and every goal's metric, from sealed history. */
function forecastsAhead(history: Array<{ month: string; values: Record<string, MetricValue> }>, goalMetrics: string[]) {
  const last = history[history.length - 1]?.month;
  const out: Record<string, ForecastPoint[]> = {};
  if (!last) return out;
  for (const key of [...new Set([...TRACKED_FORECASTS, ...goalMetrics])]) {
    const f = forecastSeries(history.map((h) => ({ month: h.month, value: h.values[key]?.value ?? null })), shiftMonth(last, FORECAST_HORIZON));
    if (f.ok) out[key] = f.points;
  }
  return out;
}

/** Months each signal key was raised in: every seal, the live month, and unsealed months between (not yet judged, so they do not break an acknowledgement). */
function raisedMonths(seals: Awaited<ReturnType<typeof sealedRows>>, current: string, live: Signal[]) {
  const out = new Map<string, string[]>();
  const add = (key: string, month: string) => out.set(key, [...(out.get(key) ?? []), month]);
  for (const s of seals) for (const sig of (s.snapshot as SealSnapshot).signals ?? []) add(sig.key, s.month);
  const lastSealed = seals[seals.length - 1]?.month;
  for (const sig of live) {
    if (lastSealed) for (let m = shiftMonth(lastSealed, 1); m < current; m = shiftMonth(m, 1)) add(sig.key, m);
    add(sig.key, current);
  }
  return out;
}

// ── Reads ────────────────────────────────────────────────────────────────────

/** GET /catalogue  the metrics a goal can be set on, with their formulas. */
router.get("/catalogue", (_req, res) => {
  res.json({ metrics: METRICS });
});

/**
 * GET /route  one page: the month so far, the last closed month (sealed or
 * draft), every goal against the latest sealed figures, facts and seals.
 */
router.get("/route", async (_req, res) => {
  try {
    const now = new Date();
    const current = eatMonthOf(now);
    const closed = shiftMonth(current, -1);
    const [seals, recon] = await Promise.all([sealedRows(), reconstructedRows()]);
    const [live, last, goalData, facts] = await Promise.all([
      figuresFor(current, seals),
      figuresFor(closed, seals),
      loadGoals(),
      declaredFactsAt(now),
    ]);
    const latestSeal = seals[seals.length - 1] ?? null;
    const basis = latestSeal ? figuresOf(latestSeal).values : last.figures.values;
    const basisMonth = latestSeal?.month ?? closed;
    const trend = fullHistory(seals, recon).slice(-12).map((h) => ({ month: h.month, reconstructed: h.reconstructed, revenue: h.values.revenue?.value ?? 0, totalCosts: h.values.totalCosts?.value ?? 0, net: h.values.net?.value ?? null }));
    const phase2 = await liveSignals(seals, now, live.figures, recon);
    const milestoneRows = await prisma.companyMilestone.findMany({ where: { status: { in: ["ACTIVE", "MET"] } }, orderBy: { id: "asc" } });
    const history = sealedHistory(seals);
    const milestones = milestoneRows.map((m) => {
      const rule = m.rule as unknown as MilestoneRule;
      return { ref: m.ref, name: m.name, description: describeRule(rule), status: m.status, metMonth: m.metMonth, progress: m.status === "ACTIVE" && history.length ? evaluateMilestone(rule, history).progress : null };
    });
    res.json({
      currentMonth: current,
      milestones,
      routes: phase2.routes,
      signals: phase2.signals,
      live: live.figures,
      closed: { month: closed, sealed: last.sealed, figures: last.figures, sealBlocker: sealBlocker(closed, now, seals.map((s) => s.month)) },
      goals: goalLines(goalData.goals, goalData.versions, basis, basisMonth),
      goalsMeasuredAt: { month: basisMonth, sealed: Boolean(latestSeal) },
      seals: seals.map((s) => ({ month: s.month, hash: s.hash, sealedAt: s.sealedAt })).reverse(),
      trend,
      facts: [...facts.values()],
    });
  } catch (err: any) {
    console.error("GET /admin/goals/route error:", err?.message || err);
    res.status(500).json({ error: "Could not load the route" });
  }
});

/** GET /goals  every goal with its target history and its value at each seal. */
router.get("/goals", async (_req, res) => {
  try {
    const [seals, recon, { goals, versions }, admins] = await Promise.all([
      sealedRows(),
      reconstructedRows(),
      loadGoals(true),
      prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true, name: true, fullName: true } as any }),
    ]);
    const nameOf = new Map((admins as any[]).map((a) => [a.id, a.fullName || a.name || "Admin"]));
    const latest = seals[seals.length - 1] ?? null;
    const lines = goalLines(goals, versions, latest ? figuresOf(latest).values : {}, latest?.month ?? eatMonthOf(new Date()));
    const history = fullHistory(seals, recon);
    const routes = routesFor(lines, history);
    res.json({
      minForecastMonths: 4,
      measuredAt: latest?.month ?? null,
      goals: goals.map((g) => {
        const line = lines.find((l) => l.ref === g.ref) ?? null;
        return {
          ...(line ?? { ref: g.ref, title: g.title, metricKey: g.metricKey, status: g.status }),
          why: g.why,
          owner: g.ownerId ? nameOf.get(g.ownerId) ?? "Admin" : null,
          resultMonth: g.resultMonth,
          retiredAt: g.retiredAt,
          retiredReason: g.retiredReason,
          createdAt: g.createdAt,
          versions: versions.filter((v) => v.goalId === g.id).map((v) => ({ target: n(v.target), deadlineMonth: v.deadlineMonth, reason: v.reason, by: v.createdById ? nameOf.get(v.createdById) ?? "Admin" : null, at: v.createdAt })),
          history: history.map((h) => ({ month: h.month, value: h.values[g.metricKey]?.value ?? null, basis: h.values[g.metricKey]?.basis ?? "MISSING", reconstructed: h.reconstructed })),
          route: routes.find((r) => r.ref === g.ref) ?? null,
          forecast: line && g.status === "ACTIVE"
            ? forecastSeries(history.map((h) => ({ month: h.month, value: h.values[g.metricKey]?.value ?? null })), line.deadlineMonth)
            : null,
        };
      }),
    });
  } catch (err: any) {
    console.error("GET /admin/goals/goals error:", err?.message || err);
    res.status(500).json({ error: "Could not load goals" });
  }
});

/** GET /months  every seal, newest first, plus the next month that can be sealed. */
router.get("/months", async (_req, res) => {
  try {
    const now = new Date();
    const seals = await sealedRows();
    const months = seals.map((s) => s.month);
    const latest = months[months.length - 1];
    const next = latest ? shiftMonth(latest, 1) : shiftMonth(eatMonthOf(now), -1);
    res.json({
      seals: seals.map((s) => ({ month: s.month, hash: s.hash, reason: s.reason, sealedAt: s.sealedAt, revenue: figuresOf(s).values.revenue?.value ?? null, net: figuresOf(s).values.net?.value ?? null })).reverse(),
      next: { month: next, blocker: sealBlocker(next, now, months) },
    });
  } catch (err: any) {
    console.error("GET /admin/goals/months error:", err?.message || err);
    res.status(500).json({ error: "Could not load months" });
  }
});

/** GET /months/:month  the seal, or a draft computed now with the goals as they stand. */
router.get("/months/:month", async (req, res) => {
  const month = String(req.params.month);
  if (!MONTH.test(month) || month > eatMonthOf(new Date())) return res.status(400).json({ error: "Pick a month that has started" });
  try {
    const seals = await sealedRows();
    const seal = seals.find((s) => s.month === month);
    if (seal) return res.json({ sealed: true, hash: seal.hash, reason: seal.reason, sealedAt: seal.sealedAt, snapshot: seal.snapshot });
    const draft = await buildSnapshot(month, seals);
    res.json({ sealed: false, blocker: sealBlocker(month, new Date(), seals.map((s) => s.month)), snapshot: draft });
  } catch (err: any) {
    console.error("GET /admin/goals/months/:month error:", err?.message || err);
    res.status(500).json({ error: "Could not load the month" });
  }
});

async function buildSnapshot(month: string, seals: Awaited<ReturnType<typeof sealedRows>>): Promise<SealSnapshot> {
  const prior = seals.filter((s) => s.month < month);
  const recon = (await reconstructedRows()).filter((r) => r.month < month);
  // Months before this one for run rates and month-on-month rules: the seals,
  // with reconstructed months in front of them when they exist.
  const priorAll = priorFigures(prior, recon);
  const [figures, { goals, versions }, facts] = await Promise.all([
    monthFigures(month, priorAll.slice(-2).map((f) => f.values)),
    loadGoals(),
    declaredFactsAt(monthBounds(month).end),
  ]);
  // Restatements: the month before, as sealed, against the books today.
  const restatements: SealSnapshot["restatements"] = [];
  const previous = prior[prior.length - 1];
  if (previous && previous.month === shiftMonth(month, -1)) {
    const before = figuresOf(previous).values;
    const again = await monthFigures(previous.month, seals.filter((s) => s.month < previous.month).slice(-2).map((s) => figuresOf(s).values));
    for (const def of METRICS) {
      if (def.unit !== "TZS" || ["cash", "valuation", "revenueRunRate"].includes(def.key)) continue;
      const a = before[def.key]?.value ?? null;
      const b = again.values[def.key]?.value ?? null;
      if (a == null || b == null) continue;
      const difference = Math.round((b - a) * 100) / 100;
      if (Math.abs(difference) >= 1) restatements.push({ month: previous.month, key: def.key, label: def.label, sealed: a, now: b, difference });
    }
  }
  // Phase 2: the route and the signals as they stand at this month, with this
  // month as the newest sealed point, so the seal records what was forecast.
  const lines = goalLines(goals, versions, figures.values, month);
  // Forecasts and trends may lean on reconstructed months; milestones never do.
  const sealedOnly = [...sealedHistory(prior), { month, values: figures.values }];
  const history = [...fullHistory(prior, recon).map((h) => ({ month: h.month, values: h.values })), { month, values: figures.values }];
  const usedRecon = fullHistory(prior, recon).filter((h) => h.reconstructed).map((h) => h.month);
  const routes = routesFor(lines, history);
  const thresholds = await loadThresholds();
  const now = new Date();
  const signals = evaluateSignals({
    month,
    figures,
    prior: priorAll,
    cashDeclaredAt: facts.get("CASH")?.asOf ?? null,
    goals: lines,
    routes,
    sealedMonths: seals.map((s) => s.month),
    thresholds,
    // A closed month is judged as at its last moment, not today.
    now: month === eatMonthOf(now) ? now : monthBounds(month).end,
  });
  // Phase 3: milestones judged on sealed history with this month as the
  // newest point, the recommendations for the signals, and the forecasts
  // ahead that later seals will be measured against.
  const milestones = (await activeMilestones()).map((m) => {
    const rule = m.rule as unknown as MilestoneRule;
    const result = evaluateMilestone(rule, sealedOnly);
    return { ref: m.ref, name: m.name, rule, description: describeRule(rule), ...result };
  });
  return {
    month,
    figures,
    goals: lines,
    facts: [...facts.values()],
    restatements,
    routes,
    signals,
    thresholds,
    recommendations: recommend({ signals, goals: lines, history }),
    milestones,
    forecasts: forecastsAhead(history, lines.filter((l) => l.status === "ACTIVE").map((l) => l.metricKey)),
    reconstructedMonths: usedRecon.length ? usedRecon : undefined,
    generatedAt: now.toISOString(),
  };
}

// ── Goals ────────────────────────────────────────────────────────────────────

const goalSchema = z.object({
  metricKey: z.string().refine((k) => METRIC_KEYS.has(k), "Pick a metric from the catalogue"),
  direction: z.enum(["AT_LEAST", "AT_MOST"]).optional(),
  title: z.string().trim().min(3, "Name the goal").max(160),
  why: z.string().trim().max(300).optional().nullable(),
  target: z.coerce.number().finite(),
  deadlineMonth: z.string().regex(MONTH, "Pick the deadline month"),
  parentRef: z.string().max(24).optional().nullable(),
  reason: reason.optional(),
});

/** POST /goals  a new goal. The baseline is read from the latest seal, never typed. */
router.post("/goals", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = goalSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid goal" });
  const v = parsed.data;
  const current = eatMonthOf(new Date());
  if (v.deadlineMonth < current) return res.status(400).json({ error: "The deadline cannot be in the past" });
  const def = metricDef(v.metricKey)!;
  if (["valuation"].includes(def.key)) return res.status(400).json({ error: "Valuation is always a range. Set the goal on the revenue run rate instead." });
  if (def.unit === "PERCENT" && (v.target < -100 || v.target > 1000)) return res.status(400).json({ error: "Enter the target as a percent" });
  if ((def.unit === "COUNT" || def.unit === "MONTHS") && v.target < 0) return res.status(400).json({ error: "The target cannot be negative" });
  const adminId = adminIdOf(req);

  try {
    const active = await prisma.companyGoal.count({ where: { status: "ACTIVE", parentId: null } });
    const parent = v.parentRef ? await prisma.companyGoal.findUnique({ where: { ref: v.parentRef } }) : null;
    if (v.parentRef && (!parent || parent.status === "RETIRED")) return res.status(400).json({ error: "The parent goal was not found" });
    const latest = await prisma.companyMonthSeal.findFirst({ orderBy: { month: "desc" } });
    const baseline = latest ? (latest.snapshot as SealSnapshot).figures.values[v.metricKey]?.value ?? null : null;

    const created = await prisma.$transaction(async (tx) => {
      const goal = await tx.companyGoal.create({
        data: {
          ref: newRef(),
          metricKey: v.metricKey,
          direction: v.direction ?? (def.better === "LOWER" ? "AT_MOST" : "AT_LEAST"),
          title: v.title,
          why: v.why || null,
          ownerId: adminId,
          parentId: parent?.id ?? null,
          baselineValue: baseline == null ? null : (baseline.toFixed(4) as any),
          baselineMonth: baseline == null ? null : latest!.month,
          createdById: adminId,
        },
      });
      await tx.companyGoalVersion.create({ data: { goalId: goal.id, target: v.target.toFixed(4) as any, deadlineMonth: v.deadlineMonth, reason: v.reason || "First target", createdById: adminId } });
      await auditOrThrow(tx as any, req, "COMPANY_GOAL_CREATED", `COMPANY_GOAL:${goal.ref}`, null, { metricKey: goal.metricKey, direction: goal.direction, title: goal.title, target: v.target, deadlineMonth: v.deadlineMonth, baseline }, goal.id);
      return goal;
    });
    res.status(201).json({ ok: true, ref: created.ref, warning: !parent && active >= 12 ? "There are now more than 12 top-level goals. Fewer goals are easier to steer." : null });
  } catch (err: any) {
    console.error("POST /admin/goals/goals error:", err?.message || err);
    res.status(500).json({ error: "The goal was not saved. Please try again." });
  }
});

const targetSchema = z.object({ target: z.coerce.number().finite(), deadlineMonth: z.string().regex(MONTH, "Pick the deadline month"), reason });

/** POST /goals/:ref/target  move the target or deadline; the old version stays on record. */
router.post("/goals/:ref/target", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = targetSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid target" });
  if (parsed.data.deadlineMonth < eatMonthOf(new Date())) return res.status(400).json({ error: "The deadline cannot be in the past" });
  try {
    const goal = await prisma.companyGoal.findUnique({ where: { ref: String(req.params.ref) } });
    if (!goal) return res.status(404).json({ error: "Goal not found" });
    if (goal.status !== "ACTIVE") return res.status(409).json({ error: "Only an active goal can be changed" });
    const before = await prisma.companyGoalVersion.findFirst({ where: { goalId: goal.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    await prisma.$transaction(async (tx) => {
      await tx.companyGoalVersion.create({ data: { goalId: goal.id, target: parsed.data.target.toFixed(4) as any, deadlineMonth: parsed.data.deadlineMonth, reason: parsed.data.reason, createdById: adminIdOf(req) } });
      await auditOrThrow(tx as any, req, "COMPANY_GOAL_TARGET_CHANGED", `COMPANY_GOAL:${goal.ref}`, before ? { target: n(before.target), deadlineMonth: before.deadlineMonth } : null, parsed.data, goal.id);
    });
    res.json({ ok: true });
  } catch (err: any) {
    console.error("POST /admin/goals/goals/:ref/target error:", err?.message || err);
    res.status(500).json({ error: "The target was not changed. Please try again." });
  }
});

/** POST /goals/:ref/retire  stop tracking a goal; it stays in history. */
router.post("/goals/:ref/retire", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = z.object({ reason }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "A reason is required" });
  try {
    const goal = await prisma.companyGoal.findUnique({ where: { ref: String(req.params.ref) } });
    if (!goal) return res.status(404).json({ error: "Goal not found" });
    const done = await prisma.$transaction(async (tx) => {
      const claimed = await tx.companyGoal.updateMany({ where: { id: goal.id, status: "ACTIVE" }, data: { status: "RETIRED", retiredAt: new Date(), retiredReason: parsed.data.reason } });
      if (claimed.count !== 1) return false;
      await auditOrThrow(tx as any, req, "COMPANY_GOAL_RETIRED", `COMPANY_GOAL:${goal.ref}`, { status: goal.status }, { status: "RETIRED", reason: parsed.data.reason }, goal.id);
      return true;
    });
    if (!done) return res.status(409).json({ error: "Only an active goal can be retired" });
    res.json({ ok: true });
  } catch (err: any) {
    console.error("POST /admin/goals/goals/:ref/retire error:", err?.message || err);
    res.status(500).json({ error: "The goal was not retired. Please try again." });
  }
});

// ── Declared facts ───────────────────────────────────────────────────────────

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const factSchema = z
  .object({
    kind: z.enum(["CASH", "VALUATION_MULTIPLE"]),
    value: z.coerce.number().finite().optional().nullable(),
    low: z.coerce.number().finite().optional().nullable(),
    high: z.coerce.number().finite().optional().nullable(),
    asOf: z.string().regex(DAY, "Pick the date the fact is true on"),
    evidence: z.string().trim().min(3, "Say where it comes from").max(200),
    reason,
  })
  .superRefine((v, ctx) => {
    if (v.kind === "CASH" && (v.value == null || v.value < 0)) ctx.addIssue({ code: "custom", message: "Enter the cash balance in TZS", path: ["value"] });
    if (v.kind === "VALUATION_MULTIPLE") {
      if (v.low == null || v.high == null || v.low <= 0 || v.high < v.low) ctx.addIssue({ code: "custom", message: "Enter a low and a high multiple, low first", path: ["low"] });
      else if (v.high > 50) ctx.addIssue({ code: "custom", message: "Keep the multiple at 50 or below", path: ["high"] });
    }
  });

/** GET /facts  every declaration, newest first. */
router.get("/facts", async (_req, res) => {
  try {
    const rows = await prisma.companyDeclaredFact.findMany({ orderBy: [{ asOf: "desc" }, { id: "desc" }], take: 100 });
    res.json({ items: rows.map((r) => ({ kind: r.kind, value: r.value == null ? null : n(r.value), low: r.valueLow == null ? null : n(r.valueLow), high: r.valueHigh == null ? null : n(r.valueHigh), asOf: r.asOf, evidence: r.evidence, reason: r.reason, createdAt: r.createdAt })) });
  } catch (err: any) {
    console.error("GET /admin/goals/facts error:", err?.message || err);
    res.status(500).json({ error: "Could not load facts" });
  }
});

/** POST /facts  declare a fact with its evidence. Never edited; a newer one supersedes. */
router.post("/facts", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = factSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid fact" });
  const v = parsed.data;
  const asOf = new Date(`${v.asOf}T23:59:59.999+03:00`);
  if (asOf.getTime() > Date.now() + 86_400_000) return res.status(400).json({ error: "The date cannot be in the future" });
  try {
    await prisma.$transaction(async (tx) => {
      const row = await tx.companyDeclaredFact.create({
        data: {
          kind: v.kind,
          value: v.kind === "CASH" ? (v.value!.toFixed(4) as any) : null,
          valueLow: v.kind === "VALUATION_MULTIPLE" ? (v.low!.toFixed(4) as any) : null,
          valueHigh: v.kind === "VALUATION_MULTIPLE" ? (v.high!.toFixed(4) as any) : null,
          asOf,
          evidence: v.evidence,
          reason: v.reason,
          recordedById: adminIdOf(req),
        },
      });
      await auditOrThrow(tx as any, req, "COMPANY_FACT_DECLARED", `COMPANY_FACT:${row.id}`, null, { kind: v.kind, value: v.value ?? null, low: v.low ?? null, high: v.high ?? null, asOf: v.asOf, evidence: v.evidence, reason: v.reason }, row.id);
    });
    res.status(201).json({ ok: true });
  } catch (err: any) {
    console.error("POST /admin/goals/facts error:", err?.message || err);
    res.status(500).json({ error: "The fact was not saved. Please try again." });
  }
});

// ── Signals ──────────────────────────────────────────────────────────────────

async function withAcks(seals: Awaited<ReturnType<typeof sealedRows>>, current: string, live: Signal[]) {
  const acks = await prisma.companySignalAck.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 500 });
  const ids = [...new Set(acks.map((a) => a.createdById).filter((x): x is number => typeof x === "number"))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, fullName: true } as any }) : [];
  const nameOf = new Map((users as any[]).map((u) => [u.id, u.fullName || u.name || "Admin"]));
  const raised = raisedMonths(seals, current, live);
  const ackFor = (key: string, upTo: string) => {
    const a = acks.find((x) => x.signalKey === key && ackHolds(x.month, raised.get(key) ?? [], upTo));
    return a ? { note: a.note, month: a.month, by: a.createdById ? nameOf.get(a.createdById) ?? "Admin" : null, at: a.createdAt } : null;
  };
  return { ackFor, raised };
}

/**
 * GET /signals  the live month's signals (provisional) and the latest seal's,
 * each with its acknowledgement while that still holds.
 */
router.get("/signals", async (_req, res) => {
  try {
    const now = new Date();
    const seals = await sealedRows();
    const { current, signals, thresholds, recommendations } = await liveSignals(seals, now);
    const { ackFor, raised } = await withAcks(seals, current, signals);
    const latest = seals[seals.length - 1] ?? null;
    const sealedSignals = latest ? (latest.snapshot as SealSnapshot).signals ?? null : null;
    const sealedRecs = latest ? (latest.snapshot as SealSnapshot).recommendations ?? [] : [];
    res.json({
      month: current,
      provisional: signals.map((s) => ({ ...s, ack: ackFor(s.key, current), since: firstOfStreak(raised.get(s.key) ?? [], current), recommendations: recommendations.filter((r) => r.signalKey === s.key) })),
      sealed: latest
        ? { month: latest.month, evaluated: sealedSignals != null, signals: (sealedSignals ?? []).map((s) => ({ ...s, ack: ackFor(s.key, latest.month), recommendations: sealedRecs.filter((r) => r.signalKey === s.key) })) }
        : null,
      thresholds,
    });
  } catch (err: any) {
    console.error("GET /admin/goals/signals error:", err?.message || err);
    res.status(500).json({ error: "Could not load signals" });
  }
});

/** The first month of the unbroken run of months ending at `upTo`. */
function firstOfStreak(months: string[], upTo: string) {
  const set = new Set(months);
  if (!set.has(upTo)) return null;
  let m = upTo;
  while (set.has(shiftMonth(m, -1))) m = shiftMonth(m, -1);
  return m;
}

const ackSchema = z.object({ key: z.string().trim().min(3).max(60), note: z.string().trim().min(3, "Write what is being done about it").max(300) });

/** POST /signals/ack  note on a signal that is raised now. It holds while the signal stays raised. */
router.post("/signals/ack", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = ackSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid note" });
  try {
    const now = new Date();
    const seals = await sealedRows();
    const { current, signals } = await liveSignals(seals, now);
    if (!signals.some((s) => s.key === parsed.data.key)) return res.status(409).json({ error: "This signal is not raised now, so there is nothing to acknowledge." });
    await prisma.$transaction(async (tx) => {
      const row = await tx.companySignalAck.create({ data: { signalKey: parsed.data.key, month: current, note: parsed.data.note, createdById: adminIdOf(req) } });
      await auditOrThrow(tx as any, req, "COMPANY_SIGNAL_ACKNOWLEDGED", `COMPANY_SIGNAL:${parsed.data.key}`, null, { key: parsed.data.key, month: current, note: parsed.data.note }, row.id);
    });
    res.status(201).json({ ok: true });
  } catch (err: any) {
    console.error("POST /admin/goals/signals/ack error:", err?.message || err);
    res.status(500).json({ error: "The note was not saved. Please try again." });
  }
});

/** GET /thresholds  the thresholds in force, their defaults and ranges, and every change. */
router.get("/thresholds", async (_req, res) => {
  try {
    const [values, history] = await Promise.all([
      loadThresholds(),
      prisma.auditLog.findMany({ where: { entity: "COMPANY_SIGNAL_THRESHOLDS", action: "COMPANY_SIGNAL_THRESHOLDS_CHANGED" }, orderBy: { createdAt: "desc" }, take: 50, select: { actorId: true, beforeJson: true, afterJson: true, createdAt: true } }),
    ]);
    const ids = [...new Set(history.map((h) => h.actorId).filter((x): x is number => typeof x === "number"))];
    const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, fullName: true } as any }) : [];
    const nameOf = new Map((users as any[]).map((u) => [u.id, u.fullName || u.name || "Admin"]));
    res.json({
      values,
      defaults: DEFAULT_THRESHOLDS,
      meta: THRESHOLD_META,
      history: history.map((h) => ({ by: h.actorId ? nameOf.get(h.actorId) ?? "Admin" : null, at: h.createdAt, before: (h.beforeJson as any)?.values ?? null, after: (h.afterJson as any)?.values ?? null, reason: (h.afterJson as any)?.reason ?? null })),
    });
  } catch (err: any) {
    console.error("GET /admin/goals/thresholds error:", err?.message || err);
    res.status(500).json({ error: "Could not load thresholds" });
  }
});

const thresholdSchema = z.object({ values: z.record(z.string(), z.coerce.number().finite()), reason });

/** POST /thresholds  change one or more thresholds, each inside its range, with a reason. */
router.post("/thresholds", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = thresholdSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid thresholds" });
  const changes = parsed.data.values;
  const keys = Object.keys(changes);
  if (!keys.length) return res.status(400).json({ error: "Change at least one threshold" });
  for (const k of keys) {
    const meta = (THRESHOLD_META as Record<string, { label: string; min: number; max: number }>)[k];
    if (!meta) return res.status(400).json({ error: "Unknown threshold" });
    if (changes[k] < meta.min || changes[k] > meta.max) return res.status(400).json({ error: `${meta.label}: keep it between ${meta.min} and ${meta.max}` });
  }
  try {
    const before = await loadThresholds();
    const next = { ...before, ...changes } as SignalThresholds;
    if (next.runwayCriticalMonths >= next.runwayHighMonths) return res.status(400).json({ error: "The critical runway must be shorter than the short runway" });
    await prisma.$transaction(async (tx) => {
      await (tx as any).systemSetting.upsert({ where: { id: 1 }, update: { companySignalThresholds: next }, create: { id: 1, companySignalThresholds: next } });
      await auditOrThrow(tx as any, req, "COMPANY_SIGNAL_THRESHOLDS_CHANGED", "COMPANY_SIGNAL_THRESHOLDS", { values: before }, { values: next, reason: parsed.data.reason }, null);
    });
    res.json({ ok: true, values: next });
  } catch (err: any) {
    console.error("POST /admin/goals/thresholds error:", err?.message || err);
    res.status(500).json({ error: "The thresholds were not changed. Please try again." });
  }
});

// ── Milestones ───────────────────────────────────────────────────────────────

const newMilestoneRef = () => `ms_${randomBytes(9).toString("base64url")}`;

/**
 * GET /milestones  every milestone: met ones with the seal that met them,
 * active ones judged against the latest seal (a reading, not a result).
 */
router.get("/milestones", async (_req, res) => {
  try {
    const [rows, seals] = await Promise.all([
      prisma.companyMilestone.findMany({ orderBy: [{ status: "asc" }, { id: "asc" }] }),
      sealedRows(),
    ]);
    const history = sealedHistory(seals);
    const latest = seals[seals.length - 1] ?? null;
    res.json({
      measuredAt: latest?.month ?? null,
      items: rows.map((m) => {
        const rule = m.rule as unknown as MilestoneRule;
        const metSeal = m.metMonth ? seals.find((s) => s.month === m.metMonth) : null;
        const atMet = metSeal ? ((metSeal.snapshot as SealSnapshot).milestones ?? []).find((x) => x.ref === m.ref) ?? null : null;
        const reading = m.status === "ACTIVE" && history.length ? evaluateMilestone(rule, history) : null;
        return {
          ref: m.ref,
          name: m.name,
          rule,
          description: describeRule(rule),
          unit: metricDef(rule.metric)?.unit ?? "COUNT",
          status: m.status,
          metMonth: m.metMonth,
          metHash: metSeal?.hash ?? null,
          evidence: atMet?.evidence ?? reading?.evidence ?? [],
          progress: m.status === "MET" ? atMet?.progress ?? null : reading?.progress ?? (history.length ? null : "No sealed month yet"),
          retiredAt: m.retiredAt,
          retiredReason: m.retiredReason,
          createdAt: m.createdAt,
        };
      }),
    });
  } catch (err: any) {
    console.error("GET /admin/goals/milestones error:", err?.message || err);
    res.status(500).json({ error: "Could not load milestones" });
  }
});

const milestoneSchema = z.object({ name: z.string().trim().min(3, "Name the milestone").max(160), rule: z.unknown(), reason: reason.optional() });

/** POST /milestones  a new milestone with its evidence rule. It is met only by a later seal. */
router.post("/milestones", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = milestoneSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid milestone" });
  const rule = parseRule(parsed.data.rule);
  if (!rule.ok) return res.status(400).json({ error: rule.error });
  try {
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.companyMilestone.create({ data: { ref: newMilestoneRef(), name: parsed.data.name, rule: rule.rule as any, createdById: adminIdOf(req) } });
      await auditOrThrow(tx as any, req, "COMPANY_MILESTONE_CREATED", `COMPANY_MILESTONE:${row.ref}`, null, { name: row.name, rule: rule.rule, reason: parsed.data.reason ?? null }, row.id);
      return row;
    });
    res.status(201).json({ ok: true, ref: created.ref });
  } catch (err: any) {
    console.error("POST /admin/goals/milestones error:", err?.message || err);
    res.status(500).json({ error: "The milestone was not saved. Please try again." });
  }
});

/** POST /milestones/:ref/retire  stop tracking an active milestone; it stays in history. */
router.post("/milestones/:ref/retire", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = z.object({ reason }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "A reason is required" });
  try {
    const m = await prisma.companyMilestone.findUnique({ where: { ref: String(req.params.ref) } });
    if (!m) return res.status(404).json({ error: "Milestone not found" });
    const done = await prisma.$transaction(async (tx) => {
      const claimed = await tx.companyMilestone.updateMany({ where: { id: m.id, status: "ACTIVE" }, data: { status: "RETIRED", retiredAt: new Date(), retiredReason: parsed.data.reason } });
      if (claimed.count !== 1) return false;
      await auditOrThrow(tx as any, req, "COMPANY_MILESTONE_RETIRED", `COMPANY_MILESTONE:${m.ref}`, { status: m.status }, { status: "RETIRED", reason: parsed.data.reason }, m.id);
      return true;
    });
    if (!done) return res.status(409).json({ error: "Only an active milestone can be retired. A met milestone stays met." });
    res.json({ ok: true });
  } catch (err: any) {
    console.error("POST /admin/goals/milestones/:ref/retire error:", err?.message || err);
    res.status(500).json({ error: "The milestone was not retired. Please try again." });
  }
});

// ── Forecast accuracy ────────────────────────────────────────────────────────

/** GET /accuracy  what each seal forecast against what later seals recorded. */
router.get("/accuracy", async (_req, res) => {
  try {
    const [seals, recon] = await Promise.all([sealedRows(), reconstructedRows()]);
    const withForecasts = seals.filter((s) => (s.snapshot as SealSnapshot).forecasts);
    const history = fullHistory(seals, recon);
    res.json({
      sealsWithForecasts: withForecasts.length,
      metrics: forecastAccuracy(seals.map((s) => ({ month: s.month, values: figuresOf(s).values, forecasts: (s.snapshot as SealSnapshot).forecasts }))),
      // What the method would have forecast at each past month, scored against
      // what followed. Available as soon as there is history; a test of the
      // method, not a record of forecasts made at the time.
      backtest: { months: history.length, reconstructedMonths: history.filter((h) => h.reconstructed).length, ...backtest(history) },
    });
  } catch (err: any) {
    console.error("GET /admin/goals/accuracy error:", err?.message || err);
    res.status(500).json({ error: "Could not load forecast accuracy" });
  }
});

// ── Reconstructed history ────────────────────────────────────────────────────

/** GET /reconstructions  the rebuilt months, and the range that may still be rebuilt. */
router.get("/reconstructions", async (_req, res) => {
  try {
    const [seals, recon] = await Promise.all([sealedRows(), reconstructedRows()]);
    const admins = await prisma.user.findMany({ where: { id: { in: [...new Set(recon.map((r) => r.builtById).filter((x): x is number => x != null))] } }, select: { id: true, name: true, fullName: true } as any });
    const nameOf = new Map((admins as any[]).map((a) => [a.id, a.fullName || a.name || "Admin"]));
    const window = reconstructionWindow(new Date(), seals.map((s) => s.month));
    const firstSeal = seals[0]?.month ?? null;
    res.json({
      window,
      maxMonths: MAX_RECONSTRUCTED_MONTHS,
      firstSeal,
      items: recon.map((r) => {
        const v = reconFigures(r).values;
        return {
          month: r.month,
          hash: r.hash,
          reason: r.reason,
          builtAt: r.builtAt,
          builtBy: r.builtById ? nameOf.get(r.builtById) ?? "Admin" : null,
          // A reconstruction at or after the first real seal is ignored everywhere.
          superseded: Boolean(firstSeal && r.month >= firstSeal),
          revenue: v.revenue?.value ?? null,
          net: v.net?.value ?? null,
          bookings: v.bookings?.value ?? null,
        };
      }).reverse(),
    });
  } catch (err: any) {
    console.error("GET /admin/goals/reconstructions error:", err?.message || err);
    res.status(500).json({ error: "Could not load reconstructed months" });
  }
});

/**
 * POST /reconstructions  rebuild every month from `from` up to the month
 * before the first real seal, oldest first, skipping months already rebuilt.
 * Each month is computed with the months before it, like a seal, and kept
 * once with its hash. One audit row records the whole run.
 */
router.post("/reconstructions", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = z.object({ from: z.string().regex(MONTH, "Pick the first month to rebuild"), reason }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Check the form" });
  try {
    const now = new Date();
    const [seals, recon] = await Promise.all([sealedRows(), reconstructedRows()]);
    const window = reconstructionWindow(now, seals.map((s) => s.month));
    let months: string[];
    try {
      months = monthsToBuild(parsed.data.from, window, recon.map((r) => r.month));
    } catch (err: any) {
      return res.status(400).json({ error: err.message });
    }
    if (!months.length) return res.status(409).json({ error: "Every month in that range is already rebuilt." });

    // Compute first, oldest first, each month seeing the ones before it.
    const built: Array<{ month: string; figures: MonthFigures; hash: string }> = [];
    let prior = recon.map(reconFigures).filter((f) => f.month < months[0]);
    for (const month of months) {
      const figures = asReconstructed(await monthFigures(month, prior.slice(-2).map((f) => f.values), now), now);
      built.push({ month, figures, hash: sealHash(figures) });
      prior = [...prior, figures];
    }

    await prisma.$transaction(async (tx) => {
      const ids: number[] = [];
      for (const b of built) {
        const row = await tx.companyMonthReconstruction.create({ data: { month: b.month, figures: b.figures as any, hash: b.hash, reason: parsed.data.reason, builtById: adminIdOf(req) } });
        ids.push(row.id);
      }
      await auditOrThrow(tx as any, req, "COMPANY_HISTORY_RECONSTRUCTED", `COMPANY_HISTORY:${months[0]}..${months[months.length - 1]}`, null, { months: built.map((b) => ({ month: b.month, hash: b.hash })), reason: parsed.data.reason }, ids[0]);
    });
    res.status(201).json({ ok: true, built: built.length, from: months[0], to: months[months.length - 1] });
  } catch (err: any) {
    if (err?.code === "P2002") return res.status(409).json({ error: "Some of those months were rebuilt a moment ago. Refresh and try again." });
    console.error("POST /admin/goals/reconstructions error:", err?.message || err);
    res.status(500).json({ error: "The months were not rebuilt. Please try again." });
  }
});

// ── Seal and pack ────────────────────────────────────────────────────────────

/** POST /months/:month/seal  freeze a closed month. Also settles goals due that month. */
router.post("/months/:month/seal", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = z.object({ reason }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "A reason is required" });
  const month = String(req.params.month);
  try {
    const seals = await sealedRows();
    const blocker = sealBlocker(month, new Date(), seals.map((s) => s.month));
    if (blocker) return res.status(409).json({ error: blocker });
    const snapshot = await buildSnapshot(month, seals);
    const hash = sealHash(snapshot);
    const due = snapshot.goals.filter((g) => g.deadlineMonth === month && g.status === "ACTIVE");
    const metMilestones = (snapshot.milestones ?? []).filter((m) => m.met);

    const sealed = await prisma.$transaction(async (tx) => {
      const row = await tx.companyMonthSeal.create({ data: { month, snapshot: snapshot as any, hash, reason: parsed.data.reason, sealedById: adminIdOf(req) } });
      for (const g of due) {
        await tx.companyGoal.updateMany({ where: { ref: g.ref, status: "ACTIVE" }, data: { status: g.reached ? "MET" : "MISSED", resultMonth: month } });
      }
      // A milestone is met only here, by the seal whose evidence proves it.
      for (const m of metMilestones) {
        await tx.companyMilestone.updateMany({ where: { ref: m.ref, status: "ACTIVE" }, data: { status: "MET", metMonth: month, metAt: new Date() } });
      }
      await auditOrThrow(tx as any, req, "COMPANY_MONTH_SEALED", `COMPANY_MONTH:${month}`, null, { month, hash, reason: parsed.data.reason, settled: due.map((g) => ({ ref: g.ref, result: g.reached ? "MET" : "MISSED" })), milestonesMet: metMilestones.map((m) => m.ref) }, row.id);
      return row;
    });
    res.status(201).json({ ok: true, month: sealed.month, hash: sealed.hash, settled: due.length, milestonesMet: metMilestones.length });
  } catch (err: any) {
    if (err?.code === "P2002") return res.status(409).json({ error: "This month is already sealed." });
    console.error("POST /admin/goals/months/:month/seal error:", err?.message || err);
    res.status(500).json({ error: "The month was not sealed. Please try again." });
  }
});

/**
 * GET /months/:month/pack  the printed performance pack, from a seal only.
 * The print is recorded first; if it cannot be recorded, nothing is served.
 */
router.get("/months/:month/pack", async (req, res) => {
  const month = String(req.params.month);
  if (!MONTH.test(month)) return res.status(400).json({ error: "Pick a month" });
  try {
    const seal = await prisma.companyMonthSeal.findUnique({ where: { month } });
    if (!seal) return res.status(404).json({ error: "Only a sealed month can be printed. Seal it first." });
    const intact = sealHash(seal.snapshot) === seal.hash;
    try {
      await prisma.$transaction(async (tx) => {
        await auditOrThrow(tx as any, req, "COMPANY_PACK_PRINTED", `COMPANY_MONTH:${month}`, null, { month, hash: seal.hash, intact }, seal.id);
      });
    } catch {
      return res.status(503).json({ error: "The print could not be recorded, so the pack was not produced. Try again." });
    }
    const sealer = seal.sealedById ? await prisma.user.findUnique({ where: { id: seal.sealedById }, select: { name: true, fullName: true } as any }) : null;
    res.json({
      month,
      hash: seal.hash,
      intact,
      reason: seal.reason,
      sealedAt: seal.sealedAt,
      sealedBy: (sealer as any)?.fullName || (sealer as any)?.name || null,
      printedAt: new Date().toISOString(),
      snapshot: seal.snapshot,
      catalogue: METRICS,
    });
  } catch (err: any) {
    console.error("GET /admin/goals/months/:month/pack error:", err?.message || err);
    res.status(500).json({ error: "Could not build the pack" });
  }
});

export default router;
