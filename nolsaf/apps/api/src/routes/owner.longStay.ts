/**
 * Owner side of long-stay rentals (docs/LONG_STAY_RENTALS.md).
 *
 * GET  /api/owner/long-stay/eligibility   is long stay switched on for me, and the allowed options
 * POST /api/owner/long-stay/quote         what a tenant pays and what I receive, computed on the server
 * POST /api/owner/long-stay/lease-preview the full lease for my draft terms, with sample names and dates
 * GET  /api/owner/long-stay/tenancies     reservations and tenancies on my homes (scope=open|closed)
 * GET  /api/owner/long-stay/tenancies/:ref
 * POST /api/owner/long-stay/tenancies/:ref/offer/accept      confirm a reservation (within 24h): freezes the money and the lease
 * POST /api/owner/long-stay/tenancies/:ref/offer/decline     { reason }
 * POST /api/owner/long-stay/tenancies/:ref/decline           { reason }
 * POST /api/owner/long-stay/tenancies/:ref/messages          { text } (after payment)
 * GET  /api/owner/long-stay/tenancies/:ref/lease             the lease text and its hash
 * POST /api/owner/long-stay/tenancies/:ref/lease/accept      { leaseHash }
 * GET    /api/owner/long-stay/addon/:key            monthly add-on on my nightly listing (section 16)
 * PUT    /api/owner/long-stay/addon/:key            save terms, room and limits (draft, or back to review)
 * PATCH  /api/owner/long-stay/addon/:key/settings   turnover days, monthly priority (no review)
 * POST   /api/owner/long-stay/addon/:key/submit     ask NoLSAF to review (locks it until decided)
 * POST   /api/owner/long-stay/addon/:key/withdraw   take it back from review to edit (back to draft)
 * DELETE /api/owner/long-stay/addon/:key            turn monthly renting off (no lease holding dates)
 * Writes are refused during a support session.
 *
 * The rental mode and terms of a listing are saved with the listing itself
 * (PUT /api/owner/properties/:id), through lib/longStay/listing.ts.
 */
import { Router, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { blockImpersonated, requireAuth, requireRole, type AuthedRequest } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import {
  computeLongStayQuote,
  LONG_STAY_CURRENCIES,
  LONG_STAY_MAX_TERM_MONTHS,
  LONG_STAY_PROPERTY_TYPES,
  LONG_STAY_TERM_MONTHS,
  LongStayQuoteError,
  longStayOpen,
} from "../lib/longStay/fees.js";
import { applyDiscount, currentLongStayRates, landlordGate, landlordGateRefusal, LongStayListingError, parseLongStayTerms, todayInEat } from "../lib/longStay/listing.js";
import { lockPropertyCalendar } from "../lib/longStay/leaseBlock.js";
import { MONTHLY_AMENITIES } from "../lib/longStay/listing.js";
import { inheritedAmenities, publicInspectionReport } from "../lib/longStay/inspection.js";
import { addonEligibilityRefusal, addonRoomOptions, addonSaveSchema, addonSettingsSchema, addonView, saveAddon, submitAddon, turnOffAddon, updateAddonSettings, withdrawAddon } from "../lib/longStay/addon.js";
import { audit as writeAudit } from "../lib/audit.js";
import { notifyAdmins, notifyUser } from "../lib/notifications.js";
import { LEASE_VERSION } from "../lib/longStay/lease.js";
import { sampleLeaseText } from "../lib/longStay/leasePreview.js";
import { rawLivingRulesFor } from "../lib/longStay/offerService.js";
import { acceptLeaseRoute, acceptOfferRoute, cancelReservedRoute, cancelTermsRoute, closeRequest, confirmMoveInRoute, disputeRoute, getLease, getTenancy, listTenancies, moveOutRoute, noticeRoute, photosRoute, sendMessage } from "../lib/longStay/tenancyRoutes.js";

const router = Router();
router.use(requireAuth as unknown as RequestHandler, requireRole("OWNER") as unknown as RequestHandler);

router.get("/eligibility", asyncHandler(async (req: AuthedRequest, res: Response) => {
  const gate = await landlordGate(prisma, req.user!.id);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    granted: gate.granted,
    paused: gate.paused,
    pauseReason: gate.pauseReason,
    refusal: landlordGateRefusal(gate),
    bookingsOpen: longStayOpen(),
    propertyTypes: LONG_STAY_PROPERTY_TYPES,
    termMonths: LONG_STAY_TERM_MONTHS,
    maxTermMonths: LONG_STAY_MAX_TERM_MONTHS,
    currencies: LONG_STAY_CURRENCIES,
  });
}) as RequestHandler);

const quoteSchema = z.object({
  monthlyRent: z.coerce.number(),
  termMonths: z.coerce.number().int(),
  upfrontMonths: z.coerce.number().int(),
  currency: z.string().trim().max(3),
  /** The listing's discount for this term, if any (1 to 30). */
  discountPercent: z.coerce.number().int().min(0).max(30).optional(),
}).strict();

