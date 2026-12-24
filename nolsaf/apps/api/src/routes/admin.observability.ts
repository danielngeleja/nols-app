import { Router } from "express";
import type { RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { getPlatformHealth, getProblems } from "../lib/platformHealth.js";
import {
  clearObservedRequests,
  getObservabilitySummary,
  getPrometheusMetrics,
  getRecentErrorRequests,
  getRecentRequests,
  getRecentSlowRequests,
} from "../lib/observability.js";
import { getActiveSnapshot } from "../lib/activePresence.js";

const router = Router();

router.use(requireAuth as unknown as RequestHandler, requireRole("ADMIN") as unknown as RequestHandler);

router.get("/summary", (_req, res) => {
  res.json({ ok: true, summary: getObservabilitySummary() });
});

router.get("/snapshot", (req, res) => {
  const recentLimit = Number(req.query.recentLimit ?? 30);
  const slowLimit = Number(req.query.slowLimit ?? 15);
  const errorLimit = Number(req.query.errorLimit ?? 15);
  res.json({
    ok: true,
    summary: getObservabilitySummary(),
    recent: getRecentRequests(recentLimit),
    slow: getRecentSlowRequests(slowLimit),
    errors: getRecentErrorRequests(errorLimit),
  });
});

// The whole page: the parts, their problems, and the last 24 hours.
router.get("/platform", asyncHandler(async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ ok: true, ...(await getPlatformHealth()) });
}));

// Compact footer signal: authenticated clients with unresolved impact vs clients
// active during the last 15 minutes.
router.get("/impact-summary", asyncHandler(async (_req, res) => {
  const activeWindowMinutes = 15;
  const windowMs = activeWindowMinutes * 60 * 1000;
  const sinceActive = new Date(Date.now() - windowMs);
  const [problems, presence] = await Promise.all([
    getProblems(),
    Promise.resolve(getActiveSnapshot(windowMs)),
  ]);

  let activeSessionsDb = 0;
  try {
    const activeSessions = await prisma.session.findMany({
      where: { revokedAt: null, lastSeenAt: { gte: sinceActive } },
      distinct: ["userId"],
      select: { userId: true },
    });
    activeSessionsDb = activeSessions.length;
  } catch {
    activeSessionsDb = 0;
  }
  // Presence is process-local; DB sessions keep the ratio useful across instances.
  const activeClients = Math.max(presence.total, activeSessionsDb);

  res.json({
    ok: true,
    generatedAt: new Date().toISOString(),
    activeWindowMinutes,
    activeClients,
    failing: problems.failing,
    toCheck: problems.toCheck,
    impactedPeople: problems.people,
  });
}));

router.post("/problems/:key/close", asyncHandler(async (req, res) => {
  const key = String(req.params.key);
  const problem = (await getProblems()).problems.find((item) => item.key === key && item.kind !== "job");
  if (!problem) return res.status(404).json({ error: "This problem is no longer on the list." });
  const impactKey = `problem:${key}`;
  const label = (problem.name ?? problem.route ?? "Problem").slice(0, 160);
  const note = String(req.body?.note ?? "").trim().slice(0, 500);
  const actorId = (req as any).user?.id ?? null;
  const actorRole = (req as any).user?.role ?? null;
  const ip = req.headers["x-forwarded-for"]?.toString()?.split(",")[0]?.trim() || req.socket.remoteAddress || null;
  const ua = req.headers["user-agent"]?.toString() || null;

  if (!actorId) {
    return res.status(401).json({ error: "Admin session is required" });
  }

  const details = {
    impactKey,
    label,
    status: "restored",
    note: note || null,
  };

  await prisma.$transaction([
    prisma.auditLog.create({
      data: {
        actorId,
        actorRole,
        action: "IMPACT_MARK_RESTORED",
        entity: "IMPACT_CENTER",
        entityId: null,
        beforeJson: null,
        afterJson: details,
        ip,
        ua,
      },
    }),
    prisma.adminAudit.create({
      data: {
        adminId: actorId,
        targetUserId: null,
        performedBy: actorId,
        action: "IMPACT_MARK_RESTORED",
        details,
      },
    }),
  ]);

  getProblems.forget();
  res.json({ ok: true });
}));

router.get("/requests", (req, res) => {
  const limit = Number(req.query.limit ?? 100);
  res.json({ ok: true, items: getRecentRequests(limit) });
});

router.get("/slow-requests", (req, res) => {
  const limit = Number(req.query.limit ?? 50);
  res.json({ ok: true, items: getRecentSlowRequests(limit) });
});

router.get("/errors", (req, res) => {
  const limit = Number(req.query.limit ?? 50);
  res.json({ ok: true, items: getRecentErrorRequests(limit) });
});

router.get("/prometheus", (_req, res) => {
  res.type("text/plain; version=0.0.4; charset=utf-8").send(getPrometheusMetrics());
});

router.delete("/requests", (_req, res) => {
  clearObservedRequests();
  res.json({ ok: true });
});

export default router;
