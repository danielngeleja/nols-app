/**
 * Sales Partner side of long-stay rentals (docs/LONG_STAY_RENTALS.md section 13).
 *
 * GET  /api/sales/long-stay/inspections              homes NoLSAF asked me to inspect
 * GET  /api/sales/long-stay/inspections/queue        inspection work alongside the lead pipeline (incl. invitations)
 * POST /api/sales/long-stay/inspections/:ref/accept  take an invitation: contact and pin open, 5 days to visit
 * POST /api/sales/long-stay/inspections/:ref/decline { reason }: NoLSAF invites someone else
 * POST /api/sales/long-stay/inspections/:ref/report  multipart: three photos, position, checklist, findings, recommendation, note
 * GET  /api/sales/long-stay/visits                   tenants I accompany to view a home
 *
 * A partner only ever sees inspections assigned to them. Photos are uploaded
 * by the API to private storage and hashed; the distance from the listing's
 * pin and the warning signs are worked out on the server. A support session
 * can read but never report.
 */
import { createHash } from "node:crypto";
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import multer from "multer";
import { prisma } from "@nolsaf/prisma";
import { blockImpersonated, requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { partnerIdFor, requireActivePartnerContract, requireWorkspaceAccess, type SalesAuthedRequest } from "../middleware/salesWorkspace.js";
import { limitSalesLeadRead, limitSalesLeadWrite } from "../middleware/rateLimit.js";
import { sanitizeText } from "../lib/sanitize.js";
import { audit } from "../lib/audit.js";
import { notifyAdmins } from "../lib/notifications.js";
import { deleteVisitPhoto, uploadVisitPhoto } from "../lib/salesVisitPhotos.js";
import { z } from "zod";
import { addonLines, addonRoomLabel } from "../lib/longStay/leaseBlock.js";
import { acceptInspection, CHECKLIST, checkReport, monthlyChecks, inspectionPropertySelect, declineInspection, INSPECTION_PHOTO_COUNT, INSPECTION_PHOTO_SLOTS, InspectionError, isInspectionRef, reportSchema, submitInspection } from "../lib/longStay/inspection.js";

const router = Router();
const db = prisma as any;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const PHOTO_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif"]);

router.use(requireAuth as RequestHandler, requireWorkspaceAccess("SALES"), requireActivePartnerContract);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PHOTO_BYTES, files: INSPECTION_PHOTO_COUNT } });
function parsePhotos(req: Request, res: Response, next: NextFunction) {
  upload.array("photos", INSPECTION_PHOTO_COUNT)(req, res, (error: any) => {
    if (!error) return next();
    if (error?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "A photo is too large. The limit is 8 MB each." });
    if (error?.code === "LIMIT_FILE_COUNT" || error?.code === "LIMIT_UNEXPECTED_FILE") return res.status(400).json({ error: `Send exactly ${INSPECTION_PHOTO_COUNT} photos.` });
    return res.status(400).json({ error: "The photos could not be read." });
  });
}

const day = (v: Date | string | null | undefined) => (v ? new Date(v).toISOString().slice(0, 10) : null);

router.get("/long-stay/inspections/queue", limitSalesLeadRead as any, asyncHandler(async (req: SalesAuthedRequest, res: Response) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const assigned = { salesPartnerId: partnerId, status: "ASSIGNED" };
  const invitedWhere = { salesPartnerId: partnerId, status: "INVITED", dueBy: { gte: new Date() } };
  const [toVisit, inReview, upcoming, invitations] = await Promise.all([
    db.longStayInspection.count({ where: assigned }),
    db.longStayInspection.count({ where: { salesPartnerId: partnerId, status: "SUBMITTED" } }),
    db.longStayInspection.findMany({
      where: assigned,
      orderBy: [{ dueBy: "asc" }, { id: "asc" }],
      take: 3,
      select: { publicRef: true, dueBy: true, reviewedAt: true, property: { select: { title: true, district: true, regionName: true } } },
    }),
    db.longStayInspection.findMany({
      where: invitedWhere,
      orderBy: [{ dueBy: "asc" }, { id: "asc" }],
      take: 5,
      select: { publicRef: true, dueBy: true, property: { select: { district: true, regionName: true, type: true } } },
    }),
  ]);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    toVisit,
    inReview,
    // Waiting for this partner's yes or no. Area only until they accept.
    invited: invitations.length,
    invitations: invitations.map((item: any) => ({
      ref: item.publicRef,
      area: [item.property?.district, item.property?.regionName].filter(Boolean).join(", "),
      type: item.property?.type ?? null,
      replyBy: item.dueBy,
    })),
    upcoming: upcoming.map((item: any) => ({
      ref: item.publicRef,
      title: item.property?.title ?? null,
      area: [item.property?.district, item.property?.regionName].filter(Boolean).join(", "),
      dueBy: item.dueBy,
      redo: Boolean(item.reviewedAt),
    })),
  });
}));

