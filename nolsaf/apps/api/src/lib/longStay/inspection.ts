/**
 * On-site inspection of long-stay homes by NoLSAF Sales Partners
 * (docs/LONG_STAY_RENTALS.md section 13).
 *
 *  - A current pass is required for reservations. The API can also require it
 *    for listing approval. A pass lasts a year and ends at once
 *    when NoLSAF upholds a dispute about the home (AFTER_DISPUTE).
 *  - An admin assigns a partner. The partner may not be the owner, nor the
 *    partner who brought the home in (no marking your own homework).
 *  - The partner reports from the home: a fixed checklist, exactly three photos
 *    (private, hashed), the phone's GPS position and a recommendation. The
 *    server works out the distance from the listing's pin and the warning
 *    signs; the phone is never trusted for them.
 *  - An admin decides: PASS, FAIL (the home falls short) or REDO (the report
 *    is not good enough; back to the partner, no fee). PASS is refused while
 *    the report carries a serious warning sign.
 *  - The partner earns a flat fee for every report NoLSAF accepts (PASS or
 *    FAIL), never more for a pass, so passing a bad home pays nothing extra.
 */
import { effectiveRoomSelectionCode, roomsSpecEntries, roomTypeNameFor } from "../roomSelectionCode.js";
import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { haversineMeters } from "../salesLeadVisits.js";
import { isContractEarning } from "../salesPartner.js";
import { sanitizeText } from "../sanitize.js";
import { MONTHLY_AMENITIES, todayInEat } from "./listing.js";

export class InspectionError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "InspectionError";
  }
}

export const INSPECTION_REF = /^li_[A-Za-z0-9_-]{22}$/;
export const newInspectionRef = () => `li_${randomBytes(16).toString("base64url")}`;
export const isInspectionRef = (v: unknown): v is string => typeof v === "string" && INSPECTION_REF.test(v);

export const INSPECTION_VALID_MONTHS = 12;
/** A partner gets this long to visit after accepting. */
export const INSPECTION_DUE_DAYS = 5;
/**
 * An invited partner has this long to accept or decline before the
 * invitation lapses and the home goes back to the admin to invite someone else.
 */
export const INSPECTION_REPLY_HOURS = 24;
export const INSPECTION_PHOTO_SLOTS = [
  { label: "Property entrance", hint: "Show the gate, building entrance or unit door." },
  { label: "Inside the home", hint: "Take a wide photo of the main living area." },
  { label: "Key finding", hint: "Show the most serious issue. If none is visible, show the kitchen or bathroom." },
] as const;
export const INSPECTION_PHOTO_COUNT = INSPECTION_PHOTO_SLOTS.length;
/** Further than this from the listing's pin and the report cannot pass. */
export const FAR_FROM_PIN_METERS = 300;
export const LOW_ACCURACY_METERS = 100;
/** A report captured offline may be sent up to 48 hours later. */
export const MAX_CAPTURE_DELAY_MS = 48 * 3_600_000;

/**
 * REQUESTED (no partner) -> INVITED (partner asked, 24h to reply) -> ASSIGNED
 * (accepted, 5 days to visit) -> SUBMITTED -> PASSED | FAILED. A decline or a
 * lapsed invitation returns the home to REQUESTED.
 */
export const OPEN_INSPECTION_STATUSES = ["REQUESTED", "INVITED", "ASSIGNED", "SUBMITTED"] as const;

export function longStayInspectionRequiredForApproval(): boolean {
  return process.env.LONG_STAY_REQUIRE_INSPECTION === "1";
}

