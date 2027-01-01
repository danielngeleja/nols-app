//   GET /api/admin/online                who is on NoLSAF now, and where they are
//   GET /api/admin/online/road?from=&to= people on the site moment by moment, where visits end and why
//   GET /api/admin/online/left?stop=     the latest visits that ended at one stop; chosen admins only, and recorded
//   GET /api/admin/online/visit/:visit   every step of one visit; chosen admins only, and recorded

import { Router, type Request, type RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { ACTIVE_MS, bucketOf, listHere } from "../lib/activePresence.js";
import { auditOrThrow } from "../lib/audit.js";
import { calendarDay, candles, candleSize, DAY, eatDay, endings, fromTotal, KEEP_DAYS, leftAt, mayOpenTracks, slotOf, stepsOn, visitsBetween, type Candle, type Ended } from "../lib/visitSteps.js";
import { blockImpersonated, requireAuth, requireRole, type AuthedRequest } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler);
const MOST = 300, LAST = 3;
const FORWARD = ["HOUSE", "TOUR", "EVENT", "DETAILS", "PAY", "TRY", "PAID", "SENT"];
const named = (user: { fullName: string | null; name: string | null } | null | undefined) => user?.fullName || user?.name || null;

const db = (handler: RequestHandler): RequestHandler => async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    await handler(req, res, next);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") return void res.status(503).json({ code: "NOT_READY", error: "The tables for steps are not in the database yet." });
    console.error("admin.online", error);
    if (!res.headersSent) res.status(500).json({ error: "Something went wrong. Please try again." });
  }
};
const noTable = (error: unknown) => { if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") return []; throw error; };

router.get("/", db(async (req, res) => {
  const all = await listHere(), mayOpen = mayOpenTracks((req as AuthedRequest).user!.id), people = all.slice(0, MOST), ids = people.flatMap(({ userId }) => userId ? [userId] : []), visits = people.flatMap(({ visit }) => visit ? [visit] : []);
  const counts = { visitors: 0, users: 0, drivers: 0, owners: 0, admins: 0 };
  for (const one of all) counts[one.userId ? bucketOf(one.role) : "visitors"] += 1;
  const [users, steps] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, name: true } }),
    // Who is on the list shows even before the table for steps exists.
    people.length ? prisma.visitStep.findMany({ where: { createdAt: { gte: new Date(Date.now() - DAY / 4) }, OR: [{ userId: { in: ids } }, { visit: { in: visits } }] }, orderBy: { id: "desc" }, take: 4_000, select: { visit: true, userId: true, step: true, subject: true, createdAt: true } }).catch(noTable) : [],
  ]);
  const names = new Map(users.map((user) => [user.id, named(user)]));
  res.json({
    counts, total: all.length, on: stepsOn(), mayOpen, minutes: ACTIVE_MS / 60_000,
    people: people.map((one) => {
      const mine = steps.filter((step) => one.userId ? step.userId === one.userId : step.visit === one.visit), visit = mine[0]?.visit ?? null;
      const way = mine.filter((step) => step.visit === visit).slice(0, one.userId ? 1 : LAST).reverse();
      // By name only the part they are in now; the steps themselves are opened one by one, and recorded.
      // What stands in their way is shown to every admin, so that someone can help while they are still here.
      const at = mine.find((step) => step.visit === visit && (FORWARD.includes(step.step) || step.step === "TROUBLE"));
      const shown = way.map(({ step, subject }) => ({ step, subject: !one.userId || step === "WORK" || step === "TROUBLE" ? subject : null }));
      return { name: one.userId ? names.get(one.userId) ?? null : null, role: one.role, device: one.device, since: new Date(one.since), seen: new Date(one.seen), visit: mayOpen ? visit : null, steps: shown, trouble: at?.step === "TROUBLE" ? at.subject : null };
    }),
  });
}));

/** Two moments the page asked for, no more than a year apart. */
function between(req: Request): { from: Date; to: Date } | null {
  const from = new Date(String(req.query.from ?? "")), to = new Date(Math.min(new Date(String(req.query.to ?? "")).getTime(), Date.now() + 60_000));
  return Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to || to.getTime() - from.getTime() > 367 * DAY ? null : { from, to };
}

