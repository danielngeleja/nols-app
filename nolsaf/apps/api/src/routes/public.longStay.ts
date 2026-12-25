/**
 * GET /api/public/long-stay: what the public "Long stays" page says about renting by the
 * month: whether homes can be reserved now, and the fee rates set in admin. Nothing personal.
 */
import { Router } from "express";
import { prisma } from "@nolsaf/prisma";
import { LONG_STAY_MAX_TERM_MONTHS, LONG_STAY_TERM_MONTHS, longStayOpen } from "../lib/longStay/fees.js";
import { currentLongStayRates } from "../lib/longStay/listing.js";

const router = Router();

router.get("/", async (_req, res, next) => {
  try {
    res.set("Cache-Control", "public, max-age=300");
    res.json({ open: longStayOpen(), rates: await currentLongStayRates(prisma), terms: LONG_STAY_TERM_MONTHS, maxMonths: LONG_STAY_MAX_TERM_MONTHS });
  } catch (error) {
    next(error);
  }
});

export default router;
