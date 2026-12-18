import crypto from "crypto";
import { Router, type ErrorRequestHandler, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { type AuthedRequest, blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { requireAdminFinanceGrant } from "../middleware/financeGrant.js";
import { limitSalesAdminRead, limitSalesAdminWrite } from "../middleware/rateLimit.js";
import { COMMISSION_STATUSES, COMMISSION_TYPES, PAYOUT_STATUSES, maskPayoutAccount } from "../lib/salesPartner.js";
import { recommendationsFor } from "../lib/salesRegions.js";
import { notifyUser } from "../lib/notifications.js";
import { CANCELLED_BOOKING_STATUSES, SETTLED_CANCELLATION_STATUSES } from "../lib/salesCommission.js";
import { sanitizeText } from "../lib/sanitize.js";
import { earningRef } from "../lib/salesReference.js";
import { customerBookingReference } from "../lib/customerBookingReference.js";
import { financeOverview, monthlyStatement, reconcilePayouts, statementCsv } from "../lib/salesFinanceOverview.js";
import {
  calculateSalesPayoutApproval,
  canApproveCommission,
  canReverseCommission,
  canTransitionSalesPayout,
  salesWithholdingTaxRate,
} from "../lib/salesFinance.js";
import { SalesWithdrawalError, clearSalesPayoutHold, placeSalesPayoutHold } from "../services/payouts/salesWithdrawal.js";

const router = Router();
const db = prisma as any;

/** Largest manual credit or debit, either way. Bigger corrections are split and each explained. */
export const MANUAL_ADJUSTMENT_MAX_TZS = 2_000_000;
/** Stay earnings whose booking can be cancelled after they are locked in a payout. */
const STAY_EARNING_TYPES = ["MARKETPLACE_BOOKING", "AGENCY_STAY", "DISTRIBUTION_REFERRAL"];

router.use(
  requireAuth as RequestHandler,
  requireRole("ADMIN") as RequestHandler,
  blockImpersonated as RequestHandler,
);

const idSchema = z.object({ id: z.coerce.number().int().positive() });
const reason = z.string().trim().min(5).max(300).transform(sanitizeText);
const actionSchema = z.object({ reason }).strict();
const commissionListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  status: z.enum(COMMISSION_STATUSES).optional(),
  type: z.enum(COMMISSION_TYPES).optional(),
  q: z.string().trim().max(120).optional(),
});
const payoutListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  status: z.enum(PAYOUT_STATUSES).optional(),
  q: z.string().trim().max(120).optional(),
});
const approvePayoutSchema = z.object({
  deductionAmount: z.coerce.number().finite().min(0).default(0),
  reason,
}).strict();
const adjustmentSchema = z.object({
  salesPartnerId: z.coerce.number().int().positive(),
  propertyId: z.coerce.number().int().positive().nullable().optional(),
  amount: z.coerce.number().finite()
    .refine((value) => value !== 0, "Amount cannot be zero")
    .refine((value) => Math.abs(value) <= MANUAL_ADJUSTMENT_MAX_TZS, `An adjustment can be at most TSh ${MANUAL_ADJUSTMENT_MAX_TZS.toLocaleString("en-US")} either way`),
  // Withdrawals only add up TZS, so any other currency would be stranded.
  currency: z.string().trim().transform((value) => value.toUpperCase()).refine((value) => value === "TZS", "Adjustments are in TZS only").optional().default("TZS"),
  reason,
}).strict();

class FinanceConflictError extends Error {}
class FinanceNotFoundError extends Error {}
class FinanceSelfDealingError extends Error {}

/**
 * No admin decides money for their own partner account: not approving it,
 * not crediting it, not paying it, not lifting its freeze. Recorded actions
 * are not enough on their own when one person holds every role.
 */
function assertNotSelf(req: AuthedRequest, partnerUserId: number | null | undefined) {
  if (partnerUserId != null && Number(partnerUserId) === Number(req.user!.id)) {
    throw new FinanceSelfDealingError("You cannot act on your own sales partner earnings or payouts. Ask another administrator.");
  }
}

function invalid(res: Response, parsed: { success: boolean; error?: any }) {
  if (parsed.success) return false;
  res.status(400).json({ error: parsed.error?.issues?.[0]?.message || "Invalid request" });
  return true;
}

