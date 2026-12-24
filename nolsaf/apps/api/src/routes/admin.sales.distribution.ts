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
import { networkPeople } from "../lib/salesDistributionPeople.js";
import { autoReverseSalesCommission } from "../lib/salesCommission.js";
import { HELD_REFERRAL_KEY, REFERRAL_LINE_COLUMNS, REFERRAL_TYPES, eatMonthRange, livePickIds, referralSettings, type ReferralLine } from "../lib/salesDistributionReferral.js";
import { WHOLE_OPERATOR, isTourBlocked, liveCollectionTours, tourBlocks, tourPagePath } from "../lib/salesDistributionTours.js";
import { approvedOperatorProfile, parseTourKey, tourKey } from "../lib/salesAgencyTours.js";
import { earningRef, propertyRef, resolveAmong } from "../lib/salesReference.js";
import { extractPublicKeyFromSlug } from "../lib/publicPropertyKey.js";
import { buildPropertySlug } from "../lib/publicPropertyDto.js";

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
    const [report, settings, people] = await Promise.all([
      networkReport(db, { partnerIds: null, days, withEarnings: true }), referralSettings(db),
      // The other pages do not need it, so a failure here is told on the overview only.
      networkPeople(db, days).catch((error) => { console.error("[sales distribution] people could not be counted", error); return null; }),
    ]);
    return res.json({ ...report, people, earning: { enabled: settings.enabled, lines: settings.lines } });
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
        where: { type: { in: [...REFERRAL_TYPES] }, earnedAt: { gte: start, lt: end }, reversalOfId: null },
        _sum: { commissionAmount: true, eligibleNetRevenue: true },
        _count: { _all: true },
      }),
      db.salesCommission.findMany({
        where: { type: { in: [...REFERRAL_TYPES] }, heldForReviewAt: { not: null }, status: "VALIDATING" },
        orderBy: { heldForReviewAt: "asc" },
        take: 100,
        select: {
          sourceKey: true, type: true, description: true, commissionAmount: true, currency: true, heldForReviewAt: true, heldReason: true, eligibleAt: true, sourceBookingId: true,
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
    const settings = await referralSettings(db);
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      enabled: settings.enabled,
      switchedOn: settings.switchedOn,
      forcedOff: settings.forcedOff,
      lines: settings.lines,
      monthlyCap: settings.monthlyCap,
      changedAt: settings.changedAt,
      changeReason: settings.reason,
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
          kind: r.type === "DISTRIBUTION_TOUR" ? "TOUR" : r.type === "DISTRIBUTION_LONG_STAY" ? "LONG_STAY" : "STAY",
          // Tours have no property: the description names the tour.
          property: r.property?.title || r.description || null,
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

const heldKey = z.string().trim().regex(HELD_REFERRAL_KEY);
const releaseSchema = z.object({ key: heldKey }).strict();
const rejectSchema = z.object({ key: heldKey, reason: z.string().trim().min(5).max(300).transform((v) => sanitizeText(v)) }).strict();

async function heldEarning(key: string) {
  return db.salesCommission.findFirst({
    where: { sourceKey: key, type: { in: [...REFERRAL_TYPES] }, heldForReviewAt: { not: null }, status: "VALIDATING" },
    select: { id: true, commissionAmount: true, currency: true, heldForReviewAt: true, heldReason: true, salesPartnerId: true, salesPartner: { select: { userId: true } } },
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
  if (row.salesPartner?.userId) await notifyUser(row.salesPartner.userId, "sales_referral_released", { commissionRef: earningRef(row.id), amount: Number(row.commissionAmount), currency: row.currency }).catch(() => undefined);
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
  if (row.salesPartner?.userId) await notifyUser(row.salesPartner.userId, "sales_referral_rejected", { commissionRef: earningRef(row.id), amount: Number(row.commissionAmount), currency: row.currency, reason: body.data.reason }).catch(() => undefined);
  return res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// Referral settings, blocked properties and one partner's picks
//
// PUT  /api/admin/sales/distribution/referrals/settings     { enabled?, monthlyCap?, reason }
// GET  /api/admin/sales/distribution/blocks                 properties NoLSAF keeps out of picks
// POST /api/admin/sales/distribution/blocks                 { property (link or slug), reason }
// POST /api/admin/sales/distribution/blocks/:ref/unblock
// GET  /api/admin/sales/distribution/:agentCode/picks       one partner's NoLSAF picks
// POST /api/admin/sales/distribution/:agentCode/picks/:ref/remove  { reason }
// ---------------------------------------------------------------------------

const settingsSchema = z.object({
  enabled: z.boolean().optional(),
  monthlyCap: z.coerce.number().finite().min(0).max(100_000_000).optional(),
  /** Per-line switches under the main one. */
  lines: z.object({ STAYS: z.boolean().optional(), LONG_STAY: z.boolean().optional(), TOURS: z.boolean().optional() }).strict().optional(),
  reason: z.string().trim().min(5).max(300).transform((v) => sanitizeText(v)),
}).strict().refine((v) => v.enabled !== undefined || v.monthlyCap !== undefined || Object.keys(v.lines || {}).length > 0, "Nothing to change");

router.put("/distribution/referrals/settings", limitSalesAdminWrite as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const body = settingsSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Give a short reason (5 to 300 characters) and what to change." });
  try {
    const before = await referralSettings(db);
    const data: Record<string, unknown> = { salesReferralsChangedAt: new Date(), salesReferralsChangedById: req.user!.id, salesReferralsReason: body.data.reason };
    if (body.data.enabled !== undefined) data.salesReferralsEnabled = body.data.enabled;
    if (body.data.monthlyCap !== undefined) data.salesReferralMonthlyCap = Math.round(body.data.monthlyCap);
    const lineChanges = Object.entries(body.data.lines || {}).filter(([, on]) => on !== undefined) as Array<[ReferralLine, boolean]>;
    for (const [line, on] of lineChanges) data[REFERRAL_LINE_COLUMNS[line]] = on;
    const changed = await db.systemSetting.updateMany({ where: { id: 1 }, data });
    if (changed.count !== 1) return res.status(503).json({ error: "Platform settings are missing. Nothing was changed." });
    await audit(req as any, "SALES_DISTRIBUTION_REFERRAL_SETTINGS", "SYSTEM_SETTING",
      { enabled: before.switchedOn, monthlyCap: before.monthlyCap, lines: before.lines },
      { enabled: body.data.enabled ?? before.switchedOn, monthlyCap: body.data.monthlyCap ?? before.monthlyCap, lines: { ...before.lines, ...Object.fromEntries(lineChanges) }, reason: body.data.reason }, 1);
    return res.json({ ok: true, settings: await referralSettings(db) });
  } catch (error) {
    return missingTables(res, error);
  }
}));

/** The public key from a property link or slug, for example https://www.nolsaf.com/public/properties/sea-view-ab12... */
function slugFromInput(raw: string): string {
  const value = raw.trim();
  try {
    const url = new URL(value);
    return decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() || "");
  } catch {
    return value.split("?")[0].split("/").filter(Boolean).pop() || value;
  }
}

router.get("/distribution/blocks", limitSalesAdminRead as any, asyncHandler(async (_req: AuthedRequest, res: Response) => {
  try {
    const rows = await db.salesPickBlock.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
    const props = rows.length ? await db.property.findMany({ where: { id: { in: rows.map((r: any) => r.propertyId) } }, select: { id: true, title: true, city: true, regionName: true } }) : [];
    const byId = new Map<number, any>(props.map((p: any) => [p.id, p]));
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      blocks: rows.map((r: any) => ({
        ref: propertyRef(r.propertyId),
        title: byId.get(r.propertyId)?.title || "Property",
        place: byId.get(r.propertyId)?.city || byId.get(r.propertyId)?.regionName || null,
        reason: r.reason,
        blockedAt: r.createdAt,
      })),
    });
  } catch (error) {
    return missingTables(res, error);
  }
}));

const blockSchema = z.object({
  property: z.string().trim().min(5).max(400),
  reason: z.string().trim().min(5).max(300).transform((v) => sanitizeText(v)),
}).strict();

router.post("/distribution/blocks", limitSalesAdminWrite as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const body = blockSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Paste the property link and give a short reason." });
  const key = extractPublicKeyFromSlug(slugFromInput(body.data.property));
  const property = key ? await db.property.findFirst({ where: { nrmsBookingKey: key }, select: { id: true, title: true } }) : null;
  if (!property) return res.status(404).json({ error: "No property matches that link." });
  try {
    await db.salesPickBlock.upsert({
      where: { propertyId: property.id },
      create: { propertyId: property.id, reason: body.data.reason, blockedById: req.user!.id },
      update: { reason: body.data.reason, blockedById: req.user!.id },
    });
    // Take it out of every collection now, so it no longer uses up anyone's picks.
    const affected = await db.salesPortfolioItem.findMany({ where: { propertyId: property.id, added: true }, select: { partnerId: true } });
    if (affected.length) {
      await db.salesPortfolioItem.updateMany({ where: { propertyId: property.id, added: true }, data: { added: false, addedAt: null, pinned: false } });
      const partners = await db.salesPartnerProfile.findMany({ where: { id: { in: affected.map((a: any) => a.partnerId) } }, select: { userId: true } });
      for (const p of partners) {
        await notifyUser(p.userId, "sales_pick_removed", { propertyTitle: property.title, reason: "NoLSAF no longer offers this stay as a pick." }).catch(() => undefined);
      }
    }
    await audit(req as any, "SALES_DISTRIBUTION_PICK_BLOCK", "PROPERTY", null, { reason: body.data.reason, removedFromCollections: affected.length }, property.id);
    return res.status(201).json({ ok: true, removedFromCollections: affected.length });
  } catch (error) {
    return missingTables(res, error);
  }
}));