/** The standards a long-stay home must meet. `required` items must PASS for a home to pass. */
export const CHECKLIST: Array<{ key: string; label: string; required: boolean }> = [
  { key: "MATCHES_LISTING", label: "The home matches the listing's photos, rooms, supplied furniture and description", required: true },
  { key: "LOCATION", label: "The home is at the listed location", required: true },
  { key: "RIGHT_TO_LET", label: "Met the owner or their agent and saw proof they may let it", required: true },
  { key: "WATER", label: "Running water works", required: true },
  { key: "POWER", label: "Electricity works, with its own meter or a clear sharing rule", required: true },
  { key: "SANITATION", label: "Toilet and bathroom work and are clean", required: true },
  { key: "SECURITY", label: "Doors and windows lock; the compound is secure", required: true },
  { key: "STRUCTURE", label: "No serious damage, leaks or damp", required: true },
  { key: "SAFETY", label: "No exposed wiring or obvious fire or health risk", required: true },
  { key: "ACCESS", label: "The home can be reached by road in the rainy season", required: false },
  { key: "FURNISHING", label: "Supplied beds, furniture and appliances match the listing, including items not supplied", required: false },
  { key: "UTILITIES_AS_LISTED", label: "Utilities included or excluded as listed", required: false },
];
type MonthlyCheck = { key: string; label: string; required: true };
const featureKey = (item: string) => item.toLowerCase().replace(/\b(free|included|inclusive|complimentary)\b/g, "").replace(/[^a-z0-9]/g, "")
  .replace(/^(cctvcameras|securitycameras)$/, "cctv").replace(/^ac$/, "airconditioning");

// Only read the selected unit's existing features. A neighbouring unit's CCTV
// cannot stand in for this one's. Shared facilities apply across the property.
export function inheritedAmenities(property: any, roomCode: string | null): string[] {
  const rooms = roomsSpecEntries(property?.roomsSpec);
  const room: any = roomCode == null ? (rooms.length === 1 ? rooms[0] : null)
    : rooms.find(entry => effectiveRoomSelectionCode(entry) === roomCode);
  const services = property?.services;
  const items = [room?.amenities, room?.otherAmenities, room?.bathItems, services, services?.tags]
    .flatMap(list => Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : []);
  for (const [key, label] of [["cctv", "CCTV"], ["ac", "Air conditioning"]]) {
    if (["1", "true", "yes"].includes(String(services?.[key]).toLowerCase())) items.push(label);
  }
  const existing = new Set(items.map(featureKey));
  return Object.values(MONTHLY_AMENITIES).flat().filter(item => existing.has(featureKey(item)));
}

export function monthlyChecks(property: any): MonthlyCheck[] {
  const listing = property?.longStayListing;
  const groups = listing?.residencyRules?.monthlyAmenities;
  if (listing?.kind !== "ADDON" || !Array.isArray(groups)) return [];
  const checks = new Map<string, MonthlyCheck>();
  for (const { roomCode, items } of groups) {
    const inherited = new Set(inheritedAmenities(property, roomCode).map(featureKey));
    const room = roomsSpecEntries(property.roomsSpec).find(entry => effectiveRoomSelectionCode(entry) === roomCode);
    const name = roomCode ? roomTypeNameFor(room) || roomCode : "Whole home";
    const target = roomCode && name !== roomCode ? name + " (" + roomCode + ")" : name;
    for (const item of items) {
      if (inherited.has(featureKey(item))) continue;
      const key = "MONTHLY_" + createHash("sha256").update(JSON.stringify([roomCode, item])).digest("hex").slice(0, 24);
      checks.set(key, { key, label: target + " · " + item, required: true });
    }
  }
  return [...checks.values()];
}

export const inspectionPropertySelect = {
  roomsSpec: true, services: true, longStayListing: { select: { kind: true, residencyRules: true } },
} as const;

export function coversMonthlyChecks(saved: any, checks: MonthlyCheck[]) {
  return checks.every(check => saved?.[check.key] === "PASS" &&
    Array.isArray(saved.monthlyChecks) && saved.monthlyChecks.some((item: any) => item.key === check.key));
}

const CHECK_KEYS = CHECKLIST.map((c) => c.key);
const REQUIRED = CHECKLIST.filter((c) => c.required).map((c) => c.key);