function number(value: unknown) {
  return Number(value || 0);
}

const n2 = (value: number) => Math.round(value * 100) / 100;

function auditData(req: AuthedRequest, action: string, entity: string, entityId: number, beforeJson: any, afterJson: any) {
  return {
    actorId: req.user!.id,
    actorRole: req.user!.role || "ADMIN",
    action,
    entity,
    entityId,
    // req.ip honours the app's trust-proxy hops; the first X-Forwarded-For entry is whatever the caller wrote.
    ip: req.ip || req.socket.remoteAddress || null,
    ua: String(req.headers["user-agent"] || "") || null,
    beforeJson,
    afterJson,
  };
}

function publicPayout(row: any) {
  return {
    ...row,
    requestedAmount: number(row.requestedAmount),
    approvedAmount: row.approvedAmount == null ? null : number(row.approvedAmount),
    deductionAmount: number(row.deductionAmount),
    withholdingTaxRate: row.withholdingTaxRate == null ? null : number(row.withholdingTaxRate),
    withholdingTaxAmount: number(row.withholdingTaxAmount),
    netPaidAmount: row.netPaidAmount == null ? null : number(row.netPaidAmount),
    payoutAccount: maskPayoutAccount(row.payoutAccount),
  };
}

router.get("/commissions", limitSalesAdminRead, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const parsed = commissionListSchema.safeParse(req.query);
  if (invalid(res, parsed)) return;
  const { page, pageSize, status, type, q } = parsed.data!;
  const where: any = { ...(status ? { status } : {}), ...(type ? { type } : {}) };
  if (q) {
    where.OR = [
      { sourceKey: { contains: q } },
      { property: { is: { title: { contains: q } } } },
      { salesPartner: { is: { agentCode: { contains: q } } } },
    ];
  }
  const [total, commissions] = await Promise.all([
    db.salesCommission.count({ where }),
    db.salesCommission.findMany({
      where,
      orderBy: [{ earnedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        property: { select: { id: true, title: true } },
        salesPartner: { select: { id: true, agentCode: true, userId: true, user: { select: { name: true, email: true } } } },
        payoutItem: { select: { payoutId: true } },
      },
    }),
  ]);
  res.json({
    total,
    page,
    pageSize,
    commissions: commissions.map((row: any) => ({
      ...row,
      grossAmount: number(row.grossAmount),
      eligibleNetRevenue: number(row.eligibleNetRevenue),
      commissionRate: number(row.commissionRate),
      commissionAmount: number(row.commissionAmount),
    })),
  });
}));

/** GET /api/admin/sales/finance/overview: what NoLSAF owes, the last 6 months, who owes NoLSAF. */
router.get("/finance/overview", limitSalesAdminRead, asyncHandler(async (_req: AuthedRequest, res: Response) => {
  res.setHeader("Cache-Control", "no-store");
  const [overview, reconciliation] = await Promise.all([financeOverview(db), reconcilePayouts(db)]);
  res.json({ ...overview, reconciliation });
}));

