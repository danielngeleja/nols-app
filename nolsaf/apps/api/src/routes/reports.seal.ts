// apps/api/src/routes/reports.seal.ts
//
// Report sealing. The server stamps the generator, their role, and the time,
// signs the report's headline figures, and returns a token to embed in the
// printed verification QR.
//
// The public page answers "Genuine NoLSAF report", so the figures must be ours:
// - Owners, operators and sales partners send the ticket the server gave them
//   with their report (lib/reportSealTicket.ts). Figures in the request are
//   ignored.
// - Admins may send figures, only for the admin reports listed below.
//
// Sealing requires login. Verifying is public (see public.reports.ts).

import { Router } from "express";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { prisma } from "@nolsaf/prisma";
import { requireAuth } from "../middleware/auth.js";
import { auditOrThrow } from "../lib/audit.js";
import { signReportSeal, type ReportFigure } from "../lib/reportSeal.js";
import { MAX_FIGURES, readReportSealTicket, type ReportTicketInput } from "../lib/reportSealTicket.js";

const router = Router();

const ADMIN_REPORT_KINDS = new Set([
  "BOOKINGS",
  "REVENUE",
  "INVOICE_REPORT",
  "OWNER_STATEMENT",
  "OPERATOR_STATEMENT",
  "CUSTOMER_STATEMENT",
  "DRIVER_STATEMENT",
  "DRIVER_PAYOUT_RECEIPT",
  "DRIVER_PAYOUT_ADVICE",
]);

function adminReport(body: any): ReportTicketInput | null {
  const kind = String(body.kind || "").toUpperCase();
  if (!ADMIN_REPORT_KINDS.has(kind)) return null;
  const figures: ReportFigure[] = (Array.isArray(body.figures) ? body.figures : []).slice(0, MAX_FIGURES).map((f: any) => ({
    label: String(f?.label ?? "").slice(0, 60),
    value: String(f?.value ?? "").slice(0, 60),
  }));
  return {
    kind,
    title: String(body.title || "NoLSAF Report").slice(0, 120),
    from: String(body.from || "").slice(0, 40),
    to: String(body.to || "").slice(0, 40),
    figures,
  };
}

// Sealing is cheap but should not be hammered. Limit per authenticated user
// (fall back to IP) so a single session cannot spin tokens in a tight loop.
const sealLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req: any) => String(req.user?.id || req.ip || "anon"),
  message: { ok: false, error: "Too many requests" },
});

router.post("/seal", requireAuth as any, sealLimiter, async (req: any, res) => {
  try {
    const body = req.body || {};
    const role = String(req.user?.role || "USER").toUpperCase().slice(0, 20);

    let report: ReportTicketInput | null = null;
    if (body.ticket) {
      report = readReportSealTicket(body.ticket, Number(req.user?.id));
      if (!report) {
        return res.status(409).json({
          ok: false,
          code: "REPORT_TICKET_EXPIRED",
          error: "This report is no longer current. Refresh the page, then print again.",
        });
      }
    } else if (role === "ADMIN") {
      report = adminReport(body);
    }
    if (!report) {
      return res.status(403).json({
        ok: false,
        code: "REPORT_NOT_SEALABLE",
        error: "This report cannot be sealed. Refresh the page, then print again.",
      });
    }
    const { kind, title, from, to, figures } = report;
    const figuresFrom = body.ticket ? ("NOLSAF_RECORDS" as const) : ("ADMIN" as const);
    // The reference is the printed copy's own label, so it stays a plain code.
    const ref = String(body.ref || "").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 60) || `${kind}-${Date.now()}`;

    const generatedAt = new Date().toISOString();

    // Use the user's real name. The auth token does not always carry it, so look
    // it up from the database and only fall back to an id label as a last resort.
    let generatedBy = String(req.user?.name || "").trim();
    if (!generatedBy && req.user?.id) {
      try {
        const u = await prisma.user.findUnique({
          where: { id: Number(req.user.id) },
          select: { fullName: true, name: true },
        });
        generatedBy = String((u as any)?.fullName || (u as any)?.name || "").trim();
      } catch {
        // non-fatal: fall through to the id label below
      }
    }
    if (!generatedBy) generatedBy = req.user?.id ? `User #${req.user.id}` : "User";
    generatedBy = generatedBy.slice(0, 80);

    // A sealed report leaves the platform as paper or PDF, so the export is
    // recorded before the token is handed out: no record, no seal. The row lands
    // in the general audit log, where classifyAuditRetention keeps financial
    // report prints for seven years. An admin export is mirrored into adminAudit
    // so it also shows on /admin/audits.
    const printRecord = {
      ref,
      kind,
      title,
      from,
      to,
      generatedAt,
      generatedBy,
      role,
      figures,
      figuresFrom,
    };

    try {
      await auditOrThrow(prisma, req, "REPORT_PRINT", `REPORT:${kind}`, null, printRecord);
    } catch (err: any) {
      console.error("POST /api/reports/seal could not record the print:", err?.message || err);
      return res.status(503).json({
        ok: false,
        code: "PRINT_RECORD_FAILED",
        error: "This report was not sealed because the export could not be recorded. Please try again.",
      });
    }

    if (role === "ADMIN" && Number.isInteger(Number(req.user?.id))) {
      try {
        await prisma.adminAudit.create({
          data: {
            adminId: Number(req.user.id),
            action: "REPORT_PRINT",
            details: printRecord as any,
          },
        });
      } catch (err: any) {
        // The durable record above already succeeded, so a mirror failure must
        // not block the print.
        console.warn("POST /api/reports/seal adminAudit mirror failed:", err?.message || err);
      }
    }

    const token = signReportSeal({ kind, title, ref, from, to, generatedAt, generatedBy, role, figures, figuresFrom });
    return res.json({ ok: true, token, ref, generatedAt, generatedBy, role });
  } catch (err: any) {
    console.error("POST /api/reports/seal error:", err?.message || err);
    return res.status(500).json({ ok: false, error: "Failed to seal report" });
  }
});

export default router;
