// apps/api/src/routes/admin.newsletter.ts
//
//   GET /api/admin/newsletter             paginated subscribers + counts by status
//   GET /api/admin/newsletter/export.csv  confirmed subscribers as CSV, each with their unsubscribe link
//   POST /api/admin/newsletter/resend     a new confirmation link to someone who has not confirmed

import { Router, type Request, type RequestHandler, type Response } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { audit } from "../lib/audit.js";
import { mailReady } from "../lib/mailer.js";
import { sendConfirmation, unsubscribeUrl } from "../lib/newsletterMail.js";
import { blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { NEWSLETTER_STATUS, csvCell, normaliseNewsletterEmail, shouldSendConfirmation } from "../lib/newsletter.js";

import issuesRouter from "./admin.newsletterIssues.js";

const router = Router();
const db = prisma as any;

router.use(requireAuth as unknown as RequestHandler, requireRole("ADMIN") as unknown as RequestHandler);

function isMissingTable(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2021" || error.code === "P2022");
}

router.use("/issues", issuesRouter);

router.get("/", async (req: Request, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 25));
  const status = String(req.query.status || "").toUpperCase();
  const q = String(req.query.q || "").trim().toLowerCase().slice(0, 254);

  const where: any = {};
  if ((Object.values(NEWSLETTER_STATUS) as string[]).includes(status)) where.status = status;
  if (q) where.email = { contains: q };

  try {
    const [items, total, grouped] = await Promise.all([
      db.newsletterSubscriber.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { email: true, status: true, source: true, confirmedAt: true, unsubscribedAt: true, createdAt: true, confirmTokenExpiresAt: true, lastConfirmationSentAt: true },
      }),
      db.newsletterSubscriber.count({ where }),
      db.newsletterSubscriber.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);
    const counts: Record<string, number> = { PENDING: 0, SUBSCRIBED: 0, UNSUBSCRIBED: 0 };
    for (const row of grouped as any[]) counts[row.status] = row._count?._all ?? 0;
    const list = (items as any[]).map(({ confirmTokenExpiresAt, lastConfirmationSentAt, ...item }) => ({
      ...item,
      // Only someone who has not confirmed has a link that matters.
      linkUntil: item.status === NEWSLETTER_STATUS.PENDING ? confirmTokenExpiresAt : null,
      linkSent: item.status === NEWSLETTER_STATUS.PENDING && Boolean(lastConfirmationSentAt),
    }));
    return res.json({ ok: true, items: list, total, page, pageSize, counts });
  } catch (error) {
    if (isMissingTable(error)) {
      return res.json({ ok: true, items: [], total: 0, page, pageSize, counts: { PENDING: 0, SUBSCRIBED: 0, UNSUBSCRIBED: 0 }, notMigrated: true });
    }
    console.error("admin.newsletter.list.failed", error);
    return res.status(500).json({ ok: false, error: "Failed to load subscribers" });
  }
});

router.get("/export.csv", blockImpersonated as unknown as RequestHandler, async (req: Request, res: Response) => {
  try {
    const rows = await db.newsletterSubscriber.findMany({
      where: { status: NEWSLETTER_STATUS.SUBSCRIBED },
      orderBy: { confirmedAt: "asc" },
      select: { email: true, source: true, confirmedAt: true, createdAt: true, unsubscribeToken: true },
    });
    const lines = [
      ["email", "source", "confirmed_at", "signed_up_at", "unsubscribe_url"].map(csvCell).join(","),
      ...rows.map((r: any) => [r.email, r.source, r.confirmedAt, r.createdAt, unsubscribeUrl(r.unsubscribeToken)].map(csvCell).join(",")),
    ];
    await audit(req as any, "NEWSLETTER_EXPORTED", "NEWSLETTER", null, { addresses: rows.length });
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="nolsaf-newsletter-${date}.csv"`);
    res.setHeader("Cache-Control", "no-store");
    return res.send(lines.join("\r\n"));
  } catch (error) {
    if (isMissingTable(error)) return res.status(503).json({ ok: false, error: "Newsletter table not migrated yet" });
    console.error("admin.newsletter.export.failed", error);
    return res.status(500).json({ ok: false, error: "Failed to export subscribers" });
  }
});

router.post("/resend", blockImpersonated as unknown as RequestHandler, async (req: Request, res: Response) => {
  const email = normaliseNewsletterEmail(req.body?.email);
  try {
    const person = email ? await db.newsletterSubscriber.findUnique({ where: { email }, select: { id: true, status: true, lastConfirmationSentAt: true } }) : null;
    if (!person) return res.status(404).json({ ok: false, error: "This address is not on the list." });
    // Someone who left is never written to again unless they sign up themselves.
    if (person.status !== NEWSLETTER_STATUS.PENDING) return res.status(409).json({ ok: false, error: "This address is not waiting for a link." });
    if (!mailReady()) return res.status(503).json({ ok: false, error: "No email service is set on this server, so no link can leave." });
    if (!shouldSendConfirmation(person)) return res.status(429).json({ ok: false, error: "A link was just sent. Wait ten minutes." });
    if (!(await sendConfirmation(email!, person.id))) return res.status(502).json({ ok: false, error: "The email did not leave. Check the email service." });
    await audit(req as any, "NEWSLETTER_LINK_RESENT", "NEWSLETTER", null, { address: email });
    return res.json({ ok: true });
  } catch (error) {
    console.error("admin.newsletter.resend.failed", error);
    return res.status(500).json({ ok: false, error: "The link could not be sent. Please try again." });
  }
});

export default router;