router.post("/quote", asyncHandler(async (req: AuthedRequest, res: Response) => {
  // Only a landlord with the switch on needs a quote; nobody else learns the rates this way.
  const refusal = landlordGateRefusal(await landlordGate(prisma, req.user!.id));
  if (refusal) return res.status(403).json({ error: refusal });
  const parsed = quoteSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Send monthlyRent, termMonths, upfrontMonths and currency." });
  try {
    const { discountPercent = 0, ...rest } = parsed.data;
    const quote = computeLongStayQuote({ ...rest, monthlyRent: applyDiscount(rest.monthlyRent, rest.currency, discountPercent), rates: await currentLongStayRates(prisma) });
    return res.json({ quote });
  } catch (error) {
    if (error instanceof LongStayQuoteError) return res.status(400).json({ error: error.message });
    throw error;
  }
}) as RequestHandler);

const previewSchema = z.object({
  terms: z.unknown(),
  houseRules: z.unknown().optional(),
  homeTitle: z.string().trim().max(200).optional().nullable(),
  homeArea: z.string().trim().max(200).optional().nullable(),
  /** Monthly add-on letting one room: the room type, so the sample names it. */
  roomLet: z.string().trim().max(120).optional().nullable(),
}).strict();

/**
 * The lease a tenant would sign for this listing, with sample names and dates,
 * so the landlord can read every word before going live. Built by the same
 * code as the real lease; nothing is saved.
 */
router.post("/lease-preview", asyncHandler(async (req: AuthedRequest, res: Response) => {
  const refusal = landlordGateRefusal(await landlordGate(prisma, req.user!.id));
  if (refusal) return res.status(403).json({ error: refusal });
  const body = previewSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Send the terms to preview." });
  const today = todayInEat();
  let terms;
  try {
    terms = parseLongStayTerms({ ...(body.data.terms as any), availableFrom: (body.data.terms as any)?.availableFrom || today }, today);
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || "Finish the monthly terms first." });
  }
  const owner = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { fullName: true, name: true } });
  const { text, moveInDate, termMonths } = await sampleLeaseText(prisma, {
    terms,
    houseRules: body.data.houseRules,
    landlordName: owner?.fullName || owner?.name || "[Your name]",
    homeTitle: body.data.homeTitle || "[This home]",
    homeArea: body.data.homeArea,
    roomLet: body.data.roomLet,
    today,
  });
  res.setHeader("Cache-Control", "no-store");
  return res.json({ text, version: LEASE_VERSION, sample: { moveInDate, termMonths } });
}) as RequestHandler);

const noSupportSession = blockImpersonated as RequestHandler;

// ---------- Monthly add-on on a nightly listing (docs/LONG_STAY_RENTALS.md section 16) ----------
// The listing is found by its public key and the owner's id, never by a row id.

const PROPERTY_KEY = /^[A-Za-z0-9_-]{6,80}$/;

async function ownListing(req: AuthedRequest, res: Response) {
  const key = String(req.params.key || "");
  if (!PROPERTY_KEY.test(key)) {
    res.status(404).json({ error: "Not found" });
    return null;
  }
  const property = await prisma.property.findFirst({
    where: { nrmsBookingKey: key, ownerId: req.user!.id },
    select: { id: true, ownerId: true, type: true, status: true, rentalMode: true, roomsSpec: true, title: true, services: true, longStayListing: true },
  });
  if (!property) res.status(404).json({ error: "Not found" });
  return property;
}

// Re-read the owner and room setup after acquiring the booking lock.
function changeAddon<T>(id: number, ownerId: number, apply: (tx: any, current: any) => Promise<T>) {
  return prisma.$transaction(async tx => {
    await lockPropertyCalendar(tx, id);
    const current = await tx.property.findFirst({ where: { id, ownerId },
      select: { id: true, ownerId: true, type: true, status: true, rentalMode: true, roomsSpec: true, title: true, services: true, longStayListing: true } });
    if (!current) throw new LongStayListingError("Not found", 404);
    return apply(tx, current);
  });
}

function audit(req: AuthedRequest, action: string, propertyId: number, after: unknown) {
  return writeAudit(req as any, action, "PROPERTY", null, after, propertyId);
}

function sendListingError(res: Response, error: unknown): boolean {
  if (error instanceof LongStayListingError) {
    res.status(error.status).json({ error: error.message, code: "LONG_STAY_ADDON" });
    return true;
  }
  return false;
}

router.get("/addon/:key", asyncHandler(async (req: AuthedRequest, res: Response) => {
  const property = await ownListing(req, res);
  if (!property) return;
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    eligibility: await addonEligibilityRefusal(prisma, property, req.user!.id),
    ...(req.query.inspection === "1" ? {
      inspection: (await publicInspectionReport(prisma, property.id, todayInEat())).report,
    } : {}),
    amenityGroups: MONTHLY_AMENITIES,
    rooms: addonRoomOptions(property.roomsSpec).map(room => ({ ...room, inherited: inheritedAmenities(property, room.code) })),
    addon: addonView(property.longStayListing),
    // The add-on's own living rules (never the nightly guests' house rules), as the lease uses them.
    houseRules: rawLivingRulesFor({ kind: "ADDON", residencyRules: property.longStayListing?.residencyRules }, property.services),
  });
}) as RequestHandler);