export const INSPECTION_FLAGS = ["NO_PIN", "FAR_FROM_PIN", "LOW_ACCURACY", "DUPLICATE_PHOTO", "LATE_UPLOAD"] as const;
export type InspectionFlag = (typeof INSPECTION_FLAGS)[number];
/** Signs that make a report unsafe to pass. */
export const BLOCKING_FLAGS: InspectionFlag[] = ["FAR_FROM_PIN", "DUPLICATE_PHOTO"];

const checkAnswer = z.enum(["PASS", "FAIL", "NA"]);
const findingSchema = z.object({
  note: z.string().transform((text) => sanitizeText(text).trim()).pipe(z.string().min(3).max(300)),
  photoIndex: z.number().int().min(0).max(INSPECTION_PHOTO_COUNT - 1).optional(),
}).strict();

export function inspectionEvidence(savedChecklist: unknown, photos: unknown) {
  const saved = savedChecklist && typeof savedChecklist === "object" ? savedChecklist as Record<string, unknown> : {};
  const checklist: Record<string, z.infer<typeof checkAnswer>> = {};
  const findings: Record<string, z.infer<typeof findingSchema>> = {};
  const savedFindings = saved.findings && typeof saved.findings === "object" ? saved.findings as Record<string, unknown> : {};
  const extra = Array.isArray(saved.monthlyChecks) ? saved.monthlyChecks.filter(
    item => typeof item?.label === "string" && /^MONTHLY_[a-f0-9]{24}$/.test(item.key) && item.required === true,
  ) : [];
  for (const key of [...CHECK_KEYS, ...extra.map(item => item.key)]) {
    const answer = checkAnswer.safeParse(saved[key]);
    if (!answer.success) continue;
    checklist[key] = answer.data;
    if (answer.data === "FAIL") {
      const finding = findingSchema.safeParse(savedFindings[key]);
      if (finding.success) findings[key] = finding.data;
    }
  }
  const photoCount = Array.isArray(photos) ? photos.length : 0;
  return {
    checklist, findings, photoCount, ...(extra.length ? { monthlyChecks: extra } : {}),
    photoLabels: photoCount === INSPECTION_PHOTO_COUNT ? INSPECTION_PHOTO_SLOTS.map(({ label }) => label) : [],
  };
}

export const reportSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  accuracyMeters: z.coerce.number().int().min(0).max(5000),
  capturedAt: z.string().datetime({ offset: true }),
  checklist: z.record(z.string(), checkAnswer),
  findings: z.record(z.string(), findingSchema).default({}),
  recommendation: z.enum(["PASS", "FAIL"]),
  note: z.string().trim().min(10).max(1000),
}).strict();
export type InspectionReport = z.infer<typeof reportSchema>;

export const reviewSchema = z.object({
  decision: z.enum(["PASS", "FAIL", "REDO"]),
  note: z.string().trim().min(5).max(500),
}).strict();

function addMonthsDay(day: string, months: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(d, last));
  return date.toISOString().slice(0, 10);
}
const dayOf = (v: Date | string | null | undefined) => (v ? new Date(v).toISOString().slice(0, 10) : null);

/** Checks the checklist is complete and consistent with the recommendation. */
export function checkReport(report: InspectionReport, now = new Date(), extra: MonthlyCheck[] = []) {
  const expected = [...CHECK_KEYS, ...extra.map(c => c.key)];
  const required = [...REQUIRED, ...extra.map(c => c.key)];
  const keys = Object.keys(report.checklist);
  if (keys.some((k) => !expected.includes(k)) || expected.some((k) => !keys.includes(k))) {
    throw new InspectionError(extra.length ? "Answer every item, including monthly amenities. Refresh the visit if the listing changed." : "Answer every item on the checklist.");
  }
  const failed = required.filter((k) => report.checklist[k] !== "PASS");
  if (required.some((k) => report.checklist[k] === "NA")) {
    throw new InspectionError("Required items must be answered Yes or No.");
  }
  if (report.recommendation === "PASS" && failed.length) {
    throw new InspectionError("A home cannot pass while a required item is not met. Recommend FAIL, or check again.");
  }
  if (Object.keys(report.findings).some((key) => !expected.includes(key) || report.checklist[key] !== "FAIL")) {
    throw new InspectionError("Findings can only be recorded for items answered No.");
  }
  if (expected.some((key) => report.checklist[key] === "FAIL" && !report.findings[key])) {
    throw new InspectionError("Add a short finding for every item answered No.");
  }
  const captured = new Date(report.capturedAt);
  if (captured.getTime() > now.getTime() + 2 * 60_000) throw new InspectionError("The capture time is in the future. Check the phone's clock.");
  if (now.getTime() - captured.getTime() > MAX_CAPTURE_DELAY_MS) throw new InspectionError("This report was captured more than 48 hours ago. Visit again.");
  return { failedRequired: failed };
}