router.get("/long-stay/inspections", limitSalesLeadRead as any, asyncHandler(async (req: SalesAuthedRequest, res: Response) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const ref = req.query.inspection;
  const since = new Date(Date.now() - 60 * 86_400_000);
  const include = {
    property: {
      select: {
        title: true, district: true, regionName: true, latitude: true, longitude: true, type: true, roomsSpec: true, services: true,
        owner: { select: { name: true, fullName: true, phone: true } },
        longStayListing: { select: { monthlyRent: true, currency: true, furnished: true, utilities: true, kind: true, residencyRules: true, roomCode: true, maxLeases: true, addonRooms: true } },
      },
    },
  };
  const now = new Date();
  const rows = await db.longStayInspection.findMany({
    where: {
      salesPartnerId: partnerId,
      OR: [
        { status: "INVITED", dueBy: { gte: now } },
        { status: { in: ["ASSIGNED", "SUBMITTED"] } },
        { status: { in: ["PASSED", "FAILED"] }, reviewedAt: { gte: since } },
      ],
    },
    orderBy: [{ status: "asc" }, { dueBy: "asc" }],
    take: 100,
    include,
  });
  if (isInspectionRef(ref) && !rows.some((row: any) => row.publicRef === ref)) {
    const focused = await db.longStayInspection.findFirst({
      where: { salesPartnerId: partnerId, publicRef: ref, status: { in: ["INVITED", "ASSIGNED", "SUBMITTED", "PASSED", "FAILED"] } },
      include,
    });
    if (focused) rows.unshift(focused);
  }
  // What an accepted report earns, so the partner can decide on the invitation.
  let inspectionFee = 25000;
  try {
    const settings = await db.systemSetting.findUnique({ where: { id: 1 }, select: { longStayInspectionFee: true } });
    inspectionFee = Math.max(0, Math.round(Number(settings?.longStayInspectionFee ?? 25000)));
  } catch { /* default fee */ }
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    inspectionFee,
    checklist: CHECKLIST,
    minPhotos: INSPECTION_PHOTO_COUNT,
    maxPhotos: INSPECTION_PHOTO_COUNT,
    photoSlots: INSPECTION_PHOTO_SLOTS,
    items: rows.map((r: any) => ({
      monthlyChecks: r.status === "ASSIGNED" ? monthlyChecks(r.property) : [],
      ref: r.publicRef,
      status: r.status,
      reason: r.reason,
      assignedAt: r.assignedAt,
      // While INVITED, dueBy is the reply deadline; once accepted it is the visit deadline.
      dueBy: r.status === "INVITED" ? null : r.dueBy,
      replyBy: r.status === "INVITED" ? r.dueBy : null,
      home: {
        title: r.property?.title ?? null,
        type: r.property?.type ?? null,
        area: [r.property?.district, r.property?.regionName].filter(Boolean).join(", "),
        // The partner goes to the home, so they get the exact pin.
        pin: r.status === "ASSIGNED" && r.property?.latitude != null && r.property?.longitude != null ? { lat: Number(r.property.latitude), lng: Number(r.property.longitude) } : null,
        listing: r.property?.longStayListing ? {
          monthlyRent: Number(r.property.longStayListing.monthlyRent),
          currency: r.property.longStayListing.currency,
          furnished: r.property.longStayListing.furnished,
          utilities: r.property.longStayListing.utilities,
          // A nightly listing that also rents monthly: what the tenant gets, so that is what the partner inspects.
          letMonthly: r.property.longStayListing.kind === "ADDON" || r.property.longStayListing.roomCode
            ? ((lines) => lines
              ? { room: lines.map((l) => addonRoomLabel(r.property.roomsSpec, l.roomCode)).join(" and "), count: lines.reduce((n, l) => n + l.maxLeases, 0) }
              : { room: null, count: 1 })(addonLines(r.property.longStayListing))
            : null,
        } : null,
      },
      landlord: r.status === "ASSIGNED"
        ? { name: r.property?.owner?.fullName || r.property?.owner?.name || null, phone: r.property?.owner?.phone ?? null }
        : { name: null, phone: null },
      reviewNote: r.status === "SUBMITTED" ? null : r.reviewNote,
      submittedAt: r.submittedAt,
      reviewedAt: r.reviewedAt,
      feeAmount: r.feeAmount != null ? Number(r.feeAmount) : null,
      validUntil: day(r.validUntil),
    })),
  });
}));

