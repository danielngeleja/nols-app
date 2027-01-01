// apps/api/src/routes/public.nrmsPrice.ts
//
// The pay-as-you-go price an admin has published, for the public NRMS page.
// Only what an owner is shown before opening NRMS anyway: nothing here belongs to a property.
import { Router, type RequestHandler } from "express";
import { getActiveNrmsPolicy } from "../lib/nrms.js";

export const router = Router();

router.get("/", (async (_req, res) => {
  const policy = await getActiveNrmsPolicy();
  if (!policy) return res.status(404).json({ error: "The NRMS price is not published yet" });
  res.setHeader("Cache-Control", "public, max-age=300");
  res.json({
    currency: policy.currency,
    roomNight: Number(policy.roomNightPrice),
    freeDays: policy.trialDays,
    billAt: Number(policy.unpaidLimit),
    since: policy.effectiveFrom,
  });
}) as RequestHandler);

export default router;