/** Distance from the listing's pin and warning signs, worked out on the server. */
export function evaluatePosition(
  report: { latitude: number; longitude: number; accuracyMeters: number; capturedAt: string },
  pin: { latitude: unknown; longitude: unknown } | null,
  now = new Date(),
): { distanceMeters: number | null; flags: InspectionFlag[] } {
  const flags: InspectionFlag[] = [];
  const lat = Number(pin?.latitude);
  const lng = Number(pin?.longitude);
  let distanceMeters: number | null = null;
  if (!pin || pin.latitude == null || pin.longitude == null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    flags.push("NO_PIN");
  } else {
    distanceMeters = haversineMeters({ lat, lng }, { lat: report.latitude, lng: report.longitude });
    if (distanceMeters > FAR_FROM_PIN_METERS) flags.push("FAR_FROM_PIN");
  }
  if (report.accuracyMeters > LOW_ACCURACY_METERS) flags.push("LOW_ACCURACY");
  if (now.getTime() - new Date(report.capturedAt).getTime() > 6 * 3_600_000) flags.push("LATE_UPLOAD");
  return { distanceMeters, flags };
}

/** Whether a home is inspected and the inspection still runs today. */
export function inspectionCurrent(row: { status: string; validUntil: Date | string | null } | null | undefined, today: string): boolean {
  const until = dayOf(row?.validUntil);
  return Boolean(row && row.status === "PASSED" && until && until >= today);
}

/** The latest passed inspection of a home, or null. */
export async function latestPassedInspection(db: any, propertyId: number, includePublicReport = false, includeInspector = false) {
  return db.longStayInspection.findFirst({
    where: { propertyId, status: "PASSED" },
    orderBy: { reviewedAt: "desc" },
    select: {
      status: true, validUntil: true, reviewedAt: true,
      ...(includePublicReport ? { capturedAt: true, checklist: true } : {}),
      ...(includeInspector ? inspectionPartnerSelect : {}),
    },
  });
}

/** Why a home lacks a current inspection, or null. */
export async function inspectionRefusal(db: any, propertyId: number, today: string): Promise<string | null> {
  const passed = await latestPassedInspection(db, propertyId);
  if (inspectionCurrent(passed, today)) return null;
  return passed ? "This home's NoLSAF inspection has run out. A Sales Partner must inspect it again." : "A NoLSAF Sales Partner must inspect this home first.";
}

/** Keep the visit in the queue while applying the server's approval policy. */
export async function prepareInspectionForApproval(db: any, propertyId: number, today: string) {
  const required = longStayInspectionRequiredForApproval();
  const refusal = await inspectionRefusal(db, propertyId, today).catch((error) => {
    if (required) throw error;
    return null;
  });
  if (!refusal) return { refusal: null, opened: null };

  const request = await requestInspection(db, propertyId, "FIRST").catch(() => null);
  return { refusal: required ? refusal : null, opened: request?.created ? request.inspection : null };
}

/**
 * Opens an inspection request for a home unless one is already open.
 * Returns the open or new row.
 */