/** GET /api/admin/sales/finance/statement?month=YYYY-MM[&format=csv]. The CSV is a recorded export. */
router.get("/finance/statement", limitSalesAdminRead, asyncHandler(async (req: AuthedRequest, res: Response) => {
  res.setHeader("Cache-Control", "no-store");
  const month = String(req.query.month || "");
  const statement = await monthlyStatement(db, month);
  if (!statement) return res.status(400).json({ error: "Choose a month as YYYY-MM" });
  if (req.query.format !== "csv") return res.json(statement);
  // A download of partner money leaves NoLSAF: it needs the finance code and is
  // recorded first. If the record cannot be written, nothing is exported.
  return requireAdminFinanceGrant(req as any, res, async () => {
    try {
      await db.auditLog.create({ data: auditData(req, "SALES_FINANCE_STATEMENT_EXPORT", "SALES_FINANCE", 0, null, { month, rows: statement.rows.length, format: "csv" }) });
    } catch {
      return res.status(503).json({ error: "The export could not be recorded, so it was not created. Try again." });
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="nolsaf-sales-statement-${month}.csv"`);
    return res.send(statementCsv(statement));
  });
}));

/** GET /api/admin/sales/commissions/:id/detail: calculation, source, payout and history. */
router.get("/commissions/:id/detail", limitSalesAdminRead, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const params = idSchema.safeParse(req.params);
  if (invalid(res, params)) return;
  const id = params.data!.id;
  const row = await db.salesCommission.findUnique({
    where: { id },
    include: {
      property: { select: { title: true } },
      salesPartner: { select: { agentCode: true, user: { select: { name: true, fullName: true } } } },
      contract: { select: { contractNumber: true } },
      payoutItem: { select: { payout: { select: { referenceNumber: true, status: true, requestedAt: true, paidAt: true } } } },
    },
  });
  if (!row) return res.status(404).json({ error: "Commission not found" });
  const [history, offsets, booking] = await Promise.all([
    db.auditLog.findMany({ where: { entity: "SALES_COMMISSION", entityId: id }, orderBy: { createdAt: "asc" }, take: 50, select: { action: true, actorId: true, actorRole: true, createdAt: true, afterJson: true } }),
    db.salesCommission.findMany({ where: { reversalOfId: id }, select: { status: true, commissionAmount: true, earnedAt: true } }),
    row.sourceBookingId
      ? db.booking.findUnique({ where: { id: row.sourceBookingId }, select: { status: true, checkIn: true, checkOut: true } }).catch(() => null)
      : null,
  ]);
  const actorIds = [...new Set(history.map((h: any) => h.actorId).filter(Boolean))];
  const actors = actorIds.length ? await db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, fullName: true } }) : [];
  const actorName = new Map<number, string>(actors.map((a: any) => [a.id, a.fullName || a.name || "Admin"]));
  res.json({
    commission: {
      id: row.id,
      reference: earningRef(row.id),
      type: row.type,
      status: row.status,
      partner: { agentCode: row.salesPartner?.agentCode, name: row.salesPartner?.user?.fullName || row.salesPartner?.user?.name || null },
      property: row.property?.title ?? null,
      contractNumber: row.contract?.contractNumber ?? null,
      description: row.description,
      currency: row.currency,
      grossAmount: number(row.grossAmount),
      taxAmount: number(row.taxAmount),
      processingFeeAmount: number(row.processingFeeAmount),
      refundAmount: number(row.refundAmount),
      discountAmount: number(row.discountAmount),
      eligibleNetRevenue: number(row.eligibleNetRevenue),
      commissionRate: number(row.commissionRate),
      commissionAmount: number(row.commissionAmount),
      earnedAt: row.earnedAt, eligibleAt: row.eligibleAt, approvedAt: row.approvedAt, availableAt: row.availableAt, paidAt: row.paidAt, reversedAt: row.reversedAt,
      reversalReason: row.reversalReason, adjustmentReason: row.adjustmentReason, heldReason: row.heldForReviewAt ? row.heldReason : null,
      booking: booking && row.sourceBookingId ? { reference: customerBookingReference(row.sourceBookingId), status: booking.status, checkIn: booking.checkIn, checkOut: booking.checkOut } : null,
      payout: row.payoutItem?.payout ?? null,
      offsets: offsets.map((o: any) => ({ status: o.status, amount: number(o.commissionAmount), at: o.earnedAt })),
    },
    history: history.map((h: any) => ({
      action: h.action,
      by: h.actorId ? actorName.get(h.actorId) || "Admin" : h.actorRole === "SYSTEM" ? "System" : h.actorRole || "System",
      at: h.createdAt,
      reason: (h.afterJson as any)?.reason ?? null,
    })),
  });
}));

/**
 * POST /api/admin/sales/commissions/approve-bulk  { ids: number[], reason }
 * One finance code, one reason, up to 100 eligible earnings. Each is approved
 * on its own (status-guarded and audited), so one that changed is skipped
 * without undoing the rest; the admin's own earnings are always skipped.
 */
router.post("/commissions/approve-bulk", limitSalesAdminWrite, requireAdminFinanceGrant, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ ids: z.array(z.coerce.number().int().positive()).min(1).max(100), reason }).strict().safeParse(req.body);
  if (invalid(res, parsed)) return;
  const ids = [...new Set(parsed.data!.ids)];
  const now = new Date();
  const approved: Array<{ id: number; userId: number; amount: number; currency: string; propertyName: string | null }> = [];
  const skipped: Array<{ id: number; reason: string }> = [];
  for (const id of ids) {
    const outcome = await db.$transaction(async (tx: any) => {
      const current = await tx.salesCommission.findUnique({
        where: { id },
        select: { status: true, commissionAmount: true, currency: true, salesPartner: { select: { userId: true } }, property: { select: { title: true } } },
      });
      if (!current) return { skip: "Not found" };
      if (Number(current.salesPartner?.userId) === Number(req.user!.id)) return { skip: "Your own earning" };
      if (!canApproveCommission(current.status)) return { skip: `Now ${String(current.status).toLowerCase()}` };
      const changed = await tx.salesCommission.updateMany({
        where: { id, status: "ELIGIBLE", payoutItem: null },
        data: { status: "AVAILABLE", approvedAt: now, approvedById: req.user!.id, availableAt: now },
      });
      if (changed.count !== 1) return { skip: "Changed by another request" };
      await tx.auditLog.create({
        data: auditData(req, "SALES_COMMISSION_APPROVE", "SALES_COMMISSION", id, { status: current.status }, { status: "AVAILABLE", approvedAt: now, reason: parsed.data!.reason, bulk: true }),
      });
      return { ok: current };
    });
    if ("skip" in outcome) skipped.push({ id, reason: outcome.skip as string });
    else approved.push({ id, userId: outcome.ok.salesPartner.userId, amount: number(outcome.ok.commissionAmount), currency: outcome.ok.currency, propertyName: outcome.ok.property?.title ?? null });
  }
  for (const item of approved) {
    await notifyUser(item.userId, "sales_partner_commission_available", { commissionRef: earningRef(item.id), amount: item.amount, currency: item.currency, propertyName: item.propertyName }).catch(() => {});
  }
  res.json({ ok: true, approved: approved.length, total: n2(approved.reduce((s, a) => s + a.amount, 0)), skipped });
}));

router.post("/commissions/:id/approve", limitSalesAdminWrite, requireAdminFinanceGrant, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const params = idSchema.safeParse(req.params);
  const parsed = actionSchema.safeParse(req.body);
  if (invalid(res, params) || invalid(res, parsed)) return;
  const id = params.data!.id;
  const now = new Date();
  const result = await db.$transaction(async (tx: any) => {
    const current = await tx.salesCommission.findUnique({
      where: { id },
      include: { salesPartner: { select: { userId: true } }, property: { select: { title: true } } },
    });
    if (!current) throw new FinanceNotFoundError("Commission not found");
    assertNotSelf(req, current.salesPartner?.userId);
    if (!canApproveCommission(current.status)) throw new FinanceConflictError("Only an ELIGIBLE commission can be approved");
    const changed = await tx.salesCommission.updateMany({
      where: { id, status: "ELIGIBLE", payoutItem: null },
      data: { status: "AVAILABLE", approvedAt: now, approvedById: req.user!.id, availableAt: now },
    });
    if (changed.count !== 1) throw new FinanceConflictError("Commission was changed or locked by another request");
    await tx.auditLog.create({
      data: auditData(req, "SALES_COMMISSION_APPROVE", "SALES_COMMISSION", id,
        { status: current.status },
        { status: "AVAILABLE", approvedAt: now, reason: parsed.data!.reason }),
    });
    return current;
  });
  await notifyUser(result.salesPartner.userId, "sales_partner_commission_available", {
    commissionRef: earningRef(id),
    amount: number(result.commissionAmount),
    currency: result.currency,
    propertyName: result.property?.title,
  }).catch(() => {});
  res.json({ ok: true, commission: { id, status: "AVAILABLE", availableAt: now } });
}));

router.post("/commissions/:id/reverse", limitSalesAdminWrite, requireAdminFinanceGrant, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const params = idSchema.safeParse(req.params);
  const parsed = actionSchema.safeParse(req.body);
  if (invalid(res, params) || invalid(res, parsed)) return;
  const id = params.data!.id;
  const now = new Date();
  const result = await db.$transaction(async (tx: any) => {
    const current = await tx.salesCommission.findUnique({
      where: { id },
      include: {
        payoutItem: { include: { payout: { select: { status: true } } } },
        salesPartner: { select: { userId: true } },
      },
    });
    if (!current) throw new FinanceNotFoundError("Commission not found");
    const lockedPayoutStatus = current.payoutItem?.payout.status || null;
    if (!canReverseCommission(current.status, lockedPayoutStatus)) {
      if (["REVERSED", "CANCELLED"].includes(current.status)) throw new FinanceConflictError("Commission is already reversed or cancelled");
      throw new FinanceConflictError("Commission is locked in an active payout request");
    }
    const changed = await tx.salesCommission.updateMany({
      where: {
        id,
        status: current.status,
        ...(current.status === "PAID" ? {} : { payoutItem: null }),
      },
      data: { status: "REVERSED", reversedAt: now, reversalReason: parsed.data!.reason },
    });
    if (changed.count !== 1) throw new FinanceConflictError("Commission was changed by another request");
    let adjustmentId: number | null = null;
    if (current.status === "PAID") {
      const adjustment = await tx.salesCommission.create({
        data: {
          salesPartnerId: current.salesPartnerId,
          propertyId: current.propertyId,
          attributionId: current.attributionId,
          contractId: current.contractId,
          type: "MANUAL_ADJUSTMENT",
          status: "AVAILABLE",
          sourceKey: `ADJUSTMENT:REVERSAL-${current.id}`,
          grossAmount: 0,
          taxAmount: 0,
          processingFeeAmount: 0,
          refundAmount: 0,
          discountAmount: 0,
          eligibleNetRevenue: -Math.abs(number(current.eligibleNetRevenue)),
          commissionRate: current.commissionRate,
          commissionAmount: -Math.abs(number(current.commissionAmount)),
          currency: current.currency,
          description: `Reversal offset for paid commission #${current.id}`,
          earnedAt: now,
          eligibleAt: now,
          approvedAt: now,
          approvedById: req.user!.id,
          availableAt: now,
          reversalOfId: current.id,
          adjustmentReason: parsed.data!.reason,
        },
      });
      adjustmentId = adjustment.id;
    }
    await tx.auditLog.create({
      data: auditData(req, "SALES_COMMISSION_REVERSE", "SALES_COMMISSION", id,
        { status: current.status, commissionAmount: current.commissionAmount },
        { status: "REVERSED", reversedAt: now, adjustmentId, reason: parsed.data!.reason }),
    });
    return { current, adjustmentId };
  });
  await notifyUser(result.current.salesPartner.userId, "sales_partner_commission_reversed", {
    // The earning reference stops the worker's sweep (lib/salesEarningNotices.ts) repeating this alert.
    commissionRef: earningRef(id),
    amount: number(result.current.commissionAmount),
    currency: result.current.currency,
    reason: parsed.data!.reason,
  }).catch(() => {});
  res.json({ ok: true, commission: { id, status: "REVERSED", reversedAt: now }, adjustmentId: result.adjustmentId });
}));

