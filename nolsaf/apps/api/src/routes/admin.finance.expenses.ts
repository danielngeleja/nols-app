import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { requireAdminFinanceGrant } from "../middleware/financeGrant.js";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { DEFAULT_GATEWAY_FEE_RATES, FEE_CHANNELS, gatewayFeeRates, normalizeFeeRates } from "../lib/gatewayFees.js";
import { auditOrThrow } from "../lib/audit.js";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_KEYS, REVENUE_STREAMS } from "../lib/platformMargin.js";
import { getFxRates } from "../lib/fx.js";
import { ExpenseRateError, expenseTzs, lockExpenseRate } from "../lib/expenseFx.js";

/**
 * NoLSAF's expense ledger (platform_expense), the cost side of the margin on
 * /admin/finance.
 *
 * - ADMIN with the finance verification grant, like the rest of finance.
 * - Writes are blocked for impersonated sessions and rate limited.
 * - Append-only: an entry is corrected by reversing it (a negative row that
 *   points back at the original), never edited or deleted.
 * - Every write is recorded in the audit log in the same transaction.
 */
export const router = Router();
router.use(requireAuth as unknown as RequestHandler, requireRole("ADMIN") as unknown as RequestHandler, requireAdminFinanceGrant as unknown as RequestHandler);

const writeLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: any) => (req?.user?.id ? `finance-expenses:${String(req.user.id)}` : req.ip || "unknown"),
  message: { error: "Too many changes. Please wait a minute and try again." },
});

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A YYYY-MM-DD calendar day in East Africa Time. */
const eatDay = (day: string, end = false) => new Date(`${day}T${end ? "23:59:59.999" : "00:00:00.000"}+03:00`);
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

function serialize(row: any) {
  return {
    id: row.id,
    category: row.category,
    description: row.description,
    vendor: row.vendor,
    reference: row.reference,
    amount: n(row.amount),
    currency: row.currency,
    fxTzsPerUnit: row.fxTzsPerUnit == null ? null : n(row.fxTzsPerUnit),
    fxCapturedAt: row.fxCapturedAt ?? null,
    tzsAmount: row.tzsAmount == null ? null : n(row.tzsAmount),
    incurredAt: row.incurredAt,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    stream: row.stream,
    origin: row.origin,
    note: row.note,
    reversedAt: row.reversedAt,
    reversesExpenseId: row.reversesExpenseId,
    createdAt: row.createdAt,
  };
}