const declineSchema = z.object({ reason: z.string().trim().min(3).max(300) }).strict();

/** Accept an inspection invitation: the landlord contact and exact pin open, 5 days to visit start. */
router.post("/long-stay/inspections/:ref/accept", blockImpersonated as RequestHandler, limitSalesLeadWrite as any, asyncHandler(async (req: SalesAuthedRequest, res: Response) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const ref = String(req.params.ref);
  if (!isInspectionRef(ref)) return res.status(404).json({ error: "Not found" });
  const inspection = await db.longStayInspection.findFirst({ where: { publicRef: ref, salesPartnerId: partnerId } });
  if (!inspection) return res.status(404).json({ error: "Not found" });
  const partner = await db.salesPartnerProfile.findUnique({ where: { id: partnerId }, select: { id: true, userId: true, agentCode: true } });
  if (!partner) return res.status(403).json({ error: "Sales partner context required" });
  let result;
  try {
    result = await acceptInspection(db, inspection, partner);
  } catch (error) {
    if (error instanceof InspectionError) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  await audit(req as any, "LONG_STAY_INSPECTION_ACCEPT", "PROPERTY", { status: "INVITED" }, { ref, partner: partner.agentCode, dueBy: result.dueBy }, inspection.propertyId);
  return res.json({ ok: true, status: "ASSIGNED", dueBy: result.dueBy });
}));

/** Decline an inspection invitation with a reason; NoLSAF invites someone else. */
router.post("/long-stay/inspections/:ref/decline", blockImpersonated as RequestHandler, limitSalesLeadWrite as any, asyncHandler(async (req: SalesAuthedRequest, res: Response) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const ref = String(req.params.ref);
  if (!isInspectionRef(ref)) return res.status(404).json({ error: "Not found" });
  const body = declineSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: "Tell NoLSAF briefly why you cannot go (at least 3 characters)." });
  const inspection = await db.longStayInspection.findFirst({ where: { publicRef: ref, salesPartnerId: partnerId } });
  if (!inspection) return res.status(404).json({ error: "Not found" });
  const reason = sanitizeText(body.data.reason).slice(0, 300);
  try {
    await declineInspection(db, inspection, partnerId);
  } catch (error) {
    if (error instanceof InspectionError) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  await audit(req as any, "LONG_STAY_INSPECTION_DECLINE", "PROPERTY", { status: "INVITED", partnerId }, { ref, reason }, inspection.propertyId);
  const property = await db.property.findUnique({ where: { id: inspection.propertyId }, select: { title: true } }).catch(() => null);
  await notifyAdmins("long_stay_inspection_needed", { propertyTitle: property?.title ?? null, reason: "partner_declined", note: reason }).catch(() => undefined);
  return res.json({ ok: true, status: "REQUESTED" });
}));