router.post("/distribution/blocks/:ref/unblock", limitSalesAdminWrite as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  try {
    const rows = await db.salesPickBlock.findMany({ select: { id: true, propertyId: true, reason: true }, take: 5_000 });
    const propertyId = resolveAmong("property", req.params.ref, rows.map((r: any) => r.propertyId));
    if (!propertyId) return res.status(404).json({ error: "That property is not blocked." });
    const row = rows.find((r: any) => r.propertyId === propertyId);
    await db.salesPickBlock.delete({ where: { propertyId } });
    await audit(req as any, "SALES_DISTRIBUTION_PICK_UNBLOCK", "PROPERTY", { reason: row?.reason }, { unblocked: true }, propertyId);
    return res.json({ ok: true });
  } catch (error) {
    return missingTables(res, error);
  }
}));

router.get("/distribution/:agentCode/picks", limitSalesAdminRead as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const partner = await partnerByCode(req.params.agentCode);
  if (!partner) return res.status(404).json({ error: "Partner not found" });
  try {
    const items = await db.salesPortfolioItem.findMany({ where: { partnerId: partner.id, added: true }, orderBy: { addedAt: "asc" }, select: { propertyId: true, addedAt: true, pinned: true } });
    const ids = items.map((i: any) => i.propertyId);
    const [props, live] = await Promise.all([
      ids.length ? db.property.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, city: true, regionName: true, nrmsBookingKey: true } }) : [],
      livePickIds(db, partner.id),
    ]);
    const byId = new Map<number, any>(props.map((p: any) => [p.id, p]));
    const liveSet = new Set(live);
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      agentCode: partner.agentCode,
      picks: items.map((i: any) => {
        const p = byId.get(i.propertyId);
        return {
          ref: propertyRef(i.propertyId),
          title: p?.title || "Property",
          place: p?.city || p?.regionName || null,
          slug: p ? buildPropertySlug(String(p.title || ""), String(p.nrmsBookingKey || "")) : null,
          addedAt: i.addedAt,
          pinned: i.pinned,
          live: liveSet.has(i.propertyId),
        };
      }),
    });
  } catch (error) {
    return missingTables(res, error);
  }
}));