/** GET / ?from=YYYY-MM-DD&to=YYYY-MM-DD&category=&page=&pageSize= */
router.get("/", async (req, res) => {
  try {
    const q = req.query as Record<string, string | undefined>;
    const where: any = {};
    const from = q.from && DAY.test(q.from) ? eatDay(q.from) : null;
    const to = q.to && DAY.test(q.to) ? eatDay(q.to, true) : null;
    if (from || to) where.incurredAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    if (q.category && EXPENSE_CATEGORY_KEYS.has(q.category)) where.category = q.category;
    const page = Math.max(1, Math.floor(n(q.page) || 1));
    const pageSize = Math.min(100, Math.max(1, Math.floor(n(q.pageSize) || 25)));

    const [items, total, byCategory, unlockedByCategory, setting, fx] = await Promise.all([
      prisma.platformExpense.findMany({ where, orderBy: [{ incurredAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
      prisma.platformExpense.count({ where }),
      prisma.platformExpense.groupBy({ by: ["category", "currency"], where, _sum: { amount: true, tzsAmount: true } }),
      // Old USD rows with no locked rate: valued at the live rate and flagged.
      prisma.platformExpense.groupBy({ by: ["category", "currency"], where: { ...where, tzsAmount: null }, _sum: { amount: true }, _count: { _all: true } }),
      gatewayFeeRates(),
      getFxRates(),
    ]);

    // One TZS figure per category, the same rule as the margin (lib/platformMargin.ts).
    const tzsByCategory = new Map<string, number>();
    for (const row of byCategory) tzsByCategory.set(row.category, (tzsByCategory.get(row.category) ?? 0) + n(row._sum.tzsAmount));
    let unlockedCount = 0;
    for (const row of unlockedByCategory) {
      const { tzs } = expenseTzs({ amount: row._sum.amount, currency: row.currency, tzsAmount: null }, fx.tzsPerUnit);
      tzsByCategory.set(row.category, (tzsByCategory.get(row.category) ?? 0) + tzs);
      unlockedCount += row._count._all;
    }

    res.json({
      items: items.map(serialize),
      total,
      page,
      pageSize,
      totals: byCategory.map((row) => ({ category: row.category, currency: row.currency, amount: n(row._sum.amount) })),
      totalsTzs: [...tzsByCategory.entries()].map(([category, amount]) => ({ category, amount: Math.round(amount * 100) / 100 })),
      unlockedCount,
      fxTzsPerUnit: { USD: fx.tzsPerUnit.USD },
      categories: EXPENSE_CATEGORIES,
      streams: REVENUE_STREAMS,
      gatewayFeeRates: setting,
      feeChannels: FEE_CHANNELS,
    });
  } catch (err: any) {
    console.error("GET /admin/finance/expenses error:", err?.message || err);
    res.status(500).json({ error: "Could not load expenses" });
  }
});

const createSchema = z
  .object({
    category: z.string().refine((v) => EXPENSE_CATEGORY_KEYS.has(v), "Pick a category"),
    description: z.string().trim().min(3, "Describe the expense").max(300),
    amount: z.coerce.number().positive("Enter an amount above zero").max(1_000_000_000_000),
    currency: z.enum(["TZS", "USD"]).default("TZS"),
    /** TZS per 1 USD, as the bank charged it. Omitted = the rate in force today. */
    fxTzsPerUnit: z.coerce.number().positive().optional().nullable(),
    incurredOn: z.string().regex(DAY, "Pick the date of the cost"),
    periodStart: z.string().regex(DAY).optional().nullable(),
    periodEnd: z.string().regex(DAY).optional().nullable(),
    vendor: z.string().trim().max(120).optional().nullable(),
    reference: z.string().trim().max(120).optional().nullable(),
    stream: z.enum(REVENUE_STREAMS).optional().nullable(),
    note: z.string().trim().max(500).optional().nullable(),
  })
  .refine((v) => !v.periodStart || !v.periodEnd || v.periodStart <= v.periodEnd, { message: "The period ends before it starts", path: ["periodEnd"] });

/** POST / record an expense */
router.post("/", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = createSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid expense" });
  const v = parsed.data;
  const incurredAt = eatDay(v.incurredOn);
  if (incurredAt.getTime() > Date.now() + 86_400_000) return res.status(400).json({ error: "The cost date cannot be in the future" });
  const adminId = Number((req as any).user?.id);
  let locked;
  try {
    locked = await lockExpenseRate(v.amount, v.currency, v.currency === "TZS" ? null : v.fxTzsPerUnit ?? null);
  } catch (err) {
    if (err instanceof ExpenseRateError) return res.status(400).json({ error: err.message });
    throw err;
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.platformExpense.create({
        data: {
          category: v.category,
          description: v.description,
          amount: v.amount.toFixed(2) as any,
          currency: v.currency,
          fxTzsPerUnit: locked.fxTzsPerUnit.toFixed(6) as any,
          fxCapturedAt: locked.fxCapturedAt,
          tzsAmount: locked.tzsAmount.toFixed(2) as any,
          incurredAt,
          periodStart: v.periodStart ? eatDay(v.periodStart) : null,
          periodEnd: v.periodEnd ? eatDay(v.periodEnd, true) : null,
          vendor: v.vendor || null,
          reference: v.reference || null,
          stream: v.stream || null,
          note: v.note || null,
          origin: "MANUAL",
          recordedById: Number.isInteger(adminId) ? adminId : null,
        },
      });
      await auditOrThrow(tx as any, req, "PLATFORM_EXPENSE_RECORDED", `PLATFORM_EXPENSE:${row.id}`, null, serialize(row), row.id);
      return row;
    });
    res.status(201).json({ ok: true, expense: serialize(created) });
  } catch (err: any) {
    console.error("POST /admin/finance/expenses error:", err?.message || err);
    res.status(500).json({ error: "The expense was not recorded. Please try again." });
  }
});

const reverseSchema = z.object({ reason: z.string().trim().min(3, "Say why it is being reversed").max(300) });

/** POST /:id/reverse  correct a mistaken entry with a reversing row */
router.post("/:id(\\d+)/reverse", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = reverseSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "A reason is required" });
  const id = Number(req.params.id);
  const adminId = Number((req as any).user?.id);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const original = await tx.platformExpense.findUnique({ where: { id } });
      if (!original) return { status: 404 as const, error: "Expense not found" };
      if (original.reversesExpenseId) return { status: 409 as const, error: "A reversing entry cannot itself be reversed" };
      // Conditional claim: only one reversal can ever succeed.
      const claimed = await tx.platformExpense.updateMany({ where: { id, reversedAt: null }, data: { reversedAt: new Date() } });
      if (claimed.count !== 1) return { status: 409 as const, error: "This expense has already been reversed" };
      const reversal = await tx.platformExpense.create({
        data: {
          category: original.category,
          description: `Reversal: ${original.description}`.slice(0, 300),
          vendor: original.vendor,
          reference: original.reference,
          amount: (-n(original.amount)).toFixed(2) as any,
          currency: original.currency,
          // The reversal undoes exactly what was booked, at the same locked rate.
          fxTzsPerUnit: original.fxTzsPerUnit,
          fxCapturedAt: original.fxCapturedAt,
          tzsAmount: original.tzsAmount == null ? null : ((-n(original.tzsAmount)).toFixed(2) as any),
          incurredAt: original.incurredAt,
          periodStart: original.periodStart,
          periodEnd: original.periodEnd,
          stream: original.stream,
          origin: "MANUAL",
          recordedById: Number.isInteger(adminId) ? adminId : null,
          note: parsed.data.reason,
          reversesExpenseId: original.id,
        },
      });
      await auditOrThrow(tx as any, req, "PLATFORM_EXPENSE_REVERSED", `PLATFORM_EXPENSE:${original.id}`, serialize(original), { reversalId: reversal.id, reason: parsed.data.reason }, original.id);
      return { status: 200 as const, reversal };
    });
    if (result.status !== 200) return res.status(result.status).json({ error: result.error });
    res.json({ ok: true, reversal: serialize(result.reversal) });
  } catch (err: any) {
    console.error("POST /admin/finance/expenses/:id/reverse error:", err?.message || err);
    res.status(500).json({ error: "The expense was not reversed. Please try again." });
  }
});

