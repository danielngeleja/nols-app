/**
 * Owner side of long-stay rentals (docs/LONG_STAY_RENTALS.md).
 *
 * GET  /api/owner/long-stay/eligibility   is long stay switched on for me, and the allowed options
 * POST /api/owner/long-stay/quote         what a tenant pays and what I receive, computed on the server
 * POST /api/owner/long-stay/lease-preview the full lease for my draft terms, with sample names and dates
 * GET  /api/owner/long-stay/homes         my monthly homes: where each stands, what is let, what I earn
 * PUT  /api/owner/long-stay/homes/:key/terms   rent and terms of a monthly-only home (a live home goes to NoLSAF for review)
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
import { longStayEligibilityBody, longStayQuoteFor } from "../lib/longStay/listingTools.js";
import { landlordGate, landlordGateRefusal, LongStayListingError, parseLongStayTerms, todayInEat } from "../lib/longStay/listing.js";
import { lockPropertyCalendar } from "../lib/longStay/leaseBlock.js";
import { MONTHLY_AMENITIES } from "../lib/longStay/listing.js";
import multer from "multer";
import { sanitizeText } from "../lib/sanitize.js";
import { deleteVisitPhoto, uploadVisitPhoto } from "../lib/salesVisitPhotos.js";
import { inspectionHistory } from "../lib/longStay/inspectionHistory.js";
import { InspectionError, inspectionCurrent, isInspectionRef, inheritedAmenities, publicInspectionReport, requestInspection } from "../lib/longStay/inspection.js";
import { isLongStayPropertyType } from "../lib/longStay/fees.js";
import { listingPhotos } from "../lib/longStay/monthlyPhotos.js";
import { addonEligibilityRefusal, addonRoomOptions, addonSaveSchema, addonSettingsSchema, addonView, saveAddon, submitAddon, turnOffAddon, updateAddonSettings, withdrawAddon } from "../lib/longStay/addon.js";
import { ownerMonthlyHomes } from "../lib/longStay/ownerHomes.js";
import { homeTermsSchema, saveHomeTerms } from "../lib/longStay/homeTerms.js";
import { cacheKeys, invalidateCache } from "../lib/performance.js";
import { audit as writeAudit } from "../lib/audit.js";
import { notifyAdmins, notifyOwner, notifyUser } from "../lib/notifications.js";
import { LEASE_VERSION } from "../lib/longStay/lease.js";
import { furnitureFacts, suppliedItems } from "../lib/longStay/furnishing.js";
import { sampleLeaseText } from "../lib/longStay/leasePreview.js";
import { rawLivingRulesFor } from "../lib/longStay/offerService.js";
import { requireOwnerStrongSession } from "../lib/ownerMfaPolicy.js";
import { ownerSettlement, acceptLeaseRoute, acceptOfferRoute, cancelReservedRoute, cancelTermsRoute, closeRequest, confirmMoveInRoute, disputeReplyRoute, disputeRoute, getLease, getTenancy, listTenancies, moveOutRoute, noticeRoute, photosRoute, sendMessage } from "../lib/longStay/tenancyRoutes.js";

const router = Router();
router.use(requireAuth as unknown as RequestHandler, requireRole("OWNER") as unknown as RequestHandler);

router.get("/eligibility", asyncHandler(async (req: AuthedRequest, res: Response) => {
  const gate = await landlordGate(prisma, req.user!.id);
  res.setHeader("Cache-Control", "no-store");
  return res.json(longStayEligibilityBody({
    granted: gate.granted,
    paused: gate.paused,
    pauseReason: gate.pauseReason,
    refusal: landlordGateRefusal(gate),
  }));
}) as RequestHandler);

router.post("/quote", asyncHandler(async (req: AuthedRequest, res: Response) => {
  // Only a landlord with the switch on needs a quote; nobody else learns the rates this way.
  const refusal = landlordGateRefusal(await landlordGate(prisma, req.user!.id));
  if (refusal) return res.status(403).json({ error: refusal });
  const result = await longStayQuoteFor(prisma, req.body);
  return res.status(result.status).json(result.body);
}) as RequestHandler);

const previewSchema = z.object({
  terms: z.unknown(),
  houseRules: z.unknown().optional(),
  homeTitle: z.string().trim().max(200).optional().nullable(),
  homeArea: z.string().trim().max(200).optional().nullable(),
  /** Monthly add-on letting one room: the room type, so the sample names it. */
  roomLet: z.string().trim().max(120).optional().nullable(),
  /** What the owner supplies, so the sample lists it as the real lease will. */
  supplied: z.array(z.string().trim().min(1).max(80)).max(60).optional(),
  /** Semi-furnished: what the owner said the tenant brings. */
  brings: z.array(z.string().trim().min(1).max(80)).max(60).optional(),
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
    // A home may already be available. Advance only the sample lease, never the saved terms.
    const draft = body.data.terms as Record<string, unknown> | null;
    const from = draft?.availableFrom;
    const day = from == null || from === "" ? today : z.iso.date().parse(from);
    terms = parseLongStayTerms({ ...draft, availableFrom: day < today ? today : day }, today);
  } catch (error: any) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: "Choose a valid availability date." });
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
    supplied: body.data.supplied,
    brings: body.data.brings,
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
    select: { id: true, ownerId: true, type: true, status: true, rentalMode: true, roomsSpec: true, title: true, services: true, photos: true, photoAreas: true, longStayListing: true },
  });
  if (!property) res.status(404).json({ error: "Not found" });
  return property;
}