const removePickSchema = z.object({ reason: z.string().trim().min(5).max(300).transform((v) => sanitizeText(v)) }).strict();

router.post("/distribution/:agentCode/picks/:ref/remove", limitSalesAdminWrite as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const body = removePickSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Give a short reason (5 to 300 characters)." });
  const partner = await partnerByCode(req.params.agentCode);
  if (!partner) return res.status(404).json({ error: "Partner not found" });
  const items = await db.salesPortfolioItem.findMany({ where: { partnerId: partner.id, added: true }, select: { propertyId: true } });
  const propertyId = resolveAmong("property", req.params.ref, items.map((i: any) => i.propertyId));
  if (!propertyId) return res.status(404).json({ error: "Not one of this partner's picks" });
  await db.salesPortfolioItem.update({ where: { partnerId_propertyId: { partnerId: partner.id, propertyId } }, data: { added: false, addedAt: null, pinned: false } });
  const property = await db.property.findUnique({ where: { id: propertyId }, select: { title: true } });
  await audit(req as any, "SALES_DISTRIBUTION_PICK_ADMIN_REMOVE", "SALES_PARTNER", { propertyRef: propertyRef(propertyId) }, { reason: body.data.reason }, partner.id);
  await notifyUser(partner.userId, "sales_pick_removed", { propertyTitle: property?.title, reason: body.data.reason }).catch(() => undefined);
  return res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// Tours in collections (docs/SALES_DISTRIBUTION.md, Tours)
//
// GET  /api/admin/sales/distribution/:agentCode/tours          one partner's tours
// POST /api/admin/sales/distribution/:agentCode/tours/remove   { key, reason }
// GET  /api/admin/sales/distribution/tour-blocks               tours and operators kept out
// POST /api/admin/sales/distribution/tour-blocks               { tour (key or link), wholeOperator, reason }
// POST /api/admin/sales/distribution/tour-blocks/unblock       { key }
//
// Tours are named by "operatorPublicKey:packageId" (or the operator's public
// key alone for a whole-operator block): public keys, never row ids.
// ---------------------------------------------------------------------------

/** The package's name and the operator's name from any version of the profile, so a withdrawn package still has a name. */
function tourNames(operatorProfile: unknown, packageId: string): { title: string; operator: string } {
  const raw = operatorProfile && typeof operatorProfile === "object" && !Array.isArray(operatorProfile) ? operatorProfile as Record<string, any> : {};
  const versions = [approvedOperatorProfile(raw), raw.approvedSnapshot, raw].filter((v) => v && typeof v === "object") as Record<string, any>[];
  let title: string | null = null;
  let operator: string | null = null;
  for (const v of versions) {
    operator = operator || (v.companyName ? String(v.companyName) : null);
    if (!title && packageId) {
      const items = Array.isArray(v.packageItems) ? v.packageItems : [];
      const found = items.find((pkg: any, index: number) => String(pkg?.id ?? index) === packageId);
      if (found) title = String(found.name || found.title || "") || null;
    }
  }
  return { title: title || "Tour package", operator: operator || "Tour operator" };
}

router.get("/distribution/:agentCode/tours", limitSalesAdminRead as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const partner = await partnerByCode(req.params.agentCode);
  if (!partner) return res.status(404).json({ error: "Partner not found" });
  try {
    const rows = await db.salesPortfolioTour.findMany({ where: { partnerId: partner.id }, orderBy: { addedAt: "asc" }, take: 200 });
    const agents = rows.length ? await db.agent.findMany({
      where: { id: { in: [...new Set(rows.map((r: any) => r.operatorAgentId))] } },
      select: { id: true, publicKey: true, status: true, operatorProfile: true },
    }) : [];
    const byId = new Map<number, any>(agents.map((a: any) => [a.id, a]));
    const [live, blocks] = await Promise.all([liveCollectionTours(db, partner.id), tourBlocks(db)]);
    const liveSet = new Set(live.map((t) => `${t.agent.id}:${t.packageId}`));
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      agentCode: partner.agentCode,
      tours: rows.map((r: any) => {
        const agent = byId.get(r.operatorAgentId);
        const packageId = String(r.packageId);
        const names = tourNames(agent?.operatorProfile, packageId);
        const blocked = isTourBlocked(blocks, r.operatorAgentId, packageId);
        return {
          key: agent?.publicKey ? tourKey(agent.publicKey, packageId) : null,
          operatorKey: agent?.publicKey || null,
          ...names,
          addedAt: r.addedAt,
          live: liveSet.has(`${r.operatorAgentId}:${packageId}`),
          blocked: blocked ? (blocks.operators.has(r.operatorAgentId) ? "OPERATOR" : "TOUR") : null,
          href: agent?.publicKey ? tourPagePath(agent.publicKey, names.operator, packageId) : null,
        };
      }),
    });
  } catch (error) {
    return missingTables(res, error);
  }
}));