router.post("/commissions/adjustments", limitSalesAdminWrite, requireAdminFinanceGrant, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const parsed = adjustmentSchema.safeParse(req.body);
  if (invalid(res, parsed)) return;
  const input = parsed.data!;
  const now = new Date();
  const adjustment = await db.$transaction(async (tx: any) => {
    const partner = await tx.salesPartnerProfile.findUnique({
      where: { id: input.salesPartnerId },
      select: {
        id: true,
        status: true,
        userId: true,
        contracts: {
          where: { status: { in: ["ACTIVE", "EXPIRING"] }, startsAt: { lte: now }, expiresAt: { gt: now } },
          orderBy: { expiresAt: "desc" },
          take: 1,
          select: { id: true },
        },
      },
    });
    if (!partner) throw new FinanceNotFoundError("Sales partner not found");
    assertNotSelf(req, partner.userId);
    if (partner.status !== "ACTIVE" || !partner.contracts[0]) throw new FinanceConflictError("Partner has no active earning contract");
    if (input.propertyId) {
      const attributed = await tx.propertySalesAttribution.findFirst({
        where: { propertyId: input.propertyId, salesPartnerId: partner.id },
        select: { id: true },
      });
      if (!attributed) throw new FinanceConflictError("Property is not attributed to this partner");
    }
    const created = await tx.salesCommission.create({
      data: {
        salesPartnerId: partner.id,
        propertyId: input.propertyId || null,
        contractId: partner.contracts[0].id,
        type: "MANUAL_ADJUSTMENT",
        status: "AVAILABLE",
        sourceKey: `ADJUSTMENT:${crypto.randomUUID()}`,
        grossAmount: 0,
        taxAmount: 0,
        processingFeeAmount: 0,
        refundAmount: 0,
        discountAmount: 0,
        eligibleNetRevenue: input.amount,
        commissionRate: 0,
        commissionAmount: input.amount,
        currency: input.currency,
        description: input.reason,
        earnedAt: now,
        eligibleAt: now,
        approvedAt: now,
        approvedById: req.user!.id,
        availableAt: now,
        adjustmentReason: input.reason,
      },
    });
    await tx.auditLog.create({
      data: auditData(req, "SALES_COMMISSION_ADJUSTMENT", "SALES_COMMISSION", created.id, null, {
        salesPartnerId: partner.id,
        propertyId: input.propertyId || null,
        amount: input.amount,
        currency: input.currency,
        reason: input.reason,
      }),
    });
    return { created, partnerUserId: partner.userId };
  });
  // The partner always hears about money added to or taken from their balance.
  await notifyUser(adjustment.partnerUserId, "sales_partner_adjustment", {
    commissionRef: earningRef(adjustment.created.id),
    amount: input.amount,
    currency: input.currency,
    reason: input.reason,
    href: "/sales/earnings",
  }).catch(() => {});
  res.status(201).json({ commission: { id: adjustment.created.id, status: adjustment.created.status, amount: number(adjustment.created.commissionAmount) } });
}));