// Re-read the owner and room setup after acquiring the booking lock.
function changeAddon<T>(id: number, ownerId: number, apply: (tx: any, current: any) => Promise<T>) {
  return prisma.$transaction(async tx => {
    await lockPropertyCalendar(tx, id);
    const current = await tx.property.findFirst({ where: { id, ownerId },
      select: { id: true, ownerId: true, type: true, status: true, rentalMode: true, roomsSpec: true, title: true, services: true, photos: true, photoAreas: true, longStayListing: true } });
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

router.get("/homes", asyncHandler(async (req: AuthedRequest, res: Response) => {
  res.setHeader("Cache-Control", "private, no-store");
  return res.json(await ownerMonthlyHomes(prisma, req.user!.id));
}) as RequestHandler);

router.put("/homes/:key/terms", noSupportSession, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const property = await ownListing(req, res);
  if (!property) return;
  const body = homeTermsSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Check the monthly rent and terms." });
  const { id } = property;
  try {
    const saved = await prisma.$transaction(async tx => {
      await lockPropertyCalendar(tx, id);
      return saveHomeTerms(tx, id, req.user!.id, body.data);
    });
    if (saved.changed) await audit(req, "LONG_STAY_HOME_TERMS_SAVED", id, { status: saved.status });
    await Promise.all([invalidateCache(cacheKeys.property(id)), invalidateCache("properties:list:*"), invalidateCache(cacheKeys.adminSummary())]).catch(() => undefined);
    if (saved.sentForReview) {
      const data = { propertyId: id, propertyTitle: saved.title, ownerId: req.user!.id };
      await Promise.all([notifyAdmins("property_submitted", data), notifyOwner(req.user!.id, "property_submitted", data)]).catch(() => undefined);
      // New terms do not undo a visit that already passed.
      const passed = await prisma.longStayInspection.findFirst({ where: { propertyId: id, status: "PASSED" }, orderBy: { reviewedAt: "desc" } });
      if (!inspectionCurrent(passed, todayInEat())) {
        const opened = await requestInspection(prisma, id, "FIRST").catch(() => null);
        if (opened?.created) await notifyAdmins("long_stay_inspection_needed", { inspectionId: opened.inspection.id, inspectionRef: opened.inspection.publicRef, propertyTitle: saved.title }).catch(() => undefined);
      }
    }
    return res.json({ status: saved.status, sentForReview: saved.sentForReview });
  } catch (error) {
    if (sendListingError(res, error)) return;
    throw error;
  }
}) as RequestHandler);

// Include pending homes here. The approved-home calendar cannot show a failed first visit.
router.get("/inspections", asyncHandler(async (req: AuthedRequest, res: Response) => {
  const visits = await prisma.longStayInspection.findMany({
    where: { property: { ownerId: req.user!.id } },
    orderBy: { id: "desc" },
    select: { propertyId: true, publicRef: true, status: true, reason: true, property: { select: { title: true, district: true } },
      corrections: { where: { ownerId: req.user!.id }, select: { id: true }, take: 1 } },
  });
  const failedHomes = new Set<number>();
  const seen = new Set<number>();
  const items: Array<{
    ref: string;
    title: string;
    district: string | null;
    status: string;
    reason: string;
    hasFailure: boolean;
    corrected: boolean;
  }> = [];
  for (const visit of [...visits].reverse()) {
    if (visit.status === "PASSED") failedHomes.delete(visit.propertyId);
    if (visit.status === "FAILED") failedHomes.add(visit.propertyId);
  }
  for (const visit of [...visits.filter(v => v.status !== "CANCELLED"), ...visits.filter(v => v.status === "CANCELLED")]) {
    if (seen.has(visit.propertyId)) continue;
    seen.add(visit.propertyId);
    items.push({ ref: visit.publicRef, title: visit.property.title, district: visit.property.district,
      status: visit.status, reason: visit.reason, hasFailure: failedHomes.has(visit.propertyId), corrected: visit.corrections.length > 0 });
  }
  res.setHeader("Cache-Control", "private, no-store");
  return res.json({ items });
}) as RequestHandler);

router.get("/inspections/:ref", asyncHandler(async (req: AuthedRequest, res: Response) => {
  const ref = String(req.params.ref);
  const visit = isInspectionRef(ref) && await prisma.longStayInspection.findFirst({
    where: { publicRef: ref, property: { ownerId: req.user!.id } }, select: { propertyId: true },
  });
  if (!visit) return res.status(404).json({ error: "Inspection not found." });
  res.setHeader("Cache-Control", "private, no-store");
  return res.json({ history: await inspectionHistory(visit.propertyId, req.user!.id) });
}) as RequestHandler);

const correctionUpload = multer({ storage: multer.memoryStorage(), limits: {
  files: 4, fields: 1, fieldSize: 8000, fileSize: 4 * 1024 * 1024,
} }).array("photos", 4);
const parseCorrection: RequestHandler = (req, res, next) => {
  correctionUpload(req, res, error => {
    if (error) return res.status(400).json({ error: "Use up to four photos, 4 MB each." });
    next();
  });
};
router.post("/inspections/:ref/corrections", noSupportSession, parseCorrection, asyncHandler(async (req: AuthedRequest, res: Response) => {
  const ref = String(req.params.ref);
  const ownerId = req.user!.id;
  const visit = isInspectionRef(ref) && await prisma.longStayInspection.findFirst({
    where: { publicRef: ref, property: { ownerId }, status: "FAILED" },
    select: { id: true, propertyId: true, property: { select: { title: true } } },
  });
  if (!visit) return res.status(404).json({ error: "Failed inspection not found." });
  const note = typeof req.body?.note === "string" ? sanitizeText(req.body.note).trim() : "";
  if (note.length < 5 || note.length > 1500) return res.status(400).json({ error: "Describe the corrections in 5 to 1,500 characters." });
  const files = ((req as any).files ?? []) as { buffer: Buffer; mimetype: string }[];
  if (files.some(f => !(f.mimetype === "image/jpeg" && f.buffer.subarray(0,3).toString("hex") === "ffd8ff") &&
      !(f.mimetype === "image/png" && f.buffer.subarray(0,8).toString("hex") === "89504e470d0a1a0a"))) {
    return res.status(400).json({ error: "Use JPEG or PNG photos." });
  }
  const photos: string[] = [];
  try {
    for (const file of files) photos.push(await uploadVisitPhoto(file.buffer, ownerId));
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM property WHERE id = ${visit.propertyId} FOR UPDATE`;
      const latest = await tx.longStayInspection.findMany({
        where: { propertyId: visit.propertyId, property: { ownerId }, status: { not: "CANCELLED" } },
        orderBy: { id: "desc" }, select: { id: true, status: true },
      });
      if (latest[0]?.status === "SUBMITTED" || latest.find(v => ["PASSED","FAILED"].includes(v.status))?.id !== visit.id) {
        throw new InspectionError("The inspection has moved on. Refresh to see the latest report.", 409);
      }
      const where = { inspectionId: visit.id, ownerId };
      const previous = await tx.longStayInspectionCorrection.findFirst({ where, orderBy: { id: "desc" } });
      if (previous?.note === note && !photos.length) throw new InspectionError("This correction is already saved.", 409);
      await tx.longStayInspectionCorrection.create({ data: { ...where, note, photos } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    await Promise.all(photos.map(deleteVisitPhoto));
    if (error instanceof InspectionError) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  await notifyAdmins("long_stay_inspection_needed", { inspectionRef: ref,
    propertyTitle: visit.property.title, corrections: true }).catch(() => undefined);
  return res.json({ ok: true });
}) as RequestHandler);


router.get("/addon/:key", asyncHandler(async (req: AuthedRequest, res: Response) => {
  const property = await ownListing(req, res);
  if (!property) return;
  res.setHeader("Cache-Control", "no-store");
  const pictures = listingPhotos(property);
  return res.json({
    eligibility: await addonEligibilityRefusal(prisma, property, req.user!.id),
    ...(req.query.inspection === "1" ? {
      inspection: (await publicInspectionReport(prisma, property.id, todayInEat())).report,
    } : {}),
    homeType: isLongStayPropertyType(property.type),
    amenityGroups: MONTHLY_AMENITIES,
    rooms: addonRoomOptions(property.roomsSpec).map(room => ({ ...room, furniture: furnitureFacts(property.roomsSpec, room.code), inherited: inheritedAmenities(property, room.code), supplied: suppliedItems(property.roomsSpec, "FURNISHED", room.code), photos: pictures.rooms.find(item => item.code === room.code)?.photos ?? [] })),
    // The listing's other photos, to show a tenant what the homes share.
    sharedPhotos: pictures.shared,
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
router.post("/tenancies/:ref/payout/request", noSupportSession, requireOwnerStrongSession, ownerSettlement("request"));
router.post("/tenancies/:ref/payout/receive", noSupportSession, requireOwnerStrongSession, ownerSettlement("receive"));
router.post("/tenancies/:ref/move-in/confirm", noSupportSession, confirmMoveInRoute("LANDLORD"));
router.post("/tenancies/:ref/dispute", noSupportSession, disputeRoute("LANDLORD"));
router.post("/tenancies/:ref/dispute/reply", noSupportSession, disputeReplyRoute("LANDLORD"));
router.post("/tenancies/:ref/photos", noSupportSession, photosRoute("LANDLORD"));
router.get("/tenancies/:ref/cancel-terms", cancelTermsRoute("LANDLORD"));
router.post("/tenancies/:ref/cancel-booking", noSupportSession, cancelReservedRoute("LANDLORD"));
router.post("/tenancies/:ref/notice", noSupportSession, noticeRoute("LANDLORD"));
router.post("/tenancies/:ref/move-out", noSupportSession, moveOutRoute);

export default router;