const removeTourSchema = z.object({
  key: z.string().trim().min(3).max(170),
  reason: z.string().trim().min(5).max(300).transform((v) => sanitizeText(v)),
}).strict();

router.post("/distribution/:agentCode/tours/remove", limitSalesAdminWrite as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const body = removeTourSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Give a short reason (5 to 300 characters)." });
  const ref = parseTourKey(body.data.key);
  if (!ref) return res.status(400).json({ error: "Choose a tour to remove" });
  const partner = await partnerByCode(req.params.agentCode);
  if (!partner) return res.status(404).json({ error: "Partner not found" });
  const agent = await db.agent.findFirst({ where: { publicKey: ref.operatorPublicKey }, select: { id: true, operatorProfile: true } });
  const removed = agent ? await db.salesPortfolioTour.deleteMany({ where: { partnerId: partner.id, operatorAgentId: agent.id, packageId: ref.packageId } }) : { count: 0 };
  if (!removed.count) return res.status(404).json({ error: "Not one of this partner's tours" });
  const { title } = tourNames(agent?.operatorProfile, ref.packageId);
  await audit(req as any, "SALES_DISTRIBUTION_TOUR_ADMIN_REMOVE", "SALES_PARTNER", { tour: body.data.key }, { reason: body.data.reason }, partner.id);
  await notifyUser(partner.userId, "sales_tour_removed", { tourTitle: title, reason: body.data.reason }).catch(() => undefined);
  return res.json({ ok: true });
}));

