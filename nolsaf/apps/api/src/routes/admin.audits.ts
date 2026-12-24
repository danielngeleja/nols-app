import { Router, type RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import type { AuthedRequest } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { recentAdminActivity } from "../lib/adminActivityFeed.js";
import { audit, auditOrThrow } from "../lib/audit.js";
import { toCsv } from "../lib/csv.js";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { auditBook, auditBookRows, type BookAsk } from "../services/auditLogBook.js";

const router = Router();
const me = (req: any) => Number((req as AuthedRequest).user!.id);
const limitTo = (name: string, limit: number) => rateLimit({ windowMs: 15 * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false, message: { error: "Too many requests. Wait a moment and try again." }, keyGenerator: (req) => `${name}:${(req as AuthedRequest).user?.id ?? req.ip ?? "unknown"}` });
const askOf = (req: any): BookAsk => {
  const { period, area, who, day, q, page } = req.query as Record<string, unknown>, text = (value: unknown) => (typeof value === "string" ? value.slice(0, 120) : undefined);
  return { period: text(period), area: text(area), who: text(who), day: text(day), q: text(q), page: Number(page) || 1, size: 10 };
};
const chosen = ({ period, area, who, day, q }: BookAsk) => ({ period, area, byOnePerson: Boolean(who), day, searched: Boolean(q) });

// The home page asks every half minute, so it has its own budget and writes no "opened" row.
router.get("/recent", limitTo("admin-audits-recent", 300), asyncHandler(async (req, res) => {
  const items = await recentAdminActivity(prisma, me(req), 8);
  res.setHeader("Cache-Control", "no-store");
  res.json({ ok: true, data: { items } });
}) as RequestHandler);

router.get("/export.csv", limitTo("admin-audits-export", 20), asyncHandler(async (req, res) => {
  const ask = askOf(req), { items, capped } = await auditBookRows(prisma, me(req), ask);
  // No record, no file.
  try { await auditOrThrow(prisma, req, "AUDIT_LOG_EXPORTED", "audits", null, { ...chosen(ask), rows: items.length }); } catch (error) {
    console.error("[audit log] the export was not recorded", (error as Error)?.message);
    return res.status(503).json({ error: "The export could not be recorded, so no file was made. Try again." });
  }
  const rows = items.map((one) => ({
    "When (EAT)": one.at.toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", dateStyle: "medium", timeStyle: "medium" }), Who: one.by ? one.by.name ?? "You" : one.support ? "An administrator" : "NoLSAF", "Support session": one.support ? "Yes" : "",
    Action: one.action.replace(/_/g, " ").toLowerCase(), About: one.subject?.name ?? "", Details: one.facts.map((fact) => `${fact.label}: ${fact.was != null ? `${fact.was} to ` : ""}${fact.now ?? "nothing"}`).join("; "), Address: one.ip ?? "", Device: one.device ?? "", Sealed: one.sealed ? "Yes" : "No",
  }));
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="nolsaf-audit-log.csv"');
  res.setHeader("Cache-Control", "private, no-store");
  if (capped) res.setHeader("X-Rows-Cut", "1");
  return res.send(`\uFEFF${toCsv(rows, ["When (EAT)", "Who", "Support session", "Action", "About", "Details", "Address", "Device", "Sealed"])}`);
}) as RequestHandler);

router.get("/", limitTo("admin-audits", 300), asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  // One person's history, shown on their own record page.
  if (req.query.targetId !== undefined) {
    const targetUserId = Number(req.query.targetId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) return res.status(400).json({ error: "Unknown person" });
    const items = await prisma.adminAudit.findMany({ where: { targetUserId }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, adminId: true, targetUserId: true, action: true, details: true, createdAt: true } });
    await audit(req, "AUDIT_LOG_ACCESSED", "audits", null, { onePerson: true }, targetUserId);
    return res.json({ ok: true, data: { items } });
  }
  const ask = askOf(req), book = await auditBook(prisma, me(req), ask);
  await audit(req, "AUDIT_LOG_ACCESSED", "audits", null, { ...chosen(ask), page: book.page });
  return res.json(book);
}) as RequestHandler);

export default router;
