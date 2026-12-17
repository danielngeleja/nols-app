/**
 * Admin: distribution monitor across every Sales Partner (docs/SALES_DISTRIBUTION.md).
 *
 * GET  /api/admin/sales/distribution?days=7|30|90         network totals, trend, sources, regions, partners
 * POST /api/admin/sales/distribution/:agentCode/pause     { reason } take a collection offline at once
 * POST /api/admin/sales/distribution/:agentCode/resume    put it back (the partner's own switch still applies)
 *
 * Administrators only, never during an impersonated session, every change audited.
 * Pausing is protective and needs no finance code; it never touches earnings.
 */
import { Router, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { type AuthedRequest, blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { limitSalesAdminRead, limitSalesAdminWrite } from "../middleware/rateLimit.js";
import { sanitizeText } from "../lib/sanitize.js";
import { audit } from "../lib/audit.js";
import { notifyUser } from "../lib/notifications.js";
import { networkReport } from "../lib/salesDistributionReport.js";

const router = Router();
const db = prisma as any;
router.use("/distribution", requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler, blockImpersonated as RequestHandler);

function missingTables(res: Response, error: any) {
  if (error?.code === "P2021" || error?.code === "P2022") return res.status(503).json({ error: "Distribution needs a database update first.", migrationNeeded: true });
  throw error;
}

router.get("/distribution", limitSalesAdminRead as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const days = Number(req.query.days ?? 30);
  if (![7, 30, 90].includes(days)) return res.status(400).json({ error: "Choose 7, 30 or 90 days" });
  try {
    res.setHeader("Cache-Control", "no-store");
    return res.json(await networkReport(db, { partnerIds: null, days }));
  } catch (error) {
    return missingTables(res, error);
  }
}));

const codeParam = z.string().trim().min(3).max(30).regex(/^[A-Za-z0-9-]+$/);
const pauseSchema = z.object({ reason: z.string().trim().min(5).max(300).transform((v) => sanitizeText(v)) }).strict();

async function partnerByCode(raw: unknown) {
  const code = codeParam.safeParse(raw);
  if (!code.success) return null;
  return db.salesPartnerProfile.findUnique({ where: { agentCode: code.data.toUpperCase() }, select: { id: true, userId: true, agentCode: true, distributionPausedAt: true, distributionPauseReason: true } });
}

router.post("/distribution/:agentCode/pause", limitSalesAdminWrite as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const body = pauseSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Give a short reason (5 to 300 characters)." });
  const partner = await partnerByCode(req.params.agentCode);
  if (!partner) return res.status(404).json({ error: "Partner not found" });
  await db.salesPartnerProfile.update({ where: { id: partner.id }, data: { distributionPausedAt: new Date(), distributionPauseReason: body.data.reason } });
  await audit(req as any, "SALES_DISTRIBUTION_PAUSE", "SALES_PARTNER", { pausedAt: partner.distributionPausedAt, reason: partner.distributionPauseReason }, { reason: body.data.reason }, partner.id);
  await notifyUser(partner.userId, "sales_distribution_paused", { reason: body.data.reason }).catch(() => undefined);
  return res.json({ ok: true });
}));

router.post("/distribution/:agentCode/resume", limitSalesAdminWrite as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const partner = await partnerByCode(req.params.agentCode);
  if (!partner) return res.status(404).json({ error: "Partner not found" });
  await db.salesPartnerProfile.update({ where: { id: partner.id }, data: { distributionPausedAt: null, distributionPauseReason: null } });
  await audit(req as any, "SALES_DISTRIBUTION_RESUME", "SALES_PARTNER", { pausedAt: partner.distributionPausedAt, reason: partner.distributionPauseReason }, { resumed: true }, partner.id);
  await notifyUser(partner.userId, "sales_distribution_resumed", {}).catch(() => undefined);
  return res.json({ ok: true });
}));

export default router;