router.get("/distribution/tour-blocks", limitSalesAdminRead as any, asyncHandler(async (_req: AuthedRequest, res: Response) => {
  try {
    const rows = await db.salesTourBlock.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
    const agents = rows.length ? await db.agent.findMany({
      where: { id: { in: [...new Set(rows.map((r: any) => r.operatorAgentId))] } },
      select: { id: true, publicKey: true, operatorProfile: true },
    }) : [];
    const byId = new Map<number, any>(agents.map((a: any) => [a.id, a]));
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      blocks: rows.filter((r: any) => byId.get(r.operatorAgentId)?.publicKey).map((r: any) => {
        const agent = byId.get(r.operatorAgentId);
        const whole = String(r.packageId || "") === WHOLE_OPERATOR;
        const names = tourNames(agent.operatorProfile, String(r.packageId || ""));
        return {
          key: whole ? agent.publicKey : tourKey(agent.publicKey, String(r.packageId)),
          wholeOperator: whole,
          title: whole ? names.operator : names.title,
          operator: names.operator,
          reason: r.reason,
          blockedAt: r.createdAt,
        };
      }),
    });
  } catch (error) {
    return missingTables(res, error);
  }
}));

/** A tour key, or a tour link (?agentKey=...&packageId=...), into the operator key and package. */
function tourFromInput(raw: string): { operatorPublicKey: string; packageId: string | null } | null {
  const value = raw.trim();
  const key = parseTourKey(value);
  if (key) return key;
  try {
    const url = new URL(value);
    const operatorPublicKey = String(url.searchParams.get("agentKey") || "").trim().toLowerCase();
    if (!/^[a-z0-9]{20,40}$/.test(operatorPublicKey)) return null;
    const packageId = String(url.searchParams.get("packageId") || "").trim();
    return { operatorPublicKey, packageId: /^[A-Za-z0-9_-]{1,120}$/.test(packageId) ? packageId : null };
  } catch {
    return /^[a-z0-9]{20,40}$/i.test(value) ? { operatorPublicKey: value.toLowerCase(), packageId: null } : null;
  }
}

