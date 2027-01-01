//   POST /api/public/visit-steps  one page opened or one thing that happened on it, by someone who allowed analytics
//
// The website sends this only with a yes to analytics. It answers the same small
// thing always, and never an error a visitor could see.

import { Router, type RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { z } from "zod";
import { deviceOf, forgetVisitor, touchVisitor } from "../lib/activePresence.js";
import { ACTS, PAGES, stepsOn, TROUBLES, visitHash } from "../lib/visitSteps.js";
import { maybeAuth, type AuthedRequest } from "../middleware/auth.js";
import { limitVisitSteps } from "../middleware/rateLimit.js";

const router = Router();
const schema = z.object({
  /** Random, made by the browser tab, gone when the tab is closed. */
  visit: z.string().regex(/^[a-f0-9]{32}$/),
  step: z.enum([...PAGES, ...ACTS]),
  /** Words only: no digits, so no ids, phone numbers or codes can slip in. */
  subject: z.string().regex(/^[\p{L}][\p{L} '_-]{1,79}$/u).optional(),
}).strict().refine(({ step, subject }) => step !== "TROUBLE" || (TROUBLES as readonly string[]).includes(subject ?? ""));

const take: RequestHandler = async (req, res) => {
  const body = schema.safeParse(req.body), user = (req as AuthedRequest).user;
  if (!body.success) return void res.status(400).json({ ok: false });
  if (!stepsOn()) return void res.json({ ok: true, off: true });
  // A colleague looking through someone's account is not that person's visit.
  if (user?.imp) return void res.json({ ok: true });
  const visit = visitHash(body.data.visit), device = deviceOf(req.get("user-agent"));
  try {
    const known = await prisma.visitStep.findFirst({ where: { visit, userId: { not: null } }, orderBy: { id: "desc" }, select: { userId: true } });
    // On a shared phone the next person must not add to the last one's visit.
    if (known && known.userId !== (user?.id ?? null)) return void res.json({ ok: true, again: true });
    await prisma.visitStep.create({ data: { visit, userId: user?.id ?? null, role: user ? String(user.role).slice(0, 12) : "VISITOR", step: body.data.step, subject: body.data.subject ?? null, device } });
    if (!user) touchVisitor(visit, device); else if (!known) forgetVisitor(visit);
    res.json({ ok: true });
  } catch (error) {
    if ((error as { code?: string }).code !== "P2021") console.error("visitSteps", error);
    res.json({ ok: true, off: true });
  }
};

router.post("/", limitVisitSteps, maybeAuth, take);
export default router;