export async function requestInspection(
  db: any, propertyId: number, reason: "FIRST" | "YEARLY" | "AFTER_DISPUTE" | "RELISTED" | "REINSPECTION",
  failedRef?: string,
): Promise<{ inspection: any; created: boolean }> {
  // Prisma transaction proxies may also expose $transaction. Enter once and
  // keep the property lock, decision check and insert on the same client.
  return db.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM property WHERE id = ${propertyId} FOR UPDATE`;
    const open = await tx.longStayInspection.findFirst({ where: { propertyId, status: { in: [...OPEN_INSPECTION_STATUSES] } } });
    const last = await tx.longStayInspection.findFirst({
      where: { propertyId, status: { in: ["PASSED", "FAILED"] } }, orderBy: { id: "desc" },
      select: { id: true, publicRef: true, status: true },
    });
    if (failedRef && (last?.status !== "FAILED" || last.publicRef !== failedRef)) {
      throw new InspectionError("A newer inspection decision exists. Open the latest visit.", 409);
    }
    if (open) return { inspection: open, created: false };
    const followUp = last?.status === "FAILED";
    const inspection = await tx.longStayInspection.create({ data: {
      publicRef: newInspectionRef(), propertyId, status: "REQUESTED",
      reason: followUp && reason !== "AFTER_DISPUTE" ? "REINSPECTION" : reason,
      ...(followUp ? { followUpOfId: last.id } : {}),
    } });
    return { inspection, created: true };
  });
}

/** Why this partner may not inspect this home, or null. */
export async function partnerConflict(db: any, partner: { id: number; userId: number }, propertyId: number): Promise<string | null> {
  const property = await db.property.findUnique({ where: { id: propertyId }, select: { ownerId: true, salesAssistedListing: { select: { salesPartnerId: true } } } });
  if (!property) return "Home not found.";
  if (property.ownerId === partner.userId) return "A partner cannot inspect their own home.";
  const brought = await db.propertySalesAttribution.findFirst({ where: { propertyId, salesPartnerId: partner.id }, select: { id: true } });
  if (brought || property.salesAssistedListing?.salesPartnerId === partner.id) return "This partner brought the home to NoLSAF, so another partner must inspect it.";
  return null;
}

/**
 * NoLSAF invites a partner. The partner must accept within
 * INSPECTION_REPLY_HOURS (dueBy holds that reply deadline while INVITED);
 * accepting starts the 5 days to visit. Inviting someone else replaces any
 * earlier invitation or acceptance that has not been reported on yet.
 */
export async function assignInspection(db: any, inspection: any, partner: { id: number; userId: number }, adminId: number, now = new Date()) {
  if (!["REQUESTED", "INVITED", "ASSIGNED"].includes(inspection.status)) throw new InspectionError("This inspection is no longer waiting for a partner.", 409);
  if (inspection.salesPartnerId === partner.id) throw new InspectionError("This partner already has the inspection in their queue.", 409);
  const conflict = await partnerConflict(db, partner, inspection.propertyId);
  if (conflict) throw new InspectionError(conflict, 409);
  const result = await db.longStayInspection.updateMany({
    where: { id: inspection.id, status: inspection.status, updatedAt: inspection.updatedAt },
    data: { status: "INVITED", salesPartnerId: partner.id, assignedById: adminId, assignedAt: now, dueBy: new Date(now.getTime() + INSPECTION_REPLY_HOURS * 3_600_000) },
  });
  if (result.count !== 1) throw new InspectionError("This inspection changed a moment ago. Refresh.", 409);
}

/** The invited partner takes the visit: the 5 days to visit start now. */
export async function acceptInspection(db: any, inspection: any, partner: { id: number; userId: number }, now = new Date()) {
  if (inspection.status !== "INVITED" || inspection.salesPartnerId !== partner.id) throw new InspectionError("This invitation is no longer open.", 409);
  if (inspection.dueBy && new Date(inspection.dueBy).getTime() < now.getTime()) throw new InspectionError("This invitation has expired. NoLSAF may invite you again.", 409);
  const conflict = await partnerConflict(db, partner, inspection.propertyId);
  if (conflict) throw new InspectionError(conflict, 409);
  const dueBy = new Date(now.getTime() + INSPECTION_DUE_DAYS * 86_400_000);
  const result = await db.longStayInspection.updateMany({
    where: { id: inspection.id, status: "INVITED", salesPartnerId: partner.id },
    data: { status: "ASSIGNED", dueBy },
  });
  if (result.count !== 1) throw new InspectionError("This invitation changed a moment ago. Refresh.", 409);
  return { dueBy };
}

/** The invited partner cannot go: the home goes back to NoLSAF to invite someone else. */
export async function declineInspection(db: any, inspection: any, partnerId: number) {
  if (inspection.status !== "INVITED" || inspection.salesPartnerId !== partnerId) throw new InspectionError("This invitation is no longer open.", 409);
  const result = await db.longStayInspection.updateMany({
    where: { id: inspection.id, status: "INVITED", salesPartnerId: partnerId },
    data: { status: "REQUESTED", salesPartnerId: null, assignedAt: null, dueBy: null },
  });
  if (result.count !== 1) throw new InspectionError("This invitation changed a moment ago. Refresh.", 409);
}

/** Invitations nobody answered in time go back to NoLSAF. Returns the lapsed rows. */
export async function lapseInspectionInvitations(db: any, now = new Date()) {
  const stale = await db.longStayInspection.findMany({
    where: { status: "INVITED", dueBy: { lt: now } },
    select: { id: true, propertyId: true, salesPartnerId: true, publicRef: true },
    take: 200,
  });
  const lapsed: typeof stale = [];
  for (const row of stale) {
    const result = await db.longStayInspection.updateMany({
      where: { id: row.id, status: "INVITED", salesPartnerId: row.salesPartnerId },
      data: { status: "REQUESTED", salesPartnerId: null, assignedAt: null, dueBy: null },
    });
    if (result.count === 1) lapsed.push(row);
  }
  return lapsed;
}

/**
 * The partner's report. Photo hashes seen on any other inspection are flagged
 * (the same picture cannot prove two visits).
 */
export async function submitInspection(
  db: any,
  inspection: any,
  partnerId: number,
  report: InspectionReport,
  photos: Array<{ publicId: string; hash: string; bytes: number }>,
  now = new Date(),
) {
  if (inspection.status !== "ASSIGNED" || inspection.salesPartnerId !== partnerId) throw new InspectionError("Not found", 404);
  if (photos.length !== INSPECTION_PHOTO_COUNT) throw new InspectionError(`Add exactly ${INSPECTION_PHOTO_COUNT} photos taken at the home.`);
  if (new Set(photos.map((p) => p.hash)).size !== photos.length) throw new InspectionError("Each photo must be a different picture.");
  const property = await db.property.findUnique({ where: { id: inspection.propertyId }, select: { latitude: true, longitude: true, ...inspectionPropertySelect } });
  const extra = monthlyChecks(property);
  checkReport(report, now, extra);
  const { distanceMeters, flags } = evaluatePosition(report, property, now);
  const others = await db.longStayInspection.findMany({ where: { id: { not: inspection.id }, photos: { not: Prisma.DbNull } }, select: { photos: true }, take: 2000, orderBy: { id: "desc" } });
  const seen = new Set<string>(others.flatMap((o: any) => (Array.isArray(o.photos) ? o.photos.map((p: any) => String(p?.hash)) : [])));
  if (photos.some((p) => seen.has(p.hash))) flags.push("DUPLICATE_PHOTO");

  const result = await db.longStayInspection.updateMany({
    where: { id: inspection.id, status: "ASSIGNED", salesPartnerId: partnerId, updatedAt: inspection.updatedAt },
    data: {
      status: "SUBMITTED",
      checklist: { ...report.checklist, findings: report.findings, ...(extra.length ? { monthlyChecks: extra } : {}) },
      photos,
      recommendation: report.recommendation,
      note: report.note,
      latitude: report.latitude,
      longitude: report.longitude,
      accuracyMeters: report.accuracyMeters,
      distanceMeters,
      flags,
      capturedAt: new Date(report.capturedAt),
      submittedAt: now,
    },
  });
  if (result.count !== 1) throw new InspectionError("This inspection changed a moment ago. Refresh.", 409);
  return { distanceMeters, flags };
}

/**
 * NoLSAF decides. PASS and FAIL accept the report (the partner earns the
 * flat fee); REDO sends it back to the partner with no fee.
 */
export async function reviewInspection(db: any, inspection: any, adminId: number, decision: "PASS" | "FAIL" | "REDO", note: string, today: string, now = new Date()) {
  if (inspection.status !== "SUBMITTED") throw new InspectionError("There is no report to review.", 409);
  const flags: string[] = Array.isArray(inspection.flags) ? inspection.flags : [];
  if (decision === "PASS") {
    if (inspection.recommendation !== "PASS") throw new InspectionError("The partner recommended FAIL. Fail it, or send it back to redo.", 409);
    const property = await db.property.findUnique({ where: { id: inspection.propertyId }, select: inspectionPropertySelect });
    if (!coversMonthlyChecks(inspection.checklist, monthlyChecks(property))) {
      throw new InspectionError("Monthly amenities need verification. Send the report back for a new check.", 409);
    }
    const blocking = flags.filter((f) => (BLOCKING_FLAGS as string[]).includes(f));
    if (blocking.length) throw new InspectionError(`This report cannot pass with ${blocking.join(", ")}. Send it back to redo.`, 409);
  }

  let feeAmount: number | null = null;
  if (decision !== "REDO") {
    const settings = await db.systemSetting.findUnique({ where: { id: 1 }, select: { longStayInspectionFee: true } }).catch(() => null);
    feeAmount = Math.max(0, Math.round(Number(settings?.longStayInspectionFee ?? 25000)));
  }
  const data = decision === "REDO"
    ? { status: "ASSIGNED", reviewNote: note, reviewedAt: now, reviewedById: adminId, submittedAt: null, dueBy: new Date(now.getTime() + INSPECTION_DUE_DAYS * 86_400_000) }
    : { status: decision === "PASS" ? "PASSED" : "FAILED", reviewNote: note, reviewedAt: now, reviewedById: adminId, feeAmount, validUntil: decision === "PASS" ? new Date(`${addMonthsDay(today, INSPECTION_VALID_MONTHS)}T00:00:00Z`) : null };
  const result = await db.longStayInspection.updateMany({ where: { id: inspection.id, status: "SUBMITTED", updatedAt: inspection.updatedAt }, data });
  if (result.count !== 1) throw new InspectionError("This inspection was already decided.", 409);

  const fee = decision !== "REDO" && feeAmount && inspection.salesPartnerId
    ? await accrueInspectionFee(db, inspection, feeAmount, now)
    : null;
  return { status: (data as any).status as string, feeAmount, fee };
}

/**
 * The partner's flat fee as a sales earning. Idempotent on the inspection, so
 * a retried review never pays twice. Needs a contract that is earning now.
 */
export async function accrueInspectionFee(db: any, inspection: any, amount: number, now = new Date()) {
  const contracts = await db.salesPartnerContract.findMany({ where: { salesPartnerId: inspection.salesPartnerId }, orderBy: { startsAt: "desc" }, take: 5 });
  const contract = contracts.find((c: any) => isContractEarning(c, now));
  if (!contract) return { created: false, reason: "NO_EARNING_CONTRACT" as const };
  const sourceKey = `LONG_STAY_INSPECTION:${inspection.id}`;
  try {
    await db.salesCommission.create({
      data: {
        salesPartnerId: inspection.salesPartnerId,
        propertyId: inspection.propertyId,
        contractId: contract.id,
        type: "LONG_STAY_INSPECTION",
        status: "ELIGIBLE",
        sourceKey,
        grossAmount: amount,
        eligibleNetRevenue: amount,
        commissionRate: 100,
        commissionAmount: amount,
        currency: "TZS",
        description: "Long-stay home inspection",
        earnedAt: now,
        eligibleAt: now,
      },
    });
    return { created: true, reason: null };
  } catch (error: any) {
    if (error?.code === "P2002") return { created: false, reason: "ALREADY_ACCRUED" as const };
    throw error;
  }
}

/**
 * An upheld dispute about the home itself ends its inspection today and opens a new one.
 */
export async function endInspectionAfterDispute(db: any, propertyId: number, today: string) {
  // validUntil is inclusive, so yesterday stops it at once.
  const yesterday = new Date(`${today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  await db.longStayInspection.updateMany({ where: { propertyId, status: "PASSED", validUntil: { gte: new Date(`${today}T00:00:00Z`) } }, data: { validUntil: yesterday } });
  return requestInspection(db, propertyId, "AFTER_DISPUTE");
}

/** The verification dates used by the reservation card. */
export function publicInspectionView(row: { status: string; validUntil: Date | string | null; reviewedAt: Date | string | null } | null, today: string) {
  if (!inspectionCurrent(row as any, today)) return null;
  return { inspectedOn: dayOf(row!.reviewedAt), validUntil: dayOf(row!.validUntil) };
}

const inspectionPartnerSelect = {
  salesPartner: { select: { agentCode: true, user: { select: { fullName: true, name: true } } } },
} as const;

function inspectionInspector(partner: { agentCode: string; user?: { fullName?: string | null; name?: string | null } | null } | null) {
  if (!partner) return null;
  return { name: partner.user?.fullName?.trim() || partner.user?.name?.trim() || null, code: partner.agentCode };
}

/** Publish the approved checklist. Partner identity is opt-in for the property owner. */
export async function publicInspectionReport(db: any, propertyId: number, today: string, includeInspector = false) {
  const passed = await latestPassedInspection(db, propertyId, true, includeInspector);
  const inspected = publicInspectionView(passed, today);
  if (inspected) {
    const checklist = passed.checklist;
    const visitDate = passed.capturedAt ? todayInEat(new Date(passed.capturedAt)) : null;
    return {
      inspected: { ...inspected, inspectedOn: visitDate ?? inspected.inspectedOn },
      report: {
        status: "PASSED" as const,
        visitedOn: visitDate,
        reviewedOn: passed.reviewedAt ? todayInEat(new Date(passed.reviewedAt)) : null,
        validUntil: inspected.validUntil,
        ...(includeInspector ? { inspector: inspectionInspector(passed.salesPartner) } : {}),
        checks: CHECKLIST.map(({ key, label, required }) => {
          const recorded = checklist?.[key];
          const result = recorded === "PASS" || recorded === "FAIL" || recorded === "NA" ? recorded : null;
          return { key, label, required, result };
        }),
      },
    };
  }

  const latest = await db.longStayInspection.findFirst({
    where: { propertyId, status: { not: "CANCELLED" } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { status: true, ...(includeInspector ? { capturedAt: true, reviewedAt: true, validUntil: true, ...inspectionPartnerSelect } : {}) },
  });
  const status = latest?.status === "SUBMITTED" ? "IN_REVIEW"
    : latest?.status === "FAILED" ? "FOLLOW_UP"
    : latest?.status === "PASSED" ? "EXPIRED" : "PENDING";
  return { inspected: null, report: {
    status, visitedOn: includeInspector && latest?.capturedAt ? todayInEat(new Date(latest.capturedAt)) : null,
    reviewedOn: includeInspector && latest?.reviewedAt ? todayInEat(new Date(latest.reviewedAt)) : null,
    validUntil: includeInspector ? dayOf(latest?.validUntil) : null, checks: [],
    ...(includeInspector ? { inspector: inspectionInspector(latest?.salesPartner) } : {}),
  } };
}

export { addMonthsDay };