router.get("/payouts", limitSalesAdminRead, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const parsed = payoutListSchema.safeParse(req.query);
  if (invalid(res, parsed)) return;
  const { page, pageSize, status, q } = parsed.data!;
  const where: any = { ...(status ? { status } : {}) };
  if (q) {
    where.OR = [
      { referenceNumber: { contains: q } },
      { salesPartner: { is: { agentCode: { contains: q } } } },
      { salesPartner: { is: { user: { is: { name: { contains: q } } } } } },
    ];
  }
  const [total, payouts] = await Promise.all([
    db.salesPayoutRequest.count({ where }),
    db.salesPayoutRequest.findMany({
      where,
      orderBy: { requestedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        salesPartner: {
          select: {
            id: true, agentCode: true, userId: true, payoutHoldAt: true, payoutHoldReason: true, withdrawalOtpLockedAt: true,
            user: { select: { name: true, email: true } },
          },
        },
        _count: { select: { items: true } },
      },
    }),
  ]);
  // A Regional lead's recommendation is advice for the reviewer, never an approval.
  const recommended = await recommendationsFor(db, "SALES_PAYOUT", payouts.map((p: any) => p.id));
  // The rate the next approval will apply, so the review screen previews the
  // same net figure the server will record.
  res.json({
    total, page, pageSize,
    payouts: payouts.map((p: any) => ({ ...publicPayout(p), regionalRecommendation: recommended.get(p.id) ?? null })),
    withholdingTaxRate: salesWithholdingTaxRate(),
  });
}));