router.post(
  "/long-stay/inspections/:ref/report",
  blockImpersonated as RequestHandler,
  limitSalesLeadWrite as any,
  parsePhotos,
  asyncHandler(async (req: SalesAuthedRequest, res: Response) => {
    const partnerId = partnerIdFor(req);
    if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
    const ref = String(req.params.ref);
    if (!isInspectionRef(ref)) return res.status(404).json({ error: "Not found" });
    const inspection = await db.longStayInspection.findFirst({ where: { publicRef: ref, salesPartnerId: partnerId } });
    if (!inspection) return res.status(404).json({ error: "Not found" });
    if (inspection.status !== "ASSIGNED") return res.status(409).json({ error: "This inspection is no longer waiting for a report." });

    const body = req.body ?? {};
    let checklist: unknown;
    let findings: unknown;
    try {
      checklist = JSON.parse(String(body.checklist ?? "null"));
      findings = JSON.parse(String(body.findings ?? "{}"));
    } catch {
      return res.status(400).json({ error: "The checklist or findings could not be read." });
    }
    const parsed = reportSchema.safeParse({ ...body, checklist, findings, note: sanitizeText(String(body.note || "")) });
    if (!parsed.success) {
      const invalidFindings = parsed.error.issues.some(({ path }) => path[0] === "findings");
      return res.status(400).json({ error: invalidFindings
        ? "Findings need a short note and, if linked, one of the three inspection photos."
        : "Location, every checklist item, your recommendation and a note (10 characters or more) are required." });
    }

    const files = ((req as any).files ?? []) as Array<{ buffer: Buffer; size: number; mimetype: string }>;
    if (files.length !== INSPECTION_PHOTO_COUNT) return res.status(400).json({ error: `Take exactly ${INSPECTION_PHOTO_COUNT} photos at the home.` });
    if (files.some((f) => !PHOTO_TYPES.has(String(f.mimetype).toLowerCase()))) return res.status(400).json({ error: "Photos must be JPEG, PNG, WebP or HEIC images." });

    const uploaded: Array<{ publicId: string; hash: string; bytes: number }> = [];
    let outcome: Awaited<ReturnType<typeof submitInspection>>;
    try {
      const home = await db.property.findUnique({ where: { id: inspection.propertyId }, select: inspectionPropertySelect });
      checkReport(parsed.data, new Date(), monthlyChecks(home));
      for (const file of files) {
        const hash = createHash("sha256").update(file.buffer).digest("hex");
        const publicId = await uploadVisitPhoto(file.buffer, partnerId);
        uploaded.push({ publicId, hash, bytes: file.size });
      }
      outcome = await submitInspection(db, inspection, partnerId, parsed.data, uploaded);
    } catch (error) {
      await Promise.all(uploaded.map((p) => deleteVisitPhoto(p.publicId)));
      if (error instanceof InspectionError) return res.status(error.status).json({ error: error.message });
      if ((error as any)?.message === "CLOUDINARY_NOT_CONFIGURED") return res.status(503).json({ error: "Photo storage is unavailable. Try again later." });
      throw error;
    }
    await audit(req as any, "LONG_STAY_INSPECTION_REPORT", "PROPERTY", null, { ref, recommendation: parsed.data.recommendation, ...outcome }, inspection.propertyId);
    const property = await db.property.findUnique({ where: { id: inspection.propertyId }, select: { title: true } }).catch(() => null);
    await notifyAdmins("long_stay_inspection_report", { inspectionId: inspection.id, inspectionRef: ref, propertyTitle: property?.title ?? null, recommendation: parsed.data.recommendation, flags: outcome.flags });
    return res.status(201).json({ ok: true, status: "SUBMITTED", distanceMeters: outcome.distanceMeters, flags: outcome.flags });
  }),
);

router.get("/long-stay/visits", limitSalesLeadRead as any, asyncHandler(async (req: SalesAuthedRequest, res: Response) => {
  const partnerId = partnerIdFor(req);
  if (!partnerId) return res.status(403).json({ error: "Sales partner context required" });
  const rows = await db.longStayEnquiry.findMany({
    where: { salesPartnerId: partnerId, kind: "VISIT", visitAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
    orderBy: { visitAt: "asc" },
    take: 50,
    include: {
      property: { select: { title: true, district: true, regionName: true, latitude: true, longitude: true } },
      user: { select: { name: true, fullName: true, phone: true } },
    },
  });
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    items: rows.map((r: any) => ({
      ref: r.publicRef,
      visitAt: r.visitAt,
      status: r.status,
      note: r.answer,
      home: { title: r.property?.title ?? null, area: [r.property?.district, r.property?.regionName].filter(Boolean).join(", "), pin: r.property?.latitude != null ? { lat: Number(r.property.latitude), lng: Number(r.property.longitude) } : null },
      tenant: { name: r.user?.fullName || r.user?.name || null, phone: r.user?.phone ?? null },
    })),
  });
}));

export default router;