router.get("/road", db(async (req, res) => {
  const span = between(req), now = new Date();
  if (!span) return void res.status(400).json({ error: "Choose a start before the end, within one year." });
  const { from, to } = span, lane = Number(req.query.lane ?? 0), ofLane = (one: { lane: number }) => !lane || one.lane === lane, kept = eatDay(KEEP_DAYS, now);
  const length = Math.min(to.getTime(), now.getTime()) - from.getTime(), old = from < kept || length > 32 * DAY, size = old ? DAY : candleSize(length);
  const visits = await visitsBetween(from, to), rows: Ended[] = endings(visits, size, now.getTime());
  if (!old) return void res.json({ size, line: false, candles: candles(visits.filter(ofLane), from.getTime(), to.getTime(), size, now.getTime()), rows });
  // Days older than 30 are kept as totals: no one knows any more how many were here at once, so visits a day are shown.
  const totals = await prisma.visitDayTotal.findMany({ where: { day: { gte: calendarDay(eatDay(0, from)), lt: to }, visits: { gt: 0 } }, select: { day: true, reached: true, visits: true } });
  const counted = new Set(totals.map(({ day }) => eatDay(0, day).getTime()));
  const all: Ended[] = [...totals.map((one) => ({ slot: eatDay(0, one.day).getTime(), ...fromTotal(one.reached), here: false, visits: one.visits })), ...rows.filter((row) => !counted.has(row.slot))];
  const days: Candle[] = [];
  for (let day = slotOf(from.getTime(), DAY); day < Math.min(to.getTime(), now.getTime()); day += DAY) { const n = all.reduce((sum, row) => row.slot === day && ofLane(row) ? sum + row.visits : sum, 0); days.push([day, n, n, n, n]); }
  res.json({ size, line: true, candles: days, rows: all });
}));

router.get("/left", blockImpersonated, db(async (req, res) => {
  const span = between(req), stop = Number(req.query.stop), lane = Number(req.query.lane ?? 0), admin = (req as AuthedRequest).user!.id;
  if (!mayOpenTracks(admin)) return void res.status(403).json({ error: "Only the admins chosen for this can see who left." });
  if (!span || !Number.isInteger(stop) || stop < 0 || stop > 4) return void res.status(400).json({ error: "Choose a stop and a time." });
  const rows = await leftAt(stop, lane, span.from, span.to, 20), users = await prisma.user.findMany({ where: { id: { in: rows.flatMap(({ userId }) => userId ? [Number(userId)] : []) } }, select: { id: true, fullName: true, name: true } });
  const names = new Map(users.map((user) => [user.id, named(user)]));
  await auditOrThrow(prisma, req, "VISIT_STEPS_LISTED", "VISIT_STEPS", null, { stop, visits: rows.length });
  res.json({ visits: rows.map((row) => ({ visit: row.visit, name: row.userId ? names.get(Number(row.userId)) ?? "Customer" : null, at: row.ended, device: row.device, lane: row.lane, trouble: row.trouble })) });
}));

router.get("/visit/:visit", blockImpersonated, db(async (req, res) => {
  const visit = String(req.params.visit), admin = (req as AuthedRequest).user!.id;
  if (!mayOpenTracks(admin)) return void res.status(403).json({ error: "Only the admins chosen for this can open one person's steps." });
  const steps = /^[a-f0-9]{32}$/.test(visit) ? await prisma.visitStep.findMany({ where: { visit }, orderBy: { id: "asc" }, take: 500, select: { userId: true, role: true, step: true, subject: true, device: true, createdAt: true } }) : [];
  if (!steps.length) return void res.status(404).json({ error: "These steps are gone. They are kept for 30 days." });
  const last = steps[steps.length - 1], userId = last.userId;
  const [user, rows] = await Promise.all([
    userId ? prisma.user.findUnique({ where: { id: userId }, select: { fullName: true, name: true, phone: true } }) : null,
    userId ? prisma.visitStep.groupBy({ by: ["visit"], where: { userId, visit: { not: visit } }, _min: { createdAt: true }, _count: { _all: true }, orderBy: { _min: { createdAt: "desc" } }, take: 5 }) : [],
  ]);
  // No record, no look.
  await auditOrThrow(prisma, req, "VISIT_STEPS_OPENED", "VISIT_STEPS", null, { visit: visit.slice(0, 8), visitor: !userId }, userId);
  // A number to call only when something stood in their way.
  const stuck = steps.some(({ step }) => step === "TROUBLE") && !steps.some(({ step }) => step === "PAID");
  res.json({ name: named(user), phone: stuck ? user?.phone ?? null : null, role: last.role, device: last.device, steps: steps.map(({ step, subject, createdAt }) => ({ step, subject, at: createdAt })), earlier: rows.map((row) => ({ visit: row.visit, at: row._min.createdAt, steps: row._count._all })) });
}));

export default router;