/** Partners whose withdrawals are frozen, newest first. */
router.get("/payout-holds", limitSalesAdminRead, asyncHandler(async (_req: AuthedRequest, res: Response) => {
  const partners = await db.salesPartnerProfile.findMany({
    where: { OR: [{ payoutHoldAt: { not: null } }, { withdrawalOtpLockedAt: { not: null } }] },
    orderBy: { payoutHoldAt: "desc" },
    take: 100,
    select: {
      id: true, agentCode: true, region: true, payoutHoldAt: true, payoutHoldReason: true, payoutHoldFlags: true, withdrawalOtpLockedAt: true,
      user: { select: { name: true } },
    },
  });
  res.json({ partners });
}));

/** Freeze a partner's withdrawals by hand. */
router.post("/payout-holds/:id", limitSalesAdminWrite, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const params = idSchema.safeParse(req.params);
  const parsed = actionSchema.safeParse(req.body);
  if (invalid(res, params) || invalid(res, parsed)) return;
  try {
    await placeSalesPayoutHold(params.data!.id, req.user!.id, parsed.data!.reason);
  } catch (error) {
    if (error instanceof SalesWithdrawalError) return res.status(error.httpStatus).json({ error: error.message, code: error.code });
    throw error;
  }
  res.json({ ok: true });
}));

