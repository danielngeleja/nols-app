import { Router } from "express";
import type { RequestHandler } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { prisma } from "@nolsaf/prisma";
import { customersPicture } from "../lib/customersSheet.js";

export const router = Router();
router.use(requireAuth as unknown as RequestHandler, requireRole("ADMIN") as unknown as RequestHandler);

/** GET /admin/users/summary : the figures on the customers dashboard, over the customers list and on the admin home. */
router.get("/", async (_req, res) => {
  try {
    return res.json(await customersPicture(prisma));
  } catch (err) {
    console.error("admin.users.summary error", err);
    return res.status(500).json({ error: "Could not count the customers" });
  }
});

export default router;
