/**
 * Admin: the homes visitors asked us to find.
 *   GET /api/admin/sales/home-requests   where each search stands, who has it, and the areas in demand
 * Choosing a partner and answering are done in the chat (admin.chatbot.ts).
 */
import { Router, type RequestHandler, type Response } from "express";
import { prisma } from "@nolsaf/prisma";
import { type AuthedRequest, blockImpersonated, requireAuth, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { limitSalesAdminRead } from "../middleware/rateLimit.js";
import { homeDemand } from "../lib/salesHomeDemand.js";

const router = Router();
router.use("/home-requests", requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler, blockImpersonated as RequestHandler);
router.get("/home-requests", limitSalesAdminRead as any, asyncHandler(async (_req: AuthedRequest, res: Response) => {
  res.setHeader("Cache-Control", "no-store");
  return res.json(await homeDemand(prisma));
}));
export default router;