router.put("/addon/:key", noSupportSession, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const property = await ownListing(req, res);
  if (!property) return;
  const body = addonSaveSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: body.error.issues[0]?.message || "Check the monthly terms." });
  try {
    const { row, resubmitted } = await changeAddon(property.id, req.user!.id, (tx, current) => saveAddon(tx, current, req.user!.id, body.data));
    await audit(req, "LONG_STAY_ADDON_SAVED", property.id, { status: row.addonStatus, roomCode: row.roomCode, maxLeases: row.maxLeases });
    if (resubmitted) await notifyAdmins("long_stay_addon_pending", { propertyId: property.id, propertyKey: String(req.params.key), propertyTitle: property.title, changed: true }).catch(() => undefined);
    return res.json({ addon: addonView(row) });
  } catch (error) {
    if (sendListingError(res, error)) return;
    throw error;
  }
}) as RequestHandler);

router.patch("/addon/:key/settings", noSupportSession, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const property = await ownListing(req, res);
  if (!property) return;
  const body = addonSettingsSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Turnover is 0 to 7 days; monthly priority is on or off." });
  try {
    const row = await changeAddon(property.id, req.user!.id, (tx, current) => updateAddonSettings(tx, current, req.user!.id, body.data));
    await audit(req, "LONG_STAY_ADDON_SETTINGS", property.id, body.data);
    return res.json({ addon: addonView(row) });
  } catch (error) {
    if (sendListingError(res, error)) return;
    throw error;
  }
}) as RequestHandler);

router.post("/addon/:key/submit", noSupportSession, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const property = await ownListing(req, res);
  if (!property) return;
  try {
    await changeAddon(property.id, req.user!.id, (tx, current) => submitAddon(tx, current, req.user!.id));
    await audit(req, "LONG_STAY_ADDON_SUBMITTED", property.id, {});
    await notifyAdmins("long_stay_addon_pending", { propertyId: property.id, propertyKey: String(req.params.key), propertyTitle: property.title, changed: false }).catch(() => undefined);
    const row = await prisma.longStayListing.findUnique({ where: { propertyId: property.id } });
    return res.json({ addon: addonView(row) });
  } catch (error) {
    if (sendListingError(res, error)) return;
    throw error;
  }
}) as RequestHandler);

router.post("/addon/:key/withdraw", noSupportSession, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const property = await ownListing(req, res);
  if (!property) return;
  try {
    await changeAddon(property.id, req.user!.id, (tx, current) => withdrawAddon(tx, current, req.user!.id));
    await audit(req, "LONG_STAY_ADDON_WITHDRAWN", property.id, {});
    const row = await prisma.longStayListing.findUnique({ where: { propertyId: property.id } });
    return res.json({ addon: addonView(row) });
  } catch (error) {
    if (sendListingError(res, error)) return;
    throw error;
  }
}) as RequestHandler);

router.delete("/addon/:key", noSupportSession, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const property = await ownListing(req, res);
  if (!property) return;
  try {
    const told = await changeAddon(property.id, req.user!.id, (tx, current) => turnOffAddon(tx, current, req.user!.id));
    await audit(req, "LONG_STAY_ADDON_OFF", property.id, { reservationsClosed: told.length });
    for (const tenantId of told) {
      await notifyUser(tenantId, "long_stay_reservation_closed", { propertyTitle: property.title }).catch(() => undefined);
    }
    return res.json({ ok: true, reservationsClosed: told.length });
  } catch (error) {
    if (sendListingError(res, error)) return;
    throw error;
  }
}) as RequestHandler);

router.get("/tenancies", listTenancies("LANDLORD"));
router.get("/tenancies/:ref", getTenancy("LANDLORD"));
router.post("/tenancies/:ref/decline", noSupportSession, closeRequest("LANDLORD"));
router.post("/tenancies/:ref/messages", noSupportSession, sendMessage("LANDLORD"));
router.post("/tenancies/:ref/offer/accept", noSupportSession, acceptOfferRoute);
router.post("/tenancies/:ref/offer/decline", noSupportSession, closeRequest("LANDLORD"));
router.get("/tenancies/:ref/lease", getLease("LANDLORD"));
router.post("/tenancies/:ref/lease/accept", noSupportSession, acceptLeaseRoute("LANDLORD"));
router.post("/tenancies/:ref/move-in/confirm", noSupportSession, confirmMoveInRoute("LANDLORD"));
router.post("/tenancies/:ref/dispute", noSupportSession, disputeRoute("LANDLORD"));
router.post("/tenancies/:ref/photos", noSupportSession, photosRoute("LANDLORD"));
router.get("/tenancies/:ref/cancel-terms", cancelTermsRoute("LANDLORD"));
router.post("/tenancies/:ref/cancel-booking", noSupportSession, cancelReservedRoute("LANDLORD"));
router.post("/tenancies/:ref/notice", noSupportSession, noticeRoute("LANDLORD"));
router.post("/tenancies/:ref/move-out", noSupportSession, moveOutRoute);

export default router;
