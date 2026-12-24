import { Router, type RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { blockImpersonated, requireAuth, requireRole, type AuthedRequest } from "../middleware/auth.js";
import { readAdminProfile } from "../services/adminProfile.js";

const router = Router();
router.use(requireAuth as unknown as RequestHandler, requireRole("ADMIN") as unknown as RequestHandler, blockImpersonated as RequestHandler);

/** The signed-in administrator's own account. Changes go through /api/account, which guards each one. */
router.get("/", (async (req, res) => {
  try {
    const profile = await readAdminProfile(prisma, (req as AuthedRequest).user!.id, { sessionId: (req as AuthedRequest).sessionId, ua: String(req.headers["user-agent"] ?? "") });
    if (!profile) return res.status(404).json({ error: "Account not found" });
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(profile);
  } catch (error) {
    console.error("GET /api/admin/profile failed", error);
    return res.status(500).json({ error: "Your account could not be read. Try again." });
  }
}) as RequestHandler);

export default router;