/** Lift a freeze (and a wrong-code lock). Loosens a payout control, so it needs the finance code. */
router.post("/payout-holds/:id/clear", limitSalesAdminWrite, requireAdminFinanceGrant, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const params = idSchema.safeParse(req.params);
  const parsed = actionSchema.safeParse(req.body);
  if (invalid(res, params) || invalid(res, parsed)) return;
  const held = await db.salesPartnerProfile.findUnique({ where: { id: params.data!.id }, select: { userId: true } });
  assertNotSelf(req, held?.userId);
  try {
    await clearSalesPayoutHold(params.data!.id, req.user!.id, parsed.data!.reason);
  } catch (error) {
    if (error instanceof SalesWithdrawalError) return res.status(error.httpStatus).json({ error: error.message, code: error.code });
    throw error;
  }
  res.json({ ok: true });
}));

router.post("/payouts/:id/approve", limitSalesAdminWrite, requireAdminFinanceGrant, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const params = idSchema.safeParse(req.params);
  const parsed = approvePayoutSchema.safeParse(req.body);
  if (invalid(res, params) || invalid(res, parsed)) return;
  const id = params.data!.id;
  const input = parsed.data!;
  const now = new Date();
  const payout = await db.$transaction(async (tx: any) => {
    const current = await tx.salesPayoutRequest.findUnique({
      where: { id },
      include: { items: true, salesPartner: { select: { userId: true } } },
    });
    if (!current) throw new FinanceNotFoundError("Payout request not found");
    assertNotSelf(req, current.salesPartner?.userId);
    if (!canTransitionSalesPayout(current.status, "APPROVED")) throw new FinanceConflictError("Payout cannot be approved in its current state");
    if (!current.items.length) throw new FinanceConflictError("Payout has no locked earnings");
    // Never pay out commission on a stay that was cancelled or refunded after the
    // partner requested this payout (every stay earning, not only marketplace:
    // the reversal sweep skips earnings already locked in a payout).
    const lockedBookingCommissions = await tx.salesCommission.findMany({
      where: {
        id: { in: current.items.map((item: any) => item.commissionId) },
        type: { in: STAY_EARNING_TYPES },
        sourceBookingId: { not: null },
      },
      select: { id: true, sourceBookingId: true },
    });
    if (lockedBookingCommissions.length) {
      const cancelled = await tx.booking.findFirst({
        where: {
          id: { in: lockedBookingCommissions.map((c: any) => c.sourceBookingId) },
          OR: [
            { status: { in: CANCELLED_BOOKING_STATUSES } },
            { cancellationRequests: { some: { status: { in: SETTLED_CANCELLATION_STATUSES } } } },
          ],
        },
        select: { id: true },
      });
      if (cancelled) {
        throw new FinanceConflictError("A stay in this payout was cancelled or refunded. Reject this payout so the partner can request again without it.");
      }
    }
    let amounts;
    try {
      amounts = calculateSalesPayoutApproval(number(current.requestedAmount), input.deductionAmount, salesWithholdingTaxRate());
    } catch {
      throw new FinanceConflictError("Deduction must be less than the requested amount");
    }
    const { approvedAmount, netPaidAmount, withholdingTaxRate, withholdingTaxAmount } = amounts;
    const changed = await tx.salesPayoutRequest.updateMany({
      where: { id, status: { in: ["REQUESTED", "UNDER_REVIEW"] } },
      data: {
        status: "APPROVED",
        reviewedAt: now,
        approvedAt: now,
        reviewedById: req.user!.id,
        approvedAmount,
        deductionAmount: input.deductionAmount,
        withholdingTaxRate: withholdingTaxRate > 0 ? withholdingTaxRate : null,
        withholdingTaxAmount,
        netPaidAmount,
        adminNotes: input.reason,
      },
    });
    if (changed.count !== 1) throw new FinanceConflictError("Payout was changed by another administrator");
    await tx.auditLog.create({ data: auditData(req, "SALES_PAYOUT_APPROVE", "SALES_PAYOUT_REQUEST", id,
      { status: current.status, requestedAmount: current.requestedAmount },
      { status: "APPROVED", approvedAmount, deductionAmount: input.deductionAmount, withholdingTaxRate, withholdingTaxAmount, netPaidAmount, reason: input.reason }) });
    return { ...current, approvedAmount, deductionAmount: input.deductionAmount, withholdingTaxAmount, netPaidAmount };
  });
  await notifyUser(payout.salesPartner.userId, "sales_partner_payout_approved", {
    referenceNumber: payout.referenceNumber,
    amount: payout.netPaidAmount,
    currency: payout.currency,
  }).catch(() => {});
  res.json({ ok: true, payout: { id, status: "APPROVED", withholdingTaxAmount: payout.withholdingTaxAmount, netPaidAmount: payout.netPaidAmount } });
}));

