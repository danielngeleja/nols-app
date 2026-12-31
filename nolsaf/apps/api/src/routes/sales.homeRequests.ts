/**
 * Homes visitors asked us to find, for the partner NoLSAF chose to look:
 *   GET  /api/sales/home-requests               the requests given to me
 *   GET  /api/sales/home-requests/:ref          one of them, and my own places near it
 *   POST /api/sales/home-requests/:ref/answer   { stage: LOOKING | FOUND | NONE, places?, said? }
 * Who asked is never here (lib/salesHomeRequests.ts).
 */
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { blockImpersonated, requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { partnerIdFor, requireActivePartnerContract, requireWorkspaceAccess, type SalesAuthedRequest } from "../middleware/salesWorkspace.js";
import { auditOrThrow } from "../lib/audit.js";
import { notifyAdmins } from "../lib/notifications.js";
import { rateLimitWithRedis } from "../lib/redisRateLimitStore.js";
import { sanitizeText } from "../lib/sanitize.js";
import { HOME_ANSWERED, HOME_ENTITY, MAX_FOUND, findHome, homeView, nearView, partnerHomes, partnerPlaces } from "../lib/salesHomeRequests.js";
import { resolveAmong } from "../lib/salesReference.js";
import { CONVERSATION_STATUS, HANDOFF_REASON, MESSAGE_ROLE } from "../lib/twiga/handoff.js";

const db = prisma as any, router = Router();
const readLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false });
const answerLimit = rateLimitWithRedis({ windowMs: 60_000, limit: 12, standardHeaders: "draft-7", legacyHeaders: false });
router.use("/home-requests", requireAuth as RequestHandler, requireWorkspaceAccess("SALES"), requireActivePartnerContract);

router.get("/home-requests", readLimit, asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  res.setHeader("Cache-Control", "no-store");
  return res.json({ items: (await partnerHomes(db, partnerId)).map(homeView) });
}));

router.get("/home-requests/:ref", readLimit, asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const home = findHome(await partnerHomes(db, partnerId), req.params.ref);
  if (!home) return res.status(404).json({ error: "This request is no longer with you" });
  res.setHeader("Cache-Control", "no-store");
  return res.json({ ...homeView(home), near: nearView(await partnerPlaces(db, home.ask, partnerId), home.trip.places) });
}));

/** Somebody of ours wrote this recently: they have the chat open. */
const WRITING_MS = 30 * 60_000;
const answerSchema = z.object({
  stage: z.enum(["LOOKING", "FOUND", "NONE"]),
  places: z.array(z.string().max(40)).max(MAX_FOUND).default([]),
  said: z.string().trim().max(500).transform((text) => sanitizeText(text)).nullish(),
}).strict().refine(({ stage, places }) => (stage === "FOUND") === places.length > 0);

router.post("/home-requests/:ref/answer", blockImpersonated as RequestHandler, answerLimit, asyncHandler(async (req: SalesAuthedRequest, res) => {
  const partnerId = partnerIdFor(req), body = answerSchema.safeParse(req.body ?? {});
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  if (!body.success) return res.status(400).json({ error: `Choose one to ${MAX_FOUND} places, or say how it stands.` });
  const home = findHome(await partnerHomes(db, partnerId), req.params.ref);
  if (!home) return res.status(404).json({ error: "This request is no longer with you" });
  if (home.ended) return res.status(409).json({ error: "This request has ended. Thank you for looking." });
  const { stage, said } = body.data, near = stage === "FOUND" ? (await partnerPlaces(db, home.ask, partnerId)).filter(({ misses }) => !misses.includes("dates")) : [];
  const places = [...new Set(body.data.places.map((ref) => resolveAmong("property", ref, near.map(({ id }) => id))))];
  if (places.includes(null)) return res.status(409).json({ error: "One of these places cannot be offered now. Open the request again." });
  await auditOrThrow(db, req as any, HOME_ANSWERED, HOME_ENTITY, null, { partnerId, chatId: home.trip.chatId, stage, places, said: said || null }, home.trip.messageId);
  const link = { place: home.ask.near, href: `/admin/agents/ai?conversation=${home.trip.chatId}` };
  if (stage === "LOOKING") {
    if (said) await notifyAdmins("sales_home_word", { ...link, said: said.slice(0, 200) });
  } else {
    // The visitor is owed an answer now, so the chat returns to the team's list, unless one of us is writing there. Twiga still answers meanwhile.
    const writing = await db.chatbotMessage.findFirst({ where: { conversationId: home.trip.chatId, role: MESSAGE_ROLE.AGENT, createdAt: { gte: new Date(Date.now() - WRITING_MS) } }, select: { id: true } });
    await db.chatbotConversation.updateMany({ where: { id: home.trip.chatId, status: { in: writing ? [CONVERSATION_STATUS.BOT] : [CONVERSATION_STATUS.BOT, CONVERSATION_STATUS.AGENT_ACTIVE] } }, data: { status: CONVERSATION_STATUS.AWAITING_AGENT, handoffReason: HANDOFF_REASON.HOME_REQUEST, needsFollowUp: true, updatedAt: new Date() } });
    await notifyAdmins("sales_home_answered", { ...link, found: places.length });
  }
  return res.json({ ok: true, stage });
}));

export default router;
