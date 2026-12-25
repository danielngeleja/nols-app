import { Router, type RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { requireAdminFinanceGrant } from "../middleware/financeGrant.js";
import { extractPaymentMetadata, extractRecordedPayerAccount, formatPaymentExportTimestamp, maskPaymentAccount } from "../lib/adminPaymentsView.js";
import { plainCell } from "../lib/csv.js";
import { claimsToSend, countLost, KINDS, OPEN_PAYOUTS, PERIODS, readDesk, VIEWS } from "../lib/paymentDesk.js";
import { z } from "zod";

const router = Router();

/** OINV- rows are the owner's payout claim (money out); every other invoice is the guest's booking payment (money in). */
const isOwnerPayoutInvoice = (invoiceNumber: string | null | undefined) => String(invoiceNumber ?? "").startsWith("OINV-");

export type OwnerPayoutTransfer = {
  reference: string;
  route: "DIRECT" | "WITHDRAWAL";
  status: string;
  amount: number;
  currency: string;
  method: string | null;
  account: string | null;
  providerReference: string | null;
  message: string | null;
  createdAt: Date;
  paidAt: Date | null;
  failedAt: Date | null;
};

/**
 * Every transfer that carried an owner payout claim, failed ones included:
 * direct OWNER_INVOICE disbursements, and OWNER_WITHDRAWAL disbursements that
 * reach the claim through withdrawal allocations (cancelled allocations too,
 * so a failed withdrawal still shows). The invoice row itself never records
 * where the money went, so without this a paid claim showed no method or account.
 */
async function ownerPayoutTransfers(invoiceIds: number[]): Promise<Map<number, OwnerPayoutTransfer[]>> {
  const byInvoice = new Map<number, OwnerPayoutTransfer[]>();
  if (!invoiceIds.length) return byInvoice;
  const allocations = await prisma.payoutWithdrawalAllocation.findMany({
    where: { invoiceId: { in: invoiceIds } },
    select: { invoiceId: true, challengeId: true, grossAmount: true },
  });
  const challengeIds = [...new Set(allocations.map((row) => row.challengeId))];
  const rows = await prisma.disbursement.findMany({
    where: {
      OR: [
        { sourceType: "OWNER_INVOICE", sourceId: { in: invoiceIds } },
        ...(challengeIds.length ? [{ sourceType: "OWNER_WITHDRAWAL", sourceId: { in: challengeIds } }] : []),
      ],
    },
    select: {
      sourceType: true, sourceId: true, externalReferenceId: true, pgReferenceId: true, fspReferenceId: true,
      status: true, amount: true, currency: true, provider: true, bankName: true, operator: true,
      providerMessage: true, createdAt: true, paidAt: true, failedAt: true,
      payoutAccount: { select: { provider: true, accountNumber: true } },
    },
    orderBy: { id: "asc" },
  });
  for (const d of rows) {
    const transfer = (amount: number): OwnerPayoutTransfer => ({
      reference: d.externalReferenceId,
      route: d.sourceType === "OWNER_WITHDRAWAL" ? "WITHDRAWAL" : "DIRECT",
      status: d.status,
      amount,
      currency: d.currency,
      method: d.payoutAccount?.provider || d.bankName || d.operator || d.provider || null,
      account: maskPaymentAccount(d.payoutAccount?.accountNumber),
      providerReference: d.fspReferenceId || d.pgReferenceId || null,
      message: d.status === "FAILED" ? d.providerMessage || null : null,
      createdAt: d.createdAt,
      paidAt: d.paidAt,
      failedAt: d.failedAt,
    });
    const push = (invoiceId: number, t: OwnerPayoutTransfer) => byInvoice.set(invoiceId, [...(byInvoice.get(invoiceId) ?? []), t]);
    if (d.sourceType === "OWNER_INVOICE") push(d.sourceId, transfer(Number(d.amount)));
    else for (const a of allocations.filter((row) => row.challengeId === d.sourceId)) push(a.invoiceId, transfer(Number(a.grossAmount)));
  }
  return byInvoice;
}

router.use(
  requireAuth as unknown as RequestHandler,
  requireRole("ADMIN") as unknown as RequestHandler
);

const deskAsk = z.object({
  view: z.enum(VIEWS).default("IN"),
  period: z.enum(PERIODS).default("all"),
  kind: z.enum(KINDS).optional(),
  q: z.string().trim().max(80).default(""),
  page: z.coerce.number().int().min(1).max(200).default(1),
});
const DESK_SIZE = 10;
const MAX_EXPORT = 5000;

// GET /admin/payments/desk?view=IN|SEND|SENT|LOST&period=&kind=&q=&page= : the Payments page.
router.get("/desk", async (req, res) => {
  const ask = deskAsk.safeParse(req.query);
  if (!ask.success) return res.status(400).json({ error: "Invalid filters" });
  try {
    res.set("Cache-Control", "private, no-store");
    return res.json({ ...(await readDesk(prisma, { ...ask.data, size: DESK_SIZE })), page: ask.data.page, pageSize: DESK_SIZE });
  } catch (err: any) {
    console.error("Error in GET /admin/payments/desk:", err);
    return res.status(500).json({ error: "Could not read the payments" });
  }
});

// GET /admin/payments/invoices/:id : one guest bill or owner claim, for its receipt card.
router.get("/invoices/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Invalid record" });
  try {
    const inv = await prisma.invoice.findUnique({
      where: { id },
      include: {
        owner: {
          select: { id: true, name: true, email: true, phone: true },
        },
        booking: {
          include: {
            property: {
              select: { id: true, title: true, type: true },
            },
          },
        },
        approvedByUser: {
          select: { id: true, name: true },
        },
        paymentEvents: {
          where: { status: "SUCCESS" },
          orderBy: { id: "desc" },
          take: 1,
          select: {
            id: true,
            provider: true,
            eventId: true,
            amount: true,
            currency: true,
            status: true,
            phone: true,
            createdAt: true,
            payload: true, // Include payload to extract account info
          },
        },
      },
    });
    if (!inv) return res.status(404).json({ error: "Record not found" });
    const payout = isOwnerPayoutInvoice(inv.invoiceNumber);
    const paymentEvent = payout ? null : inv.paymentEvents?.[0] || null;
    const payoutTransfers = payout ? (await ownerPayoutTransfers([inv.id])).get(inv.id) ?? [] : [];
    // The transfer that actually paid the owner, else the latest attempt.
    const settled = payoutTransfers.filter((t) => t.status === "PAID").at(-1) ?? payoutTransfers.at(-1) ?? null;
    const accountNumber = payout ? settled?.account ?? null : maskPaymentAccount(extractRecordedPayerAccount(inv, paymentEvent));
    const metadata = payout
      ? { bankName: null, providerReference: settled?.providerReference ?? null }
      : extractPaymentMetadata(paymentEvent?.payload, inv.checkoutSessionId);

    return res.json({
      id: inv.id,
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber || `INV-${inv.id}`,
      kind: payout ? "OWNER_PAYOUT" : "GUEST_PAYMENT",
      receiptNumber: inv.receiptNumber,
      issuedAt: inv.issuedAt,
      ...metadata,
      date: inv.paidAt || inv.approvedAt || inv.updatedAt,
      // A guest payment shows what the guest paid; an owner payout shows what the owner is paid.
      amount: Number(payout ? inv.netPayable ?? inv.total ?? 0 : inv.total ?? 0),
      guestPaid: Number(inv.total ?? 0),
      ownerShare: inv.netPayable == null ? null : Number(inv.netPayable),
      commission: inv.commissionAmount == null ? null : Number(inv.commissionAmount),
      transfers: payoutTransfers,
      currency: "TZS", // Default, can be extended if needed
      status: inv.status,
      owner: {
        id: inv.owner.id,
        name: inv.owner.name,
        email: inv.owner.email,
        phone: inv.owner.phone,
      },
      property: inv.booking?.property ? {
        id: inv.booking.property.id,
        title: inv.booking.property.title,
        type: inv.booking.property.type,
      } : null,
      paymentMethod: payout ? settled?.method ?? inv.paymentMethod ?? null : inv.paymentMethod || paymentEvent?.provider || null,
      paymentRef: inv.paymentRef,
      accountNumber: accountNumber, // Add account number
      approvedBy: inv.approvedByUser ? {
        id: inv.approvedByUser.id,
        name: inv.approvedByUser.name,
      } : null,
      approvedAt: inv.approvedAt,
      paidAt: inv.paidAt,
      paymentEvent: paymentEvent ? {
        provider: paymentEvent.provider,
        eventId: paymentEvent.eventId,
        status: paymentEvent.status,
        createdAt: paymentEvent.createdAt,
      } : null,
    });
  } catch (err: any) {
    console.error("Error in GET /admin/payments/invoices/:id:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

// POST /admin/payments/events/:id/dealt { note } : money with no booking, or the wrong amount, that a person has settled.
// It leaves the "no owner" list and nothing else: no booking is paid and no money moves here.
router.post("/events/:id/dealt", blockImpersonated as RequestHandler, requireAdminFinanceGrant as RequestHandler, async (req, res) => {
  const id = Number(req.params.id), note = String(req.body?.note ?? "").trim().slice(0, 500);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Invalid payment" });
  if (note.length < 10) return res.status(400).json({ error: "Write what you did, at least 10 letters." });
  try {
    const { ids } = await countLost(prisma);
    if (!ids.includes(id)) return res.status(409).json({ error: "This payment is no longer waiting." });
    const adminId = Number((req as any).user?.id);
    await prisma.$transaction(async (tx) => {
      const row = await tx.paymentEvent.findUniqueOrThrow({ where: { id }, select: { payload: true, eventId: true, amount: true, currency: true } });
      const payload = row.payload && typeof row.payload === "object" && !Array.isArray(row.payload) ? row.payload as Record<string, unknown> : {};
      await tx.paymentEvent.update({ where: { id }, data: { payload: { ...payload, dealt: { at: new Date().toISOString(), by: adminId, note } } as any } });
      await tx.adminAudit.create({ data: { adminId, targetUserId: null, action: "PAYMENT_DEALT_WITH", details: { paymentEventId: id, providerReference: row.eventId, amount: String(row.amount), currency: row.currency, note } } });
    });
    return res.json({ ok: true });
  } catch (err: any) {
    console.error("Error in POST /admin/payments/events/:id/dealt:", err);
    return res.status(500).json({ error: "Could not save this" });
  }
});

// GET /admin/payments/events?status=&q=&page=&pageSize= (keep for backward compatibility)
router.get("/events", async (req, res) => {
  const { status, q, tab, page = "1", pageSize = "50" } = req.query as any;
  const where: any = {};
  if (status) where.status = String(status);

  // tab=unmatched: money arrived and the callback resolved to nothing. These are
  // the events where a customer was charged and no booking, tour, group stay or
  // NRMS token was advanced, so they need a human. Without this filter they were
  // only findable by scrolling the full event list.
  if (String(tab || "") === "unmatched") {
    where.id = { in: (await countLost(prisma)).unmatched };
  }

  // tab=variance: settled or held payments whose amount did not match what was
  // expected, including shortfalls absorbed inside the tolerance window.
  //
  // recordedAt is always an ISO timestamp written by recordPaymentVariance.
  // Filtering that scalar avoids a capped raw-ID prequery, so older variance
  // rows remain pageable instead of disappearing after the newest 5,000.
  if (String(tab || "") === "variance") {
    where.payload = {
      path: "$.variance.recordedAt",
      string_contains: "T",
    };
  }

  if (q) {
    // MySQL doesn't support `mode: "insensitive"`; rely on default CI collations.
    const search = String(q).trim().slice(0, 120);
    if (search) {
      where.OR = [
        { provider: { contains: search } },
        { eventId: { contains: search } },
        { currency: { contains: search } },
      ];
    }
  }

  const skip = (Number(page) - 1) * Number(pageSize);
  const take = Math.min(Number(pageSize), 100);

  const [items, total] = await Promise.all([
    prisma.paymentEvent.findMany({
      where,
      orderBy: { id: "desc" },
      skip,
      take,
      include: { invoice: { select: { id: true, invoiceNumber: true, ownerId: true } } },
    }),
    prisma.paymentEvent.count({ where }),
  ]);

  res.json({ total, page: Number(page), pageSize: take, items });
});

// GET /admin/payments/events/:id
router.get("/events/:id", async (req, res) => {
  const id = Number(req.params.id);
  const ev = await prisma.paymentEvent.findUnique({
    where: { id },
    include: { invoice: { include: { booking: { include: { property: true } } } } },
  });
  if (!ev) return res.status(404).json({ error: "Payment event not found" });
  res.json(ev);
});

// GET /admin/payments/summary
router.get("/summary", async (_req, res) => {
  try {
    const [toSend, paidCount, nrmsPayable, nrmsPaid, payoutOpen, payoutPaid, lost] = await Promise.all([
      claimsToSend(prisma),
      prisma.invoice.count({ where: { status: "PAID", invoiceNumber: { startsWith: "OINV-" } } }),
      prisma.nrmsBillingStatement.count({ where: { status: "PAYABLE" } }),
      prisma.nrmsBillingStatement.count({ where: { status: "PAID" } }),
      prisma.disbursement.count({ where: { status: { in: OPEN_PAYOUTS } } }),
      prisma.disbursement.count({ where: { status: "PAID" } }),
      countLost(prisma),
    ]);
    const waitingCount = toSend.length;
    res.json({
      waiting: waitingCount,
      paid: paidCount,
      booking: { waiting: waitingCount, paid: paidCount },
      nrms: { waiting: nrmsPayable, paid: nrmsPaid },
      payouts: { open: payoutOpen, paid: payoutPaid },
      exceptions: { unmatched: lost.unmatched.length, variance: lost.held.length, total: lost.ids.length },
    });
  } catch (err: any) {
    console.error("Error in GET /admin/payments/summary:", err);
    res.status(500).json({ error: "Unable to load payment operations summary" });
  }
});

// CSV export helper function
function toCsv(rows: Array<Record<string, any>>, fields: string[]) {
  const esc = (v: any) => {
    if (v === null || v === undefined) return "";
    const s = plainCell(v).replace(/"/g, '""');
    if (s.includes(',') || s.includes('\n') || s.includes('"')) return `"${s}"`;
    return s;
  };
  const header = fields.join(',');
  const lines = rows.map((r) => fields.map((f) => esc(r[f])).join(','));
  return [header, ...lines].join('\n');
}

// GET /admin/payments/export.csv
router.get("/export.csv", blockImpersonated as RequestHandler, requireAdminFinanceGrant as RequestHandler, async (req, res) => {
  try {
    const ask = deskAsk.safeParse(req.query);
    if (!ask.success) return res.status(400).json({ error: "Invalid filters" });
    const { items, total } = await readDesk(prisma, { ...ask.data, page: 1, size: MAX_EXPORT });
    if (total > MAX_EXPORT) return res.status(400).json({ error: `This is ${total.toLocaleString("en-US")} rows. Choose a shorter period.` });
    const headers = ["Date (EAT UTC+3)", "Kind", "Who", "For", "Currency", "Amount", "Expected", "State", "Method", "Account (masked)", "NoLSAF reference", "Provider reference", "Invoice number", "Receipt number", "Owner"];
    const rows = items.map((row) => ({
      "Date (EAT UTC+3)": formatPaymentExportTimestamp(row.at), "Kind": row.kind, "Who": row.who, "For": row.what, "Currency": row.currency, "Amount": row.amount, "Expected": row.expected, "State": row.state,
      "Method": row.method, "Account (masked)": row.account, "NoLSAF reference": row.reference, "Provider reference": row.providerReference, "Invoice number": row.invoiceNumber, "Receipt number": row.receiptNumber, "Owner": row.owner,
    }));

    const csvContent = toCsv(rows, headers);

    try {
      await prisma.adminAudit.create({
        data: {
          adminId: Number((req.user as any)?.id) || null,
          targetUserId: null,
          action: "PAYMENTS_CSV_EXPORT",
          details: { view: ask.data.view, period: ask.data.period, kind: ask.data.kind ?? null, query: ask.data.q || null, rows: rows.length },
        },
      });
    } catch (auditError) {
      console.warn("Failed to audit payments CSV export", auditError);
    }

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="payments-${ask.data.view.toLowerCase()}-${new Date().toISOString().split('T')[0]}.csv"`);
    res.send(csvContent);
  } catch (err: any) {
    console.error('Error in GET /admin/payments/export.csv:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