const tourBlockSchema = z.object({
  tour: z.string().trim().min(5).max(600),
  wholeOperator: z.boolean().optional().default(false),
  reason: z.string().trim().min(5).max(300).transform((v) => sanitizeText(v)),
}).strict();

router.post("/distribution/tour-blocks", limitSalesAdminWrite as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const body = tourBlockSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Paste the tour's link and give a short reason." });
  const target = tourFromInput(body.data.tour);
  if (!target) return res.status(404).json({ error: "No tour matches that link." });
  const wholeOperator = body.data.wholeOperator || !target.packageId;
  const agent = await db.agent.findFirst({ where: { publicKey: target.operatorPublicKey, operatorProfile: { not: null } }, select: { id: true, operatorProfile: true } });
  if (!agent) return res.status(404).json({ error: "No tour operator matches that link." });
  const packageId = wholeOperator ? WHOLE_OPERATOR : String(target.packageId);
  const names = tourNames(agent.operatorProfile, packageId);
  try {
    await db.salesTourBlock.upsert({
      where: { operatorAgentId_packageId: { operatorAgentId: agent.id, packageId } },
      create: { operatorAgentId: agent.id, packageId, reason: body.data.reason, blockedById: req.user!.id },
      update: { reason: body.data.reason, blockedById: req.user!.id },
    });
    // Take it out of every collection now, so it no longer uses up anyone's tours.
    const where = wholeOperator ? { operatorAgentId: agent.id } : { operatorAgentId: agent.id, packageId };
    const affected = await db.salesPortfolioTour.findMany({ where, select: { partnerId: true, packageId: true } });
    if (affected.length) {
      await db.salesPortfolioTour.deleteMany({ where });
      const partnerIds = [...new Set(affected.map((a: any) => a.partnerId))];
      const partners = await db.salesPartnerProfile.findMany({ where: { id: { in: partnerIds } }, select: { userId: true } });
      const tourTitle = wholeOperator ? `tours by ${names.operator}` : names.title;
      for (const p of partners) {
        await notifyUser(p.userId, "sales_tour_removed", { tourTitle, reason: "NoLSAF no longer offers this in collections." }).catch(() => undefined);
      }
    }
    await audit(req as any, "SALES_DISTRIBUTION_TOUR_BLOCK", "AGENT", null, {
      tour: wholeOperator ? target.operatorPublicKey : tourKey(target.operatorPublicKey, packageId), wholeOperator, reason: body.data.reason, removedFromCollections: affected.length,
    }, agent.id);
    return res.status(201).json({ ok: true, removedFromCollections: affected.length });
  } catch (error) {
    return missingTables(res, error);
  }
}));

const unblockTourSchema = z.object({ key: z.string().trim().min(5).max(170) }).strict();

router.post("/distribution/tour-blocks/unblock", limitSalesAdminWrite as any, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const body = unblockTourSchema.safeParse(req.body ?? {});
  const target = body.success ? tourFromInput(body.data.key) : null;
  if (!target) return res.status(400).json({ error: "Choose a block to lift" });
  const agent = await db.agent.findFirst({ where: { publicKey: target.operatorPublicKey }, select: { id: true } });
  if (!agent) return res.status(404).json({ error: "That tour is not blocked." });
  const packageId = target.packageId ?? WHOLE_OPERATOR;
  try {
    const row = await db.salesTourBlock.findUnique({ where: { operatorAgentId_packageId: { operatorAgentId: agent.id, packageId } }, select: { id: true, reason: true } });
    if (!row) return res.status(404).json({ error: "That tour is not blocked." });
    await db.salesTourBlock.delete({ where: { id: row.id } });
    await audit(req as any, "SALES_DISTRIBUTION_TOUR_UNBLOCK", "AGENT", { reason: row.reason, tour: body.data!.key }, { unblocked: true }, agent.id);
    return res.json({ ok: true });
  } catch (error) {
    return missingTables(res, error);
  }
}));

export default router;
