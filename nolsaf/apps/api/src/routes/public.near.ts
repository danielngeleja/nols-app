/**
 * "Tell us the place you are coming for": for visitors who do not know our
 * regions and districts. Nothing typed or touched here is stored.
 *
 *   GET /api/public/near/places?q|kind           places in Tanzania by name, or the well-known ones of a kind
 *   GET /api/public/near/stays?lat&lng&stay...    stays around a point
 *   GET /api/public/near/stays/:stay/drive?lat&lng  the road from one of them to that point
 */
import { Router } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { asyncHandler } from "../middleware/errorHandler.js";
import { rateLimitWithRedis } from "../lib/redisRateLimitStore.js";
import { placesOfKind, wellKnownPlaces } from "../lib/knownPlaces.js";
import { driveNear, findPlaces, staysNear } from "../lib/nearPlace.js";
import { pointInCountry } from "../lib/salesEventPlaces.js";
import { parseStayDates } from "../lib/stayAvailability.js";

const router = Router();
const limitOf = (limit: number) => rateLimitWithRedis({ windowMs: 60_000, limit, standardHeaders: "draft-7", legacyHeaders: false });
const placesLimit = limitOf(40), staysLimit = limitOf(40), driveLimit = limitOf(30);

const placesAsk = z.object({ q: z.string().trim().min(2).max(120) }).or(z.object({ kind: z.enum(["all", "university", "hospital", "airport", "venue"]) }));
/** Ten metres is close enough to drive to, and lets the same place be answered from memory. */
const degrees = z.string().max(24).regex(/^-?\d{1,3}(\.\d+)?$/).transform((text) => Math.round(Number(text) * 10_000) / 10_000);
const pointAsk = z.object({ lat: degrees, lng: degrees }).refine(({ lat, lng }) => pointInCountry("TZ", lat, lng));
const staysAsk = z.object({ stay: z.enum(["night", "month"]).default("night"), bedrooms: z.enum(["1", "2", "3"]).optional() });

router.get("/places", placesLimit, asyncHandler(async (req, res) => {
  const ask = placesAsk.safeParse(req.query);
  if (!ask.success) return res.status(400).json({ error: "Write the name of the place" });
  const places = "kind" in ask.data ? (ask.data.kind === "all" ? wellKnownPlaces() : placesOfKind(ask.data.kind)) : await findPlaces(ask.data.q);
  res.setHeader("Cache-Control", "no-store");
  return places ? res.json({ places }) : res.status(503).json({ error: "Places cannot be searched now" });
}));

router.get("/stays", staysLimit, asyncHandler(async (req, res) => {
  const point = pointAsk.safeParse(req.query), ask = staysAsk.safeParse(req.query);
  if (!point.success || !ask.success) return res.status(400).json({ error: "Choose a place in Tanzania" });
  const monthly = ask.data.stay === "month", dates = monthly ? null : parseStayDates(req.query.checkIn, req.query.checkOut);
  if (dates === "invalid") return res.status(400).json({ error: "Choose other dates" });
  res.setHeader("Cache-Control", "no-store");
  return res.json(await staysNear(prisma, { point: { latitude: point.data.lat, longitude: point.data.lng }, monthly, bedrooms: ask.data.bedrooms ? Number(ask.data.bedrooms) : undefined, dates }));
}));

router.get("/stays/:stay/drive", driveLimit, asyncHandler(async (req, res) => {
  const point = pointAsk.safeParse(req.query), stay = String(req.params.stay);
  const drive = point.success && stay.length <= 220 ? await driveNear(prisma, stay, { latitude: point.data.lat, longitude: point.data.lng }) : null;
  if (!drive) return res.status(404).json({ error: "Stay not found" });
  if (drive === "none") return res.status(503).json({ error: "The drive could not be worked out" });
  res.setHeader("Cache-Control", "no-store");
  return res.json(drive);
}));

export default router;