router.post("/payouts/:id/reject", limitSalesAdminWrite, requireAdminFinanceGrant, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const params = idSchema.safeParse(req.params);
  const parsed = actionSchema.safeParse(req.body);
  if (invalid(res, params) || invalid(res, parsed)) return;
  const id = params.data!.id;
  const now = new Date();
  const payout = await db.$transaction(async (tx: any) => {
    const current = await tx.salesPayoutRequest.findUnique({
      where: { id },
      include: { items: { select: { commissionId: true } }, salesPartner: { select: { userId: true } } },
    });
    if (!current) throw new FinanceNotFoundError("Payout request not found");
    if (!canTransitionSalesPayout(current.status, "REJECTED")) throw new FinanceConflictError("Payout cannot be rejected in its current state");
    const changed = await tx.salesPayoutRequest.updateMany({
      where: { id, status: { in: ["REQUESTED", "UNDER_REVIEW"] } },
      data: { status: "REJECTED", reviewedAt: now, rejectedAt: now, reviewedById: req.user!.id, rejectionReason: parsed.data!.reason },
    });
    if (changed.count !== 1) throw new FinanceConflictError("Payout was changed by another administrator");
    await tx.salesPayoutItem.deleteMany({ where: { payoutId: id } });
    await tx.auditLog.create({ data: auditData(req, "SALES_PAYOUT_REJECT", "SALES_PAYOUT_REQUEST", id,
      { status: current.status, commissionIds: current.items.map((item: any) => item.commissionId) },
      { status: "REJECTED", reason: parsed.data!.reason }) });
    return current;
  });
  await notifyUser(payout.salesPartner.userId, "sales_partner_payout_rejected", {
    referenceNumber: payout.referenceNumber,
    reason: parsed.data!.reason,
  }).catch(() => {});
  res.json({ ok: true, payout: { id, status: "REJECTED" } });
}));

// POST /payouts/:id/processing and /payouts/:id/paid (the manual arm) were
// retired — sales partner payouts are now paid exclusively through the
// AzamPay Disbursement ledger (services/payouts/ledger.ts), reached once a
// payout request is APPROVED. See admin.disbursements.ts. The write-back in
// ledger.ts sets SalesPayoutRequest.status = "PAID" and the linked
// SalesCommission rows to "PAID" once AzamPay confirms.

const financeErrorHandler: ErrorRequestHandler = (error: any, _req, res, next) => {
  if (error instanceof FinanceSelfDealingError) {
    res.status(403).json({ error: error.message, code: "SELF_DEALING" });
    return;
  }
  if (error instanceof FinanceNotFoundError) {
    res.status(404).json({ error: error.message });
    return;
  }
  if (error instanceof FinanceConflictError || error?.code === "P2002") {
    res.status(409).json({ error: error instanceof FinanceConflictError ? error.message : "A conflicting finance record already exists" });
    return;
  }
  next(error);
};
router.use(financeErrorHandler);

export default router;
