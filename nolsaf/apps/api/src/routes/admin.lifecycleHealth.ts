import { Router, type RequestHandler } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { HEALTH_KINDS, HEALTH_STEPS } from "../lib/bookingHealth.js";
import { checkBookings, healthPage } from "../services/bookingHealth.js";

const router = Router();
router.use(requireAuth as unknown as RequestHandler, requireRole("ADMIN") as unknown as RequestHandler);

const one = (list: readonly string[], value: unknown) => list.find((item) => item === value);

/** Every booking of every kind, checked against its own records. Reads only. */
router.get("/", (async (req, res) => {
  try {
    const check = await checkBookings(req.query.fresh === "1");
    res.setHeader("Cache-Control", "no-store");
    return res.json(healthPage(check, {
      kind: one(HEALTH_KINDS, req.query.kind), step: one(HEALTH_STEPS, req.query.step), only: one(["problems"], req.query.only),
      q: typeof req.query.q === "string" ? req.query.q : "", page: Math.floor(Number(req.query.page)) || 1, size: 10,
    }));
  } catch (error) {
    console.error("GET /api/admin/lifecycle-health failed", error);
    return res.status(500).json({ error: "The bookings could not be checked. Try again." });
  }
}) as RequestHandler);

export default router;