const lockSchema = z.object({
  fxTzsPerUnit: z.coerce.number().positive("Enter the rate the bank charged"),
  reason: z.string().trim().min(3, "Say where the rate comes from").max(300),
});

/**
 * POST /:id/lock-rate  lock the TZS value of a foreign-currency entry recorded
 * before rates were locked at entry. Once only: a locked rate is never changed
 * (a wrong one is corrected by reversing the entry and recording it again).
 */
router.post("/:id(\\d+)/lock-rate", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = lockSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid rate" });
  const id = Number(req.params.id);

  try {
    const original = await prisma.platformExpense.findUnique({ where: { id } });
    if (!original) return res.status(404).json({ error: "Expense not found" });
    if (original.tzsAmount != null) return res.status(409).json({ error: "This entry's rate is already locked" });
    if (original.currency === "TZS") return res.status(409).json({ error: "TZS entries need no rate" });
    let locked;
    try {
      locked = await lockExpenseRate(n(original.amount), original.currency, parsed.data.fxTzsPerUnit);
    } catch (err) {
      if (err instanceof ExpenseRateError) return res.status(400).json({ error: err.message });
      throw err;
    }

    const result = await prisma.$transaction(async (tx) => {
      // Conditional claim: the rate can be locked only once.
      const claimed = await tx.platformExpense.updateMany({
        where: { id, tzsAmount: null },
        data: { fxTzsPerUnit: locked.fxTzsPerUnit.toFixed(6) as any, fxCapturedAt: locked.fxCapturedAt, tzsAmount: locked.tzsAmount.toFixed(2) as any },
      });
      if (claimed.count !== 1) return null;
      // Its reversal, if any, undoes the same TZS value.
      await tx.platformExpense.updateMany({
        where: { reversesExpenseId: id, tzsAmount: null },
        data: { fxTzsPerUnit: locked.fxTzsPerUnit.toFixed(6) as any, fxCapturedAt: locked.fxCapturedAt, tzsAmount: (-locked.tzsAmount).toFixed(2) as any },
      });
      const row = await tx.platformExpense.findUnique({ where: { id } });
      await auditOrThrow(tx as any, req, "PLATFORM_EXPENSE_RATE_LOCKED", `PLATFORM_EXPENSE:${id}`, serialize(original), { fxTzsPerUnit: locked.fxTzsPerUnit, tzsAmount: locked.tzsAmount, reason: parsed.data.reason }, id);
      return row;
    });
    if (!result) return res.status(409).json({ error: "This entry's rate is already locked" });
    res.json({ ok: true, expense: serialize(result) });
  } catch (err: any) {
    console.error("POST /admin/finance/expenses/:id/lock-rate error:", err?.message || err);
    res.status(500).json({ error: "The rate was not locked. Please try again." });
  }
});

const rate = z.coerce.number().min(0, "Rates cannot be negative").max(20, "Keep each rate at 20% or below");
const settingsSchema = z.object({
  gatewayFeeRates: z.object({ provider: z.string().trim().min(2).max(40).optional(), MNO: rate, BANK: rate, CARD: rate }),
});

/** PUT /settings  gateway fee rates by channel, in percent of the transaction */
router.put("/settings", writeLimiter, blockImpersonated, async (req, res) => {
  const parsed = settingsSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Check the rates" });
  const next = normalizeFeeRates({ ...DEFAULT_GATEWAY_FEE_RATES, ...parsed.data.gatewayFeeRates });
  try {
    await prisma.$transaction(async (tx) => {
      const before = await gatewayFeeRates();
      await tx.systemSetting.upsert({ where: { id: 1 }, update: { gatewayFeeRates: next as any }, create: { id: 1, gatewayFeeRates: next as any } });
      await auditOrThrow(tx as any, req, "GATEWAY_FEE_RATES_CHANGED", "SYSTEM_SETTING:gatewayFeeRates", before, next);
    });
    res.json({ ok: true, gatewayFeeRates: next });
  } catch (err: any) {
    console.error("PUT /admin/finance/expenses/settings error:", err?.message || err);
    res.status(500).json({ error: "The rates were not saved. Please try again." });
  }
});

export default router;
