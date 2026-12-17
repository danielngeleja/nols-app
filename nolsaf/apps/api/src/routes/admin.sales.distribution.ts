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
import { autoReverseSalesCommission } from "../lib/salesCommission.js";
import {
  DISTRIBUTION_REFERRAL_TYPE, distributionReferralMonthlyCap, eatMonthRange, isDistributionReferralEnabled,
} from "../lib/salesDistributionReferral.js";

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

// ---------------------------------------------------------------------------
// Collection referrals (docs/SALES_DISTRIBUTION.md, Collection referrals)
//
// GET  /api/admin/sales/distribution/referrals              month totals + held queue
// POST /api/admin/sales/distribution/referrals/release      { key } release a held earning
// POST /api/admin/sales/distribution/referrals/reject       { key, reason } reverse it
// ---------------------------------------------------------------------------

router.get("/distribution/referrals", limitSalesAdminRead as any, asyncHandler(async (_req: AuthedRequest, res: Response) => {
  try {
    const { start, end } = eatMonthRange(new Date());
    const [month, heldRows] = await Promise.all([
      db.salesCommission.groupBy({
        by: ["status"],
        where: { type: DISTRIBUTION_REFERRAL_TYPE, earnedAt: { gte: start, lt: end }, reversalOfId: null },
        _sum: { commissionAmount: true, eligibleNetRevenue: true },
        _count: { _all: true },
      }),
      db.salesCommission.findMany({
        where: { type: DISTRIBUTION_REFERRAL_TYPE, heldForReviewAt: { not: null }, status: "VALIDATING" },
        orderBy: { heldForReviewAt: "asc" },
        take: 100,
        select: {
          sourceKey: true, commissionAmount: true, currency: true, heldForReviewAt: true, heldReason: true, eligibleAt: true, sourceBookingId: true,
          salesPartner: { select: { agentCode: true, user: { select: { name: true, fullName: true } } } },
          property: { select: { title: true } },
        },
      }),
    ]);
    const bookingIds = heldRows.map((r: any) => r.sourceBookingId).filter((id: unknown) => Number.isInteger(id));
    const bookings = bookingIds.length ? await db.booking.findMany({ where: { id: { in: bookingIds } }, select: { id: true, status: true, checkOut: true } }) : [];
    const bookingById = new Map<number, any>(bookings.map((b: any) => [b.id, b]));
    const sum = (rows: any[], field: "commissionAmount" | "eligibleNetRevenue") => rows.reduce((n, r) => n + Number(r._sum?.[field] || 0), 0);
    const live = month.filter((r: any) => !["REVERSED", "CANCELLED"].includes(r.status));
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      enabled: isDistributionReferralEnabled(),
      monthlyCap: distributionReferralMonthlyCap(),
      month: {
        earned: sum(live, "commissionAmount"),
        netRevenue: sum(live, "eligibleNetRevenue"),
        bookings: live.reduce((n: number, r: any) => n + Number(r._count?._all || 0), 0),
        refused: month.filter((r: any) => r.status === "REVERSED").reduce((n: number, r: any) => n + Number(r._count?._all || 0), 0),
      },
      held: heldRows.map((r: any) => {
        const booking = bookingById.get(r.sourceBookingId);
        return {
          key: r.sourceKey,
          partner: r.salesPartner?.user?.fullName || r.salesPartner?.user?.name || "Partner",
          agentCode: r.salesPartner?.agentCode || null,
          property: r.property?.title || null,
          amount: Number(r.commissionAmount),
          currency: r.currency,
          heldAt: r.heldForReviewAt,
          reason: r.heldReason,
          stay: booking ? { status: booking.status, checkOut: booking.checkOut } : null,
        };
      }),
    });
  } catch (error) {
    return missingTables(res, error);
  }
}));

const heldKey = z.string().trim().regex(/^DISTRIBUTION_INVOICE:\d+(:HELD)?$/);
const releaseSchema = z.object({ key: heldKey }).strict();
const rejectSchema = z.object({ key: heldKey, reason: z.string().trim().min(5).max(300).transform((v) => sanitizeText(v)) }).strict();

async function heldEarning(key: string) {
  return db.salesCommission.findFirst({
    where: { sourceKey: key, type: DISTRIBUTION_REFERRAL_TYPE, heldForReviewAt: { not: null }, status: "VALIDATING" },
    select: { id: true, commissionAmount: true, heldForReviewAt: true, heldReason: true, salesPartnerId: true },
  });
}

router.post("/distribution/referrals/release", limitSalesAdminWrite as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const body = releaseSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Invalid earning" });
  const row = await heldEarning(body.data.key);
  if (!row) return res.status(404).json({ error: "This earning is no longer waiting for review." });
  const changed = await db.salesCommission.updateMany({
    where: { id: row.id, status: "VALIDATING", heldForReviewAt: { not: null } },
    data: { heldForReviewAt: null, heldReason: null },
  });
  if (changed.count !== 1) return res.status(409).json({ error: "This earning changed. Refresh and try again." });
  await audit(req as any, "SALES_DISTRIBUTION_REFERRAL_RELEASE", "SALES_COMMISSION", { heldForReviewAt: row.heldForReviewAt, heldReason: row.heldReason }, { released: true, amount: Number(row.commissionAmount) }, row.id);
  return res.json({ ok: true });
}));

router.post("/distribution/referrals/reject", limitSalesAdminWrite as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const body = rejectSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Give a short reason (5 to 300 characters)." });
  const row = await heldEarning(body.data.key);
  if (!row) return res.status(404).json({ error: "This earning is no longer waiting for review." });
  const outcome = await db.$transaction((tx: any) => autoReverseSalesCommission(tx, row.id, body.data.reason));
  if (outcome !== "REVERSED") return res.status(409).json({ error: "This earning changed. Refresh and try again." });
  await audit(req as any, "SALES_DISTRIBUTION_REFERRAL_REJECT", "SALES_COMMISSION", { heldReason: row.heldReason }, { reason: body.data.reason, amount: Number(row.commissionAmount) }, row.id);
  return res.json({ ok: true });
}));

export default router;
