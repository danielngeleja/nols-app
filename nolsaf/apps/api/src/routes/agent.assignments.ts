import { attachOperatorSupport, supportChannel, operatorSupportThread, replyOperatorSupport } from "../lib/operatorSupport.js";
import { operatorEarningsTicket } from "../lib/reportSealTicket.js";
import { auditOrThrow } from "../lib/audit.js";
import { loadOperatorCasePreview } from "../lib/operatorCasePreview.js";
import { caseViews, loadOperatorCaseInbox } from "../lib/operatorCaseInbox.js";
import { loadOperatorCaseFinancials } from "../lib/operatorCaseFinancials.js";
import { loadTourDocumentPreview } from "../lib/tourDocumentPreview.js";
import { travellerRevision, tripDocumentRevision, reviewCorrections } from "../lib/tourDocumentReview.js";
import { randomUUID as travellerEventId } from "node:crypto";
import { permitHistory, travellerFeedbackTarget } from "../lib/tourTravellerWorkflow.js";
import { buildOperatorActivityPlan } from "../lib/operatorActivityPlan.js";
import { loadOperatorPackagePerformance } from "../lib/operatorPackagePerformance.js";
import { operatorPayoutPolicyDocument } from "../lib/operatorPayoutPolicyDocument.js";
import { loadOperatorDashboard, operatorSalesNetwork } from "../lib/operatorDashboard.js";
import { Router } from "express";
import type { RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { AuthedRequest, blockImpersonated, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { audit } from "../lib/audit.js";
import { createUserNotification, publishUserNotification, notifyAdmins, notifyUser } from "../lib/notifications.js";
import {
  limitAgentNotifyAdmin,
  limitAgentPortalRead,
  limitAgentProfileWrite,
  limitAgentRevenueClaim,
} from "../middleware/rateLimit.js";
import { buildOperatorProfileSeed, mergeOperatorProfileSeed } from "../lib/operatorProfileSeed.js";
import { extractPlannedActivities } from "../lib/agentPlannedActivities.js";
import { buildAgentLevelGuide, computeAgentLevel, resolveTierLadder } from "../lib/agentLevel.js";
import { canClaimFinalTourPayout } from "../lib/tourLifecycle.js";
import { balanceAfterAdvances, balanceDisputeDeadline, computeAdvanceOffer, maxAdvanceRequest, ADVANCE_TRANCHE, TOUR_PAYOUT_POLICY_VERSION, tourPayoutPolicyAt } from "../lib/tourPayoutPolicy.js";
import { loadAdvanceTotals, loadAdvanceTotalsFor, loadOperatorStanding } from "../lib/tourPayouts.js";
import { checkAdvanceExposure } from "../lib/tourPayoutControls.js";
import { classifyOperatorCaseResponsibility } from "../lib/tourCaseResponsibility.js";
import { operatorPackageRegister, reconcileTourPackages } from "../lib/operatorPackages.js";
import { OPERATOR_CONTRACT_CURRENT_VERSION, effectiveOperatorContractVersion, loadOperatorContractTemplate } from "../lib/operatorContract.js";
import { readableOperatorDocumentUrl } from "../lib/operatorDocumentFiles.js";
import { withoutDocumentPhotos } from "../lib/operatorPublicProfile.js";
import { photoLimitBreaches, photoLimitMessage } from "../lib/operatorPhotoLimits.js";
import { customerRecordReference, isCustomerRecordReference, matchesCustomerRecordReference } from "../lib/customerBookingReference.js";
import { previewRecoveryDeductions } from "../lib/tourRecoveryOffset.js";
import {
  PACKAGE_BLOCKING_BOOKING_STATUSES, REMOVED_PACKAGES_KEY, RESTORE_WINDOW_DAYS, guardPackageItems, isRestorable,
  packageIdOf, pruneRemovedPackages, readRemovedPackages, removalNameConfirmed, withoutLivePackage,
} from "../lib/operatorPackageRemoval.js";
import { adminRecordReferenceOrNull } from "../lib/adminRecordReference.js";
import {
  buildContractWorkflowSeed,
  readContractWorkflow,
  toYmd,
  withContractWorkflow,
  type AgentContractWorkflow,
} from "../lib/agentContractWorkflow.js";

const router = Router();

// Operator pages address a tour booking by its opaque tr_ reference, never the
// row id. Resolve it among this operator's own bookings only; numeric ids still
// work for older links, and every route keeps its own ownership check.
router.param("id", async (req, res, next, value) => {
  const requested = String(value || "").trim();
  if (!isCustomerRecordReference(requested, "tour")) return next();
  const userId = (req as AuthedRequest).user?.id;
  const agent = userId ? await prisma.agent.findUnique({ where: { userId }, select: { id: true } }) : null;
  if (!agent) return res.status(404).json({ ok: false, error: "Tour booking not found" });
  const candidates = await prisma.tourBooking.findMany({ where: { operatorAgentId: agent.id }, select: { id: true } });
  const match = candidates.find(({ id }) => matchesCustomerRecordReference(requested, "tour", id));
  if (!match) return res.status(404).json({ ok: false, error: "Tour booking not found" });
  req.params.id = String(match.id);
  return next();
});

const RATING_DECIMAL_PLACES = 1;

/**
 * Tells the NoLSAF admin inbox about something an operator did, with the
 * operator's name and a link to their admin record. Never blocks or fails the
 * operator's own request.
 */
async function alertAdminsAboutOperator(kind: string, agent: any, data: Record<string, unknown> = {}, hrefSuffix = "") {
  try {
    const profile = (agent?.operatorProfile && typeof agent.operatorProfile === "object" ? agent.operatorProfile : {}) as Record<string, any>;
    const operatorName = String(profile.companyName || agent?.user?.fullName || agent?.user?.name || "An operator").trim();
    const ref = adminRecordReferenceOrNull("agent", agent?.id);
    await notifyAdmins(kind, {
      ...data,
      agentId: agent?.id ?? null,
      operatorName,
      ...(ref ? { href: `/admin/agents/${ref}${hrefSuffix}` } : {}),
    });
  } catch {
    // Alerts are best effort; the operator's action has already been saved.
  }
}

function formatAddress(parts: Array<unknown>): string {
  const filtered = parts.map((v) => String(v || "").trim()).filter(Boolean);
  return filtered.length > 0 ? filtered.join(", ") : "Address not provided";
}

function fillContractTemplate(template: string, placeholders: Record<string, string>): string {
  return template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_m, key: string) => {
    const value = placeholders[key];
    return typeof value === "string" && value.length > 0 ? value : `{{${key}}}`;
  });
}

function isAgentHired(agent: any): boolean {
  const appStatus = String(agent?.applications?.[0]?.status || "").toUpperCase();
  return appStatus === "HIRED" || (Boolean(agent?.createdAt) && appStatus.length === 0);
}

async function ensureAgentContractWorkflow(agent: any): Promise<AgentContractWorkflow> {
  const existing = readContractWorkflow(agent?.operatorProfile);
  if (existing) return existing;

  const app = (agent?.applications?.[0] ?? {}) as Record<string, any>;
  const hiredDateRaw = app.reviewedAt || app.submittedAt || agent.createdAt || new Date();
  const hiredDate = toYmd(hiredDateRaw) || toYmd(new Date());
  const seeded = buildContractWorkflowSeed({
    agentId: Number(agent.id),
    hiredDate,
  });

  const nextProfile = withContractWorkflow(agent?.operatorProfile, seeded);
  await prisma.agent.update({
    where: { id: agent.id },
    data: { operatorProfile: nextProfile as any },
    select: { id: true },
  });
  agent.operatorProfile = nextProfile;
  return seeded;
}

function buildAgentContractPlaceholders(agent: any, workflow: AgentContractWorkflow): Record<string, string> {
  const user = (agent?.user ?? {}) as Record<string, any>;
  const app = (agent?.applications?.[0] ?? {}) as Record<string, any>;
  const profile = (agent?.operatorProfile && typeof agent.operatorProfile === "object" && !Array.isArray(agent.operatorProfile))
    ? (agent.operatorProfile as Record<string, any>)
    : {};

  const hiredDate = workflow.hiredDate || toYmd(app.reviewedAt || app.submittedAt || agent.createdAt || new Date());

  const operatorName = String(
    profile.companyName ||
      profile.businessName ||
      profile.operatorName ||
      app.fullName ||
      user.fullName ||
      user.name ||
      `Operator ${agent.id}`
  ).trim();

  const operatorAddress = formatAddress([
    profile.companyAddress,
    user.address,
    user.district,
    user.region,
  ]);

  const repName = String(user.fullName || user.name || app.fullName || "Authorized Representative").trim();
  const repTitle = String(profile.position || profile.roleTitle || "Authorized Representative").trim();
  const adminSignatureDate = workflow.nolsafSignedAt ? toYmd(workflow.nolsafSignedAt) : "Pending NoLSAF signature";
  const agentSignatureDate = workflow.agentSignedAt ? toYmd(workflow.agentSignedAt) : "Pending operator signature";
  const nolsafSignatoryName = String(workflow.nolsafSignatoryName || process.env.CONTRACT_NOLSAF_SIGNATORY_NAME || "DANIEL MUSSA NGELEJA").trim();
  const nolsafSignatoryTitle = String(workflow.nolsafSignatoryTitle || process.env.CONTRACT_NOLSAF_SIGNATORY_TITLE || "CHIEF EXECUTIVE OFFICER").trim();
  const contractVersion = String(workflow.version || "1.0.0").trim() || "1.0.0";

  return {
    CONTRACT_ID: workflow.contractId,
    CONTRACT_VERSION: contractVersion,
    HIRED_DATE: hiredDate,
    EFFECTIVE_DATE: workflow.effectiveDate || hiredDate,
    NOLSAF_JURISDICTION: "United Republic of Tanzania",
    NOLSAF_ADDRESS: "Dar es Salaam-Tanzania",
    OPERATOR_COMPANY_NAME: operatorName,
    OPERATOR_JURISDICTION: "United Republic of Tanzania",
    OPERATOR_ADDRESS: operatorAddress,
    NON_SOLICIT_MONTHS: "24",
    GOVERNING_LAW: "Laws of the United Republic of Tanzania",
    ARBITRATION_LOCATION: "Dar es Salaam, Tanzania",
    NOLSAF_NOTICE_ADDRESS: "Dar es Salaam-Tanzania",
    NOLSAF_NOTICE_EMAIL: "support@nolsaf.com",
    OPERATOR_NOTICE_ADDRESS: operatorAddress,
    OPERATOR_NOTICE_EMAIL: String(user.email || "support@nolsaf.com"),
    COMMISSION_SCHEDULE_REFERENCE: "ANNEX-COMM-2026-01",
    COMMISSION_CHANGE_NOTICE_DAYS: "30",
    SUBSCRIPTION_GRACE_DAYS: "90",
    SETTLEMENT_MIN_HOURS: "24",
    SETTLEMENT_MAX_DAYS: "3",
    PAYOUT_CURRENCY_RULE: "TZS/USD",
    COMMERCIAL_CHANGE_NOTICE_DAYS: "30",
    NOLSAF_SIGNATORY_NAME: nolsafSignatoryName,
    NOLSAF_SIGNATORY_TITLE: nolsafSignatoryTitle,
    NOLSAF_SIGNED_AT: adminSignatureDate,
    OPERATOR_REP_NAME: repName,
    OPERATOR_REP_TITLE: repTitle,
    OPERATOR_SIGNED_AT: agentSignatureDate,
  };
}

function roundRating(value: number) {
  const f = Math.pow(10, RATING_DECIMAL_PLACES);
  return Math.round(value * f) / f;
}

function paidTourBookingWhere() {
  return {
    OR: [
      { paymentStatus: "PAID" },
      { paidAt: { not: null } },
    ],
  };
}

const listQuerySchema = z
  .object({
    page: z
      .string()
      .regex(/^\d+$/)
      .optional()
      .default("1")
      .transform((v) => Number(v) || 1),
    pageSize: z
      .string()
      .regex(/^\d+$/)
      .optional()
      .default("20")
      .transform((v) => Math.min(Math.max(Number(v) || 20, 1), 100)),
    status: z.string().min(1).max(50).optional(),
  })
  .strict();

const idParamsSchema = z
  .object({
    id: z.string().min(1).max(64),
  })
  .strict();

const notifyAdminSchema = z
  .object({
    title: z.string().min(1).max(200),
    body: z.string().min(1).max(5000),
    meta: z.any().optional(),
  })
  .strict();

const pickupValidateSchema = z
  .object({
    codeSuffix: z.string().min(4).max(12),
    note: z.string().max(500).optional(),
  })
  .strict();

const activityCheckToggleSchema = z
  .object({
    activityId: z.string().min(1).max(240),
    checked: z.boolean(),
    totalActivities: z.number().int().min(1).max(500).optional(),
  })
  .strict();

const completionRatingSchema = z
  .object({
    taskQuality: z.number().min(1).max(5),
    punctuality: z.number().min(1).max(5),
    attentionToDetail: z.number().min(1).max(5),
    communication: z.number().min(1).max(5),
    professionalism: z.number().min(1).max(5),
    comment: z.string().max(1000).optional(),
  })
  .strict();

const vehicleAssetSchema = z
  .object({
    id: z.string().max(80).optional().default(""),
    type: z.string().max(120).optional().default(""),
    quantity: z.string().max(40).optional().default(""),
    seatsPerVehicle: z.string().max(40).optional().default(""),
    registrationNumber: z.string().max(80).optional().default(""),
    ownedBy: z.string().max(80).optional().default(""),
    serviceMode: z.string().max(80).optional().default(""),
    notes: z.string().max(1000).optional().default(""),
  });

function hasTimeToken(value: string): boolean {
  const v = String(value || "").trim();
  if (!v) return false;
  return /(\b([01]?\d|2[0-3]):[0-5]\d\b)|(\b(1[0-2]|0?[1-9])\s?(am|pm)\b)/i.test(v);
}

const itineraryTimelineSchema = z
  .object({
    id: z.string().max(80).optional().default(""),
    time: z.string().max(40).optional().default(""),
    label: z.string().max(200).optional().default(""),
    description: z.string().max(800).optional().default(""),
    experienceVibe: z.string().max(80).optional().default(""),
  });

const itineraryDaySchema = z
  .object({
    id: z.string().max(80).optional().default(""),
    day: z.number().int().min(1).max(365).optional().default(1),
    title: z.string().max(160).optional().default(""),
    description: z.string().max(1500).optional().default(""),
    timeline: z.array(itineraryTimelineSchema).max(80).optional().default([]),
  });

const packageItemSchemaBase = z
  .object({
    id: z.string().max(80).optional().default(""),
    name: z.string().max(180).optional().default(""),
    description: z.string().max(2000).optional().default(""),
    destination: z.string().max(180).optional().default(""),
    category: z.string().max(120).optional().default(""),
    duration: z.string().max(80).optional().default(""),
    minPax: z.string().max(40).optional().default(""),
    maxPax: z.string().max(40).optional().default(""),
    pricePerPerson: z.string().max(80).optional().default(""),
    currency: z.string().max(10).optional().default(""),
    discountFactor: z.string().max(120).optional().default(""),
    discountType: z.string().max(40).optional().default(""),
    discountValue: z.string().max(80).optional().default(""),
    discountCondition: z.string().max(240).optional().default(""),
    discountUnit: z.string().max(120).optional().default(""),
    mode: z.string().max(80).optional().default(""),
    accommodation: z.string().max(160).optional().default(""),
    mealPlan: z.string().max(160).optional().default(""),
    difficulty: z.string().max(80).optional().default(""),
    meetingPoint: z.string().max(240).optional().default(""),
    included: z.array(z.string().max(240)).max(80).optional().default([]),
    excluded: z.array(z.string().max(240)).max(80).optional().default([]),
    itinerary: z.array(itineraryDaySchema).max(60).optional().default([]),
    notes: z.string().max(1500).optional().default(""),
  });

const packageItemSchema = packageItemSchemaBase.superRefine((pkg, ctx) => {
    const included = (pkg.included || []).map((v) => String(v || "").trim()).filter(Boolean);
    if (included.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["included"],
        message: "At least one offered service/inclusion is required for every package.",
      });
    }

    const itinerary = pkg.itinerary || [];
    if (itinerary.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["itinerary"],
        message: "Day-by-day itinerary is required (from day 1 to the last day).",
      });
      return;
    }

    for (let i = 0; i < itinerary.length; i += 1) {
      const day = itinerary[i];
      const dayTitle = String(day?.title || "").trim();
      if (!dayTitle) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["itinerary", i, "title"],
          message: "Each itinerary day needs a clear title (e.g. Pickup, Breakfast, Game Drive).",
        });
      }

      const timeline = Array.isArray(day?.timeline) ? day.timeline : [];
      const dayDescription = String(day?.description || "").trim();
      const hasTimedDescription = hasTimeToken(dayDescription);

      if (timeline.length === 0 && !hasTimedDescription) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["itinerary", i, "timeline"],
          message: "Provide a timeline for this day (with time entries) or include times in description.",
        });
      }

      for (let j = 0; j < timeline.length; j += 1) {
        const t = timeline[j];
        const time = String(t?.time || "").trim();
        const label = String(t?.label || "").trim();
        const desc = String(t?.description || "").trim();

        if (!time) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["itinerary", i, "timeline", j, "time"],
            message: "Timeline entries must include time (e.g. 07:30 or 7:30 AM).",
          });
        }

        if (!label && !desc) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["itinerary", i, "timeline", j, "label"],
            message: "Timeline entries must include an activity label or description.",
          });
        }
      }
    }
  });

const seasonalPriceSchema = z
  .object({
    id: z.string().max(80).optional().default(""),
    seasonName: z.string().max(120).optional().default(""),
    startMonth: z.string().max(40).optional().default(""),
    endMonth: z.string().max(40).optional().default(""),
    pricePerPerson: z.string().max(80).optional().default(""),
    currency: z.string().max(10).optional().default(""),
    notes: z.string().max(1000).optional().default(""),
  });

const operatorProfileSchema = z
  .object({
    contactPersonName: z.string().max(160).optional().default(""),
    contactPersonEmail: z.string().max(160).optional().default(""),
    contactPersonPhone: z.string().max(80).optional().default(""),
    contactPersonNationality: z.string().max(120).optional().default(""),
    companyName: z.string().max(160).optional().default(""),
    companyEmail: z.string().max(160).optional().default(""),
    companyPhone: z.string().max(80).optional().default(""),
    companyLogoUrl: z.string().max(1000).optional().default(""),
    businessAddress: z.string().max(500).optional().default(""),
    companyWebsite: z.string().max(300).optional().default(""),
    businessRegistrationNumber: z.string().max(120).optional().default(""),
    tinNumber: z.string().max(120).optional().default(""),
    businessLicenseNumber: z.string().max(120).optional().default(""),
    tourismPermitNumber: z.string().max(120).optional().default(""),
    vehiclePermitNumber: z.string().max(120).optional().default(""),
    yearsInOperation: z.number().int().min(0).max(200).optional(),
    teamSize: z.number().int().min(0).max(100000).optional(),
    languages: z.string().max(500).optional().default(""),
    physicalLocation: z.string().max(500).optional().default(""),
    operatingRegions: z.array(z.string().max(160)).max(80).optional().default([]),
    registeredParks: z.array(z.string().max(160)).max(120).optional().default([]),
    contactPhone: z.string().max(80).optional().default(""),
    contactEmail: z.string().max(160).optional().default(""),
    whatsapp: z.string().max(80).optional().default(""),
    description: z.string().max(1200).optional().default(""),
    tourismTypes: z.array(z.string().max(120)).max(40).optional().default([]),
    tools: z.array(z.string().max(120)).max(100).optional().default([]),
    vehicles: z.array(vehicleAssetSchema).max(80).optional().default([]),
    services: z.array(z.string().max(160)).max(100).optional().default([]),
    serviceClassification: z.record(z.string(), z.array(z.string().max(160)).max(120)).optional().default({}),
    hasVehicles: z.boolean().optional(),
    specializations: z.array(z.string().max(160)).max(60).optional().default([]),
    addOns: z.array(z.string().max(160)).max(100).optional().default([]),
    seasonalPricing: z.string().max(2000).optional().default(""),
    packages: z.string().max(2000).optional().default(""),
    // Draft save should accept in-progress package edits; strict package completeness is enforced separately.
    packageItems: z.array(packageItemSchemaBase).max(80).optional().default([]),
    seasonalPrices: z.array(seasonalPriceSchema).max(60).optional().default([]),
    capacityNotes: z.string().max(1200).optional().default(""),
    maxTripsPerDay: z.string().max(40).optional().default(""),
    minimumBookingNotice: z.string().max(120).optional().default(""),
    guidesAvailable: z.string().max(40).optional().default(""),
    peakSeasonAvailability: z.string().max(240).optional().default(""),
    blockedPeriods: z.string().max(800).optional().default(""),
    gallery: z.array(z.string().max(1000)).max(160).optional().default([]),
    classifiedPhotos: z.record(z.string(), z.array(z.string().max(1000)).max(60)).optional().default({}),
  });

const SERVER_OWNED_OPERATOR_PROFILE_KEYS = [
  "review",
  "reviewStatus",
  "reviewReason",
  "reviewedAt",
  "reviewedByAdminId",
  "submittedAt",
  "approvedAt",
  "approvedSnapshot",
  // Packages removed through the remove action, kept for restore.
  "removedPackages",
];

function preserveServerOwnedProfileFields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  return SERVER_OWNED_OPERATOR_PROFILE_KEYS.reduce<Record<string, unknown>>((acc, key) => {
    if (Object.prototype.hasOwnProperty.call(source, key)) acc[key] = source[key];
    return acc;
  }, {});
}

function buildDiffSnapshot(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  const snapshot: Record<string, unknown> = {};
  for (const key of Object.keys(source)) {
    if (SERVER_OWNED_OPERATOR_PROFILE_KEYS.includes(key)) continue;
    snapshot[key] = source[key];
  }
  return snapshot;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

function itemExample(item: unknown): string {
  if (typeof item === "object" && item && "name" in (item as Record<string, unknown>)) {
    return String((item as Record<string, unknown>).name || "item");
  }
  if (typeof item === "object" && item && "title" in (item as Record<string, unknown>)) {
    return String((item as Record<string, unknown>).title || "item");
  }
  if (typeof item === "string") return item;
  return "item";
}

/**
 * Detect changes between two profiles and return a summary.
 * Compares new profile with last approved snapshot or original to detect:
 * - Field modifications (text, numbers, booleans)
 * - Array additions (new packages, vehicles, photos, etc.)
 * - Array removals
 */
function detectProfileChanges(currentProfile: Record<string, any>, approvedSnapshot?: Record<string, any>) {
  const baselineProfile = approvedSnapshot || {};
  const changes: any = {
    fieldsModified: [] as Array<{ field: string; oldValue: any; newValue: any }>,
    itemsAdded: [] as Array<{ category: string; count: number; examples: string[] }>,
    itemsRemoved: [] as Array<{ category: string; count: number; examples: string[] }>,
  };

  // Exclude server-owned fields from comparison
  const fieldsToCheck = Object.keys(currentProfile).filter(
    (k) => !SERVER_OWNED_OPERATOR_PROFILE_KEYS.includes(k)
  );

  for (const field of fieldsToCheck) {
    const oldVal = baselineProfile[field];
    const newVal = currentProfile[field];

    // Handle arrays separately
    if (Array.isArray(newVal)) {
      const oldArray = Array.isArray(oldVal) ? oldVal : [];

      const oldCounts = new Map<string, number>();
      const newCounts = new Map<string, number>();

      for (const item of oldArray) {
        const key = stableStringify(item);
        oldCounts.set(key, (oldCounts.get(key) || 0) + 1);
      }
      for (const item of newVal) {
        const key = stableStringify(item);
        newCounts.set(key, (newCounts.get(key) || 0) + 1);
      }

      const added: unknown[] = [];
      const removed: unknown[] = [];

      for (const item of newVal) {
        const key = stableStringify(item);
        const oldCount = oldCounts.get(key) || 0;
        const newCount = newCounts.get(key) || 0;
        if (newCount > oldCount && added.filter((x) => stableStringify(x) === key).length < newCount - oldCount) {
          added.push(item);
        }
      }

      for (const item of oldArray) {
        const key = stableStringify(item);
        const oldCount = oldCounts.get(key) || 0;
        const newCount = newCounts.get(key) || 0;
        if (oldCount > newCount && removed.filter((x) => stableStringify(x) === key).length < oldCount - newCount) {
          removed.push(item);
        }
      }

      if (added.length > 0) {
        changes.itemsAdded.push({
          category: field,
          count: added.length,
          examples: added.slice(0, 2).map(itemExample),
        });
      }

      if (removed.length > 0) {
        changes.itemsRemoved.push({
          category: field,
          count: removed.length,
          examples: removed.slice(0, 2).map(itemExample),
        });
      }
    } else if (typeof newVal !== "object" || newVal === null) {
      // Normalize empty-ish values so null/undefined/""/0 on both sides
      // don't appear as a change
      const normalize = (v: any) => (v === undefined || v === "" || v === 0 ? null : v);
      const oldNorm = normalize(oldVal);
      const newNorm = normalize(newVal);
      if (JSON.stringify(oldNorm) !== JSON.stringify(newNorm)) {
        // Skip entries where both sides are null (no real change)
        if (oldNorm !== null || newNorm !== null) {
          changes.fieldsModified.push({
            field,
            oldValue: oldNorm,
            newValue: newNorm,
          });
        }
      }
    } else {
      // Object field modification (e.g. serviceClassification, classifiedPhotos)
      if (stableStringify(oldVal) !== stableStringify(newVal)) {
        changes.fieldsModified.push({
          field,
          oldValue: oldVal ?? null,
          newValue: newVal ?? null,
        });
      }
    }
  }

  return changes;
}

/**
 * Generate a human-readable summary of profile changes
 */
function formatChangesSummary(changes: any): string {
  const parts: string[] = [];

  if (changes.fieldsModified.length > 0) {
    parts.push(`${changes.fieldsModified.length} field(s) modified`);
  }

  for (const item of changes.itemsAdded) {
    parts.push(`${item.count} ${item.category} added`);
  }

  for (const item of changes.itemsRemoved) {
    parts.push(`${item.count} ${item.category} removed`);
  }

  return parts.length > 0 ? parts.join("; ") : "No changes detected";
}

type AgentGateResult =
  | { ok: true; agent: any }
  | { ok: false; status: number; error: string; message: string };

async function getActiveAgent(req: AuthedRequest): Promise<AgentGateResult> {
  const userId = req.user!.id;

  const agent = await prisma.agent.findUnique({
    where: { userId },
    select: {
      id: true,
      publicKey: true,
      status: true,
      level: true,
      educationLevel: true,
      areasOfOperation: true,
      certifications: true,
      languages: true,
      yearsOfExperience: true,
      specializations: true,
      bio: true,
      isAvailable: true,
      maxActiveRequests: true,
      currentActiveRequests: true,
      operatorProfile: true,
      createdAt: true,
      updatedAt: true,
      applications: {
        take: 1,
        orderBy: { submittedAt: 'desc' },
        select: {
          id: true,
          status: true,
          submittedAt: true,
          reviewedAt: true,
          fullName: true,
          nationality: true,
          region: true,
          district: true,
          job: {
            select: {
              id: true,
              title: true,
              type: true,
              category: true,
              department: true,
            },
          },
        },
      },
      user: { select: { id: true, name: true, fullName: true, email: true, phone: true, role: true, nationality: true, region: true, district: true, address: true } },
    },
  });

  if (!agent) {
    return {
      ok: false,
      status: 404,
      error: "AGENT_PROFILE_MISSING",
      message: "Agent profile not found",
    };
  }

  const status = String(agent.status || "").toUpperCase();
  if (status === "SUSPENDED") {
    return {
      ok: false,
      status: 403,
      error: "AGENT_SUSPENDED",
      message: "Account suspended pending investigation",
    };
  }
  if (status !== "ACTIVE") {
    return {
      ok: false,
      status: 403,
      error: "AGENT_INACTIVE",
      message: "Agent account inactive",
    };
  }

  return { ok: true, agent };
}

// GET /api/agent/contract
router.get(
  "/contract",
  requireRole("AGENT") as RequestHandler,
  limitAgentPortalRead as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });

    if (!isAgentHired(gate.agent)) {
      return res.status(403).json({
        ok: false,
        error: "CONTRACT_NOT_AVAILABLE",
        message: "Contract will be available once hiring is completed.",
      });
    }

    const stored = await ensureAgentContractWorkflow(gate.agent);
    // Signed agreements render from their own frozen text; unsigned ones from the current text.
    const workflow = { ...stored, version: effectiveOperatorContractVersion(stored) };
    const template = loadOperatorContractTemplate(workflow.version);
    const placeholders = buildAgentContractPlaceholders(gate.agent, workflow);
    const rendered = fillContractTemplate(template, placeholders);

    // The money terms in one place for the summary card. The commission rate is
    // the live one: each booking records the rate it was made at.
    let commissionPercent: number | null = null;
    try {
      const settings = await prisma.systemSetting.findUnique({ where: { id: 1 }, select: { agentCommissionPercent: true } as any });
      const pct = Number((settings as any)?.agentCommissionPercent ?? 15);
      commissionPercent = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : null;
    } catch {
      commissionPercent = null;
    }

    return res.json({
      ok: true,
      contract: {
        title: "Tour Operator Partnership Agreement",
        format: "markdown",
        content: rendered,
        generatedAt: new Date().toISOString(),
      },
      workflow,
      currentVersion: OPERATOR_CONTRACT_CURRENT_VERSION,
      // The name the operator must type to sign (see POST /contract/sign).
      signerName: String(gate.agent?.user?.fullName || gate.agent?.user?.name || gate.agent?.applications?.[0]?.fullName || "").trim() || null,
      keyTerms: {
        commissionPercent,
        settlementMinHours: Number(placeholders.SETTLEMENT_MIN_HOURS),
        settlementMaxDays: Number(placeholders.SETTLEMENT_MAX_DAYS),
        payoutCurrency: placeholders.PAYOUT_CURRENCY_RULE,
        changeNoticeDays: Number(placeholders.COMMERCIAL_CHANGE_NOTICE_DAYS),
      },
    });
  })
);

// Operator-wide case inbox. This avoids requiring operators to open each
// booking individually to discover a traveller cancellation or issue.
router.get(
  "/tour-cases",
  requireRole("AGENT") as RequestHandler,
  limitAgentPortalRead as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error });
    if (req.query.page != null) {
      const parsed = z.object({ page:z.coerce.number().int().min(1).max(100000), pageSize:z.coerce.number().int().min(1).max(100).default(25), q:z.string().trim().max(150).default(""), view:z.enum(caseViews).default("all") }).strict().safeParse(req.query);
      if (!parsed.success) return res.status(400).json({error:"Invalid case inbox query"});
      return res.json(await loadOperatorCaseInbox(prisma,gate.agent.id,parsed.data));
    }
    const status = String(req.query?.status || "").trim().toUpperCase();
    const cases = await prisma.tourCase.findMany({
      where: {
        booking: { operatorAgentId: gate.agent.id },
        ...(status ? { status } : {}),
      },
      include: {
        booking: {
          select: {
            id: true, bookingCode: true, title: true, destination: true,
            startDate: true, status: true, paymentStatus: true, payoutStatus: true, currency: true,
            grossAmount: true, operatorPayoutAmount: true, guestName: true,
          },
        },
        events: { orderBy: { createdAt: "desc" }, take: 50 },
      },
      orderBy: { createdAt: "desc" },
      take: 250,
    });
    const visibleCases = cases.flatMap((item) => {
      const responsibility = classifyOperatorCaseResponsibility({
        bookingOperatorAgentId: gate.agent.id,
        requestingAgentId: gate.agent.id,
        paymentStatus: item.booking.paymentStatus,
        eventTypes: item.events.map((event) => event.type),
      });
      return responsibility.visible ? [{ ...item, operatorReceiptStatus: responsibility.status }] : [];
    });
    const requiresReconciliation = (item: typeof visibleCases[number]) => item.status === "REJECTED" && (
      ["CANCELED", "REFUNDED"].includes(String(item.booking.status).toUpperCase()) || item.booking.payoutStatus === "HELD"
    );
    const reconciliationCases = visibleCases.filter(requiresReconciliation);
    const submittedCases = visibleCases.filter((item) => !requiresReconciliation(item) && ["OPEN", "ELIGIBLE"].includes(item.status));
    const reviewCases = visibleCases.filter((item) => !requiresReconciliation(item) && ["ACKNOWLEDGED", "ESCALATED", "UNDER_REVIEW"].includes(item.status));
    const refundQueueCases = visibleCases.filter((item) => !requiresReconciliation(item) && item.status === "APPROVED");
    const closedCases = visibleCases.filter((item) => !requiresReconciliation(item) && ["RESOLVED", "REJECTED", "CLOSED", "WITHDRAWN"].includes(item.status));
    const attentionCases = visibleCases.filter((item) => requiresReconciliation(item) || item.operatorReceiptStatus === "AWAITING_RECEIPT");
    return res.json({
      ok: true,
      cases: visibleCases.map((item) => ({ ...item, booking: { ...item.booking, ref: customerRecordReference("tour", item.booking.id) } })),
      summary: {
        total: visibleCases.length,
        submitted: submittedCases.length,
        inReview: reviewCases.length,
        refundQueue: refundQueueCases.length,
        reconciliation: reconciliationCases.length,
        closed: closedCases.length,
        // Retained for older clients; new UI uses the exclusive buckets above.
        actionRequired: submittedCases.length + reconciliationCases.length,
        awaitingReceipt: visibleCases.filter((item) => item.operatorReceiptStatus === "AWAITING_RECEIPT").length,
        received: visibleCases.filter((item) => item.operatorReceiptStatus === "RECEIVED").length,
        attention: attentionCases.length,
        cancellations: visibleCases.filter((item) => item.type === "CANCELLATION").length,
        payoutHeld: visibleCases.filter((item) => item.booking.payoutStatus === "HELD").length,
        resolved: closedCases.length,
      },
    });
  })
);

// POST /api/agent/contract/sign
router.get(
  "/tour-bookings/:id/cases",
  requireRole("AGENT") as RequestHandler,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error });
    const bookingId = Number(req.params.id);
    const booking = await prisma.tourBooking.findFirst({ where: { id: bookingId, operatorAgentId: gate.agent.id }, select: { id: true, operatorAgentId: true, paymentStatus: true } });
    if (!booking) return res.status(404).json({ error: "Tour booking not found" });
    const cases = await prisma.tourCase.findMany({ where: { tourBookingId: booking.id }, include: { events: { orderBy: { createdAt: "asc" } } }, orderBy: { createdAt: "desc" } });
    const visibleCases = cases.flatMap((item) => {
      const responsibility = classifyOperatorCaseResponsibility({ bookingOperatorAgentId: booking.operatorAgentId, requestingAgentId: gate.agent.id, paymentStatus: booking.paymentStatus, eventTypes: item.events.map((event) => event.type) });
      return responsibility.visible ? [{ ...item, operatorReceiptStatus: responsibility.status }] : [];
    });
    const financials = await loadOperatorCaseFinancials(prisma, booking.id, visibleCases.map(item => item.id));
    return res.json({ ok: true, cases: visibleCases.map(item => ({ ...item, financialRecords: financials.get(item.id) || [] })) });
  })
);

router.post(
  "/tour-bookings/:id/cases/:caseId/action",
  requireRole("AGENT") as RequestHandler,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error });
    const bookingId = Number(req.params.id);
    const caseId = Number(req.params.caseId);
    const action = String(req.body?.action || "").toUpperCase();
    const message = String(req.body?.message || "").trim().slice(0, 4000);
    if (!["ACKNOWLEDGE", "ESCALATE", "RESOLVE", "REJECT"].includes(action) || !message) return res.status(400).json({ error: "Invalid action or message" });
    const item = await prisma.tourCase.findFirst({ where: { id: caseId, tourBookingId: bookingId, booking: { operatorAgentId: gate.agent.id } }, include: { booking: { select: { customerId: true, bookingCode: true, operatorAgentId: true, paymentStatus: true } }, events: { select: { type: true } } } });
    if (!item) return res.status(404).json({ error: "Case not found" });
    const responsibility = classifyOperatorCaseResponsibility({ bookingOperatorAgentId: item.booking.operatorAgentId, requestingAgentId: gate.agent.id, paymentStatus: item.booking.paymentStatus, eventTypes: item.events.map((event) => event.type) });
    if (!responsibility.visible || !responsibility.canRespond) return res.status(403).json({ error: "This case has not been delivered to this operator by NoLSAF", code: responsibility.status });
    if (["CLOSED", "WITHDRAWN", "RESOLVED", "REJECTED"].includes(item.status)) return res.status(409).json({ error: "Case is closed" });
    if (["CANCELLATION", "REFUND"].includes(item.type) && item.status === "APPROVED") return res.status(409).json({ error: "NoLSAF has approved the refund decision. This record is read-only while settlement is tracked.", code: "CASE_DECISION_LOCKED" });
    if (["CANCELLATION", "REFUND"].includes(item.type) && ["RESOLVE", "REJECT"].includes(action)) return res.status(403).json({ error: "Cancellation and refund decisions require NoLSAF review" });
    const status = action === "ACKNOWLEDGE" ? "ACKNOWLEDGED" : action === "ESCALATE" ? "ESCALATED" : action === "RESOLVE" ? "RESOLVED" : "REJECTED";
    const updated = await prisma.$transaction(async (tx) => {
      const value = await tx.tourCase.update({ where: { id: item.id }, data: { status, assignedToUserId: req.user.id, resolution: ["RESOLVED", "REJECTED"].includes(status) ? message : undefined, closedAt: ["RESOLVED", "REJECTED"].includes(status) ? new Date() : undefined } });
      await tx.tourCaseEvent.create({ data: { tourCaseId: item.id, actorUserId: req.user.id, type: action, message } });
      return value;
    });
    const customerId = item.requestedByUserId || item.booking.customerId;
    if (customerId) await notifyUser(customerId, "tour_case_operator_message", { caseId: item.id, bookingCode: item.booking.bookingCode, action, message });
    await alertAdminsAboutOperator(action === "ESCALATE" ? "tour_case_operator_escalated" : "tour_case_operator_update", gate.agent, {
      caseId: item.id,
      caseType: item.type,
      action,
      bookingCode: item.booking.bookingCode,
      message: message.slice(0, 280),
    });
    return res.json({ ok: true, case: updated });
  })
);

router.post(
  "/tour-bookings/:id/cases/:caseId/cost-evidence",
  requireRole("AGENT") as RequestHandler,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error });
    const bookingId = Number(req.params.id);
    const caseId = Number(req.params.caseId);
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const items = rawItems.slice(0, 50).map((item: any) => ({
      kind: String(item?.kind || "NON_REFUNDABLE_COMPONENT").toUpperCase(),
      description: String(item?.description || "").trim().slice(0, 300),
      amount: Number(item?.amount || 0),
      evidenceUrl: String(item?.evidenceUrl || "").trim().slice(0, 1200),
      disclosedBeforePayment: item?.disclosedBeforePayment === true,
    }));
    if (!items.length || items.some((item: any) => {
      let trustedUpload = false;
      try {
        const url = new URL(item.evidenceUrl);
        trustedUpload = url.protocol === "https:" && url.hostname === "res.cloudinary.com";
      } catch { trustedUpload = false; }
      return !["NON_REFUNDABLE_COMPONENT", "CONSUMED_SERVICE", "RECOVERY_COST", "SUPPLIER_COMMITTED"].includes(item.kind) || !item.description || !(item.amount > 0) || !trustedUpload;
    })) {
      return res.status(400).json({ error: "Every cost requires a valid kind, description, positive amount, and evidence URL" });
    }
    const item = await prisma.tourCase.findFirst({ where: { id: caseId, tourBookingId: bookingId, booking: { operatorAgentId: gate.agent.id } }, include: { booking: { select: { bookingCode: true, operatorAgentId: true, paymentStatus: true } }, events: { select: { type: true } } } });
    if (!item) return res.status(404).json({ error: "Case not found" });
    const responsibility = classifyOperatorCaseResponsibility({ bookingOperatorAgentId: item.booking.operatorAgentId, requestingAgentId: gate.agent.id, paymentStatus: item.booking.paymentStatus, eventTypes: item.events.map((event) => event.type) });
    if (responsibility.status !== "RECEIVED") return res.status(409).json({ error: "Acknowledge receipt of this case before submitting operator evidence", code: "CASE_NOT_RECEIVED" });
    if (item.status === "APPROVED") return res.status(409).json({ error: "The refund decision is approved. Contact NoLSAF if further evidence must be reviewed.", code: "CASE_DECISION_LOCKED" });
    if (["WITHDRAWN", "CLOSED", "RESOLVED", "REJECTED"].includes(item.status)) return res.status(409).json({ error: "Case is closed" });
    const updated = await prisma.$transaction(async (tx) => {
      const value = await tx.tourCase.update({ where: { id: item.id }, data: { status: "UNDER_REVIEW" } });
      await tx.tourCaseEvent.create({ data: { tourCaseId: item.id, actorUserId: req.user.id, type: "OPERATOR_COST_EVIDENCE", message: String(req.body?.message || "Operator submitted documented tour costs").slice(0, 1000), data: { items } } });
      return value;
    });
    await notifyAdmins("tour_cancellation_evidence_submitted", { actor: "The tour operator", caseId: item.id, bookingCode: item.booking.bookingCode, tourBookingId: bookingId });
    return res.json({ ok: true, case: updated, submittedItems: items.length });
  })
);

router.post(
  "/contract/sign",
  requireRole("AGENT") as RequestHandler,
  // A support session must never sign on the operator's behalf.
  blockImpersonated as RequestHandler,
  limitAgentProfileWrite as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });

    if (!isAgentHired(gate.agent)) {
      return res.status(403).json({
        ok: false,
        error: "CONTRACT_NOT_AVAILABLE",
        message: "Contract will be available once hiring is completed.",
      });
    }

    const workflow = await ensureAgentContractWorkflow(gate.agent);

    if (workflow.status === "EXECUTED") {
      return res.json({ ok: true, workflow, message: "Contract already executed." });
    }

    if (workflow.status !== "PENDING_AGENT_SIGNATURE") {
      return res.status(409).json({
        ok: false,
        error: "CONTRACT_NOT_READY_FOR_AGENT_SIGNATURE",
        message: "NoLSAF must sign the contract before agent countersignature.",
        workflow,
      });
    }

    const signerName = String(
      gate.agent?.user?.fullName || gate.agent?.user?.name || gate.agent?.applications?.[0]?.fullName || `Agent ${gate.agent.id}`
    ).trim();

    // A signature is a deliberate act: the operator ticks the consent, types
    // their name as it appears on the account, and signs the version they read.
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const normalise = (v: unknown) => String(v ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
    const typedName = String(body.typedName ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
    if (body.accept !== true) {
      return res.status(400).json({ ok: false, error: "CONSENT_REQUIRED", message: "Confirm that you have read and accept the agreement." });
    }
    if (!typedName || normalise(typedName) !== normalise(signerName)) {
      return res.status(400).json({ ok: false, error: "SIGNER_NAME_MISMATCH", message: `Type your full name exactly as it is on your account: ${signerName}.` });
    }
    // The same version GET /contract showed them.
    const signedVersion = effectiveOperatorContractVersion(workflow);
    if (String(body.version ?? "") !== String(signedVersion)) {
      return res.status(409).json({ ok: false, error: "CONTRACT_VERSION_CHANGED", message: "The agreement changed while you were reading it. Reload the page and read it again before signing.", workflow });
    }

    const nowIso = new Date().toISOString();
    const nextWorkflow: AgentContractWorkflow = {
      ...workflow,
      version: signedVersion,
      status: "EXECUTED",
      agentSignedAt: nowIso,
      agentSignerName: signerName,
      agentSignedByUserId: Number(req.user!.id),
      agentSignatureEvidence: {
        typedName,
        consent: "I have read the agreement and sign it as the authorised representative of the operator.",
        version: signedVersion,
        ip: typeof req.ip === "string" ? req.ip.slice(0, 64) : null,
        userAgent: String(req.get?.("user-agent") || "").slice(0, 300) || null,
      },
    };

    const nextProfile = withContractWorkflow(gate.agent?.operatorProfile, nextWorkflow);
    await prisma.agent.update({
      where: { id: gate.agent.id },
      data: { operatorProfile: nextProfile as any },
      select: { id: true },
    });

    await audit(req, "AGENT_CONTRACT_SIGNED", "AGENT", null, { workflow: nextWorkflow });
    await alertAdminsAboutOperator("operator_contract_signed", gate.agent, { contractId: nextWorkflow.contractId, version: nextWorkflow.version });

    return res.json({ ok: true, workflow: nextWorkflow });
  })
);

// Read-only dashboard; the paid-booking scope matches the operator web workspace.
router.get("/payout-policy", requireRole("AGENT") as RequestHandler, limitAgentPortalRead as any, asyncHandler(async (req: any, res) => {
  const gate = await getActiveAgent(req as AuthedRequest);
  if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
  res.json({ ok: true, policy: operatorPayoutPolicyDocument });
}));

router.get("/packages/performance", requireRole("AGENT") as RequestHandler, limitAgentPortalRead as any, asyncHandler(async (req: any, res) => {
  const gate = await getActiveAgent(req as AuthedRequest);
  if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
  const keys = operatorPackageRegister(gate.agent.operatorProfile).packages.filter(pkg => pkg.state === "LIVE" || pkg.state === "LIVE_WITH_CHANGES").map(pkg => pkg.key);
  return res.json({ ok: true, performance: await loadOperatorPackagePerformance(prisma, gate.agent.id, keys) });
}));

router.get("/home-summary", requireRole("AGENT") as RequestHandler, limitAgentPortalRead as any, asyncHandler(async (req: any, res) => {
  const gate = await getActiveAgent(req as AuthedRequest);
  if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
  const dashboard = await loadOperatorDashboard(prisma, gate.agent.id);
  return res.json({ ok: true, dashboard });
}));

// GET /api/agent/me
router.get(
  "/me",
  requireRole("AGENT") as RequestHandler,
  limitAgentPortalRead as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;

    // Best-effort sync: populate nationality/region/district/fullName on the User record
    // from the linked JobApplication if they are missing. This covers agents who were
    // provisioned before these fields were copied during the HIRED flow.
    try {
      const linkedApp = (agent as any).applications?.[0];
      const u = agent.user as any;
      if (linkedApp && (!u?.nationality || !u?.region || !u?.district || !u?.fullName)) {
        const appNationality = typeof linkedApp.nationality === "string" ? linkedApp.nationality.trim() : "";
        const appRegion     = typeof linkedApp.region      === "string" ? linkedApp.region.trim()      : "";
        const appDistrict   = typeof linkedApp.district    === "string" ? linkedApp.district.trim()    : "";
        const appFullName   = typeof linkedApp.fullName    === "string" ? linkedApp.fullName.trim()    : "";
        const syncUpdate: Record<string, string> = {};
        if (!u?.nationality && appNationality) syncUpdate.nationality = appNationality;
        if (!u?.region      && appRegion)      syncUpdate.region      = appRegion;
        if (!u?.district    && appDistrict)    syncUpdate.district    = appDistrict;
        if (!u?.fullName    && appFullName)    syncUpdate.fullName    = appFullName;
        if (Object.keys(syncUpdate).length > 0) {
          await prisma.user.update({ where: { id: u.id }, data: syncUpdate as any });
          Object.assign(agent.user, syncUpdate); // reflect in current response
        }
      }
    } catch {
      // non-blocking — ignore sync failures
    }

    try {
      // Only hydrate operatorProfile from the original application ONCE, when it has
      // never been initialized. GET /me is polled/refreshed constantly, and this read
      // of `agent.operatorProfile` can be seconds stale by the time we write it back
      // (Aiven write latency observed at 4s+) — re-running this merge on every request
      // risks racing with a concurrent PATCH/submit and clobbering it back to seed-only
      // data, wiping out the operator's saved/submitted profile.
      const existingProfile = (agent as any).operatorProfile;
      const hasExistingProfile = existingProfile && typeof existingProfile === "object" && Object.keys(existingProfile).length > 0;
      if (!hasExistingProfile) {
        const linkedApp = (agent as any).applications?.[0];
        const operatorProfileSeed = buildOperatorProfileSeed(linkedApp?.agentApplicationData, {
          fullName: linkedApp?.fullName,
          email: linkedApp?.email,
          phone: linkedApp?.phone,
          region: linkedApp?.region,
          district: linkedApp?.district,
        });
        if (Object.keys(operatorProfileSeed).length > 0) {
          const mergedProfile = mergeOperatorProfileSeed(existingProfile, operatorProfileSeed);
          await prisma.agent.update({
            where: { id: agent.id },
            data: { operatorProfile: mergedProfile as any },
            select: { id: true },
          });
          (agent as any).operatorProfile = mergedProfile;
        }
      }
    } catch {
      // non-blocking — ignore profile seed failures
    }

    const reviewsAgg = await prisma.agentReview.aggregate({
      where: { agentId: agent.id },
      _avg: {
        punctualityRating: true,
        customerCareRating: true,
        communicationRating: true,
      },
      _count: { _all: true },
    });

    const avgPunctuality = typeof (reviewsAgg as any)?._avg?.punctualityRating === "number" ? (reviewsAgg as any)._avg.punctualityRating : null;
    const avgCustomerCare = typeof (reviewsAgg as any)?._avg?.customerCareRating === "number" ? (reviewsAgg as any)._avg.customerCareRating : null;
    const avgCommunication = typeof (reviewsAgg as any)?._avg?.communicationRating === "number" ? (reviewsAgg as any)._avg.communicationRating : null;
    const totalReviews = Number((reviewsAgg as any)?._count?._all ?? 0) || 0;

    const overallRatingRaw =
      avgPunctuality != null && avgCustomerCare != null && avgCommunication != null
        ? (avgPunctuality + avgCustomerCare + avgCommunication) / 3
        : null;

    const overallRating = overallRatingRaw != null ? roundRating(overallRatingRaw) : null;

    const performanceMetrics = {
      totalReviews,
      punctualityRating: avgPunctuality != null ? roundRating(avgPunctuality) : null,
      customerCareRating: avgCustomerCare != null ? roundRating(avgCustomerCare) : null,
      communicationRating: avgCommunication != null ? roundRating(avgCommunication) : null,
      overallRating,
    };

    // Live rank from tour-company activity: completed tours + NoLSAF commission
    // revenue + customer rating. Single source of truth shared with the admin panel.
    const [completedTours, revenueAgg, tierSetting] = await Promise.all([
      prisma.tourBooking.count({
        where: { operatorAgentId: agent.id, status: "COMPLETED" },
      }),
      prisma.tourBooking.aggregate({
        where: { operatorAgentId: agent.id, ...paidTourBookingWhere() },
        _sum: { commissionAmount: true },
      }),
      // Admin-configurable tier ladder; defensive so the hot /me path never
      // breaks if the column isn't migrated yet (falls back to defaults).
      prisma.systemSetting
        .findUnique({ where: { id: 1 }, select: { agentTierLadder: true } as any })
        .catch(() => null),
    ]);
    // Tour bookings are quoted in USD end-to-end (invoice → payout), so the
    // commission is already USD — sum it directly, no conversion.
    const noLSAFRevenue = Math.round(Number(revenueAgg._sum.commissionAmount ?? 0));
    const tiers = resolveTierLadder((tierSetting as any)?.agentTierLadder);
    const levelInfo = computeAgentLevel({ completedTours, noLSAFRevenue, overallRating, totalReviews }, tiers);

    // Sync checklist-facing document proof fields from canonical UserDocument records.
    // The web checklist writes to /api/account/documents, so /api/agent/me should expose
    // those uploads under operatorProfile.documentProofs for consistent UI hydration.
    // Documents are never photos: older profiles had both in one list.
    const operatorProfile = withoutDocumentPhotos(((agent as any).operatorProfile ?? {}) as Record<string, any>);
    try {
      if ((prisma as any).userDocument && agent.user?.id) {
        const docs = await prisma.userDocument.findMany({
          where: { userId: agent.user.id },
          orderBy: { id: "desc" },
          take: 80,
          select: {
            id: true,
            type: true,
            url: true,
            status: true,
            reason: true,
            metadata: true,
            createdAt: true,
            updatedAt: true,
          } as any,
        });

        const latestByType = new Map<string, any>();
        for (const d of docs) {
          const t = String((d as any).type ?? "").toUpperCase();
          if (!t) continue;
          if (!latestByType.has(t)) latestByType.set(t, d);
        }

        const pick = (...types: string[]) => {
          for (const t of types) {
            const hit = latestByType.get(String(t).toUpperCase());
            if (hit) return hit;
          }
          return null;
        };

        const brelaDoc = pick("BRELA_CERTIFICATE", "BUSINESS_REGISTRATION");
        const tinDoc = pick("TIN_NUMBER", "TIN_CERTIFICATE");
        const tourismDoc = pick("TOURISM_LICENSE", "TOURISM_LICENCE", "LICENSE");
        const businessDoc = pick("BUSINESS_LICENCE", "BUSINESS_LICENSE", "BUSINESS_LISENCE");
        // The checklist's combined ID slot. Without it this upload had no path
        // to the UI at all: operatorProfileSchema strips documentProofs from the
        // client PATCH by design, so every proof must be derived here.
        const nationalIdDoc = pick("NATIONAL_ID_OR_PASSPORT", "NATIONAL_ID", "PASSPORT");

        const toProof = (doc: any) => {
          if (!doc?.url) return null;
          const md = doc?.metadata && typeof doc.metadata === "object" && !Array.isArray(doc.metadata)
            ? (doc.metadata as Record<string, any>)
            : {};
          return {
            id: doc.id,
            type: doc.type,
            reason: doc.reason || null,
            url: readableOperatorDocumentUrl(String(doc.url)),
            status: String(doc.status || "PENDING").toUpperCase(),
            uploadedAt: String(md.uploadedAt || doc.createdAt?.toISOString?.() || ""),
            approvedAt: md.approvedAt ? String(md.approvedAt) : null,
            expiresOn: md.expiresOn ? String(md.expiresOn) : undefined,
            expiresAt: md.expiresAt ? String(md.expiresAt) : undefined,
          };
        };

        const mergedDocumentProofs = {
          ...(operatorProfile.documentProofs && typeof operatorProfile.documentProofs === "object" ? operatorProfile.documentProofs : {}),
          ...(toProof(brelaDoc) ? { brela: toProof(brelaDoc) } : null),
          ...(toProof(tinDoc) ? { tin: toProof(tinDoc) } : null),
          ...(toProof(tourismDoc) ? { license: toProof(tourismDoc) } : null),
          ...(toProof(businessDoc) ? { business: toProof(businessDoc) } : null),
          ...(toProof(nationalIdDoc) ? { nationalId: toProof(nationalIdDoc) } : null),
        };

        (operatorProfile as any).documentProofs = mergedDocumentProofs;
      }
    } catch {
      // Non-blocking fallback: keep existing operator profile response.
    }

    const packageRegister = operatorPackageRegister(operatorProfile);
    return res.json({
      ok: true,
      agent: {
        id: agent.id,
        // The operator's own opaque public key, so the workspace can show the live public card.
        publicKey: (agent as any).publicKey ?? null,
        status: agent.status,
        level: levelInfo.level,
        levelBenefits: levelInfo.benefits,
        levelGuide: buildAgentLevelGuide(tiers),
        levelProgress: levelInfo.next,
        completedTrips: levelInfo.completedTours,
        noLSAFRevenue: levelInfo.noLSAFRevenue,
        educationLevel: (agent as any).educationLevel ?? null,
        areasOfOperation: (agent as any).areasOfOperation ?? null,
        certifications: (agent as any).certifications ?? null,
        languages: (agent as any).languages ?? null,
        yearsOfExperience: (agent as any).yearsOfExperience ?? null,
        specializations: (agent as any).specializations ?? null,
        bio: (agent as any).bio ?? null,
        isAvailable: (agent as any).isAvailable ?? null,
        maxActiveRequests: (agent as any).maxActiveRequests ?? null,
        currentActiveRequests: (agent as any).currentActiveRequests ?? null,
        operatorProfile,
        approvedPackages: packageRegister.packages.filter(pkg => pkg.state === "LIVE" || pkg.state === "LIVE_WITH_CHANGES").map(pkg => ({ key: pkg.key, item: pkg.item })),
        packageReview: { profileApproved: packageRegister.profileApproved, underReview: packageRegister.underReview },
        employmentCommencedAt: (agent as any).createdAt ?? null,
        employmentType: (agent as any)?.applications?.[0]?.job?.type ?? null,
        employmentTitle: (agent as any)?.applications?.[0]?.job?.title ?? null,
        application: (agent as any).applications?.[0] ?? null,
        performanceMetrics,
        // Tours NoLSAF's sales network brought this operator (counts and amounts only).
        salesNetwork: await operatorSalesNetwork(prisma, agent.id),
        user: agent.user,
      },
    });
  })
);

// PATCH /api/agent/operator-profile
router.patch(
  "/operator-profile",
  requireRole("AGENT") as RequestHandler,
  limitAgentProfileWrite as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });

    const parsed = operatorProfileSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: "invalid_operator_profile",
        details: parsed.error.flatten(),
        issues: parsed.error.issues,
      });
    }

    // Legal documents and proof photos never enter what travellers see, whatever the client sends.
    const profileInput = withoutDocumentPhotos(parsed.data);

    // Photo policy: a few strong photos per group, enforced here so no client can bypass it.
    const previousPhotos = (withoutDocumentPhotos(gate.agent.operatorProfile) as any)?.classifiedPhotos;
    const breaches = photoLimitBreaches(profileInput.classifiedPhotos, previousPhotos);
    if (breaches.length) {
      return res.status(400).json({
        ok: false,
        error: "photo_limit_exceeded",
        message: photoLimitMessage(breaches),
        breaches,
      });
    }

    const serverOwnedFields = preserveServerOwnedProfileFields(gate.agent.operatorProfile);
    // A save never deletes a package (see lib/operatorPackageRemoval.ts).
    const packageGuard = guardPackageItems(
      (gate.agent.operatorProfile as any)?.packageItems,
      parsed.data.packageItems,
      readRemovedPackages(gate.agent.operatorProfile),
    );
    const updated = await prisma.agent.update({
      where: { id: gate.agent.id },
      data: { operatorProfile: { ...profileInput, packageItems: packageGuard.items, ...serverOwnedFields } as any },
      select: { id: true, operatorProfile: true, updatedAt: true },
    });

    await reconcileTourPackages(gate.agent.id, updated.operatorProfile);

    return res.json({
      ok: true,
      agent: updated,
      ...(packageGuard.keptIds.length ? { packagesKept: packageGuard.keptIds } : {}),
    });
  })
);

// POST /api/agent/operator-profile/packages/:packageId/remove   { confirmName }
// The only way a package leaves the profile. Refused while a booking still
// depends on it; otherwise kept for RESTORE_WINDOW_DAYS so it can come back.
router.post(
  "/operator-profile/packages/:packageId/remove",
  requireRole("AGENT") as RequestHandler,
  blockImpersonated as RequestHandler,
  limitAgentProfileWrite as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });

    const packageId = String(req.params.packageId || "").trim().slice(0, 120);
    const profile = (gate.agent.operatorProfile && typeof gate.agent.operatorProfile === "object" ? gate.agent.operatorProfile : {}) as Record<string, any>;
    const items: any[] = Array.isArray(profile.packageItems) ? profile.packageItems : [];
    const item = items.find((p) => packageIdOf(p) === packageId);
    if (!packageId || !item) return res.status(404).json({ ok: false, error: "PACKAGE_NOT_FOUND", message: "This package is not on your profile." });

    if (!removalNameConfirmed(item, req.body?.confirmName)) {
      return res.status(400).json({ ok: false, error: "PACKAGE_NAME_MISMATCH", message: `Type the package name exactly to remove it: ${item.name}.` });
    }

    const blocking = await prisma.tourBooking.findMany({
      where: { operatorAgentId: gate.agent.id, packageId, status: { in: PACKAGE_BLOCKING_BOOKING_STATUSES } },
      select: { bookingCode: true, status: true, startDate: true },
      orderBy: { startDate: "asc" },
      take: 5,
    });
    if (blocking.length) {
      return res.status(409).json({
        ok: false,
        error: "PACKAGE_HAS_ACTIVE_BOOKINGS",
        message: `Travellers are booked on this package (${blocking.map((b) => b.bookingCode).join(", ")}). It can be removed once those trips are completed or cancelled.`,
        bookings: blocking,
      });
    }

    const removedAt = new Date().toISOString();
    // Travellers see the approved copy, so the package leaves that too, at once.
    const live = withoutLivePackage(profile, packageId);
    const removed = pruneRemovedPackages([
      { item, removedAt, removedByUserId: Number(req.user?.id) || null, liveItem: live.liveItem },
      ...readRemovedPackages(profile).filter((r) => packageIdOf(r.item) !== packageId),
    ]);
    const nextProfile = {
      ...profile,
      packageItems: items.filter((p) => packageIdOf(p) !== packageId),
      ...(live.approvedSnapshot ? { approvedSnapshot: live.approvedSnapshot } : {}),
      [REMOVED_PACKAGES_KEY]: removed,
    };

    const updated = await prisma.agent.update({
      where: { id: gate.agent.id },
      data: { operatorProfile: nextProfile as any },
      select: { id: true, operatorProfile: true, updatedAt: true },
    });
    // Off the marketplace: no new booking can start from the catalogue copy.
    await prisma.tourPackage.updateMany({
      where: { operatorAgentId: gate.agent.id, legacyPackageId: packageId, status: { not: "ARCHIVED" } },
      data: { status: "ARCHIVED", archivedAt: new Date() },
    });
    await reconcileTourPackages(gate.agent.id, updated.operatorProfile);
    await audit(req, "AGENT_TOUR_PACKAGE_REMOVED", `agent:${gate.agent.id}`, null, { packageId, name: item.name || null });

    return res.json({ ok: true, agent: updated, removedAt, restoreUntil: new Date(Date.parse(removedAt) + RESTORE_WINDOW_DAYS * 86_400_000).toISOString() });
  })
);

// POST /api/agent/operator-profile/packages/:packageId/restore
router.post(
  "/operator-profile/packages/:packageId/restore",
  requireRole("AGENT") as RequestHandler,
  blockImpersonated as RequestHandler,
  limitAgentProfileWrite as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });

    const packageId = String(req.params.packageId || "").trim().slice(0, 120);
    const profile = (gate.agent.operatorProfile && typeof gate.agent.operatorProfile === "object" ? gate.agent.operatorProfile : {}) as Record<string, any>;
    const removed = readRemovedPackages(profile);
    const entry = removed.find((r) => packageIdOf(r.item) === packageId);
    if (!entry || !isRestorable(entry)) {
      return res.status(404).json({ ok: false, error: "PACKAGE_NOT_RESTORABLE", message: `Removed packages can be restored for ${RESTORE_WINDOW_DAYS} days.` });
    }
    const items: any[] = Array.isArray(profile.packageItems) ? profile.packageItems : [];
    if (items.some((p) => packageIdOf(p) === packageId)) {
      return res.status(409).json({ ok: false, error: "PACKAGE_ALREADY_ON_PROFILE", message: "This package is already on your profile." });
    }
    if (items.length >= 80) {
      return res.status(409).json({ ok: false, error: "PACKAGE_LIMIT", message: "Your profile already has the most packages allowed. Remove one first." });
    }

    const nextItems = [...items, entry.item];
    // A package that was live goes back live in its approved form; anything else waits for review.
    const snap = profile.approvedSnapshot;
    const restoredSnapshot = entry.liveItem && snap && typeof snap === "object"
      ? {
          ...snap,
          packageItems: [
            ...(Array.isArray(snap.packageItems) ? snap.packageItems.filter((p: unknown) => packageIdOf(p) !== packageId) : []),
            entry.liveItem,
          ],
        }
      : null;
    const nextProfile = {
      ...profile,
      packageItems: nextItems,
      ...(restoredSnapshot ? { approvedSnapshot: restoredSnapshot } : {}),
      [REMOVED_PACKAGES_KEY]: pruneRemovedPackages(removed.filter((r) => packageIdOf(r.item) !== packageId)),
    };
    const updated = await prisma.agent.update({
      where: { id: gate.agent.id },
      data: { operatorProfile: nextProfile as any },
      select: { id: true, operatorProfile: true, updatedAt: true },
    });
    await reconcileTourPackages(gate.agent.id, updated.operatorProfile);
    await audit(req, "AGENT_TOUR_PACKAGE_RESTORED", `agent:${gate.agent.id}`, null, { packageId, name: entry.item?.name || null });

    return res.json({ ok: true, agent: updated, live: Boolean(restoredSnapshot) });
  })
);

// POST /api/agent/operator-profile/submit
// Agent submits their operator profile for admin review
router.post(
  "/operator-profile/submit",
  requireRole("AGENT") as RequestHandler,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });

    const agent = gate.agent;
    const profile = withoutDocumentPhotos((agent?.operatorProfile ?? {}) as Record<string, any>);

    // Validate required fields for submission
    const requiredFields = ["companyName", "contactEmail", "contactPhone", "description", "tourismTypes"];
    const missing = requiredFields.filter((field) => {
      const val = profile[field];
      if (field === "tourismTypes") {
        return !Array.isArray(val) || val.length === 0;
      }
      return !val || String(val).trim() === "";
    });

    if (missing.length > 0) {
      return res.status(400).json({
        ok: false,
        error: "incomplete_profile",
        missing,
        message: `Profile incomplete. Missing: ${missing.join(", ")}`,
      });
    }

    // Detect only new changes since the most recent submission.
    // Fallback to last approved snapshot if no prior submission snapshot exists.
    const previousSubmittedSnapshot = profile?.review?.submittedSnapshot;
    const approvedSnapshot = profile?.approvedSnapshot;
    // Tidied the same way, so documents leaving the photo groups never read as a change.
    const baselineSnapshot = withoutDocumentPhotos(previousSubmittedSnapshot || approvedSnapshot);
    const changes = detectProfileChanges(profile, baselineSnapshot);
    const changeSummary = formatChangesSummary(changes);

    // Update profile with submission metadata
    const nowIso = new Date().toISOString();
    const updatedProfile = {
      ...profile,
      // Reset top-level review fields left over from a prior admin decision
      // (e.g. reviewStatus: "APPROVED"/"REJECTED") so they don't shadow the
      // fresh `review.status: "PENDING"` below in admin UIs that read
      // `reviewStatus || review.status`.
      reviewStatus: "PENDING",
      reviewReason: null,
      reviewedAt: null,
      reviewedByAdminId: null,
      review: {
        status: "PENDING",
        submittedAt: nowIso,
        changes, // Store detailed change data for admin review
        submittedSnapshot: buildDiffSnapshot(profile),
      },
    };

    const updated = await prisma.agent.update({
      where: { id: agent.id },
      data: { operatorProfile: updatedProfile as any },
      select: { id: true, operatorProfile: true, updatedAt: true },
    });
    // Pending review takes packages off sale on the public site; mirror that.
    await reconcileTourPackages(agent.id, updated.operatorProfile);

    // Create audit entry for agent submission
    await audit(req as AuthedRequest, "SUBMIT_OPERATOR_PROFILE", `agent:${agent.id}`, null, {
      submittedAt: nowIso,
      changes: changeSummary,
      detailedChanges: changes,
    });

    await alertAdminsAboutOperator("operator_profile_submitted", agent, {
      changeCount: Array.isArray(changes) ? changes.length : null,
      changeSummary: typeof changeSummary === "string" ? changeSummary.slice(0, 300) : null,
      firstSubmission: !baselineSnapshot,
    }, `/submitted-profile/${
      // The review page lives at /submitted-profile/<slug>; any readable slug works.
      String(profile.companyName || "profile").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "profile"
    }`);

    return res.json({
      ok: true,
      message: "Profile submitted successfully for admin review",
      changeSummary,
      agent: updated,
    });
  })
);

// POST /api/agent/notify-admin
// Allows an agent to send an inbox notification/message to admins.
router.post(
  "/notify-admin",
  requireRole("AGENT") as RequestHandler,
  limitAgentNotifyAdmin as any,
  asyncHandler(async (req: any, res) => {
    const authed = req?.user;
    const authedId = authed?.id;
    const authedRole = String(authed?.role ?? "").toUpperCase();
    if (typeof authedId !== "number" || !Number.isFinite(authedId) || authedId <= 0 || authedRole !== "AGENT") {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }

    const parsed = notifyAdminSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "invalid_body" });
    }

    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;
    if (agent?.user?.id && agent.user.id !== authedId) {
      return res.status(403).json({ ok: false, error: "forbidden" });
    }

    const meta = {
      ...(parsed.data.meta && typeof parsed.data.meta === "object" ? parsed.data.meta : {}),
      source: "agent",
      agentId: agent.id,
      agentUserId: agent.user?.id,
      agentName: agent.user?.name ?? null,
      agentEmail: agent.user?.email ?? null,
    };

    if (meta.category === "partner_support") {
      const channel = supportChannel(req);
      const result = await prisma.$transaction(async tx => {
        const notice = await tx.notification.create({ data: { userId:null, ownerId:null, type:"agent", unread:true, requiresAction:true, title:parsed.data.title, body:parsed.data.body, meta:{...meta,agentUserId:authedId,supportChannel:channel.channel,supportChannelEvidence:channel.channelEvidence,supportClient:channel.client} } });
        const conversation = await attachOperatorSupport(tx, notice);
        await auditOrThrow(tx,req,"OPERATOR_SUPPORT_SUBMITTED","CHATBOT_CONVERSATION",null,{requestId:notice.id},conversation.id);
        return { id:notice.id, conversationId:conversation.id };
      });
      return res.json({ok:true,...result});
    }

    const created = await prisma.notification.create({
      data: {
        userId: null,
        ownerId: null,
        title: parsed.data.title,
        body: parsed.data.body,
        unread: true,
        meta,
        type: "agent",
      },
      select: { id: true },
    });

    return res.json({ ok: true, id: created.id });
  })
);

router.get("/support-requests/:requestId",requireRole("AGENT") as RequestHandler,limitAgentPortalRead as any,asyncHandler(async(req:any,res)=>{
  const id=Number(req.params.requestId);if(!Number.isSafeInteger(id)||id<=0)return res.status(400).json({error:"Invalid support request"});
  try{const thread=await operatorSupportThread(prisma,req.user.id,id);return res.json({ok:true,thread});}catch(error:any){return res.status(error.status||503).json({error:error.status?error.message:"Support history could not load."});}
}));

router.post("/support-requests/:requestId/replies",requireRole("AGENT") as RequestHandler,limitAgentProfileWrite as any,asyncHandler(async(req:any,res)=>{
 const gate=await getActiveAgent(req as AuthedRequest);if(!gate.ok)return res.status(gate.status).json({error:gate.error});
 const id=Number(req.params.requestId),content=typeof req.body?.content==="string"?req.body.content.trim():"";
 if(!Number.isSafeInteger(id)||id<=0||content.length<1||content.length>4000)return res.status(400).json({error:"Add a reply of up to 4000 characters."});
 try{const result=await replyOperatorSupport(prisma,req,id,content);return res.json({ok:true,...result});}catch(error:any){return res.status(error.status||503).json({error:error.status?error.message:"Reply could not be confirmed. Reload before retrying."});}
}));

// GET /api/agent/revenues
// Returns per-trip revenue breakdown + summary totals for the authenticated agent.
router.get(
  "/revenues",
  requireRole("AGENT") as RequestHandler,
  limitAgentPortalRead as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;

    // Fetch commission settings (fallback to 15% / USD).
    const settings = await prisma.systemSetting.findFirst({
      select: {
        agentCommissionPercent: true,
        agentCommissionCurrency: true,
      },
    });
    const commissionPct = Number(settings?.agentCommissionPercent ?? 15);
    const agentCurrency = String(settings?.agentCommissionCurrency || "USD").trim() || "USD";
    const tourReportCurrency = "USD";

    const [tourTrips] = await Promise.all([
      prisma.tourBooking.findMany({
        where: { operatorAgentId: agent.id, ...paidTourBookingWhere() },
        select: {
          id: true,
          bookingCode: true,
          title: true,
          destination: true,
          category: true,
          status: true,
          paymentStatus: true,
          payoutStatus: true,
          paymentRef: true,
          payoutRequestedAt: true,
          payoutApprovedAt: true,
          payoutPaidAt: true,
          grossAmount: true,
          commissionPercent: true,
          commissionAmount: true,
          operatorPayoutAmount: true,
          currency: true,
          startDate: true,
          endDate: true,
          completedAt: true,
          createdAt: true,
          guestName: true,
          nationality: true,
          metadata: true,
          paidAt: true,
          customerConfirmedAt: true,
          disputeWindowEndsAt: true,
          _count: { select: { cases: { where: { status: { in: ["OPEN", "ACKNOWLEDGED", "ESCALATED", "UNDER_REVIEW"] } } } } },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const isCompletedTour =(status: unknown, metadata: unknown): boolean => {
      const s = String(status || "").toUpperCase();
      if (s.includes("COMPLETE") || s.includes("DONE") || s.includes("FINISHED") || s.includes("CHECKED_OUT")) return true;
      const md = metadata && typeof metadata === "object" && !Array.isArray(metadata)
        ? (metadata as Record<string, any>)
        : ({} as Record<string, any>);
      return Boolean(md?.activityProgress?.lockedAt);
    };

    const isPaidTour = (paymentStatus: unknown): boolean => {
      const s = String(paymentStatus || "").toUpperCase();
      return s === "PAID" || s === "APPROVED" || s === "DISBURSED";
    };

    const isPayoutSettledTour = (payoutStatus: unknown, payoutPaidAt: unknown): boolean => {
      if (payoutPaidAt) return true;
      const s = String(payoutStatus || "").toUpperCase();
      return s === "PAID" || s === "DISBURSED";
    };

    const tourDerived = tourTrips.map((t) => {
      const budgetNum = t.grossAmount != null ? Number(t.grossAmount) : 0;
      const commissionAmount = t.commissionAmount != null
        ? Number(t.commissionAmount)
        : (budgetNum > 0 ? Math.round((budgetNum * commissionPct) / 100) : 0);
      const operatorPayout = t.operatorPayoutAmount != null
        ? Number(t.operatorPayoutAmount)
        : (budgetNum > 0 ? Math.max(0, budgetNum - commissionAmount) : 0);
      const storedCommissionPercent = t.commissionPercent != null ? Number(t.commissionPercent) : null;
      const derivedCommissionPercent =
        storedCommissionPercent != null && Number.isFinite(storedCommissionPercent)
          ? storedCommissionPercent
          : operatorPayout > 0
            ? (commissionAmount / operatorPayout) * 100
            : commissionPct;
      const completed = isCompletedTour(t.status, t.metadata);
      const paid = isPaidTour(t.paymentStatus);
      const payoutSettled = isPayoutSettledTour(t.payoutStatus, t.payoutPaidAt);
      return {
        source: "TOUR_BOOKING" as const,
        id: `tb-${t.id}`,
        title: t.destination ? `${t.title} • ${t.destination}` : t.title,
        tripType: t.category || "Tour",
        status: t.status,
        isCompleted: completed,
        budgetNum,
        commissionAmount,
        operatorPayout,
        paid,
        payoutSettled,
        commissionPercent: Number.isFinite(derivedCommissionPercent)
          ? Math.round(derivedCommissionPercent * 100) / 100
          : commissionPct,
        // Agent tour report currency is standardized to USD.
        currency: tourReportCurrency,
        dateFrom: t.startDate ? t.startDate.toISOString() : null,
        dateTo: t.endDate ? t.endDate.toISOString() : null,
        createdAt: t.createdAt,
        completedAt: t.completedAt ? t.completedAt.toISOString() : null,
        client: t.guestName || "Guest",
        nationality: t.nationality || null,
      };
    });

    const tourByReportId = new Map<string, (typeof tourTrips)[number]>();
    for (const trip of tourTrips) {
      tourByReportId.set(`tb-${trip.id}`, trip);
    }

    // Tour Operator Disbursement Policy: the operator's standing and the
    // advance rows on each booking decide what can be paid before the trip.
    const [standing, advanceByBooking] = await Promise.all([
      loadOperatorStanding(agent as { id: number; userId: number }),
      loadAdvanceTotals(tourTrips.map((trip) => trip.id)),
    ]);
    const nowForPolicy = new Date();

    // Policy 6.4: an unpaid recovery is taken from the next balances. Show each
    // balance the deduction it carries, so the amount claimed is the amount paid.
    const balanceClosed = (raw: any) =>
      ["DISBURSED", "PAID", "REJECTED", "RECOVERED", "RECOVERY_PENDING", "HELD"].includes(String(raw?.payoutStatus || "").toUpperCase()) ||
      ["CANCELED", "CANCELLED", "REFUNDED"].includes(String(raw?.status || "").toUpperCase());
    const recoveryPreview = standing.pendingRecoveryAmount > 0
      ? await previewRecoveryDeductions(
          agent.id,
          tourDerived.map((t) => {
            const raw = (tourByReportId.get(t.id) || null) as any;
            return {
              bookingId: Number(raw?.id || 0),
              currency: String(t.currency || "USD"),
              grossBalance: balanceAfterAdvances(t.operatorPayout, advanceByBooking.get(Number(raw?.id || 0))?.paid ?? 0),
              createdAt: t.createdAt ?? null,
              open: Boolean(raw && t.paid && !balanceClosed(raw)),
            };
          })
        )
      : new Map<number, { deduction: number; exact: boolean }>();

    const tourItems = tourDerived.map((t) => {
      const rawTour = (tourByReportId.get(t.id) || null) as any;
      const advances = rawTour ? advanceByBooking.get(rawTour.id) : undefined;
      const advancePaid = advances?.paid ?? 0;
      const advanceOffer = rawTour
        ? computeAdvanceOffer(
            {
              status: rawTour.status,
              paymentStatus: rawTour.paymentStatus,
              paidAt: rawTour.paidAt,
              startDate: rawTour.startDate,
              operatorNet: t.operatorPayout,
              advanceCommitted: advances?.committed ?? 0,
              openCaseCount: rawTour._count?.cases || 0,
            },
            standing,
            nowForPolicy
          )
        : null;
      // Same gate the claim endpoint applies, so the page can say up front
      // whether a trip is claimable and, if not, why and from when.
      const eligibility = rawTour
        ? canClaimFinalTourPayout({ ...rawTour, openCaseCount: rawTour._count?.cases || 0 })
        : { ok: false, reason: "unknown" };
      const claimAvailableAt = eligibility.reason === "dispute_window_open" && rawTour?.disputeWindowEndsAt
        ? new Date(rawTour.disputeWindowEndsAt).toISOString()
        : null;
      return {
      claimEligibility: {
        // The balance also waits for any advance still moving through finance.
        ok: eligibility.ok && !(advances?.inFlight ?? 0),
        reason: eligibility.ok && (advances?.inFlight ?? 0) ? "advance_in_flight" : eligibility.reason || null,
        availableAt: claimAvailableAt,
      },
      openCaseCount: rawTour?._count?.cases || 0,
      // Net share minus advances already paid: what the balance claim pays.
      balanceAmount: Math.round(balanceAfterAdvances(t.operatorPayout, advancePaid)),
      // Part of the balance that goes to an unpaid recovery, and what is left to send.
      recoveryDeduction: Math.round(recoveryPreview.get(Number(rawTour?.id || 0))?.deduction ?? 0),
      recoveryDeductionExact: Boolean(recoveryPreview.get(Number(rawTour?.id || 0))?.exact),
      balanceToYou: Math.round(Math.max(0, balanceAfterAdvances(t.operatorPayout, advancePaid) - (recoveryPreview.get(Number(rawTour?.id || 0))?.deduction ?? 0))),
      advance: {
        offer: advanceOffer,
        paid: Math.round(advancePaid),
        inFlight: Math.round(advances?.inFlight ?? 0),
        claims: (advances?.rows ?? []).map((row) => ({
          id: row.id,
          status: row.status,
          amount: Math.round(row.amount),
          createdAt: row.createdAt,
          evidenceTotal: Number((row.metadata as any)?.evidenceTotal ?? 0) || 0,
          reason: (row.metadata as any)?.rejectedReason ?? null,
        })),
      },
      source: t.source,
      id: t.id,
      bookingCode: rawTour?.bookingCode || null,
      invoiceNumber: null,
      invoiceStatus: null,
      tripType: t.tripType,
      title: t.title,
      status: t.status,
      paymentStatus: rawTour?.paymentStatus ?? null,
      payoutStatus: rawTour?.payoutStatus ?? null,
      paymentRef: rawTour?.paymentRef ?? null,
      isCompleted: t.isCompleted,
      budget: Math.round(t.budgetNum),
      commissionPercent: t.commissionPercent,
      commissionAmount: Math.round(t.commissionAmount),
      agentEarning: Math.round(t.operatorPayout),
      currency: t.currency,
      dateFrom: t.dateFrom,
      dateTo: t.dateTo,
      createdAt: t.createdAt,
      completedAt: t.completedAt,
      payoutRequestedAt: rawTour?.payoutRequestedAt ? new Date(rawTour.payoutRequestedAt).toISOString() : null,
      payoutApprovedAt: rawTour?.payoutApprovedAt ? new Date(rawTour.payoutApprovedAt).toISOString() : null,
      payoutPaidAt: rawTour?.payoutPaidAt ? new Date(rawTour.payoutPaidAt).toISOString() : null,
      client: t.client,
      nationality: t.nationality,
    }});

    const items = [...tourItems].sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return tb - ta;
    });

    const totalTripsTour = tourDerived.length;
    const completedTripsTour = tourDerived.filter((t) => t.isCompleted).length;
    const paidRevenueTour = tourDerived.filter((t) => t.paid).reduce((s, t) => s + t.operatorPayout, 0);
    // Disbursement Policy 1.1: paid bookings are claimable before the tour
    // runs, so pending revenue covers every paid booking not yet disbursed.
    const pendingPayoutTour = tourDerived
      .filter((t) => t.paid && !t.payoutSettled)
      .reduce((s, t) => s + t.operatorPayout, 0);
    const totalCommissionTour = tourDerived.filter((t) => t.paid).reduce((s, t) => s + t.commissionAmount, 0);

    const totalTrips = totalTripsTour;
    const completedTrips = completedTripsTour;
    const totalRevenue = paidRevenueTour;
    const pendingRevenue = pendingPayoutTour;
    const totalCommissionPaid = totalCommissionTour;
    const lifetimeRevenue = Math.max(Number(agent.totalRevenueGenerated ?? 0), totalRevenue);
    const summaryCurrency = totalTripsTour > 0 ? tourReportCurrency : agentCurrency;

    return res.json({
      ok: true,
      summary: {
        totalTrips,
        completedTrips,
        totalRevenue,
        pendingRevenue,
        totalCommissionPaid,
        commissionPercent: commissionPct,
        currency: summaryCurrency,
        lifetimeRevenue,
      },
      // What the advance rules need to explain themselves to the operator.
      payoutPolicy: {
        version: TOUR_PAYOUT_POLICY_VERSION,
        standing,
      },
      items,
      // Only when a printed report asks for its days (?from=&to=).
      sealTicket: operatorEarningsTicket(req.user.id, items, req.query.from, req.query.to),
    });
  })
);

const claimByTourCodeSchema = z
  .object({
    tourCode: z.string().trim().min(2).max(80),
  })
  .strict();

// POST /api/agent/revenues/claim-by-tour-code
// Allows an agent to request payout using the booking/tour code shown in their trips list.
router.post(
  "/revenues/claim-by-tour-code",
  requireRole("AGENT") as RequestHandler,
  // Requesting money is never allowed from an impersonated session.
  blockImpersonated,
  limitAgentRevenueClaim as any,
  asyncHandler(async (req: any, res) => {
    const authed = req?.user;
    const authedId = authed?.id;
    const authedRole = String(authed?.role ?? "").toUpperCase();
    if (typeof authedId !== "number" || !Number.isFinite(authedId) || authedId <= 0 || authedRole !== "AGENT") {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }

    const parsed = claimByTourCodeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "invalid_body", issues: parsed.error.issues });
    }

    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;

    const requestedCode = String(parsed.data.tourCode || "").trim();
    const requestedCodeUpper = requestedCode.toUpperCase();

    const bookings = await prisma.tourBooking.findMany({
      where: {
        operatorAgentId: agent.id,
        ...paidTourBookingWhere(),
      },
      select: {
        id: true,
        bookingCode: true,
        status: true,
        completedAt: true,
        payoutStatus: true,
        payoutRequestedAt: true,
        payoutApprovedAt: true,
        payoutPaidAt: true,
        metadata: true,
        paymentStatus: true,
        paidAt: true,
        customerConfirmedAt: true,
        disputeWindowEndsAt: true,
        _count: { select: { cases: { where: { status: { in: ["OPEN", "ACKNOWLEDGED", "ESCALATED", "UNDER_REVIEW"] } } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    });

    const booking = bookings.find((b) => String(b.bookingCode || "").trim().toUpperCase() === requestedCodeUpper);
    if (!booking) {
      return res.status(404).json({ ok: false, error: "tour_code_not_found", message: "Tour code was not found for your account" });
    }

    const eligibility = canClaimFinalTourPayout({
      ...booking,
      openCaseCount: booking._count.cases,
    });

    if (!eligibility.ok) {
      const message = eligibility.reason === "open_case"
        ? "Payout is held while a tour issue, change, cancellation, or refund case is open."
        : eligibility.reason === "tour_not_completed" || eligibility.reason === "dispute_window_open"
          ? "Final payout is available after verified tour completion and the customer dispute window."
          : "This tour is not eligible for payout.";
      return res.status(409).json({ ok: false, error: eligibility.reason, message });
    }
    const payoutStatusUpper = String(booking.payoutStatus || "").toUpperCase();
    const alreadyClaimed = Boolean(
      booking.payoutRequestedAt ||
      booking.payoutApprovedAt ||
      booking.payoutPaidAt ||
      ["REQUESTED", "CLAIMED", "VERIFIED", "APPROVED", "PAID", "DISBURSED", "REJECTED"].includes(payoutStatusUpper)
    );

    if (alreadyClaimed) {
      return res.status(409).json({ ok: false, error: "already_claimed", message: "Payout already requested for this tour code" });
    }

    // The balance is the net share minus advances paid; it waits for any
    // advance still moving through finance so the two never overlap.
    const advances = await loadAdvanceTotalsFor(booking.id);
    if (advances.inFlight > 0) {
      return res.status(409).json({
        ok: false,
        error: "advance_in_flight",
        message: "An advance for this trip is still being processed. Claim the balance once it is paid or declined.",
      });
    }

    const payableDestination = await prisma.payoutAccount.findFirst({
      where: { userId: authedId, isVerified: true, isActive: true, type: { in: ["BANK", "MOBILE_MONEY"] } },
      select: { id: true },
    });
    if (!payableDestination) {
      return res.status(409).json({
        ok: false,
        error: "payout_destination_unsupported",
        message: "Add and verify a payout account first.",
      });
    }

    const now = new Date();

    const updated = await prisma.tourBooking.update({
      where: { id: booking.id },
      data: {
        payoutRequestedAt: now,
        payoutStatus: "CLAIMED",
      } as any,
      select: {
        id: true,
        bookingCode: true,
        payoutStatus: true,
        payoutRequestedAt: true,
      },
    });

    try {
      await audit(
        req as AuthedRequest,
        "AGENT_TOUR_PAYOUT_CLAIMED",
        "TOUR_BOOKING",
        null,
        {
          tourBookingId: updated.id,
          bookingCode: updated.bookingCode,
          payoutStatus: updated.payoutStatus,
          payoutRequestedAt: updated.payoutRequestedAt,
        }
      );
    } catch {
      // ignore audit failures for claim response path
    }

    try {
      await notifyAdmins("payout_claim_submitted", {
        tourBookingId: updated.id,
        bookingCode: updated.bookingCode,
        operatorName: (agent.operatorProfile as any)?.companyName || null,
      });
    } catch {
      // non-fatal
    }

    return res.json({
      ok: true,
      bookingId: updated.id,
      bookingCode: updated.bookingCode,
      payoutStatus: updated.payoutStatus || "CLAIMED",
      claimedAt: updated.payoutRequestedAt,
      message: "Claim submitted successfully. NoLSAF is now processing your request.",
    });
  })
);

const claimAdvanceSchema = z
  .object({
    tourCode: z.string().trim().min(2).max(80),
    amount: z.coerce.number().positive().max(100_000_000),
    evidence: z
      .array(
        z
          .object({
            description: z.string().trim().min(3).max(200),
            amount: z.coerce.number().positive().max(100_000_000),
            // Policy 3.6: receipts are files uploaded through NoLSAF, never outside
            // links, so finance only ever opens NoLSAF-hosted documents.
            evidenceUrl: z
              .string()
              .trim()
              .url()
              .max(600)
              .refine((value) => {
                try {
                  const url = new URL(value);
                  return url.protocol === "https:" && url.hostname === "res.cloudinary.com";
                } catch {
                  return false;
                }
              }, "Upload the receipt through NoLSAF; outside links are not accepted"),
          })
          .strict()
      )
      .max(10)
      .optional(),
  })
  .strict();

// POST /api/agent/revenues/claim-advance
// Pre-trip advance under the Tour Operator Disbursement Policy
// (lib/tourPayoutPolicy.ts). Creates a CLAIMED advance row (kind PAYOUT,
// metadata.tranche ADVANCE) for NoLSAF finance to verify and approve; money
// only moves later through the disbursement ledger as source TOUR_ADVANCE.
router.post(
  "/revenues/claim-advance",
  requireRole("AGENT") as RequestHandler,
  blockImpersonated,
  limitAgentRevenueClaim as any,
  asyncHandler(async (req: any, res) => {
    const parsed = claimAdvanceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "invalid_body", message: "Check the amount and supplier receipts.", issues: parsed.error.issues });
    }

    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;

    const code = parsed.data.tourCode.toUpperCase();
    const booking = await prisma.tourBooking.findFirst({
      where: { operatorAgentId: agent.id, bookingCode: code, ...paidTourBookingWhere() },
      select: {
        id: true,
        bookingCode: true,
        status: true,
        paymentStatus: true,
        paidAt: true,
        startDate: true,
        currency: true,
        grossAmount: true,
        commissionAmount: true,
        operatorPayoutAmount: true,
        _count: { select: { cases: { where: { status: { in: ["OPEN", "ACKNOWLEDGED", "ESCALATED", "UNDER_REVIEW"] } } } } },
      },
    });
    if (!booking) {
      return res.status(404).json({ ok: false, error: "tour_code_not_found", message: "Tour code was not found for your account" });
    }

    const advances = await loadAdvanceTotalsFor(booking.id);
    if (advances.inFlight > 0) {
      return res.status(409).json({
        ok: false,
        error: "advance_in_flight",
        message: "An advance for this trip is already being processed. Wait for it before requesting another.",
      });
    }

    const standing = await loadOperatorStanding(agent as { id: number; userId: number });
    const operatorNet = Number(booking.operatorPayoutAmount) > 0
      ? Number(booking.operatorPayoutAmount)
      : Math.max(0, Number(booking.grossAmount) - Number(booking.commissionAmount));
    const now = new Date();
    const offer = computeAdvanceOffer(
      {
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        paidAt: booking.paidAt,
        startDate: booking.startDate,
        operatorNet,
        advanceCommitted: advances.committed,
        openCaseCount: booking._count.cases,
      },
      standing,
      now
    );
    if (!offer.ok) {
      return res.status(409).json({ ok: false, error: offer.reason, message: "This trip is not eligible for an advance right now.", offer });
    }

    const evidence = parsed.data.evidence ?? [];
    const evidenceTotal = evidence.reduce((sum, item) => sum + item.amount, 0);
    const max = maxAdvanceRequest(offer, evidenceTotal);
    const amount = Math.round(parsed.data.amount * 100) / 100;
    if (amount > max + 0.01) {
      return res.status(409).json({
        ok: false,
        error: "amount_above_limit",
        message: offer.inFullWindow || evidenceTotal >= offer.availableWithEvidence
          ? `The most you can request now is ${booking.currency} ${max.toLocaleString("en-US")}.`
          : `The most you can request now is ${booking.currency} ${max.toLocaleString("en-US")}. Add supplier receipts to request more, up to ${booking.currency} ${offer.availableWithEvidence.toLocaleString("en-US")}.`,
        max,
        offer,
      });
    }

    // Across all of this operator's unfinished trips, not just this booking.
    const exposure = await checkAdvanceExposure({
      operatorAgentId: agent.id,
      tier: standing.tier,
      addAmount: amount,
      currency: booking.currency,
    });
    if (!exposure.ok) {
      return res.status(409).json({
        ok: false,
        error: exposure.reason === "over_limit" ? "advance_exposure_limit" : "advance_exposure_unverifiable",
        message: exposure.reason === "over_limit"
          ? `Your ${standing.tier.charAt(0)}${standing.tier.slice(1).toLowerCase()} limit for open advances is TZS ${Number(exposure.limitTzs).toLocaleString("en-US")}, and TZS ${Number(exposure.exposureTzs).toLocaleString("en-US")} is already open on trips that have not finished. Request a smaller amount, or wait until an earlier trip finishes (policy section 3.7).`
          : "We cannot check this advance right now. Please try again later.",
      });
    }

    const hoursBeforeStart = booking.startDate ? Math.round((new Date(booking.startDate).getTime() - now.getTime()) / 36e5) : null;
    const row = await prisma.tourFinancialTransaction.create({
      data: {
        tourBookingId: booking.id,
        kind: "PAYOUT",
        status: "CLAIMED",
        currency: booking.currency,
        amount,
        idempotencyKey: `tour-advance:${booking.id}:${advances.rows.length + 1}`,
        metadata: {
          tranche: ADVANCE_TRANCHE,
          policyVersion: tourPayoutPolicyAt(now).version,
          operatorNet,
          percentOfNet: operatorNet > 0 ? Math.round((amount / operatorNet) * 1000) / 10 : null,
          inFullWindow: offer.inFullWindow,
          percentWithoutEvidence: offer.percentWithoutEvidence,
          hoursBeforeStart,
          evidence,
          evidenceTotal,
          operatorTier: standing.tier,
          claimedAt: now.toISOString(),
          claimedByUserId: req.user?.id ?? null,
        } as any,
      },
      select: { id: true, amount: true, status: true, createdAt: true },
    });

    try {
      await audit(req as AuthedRequest, "AGENT_TOUR_ADVANCE_CLAIMED", "TOUR_BOOKING", null, {
        tourBookingId: booking.id,
        bookingCode: booking.bookingCode,
        advanceId: row.id,
        amount,
        evidenceTotal,
        inFullWindow: offer.inFullWindow,
      });
    } catch {
      // ignore audit failures for claim response path
    }
    try {
      await notifyAdmins("payout_claim_submitted", {
        tourBookingId: booking.id,
        bookingCode: booking.bookingCode,
        operatorName: (agent.operatorProfile as any)?.companyName || null,
        tranche: "ADVANCE",
        amount,
        currency: booking.currency,
      });
    } catch {
      // non-fatal
    }

    return res.json({
      ok: true,
      advance: { id: row.id, amount, status: row.status, createdAt: row.createdAt },
      message: "Advance request sent. NoLSAF finance will verify it next.",
    });
  })
);

/**
 * Guest ratings live per itinerary event in metadata.timelineEventRatings,
 * either as { ratings: { [userId]: { rating } } } (shared trips) or a single
 * { rating }. Mirrors the customer-side timelineRatingSummary.
 */
function guestRatingSummary(md: any): { average: number; count: number } {
  const events = md?.timelineEventRatings && typeof md.timelineEventRatings === "object" ? md.timelineEventRatings : {};
  const values = Object.values(events as Record<string, any>).flatMap((entry) => {
    const ratings = entry?.ratings && typeof entry.ratings === "object" ? entry.ratings : null;
    if (ratings && Object.keys(ratings).length) {
      return Object.values(ratings as Record<string, any>).map((r) => Number(r?.rating ?? r ?? 0));
    }
    return entry?.rating ? [Number(entry.rating)] : [];
  }).filter((r) => Number.isFinite(r) && r >= 1 && r <= 5);
  const count = values.length;
  return { average: count ? values.reduce((a, b) => a + b, 0) / count : 0, count };
}

/** Traveller issue reports on the booking, reduced to what a list row needs. */
function issueSummary(md: any): { total: number; open: number; highestSeverity: "LOW" | "MEDIUM" | "HIGH" | null; latestTitle: string | null } {
  const reports = Array.isArray(md?.issueReports) ? md.issueReports : [];
  const rank = { LOW: 1, MEDIUM: 2, HIGH: 3 } as const;
  let highest: "LOW" | "MEDIUM" | "HIGH" | null = null;
  let open = 0;
  for (const r of reports) {
    const sev = String(r?.severity || "").toUpperCase() as keyof typeof rank;
    if (rank[sev] && (!highest || rank[sev] > rank[highest])) highest = sev;
    if (!["RESOLVED", "CLOSED", "DONE", "FIXED", "REJECTED"].includes(String(r?.status || "").toUpperCase())) open += 1;
  }
  const latest = reports.length ? reports[reports.length - 1] : null;
  return { total: reports.length, open, highestSeverity: highest, latestTitle: latest?.title ? String(latest.title) : null };
}

// GET /api/agent/tour-bookings
// Returns TourBooking records where the logged-in agent is the operator (operatorAgentId).
router.get(
  "/tour-bookings",
  requireRole("AGENT") as RequestHandler,
  limitAgentPortalRead as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;

    const parsed = listQuerySchema.safeParse(req.query || {});
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid query", details: parsed.error.flatten() });
    }

    const { page, pageSize, status } = parsed.data;
    const skip = (page - 1) * pageSize;

    const where: any = { operatorAgentId: agent.id, ...paidTourBookingWhere() };
    if (status) where.status = String(status);

    const grouped = await prisma.tourBooking.groupBy({
      by: ["status"],
      where: { operatorAgentId: agent.id, ...paidTourBookingWhere() },
      _count: { _all: true },
    });

    const normalizeStatus = (value: unknown) => String(value || "").trim().replace(/[\s-]+/g, "_").toUpperCase();
    const isCompleted = (s: string) => s === "COMPLETED" || s === "CHECKED_OUT" || s === "DONE" || s === "FINISHED";
    const isInProgress = (s: string) => s === "IN_PROGRESS" || s === "CHECKED_IN" || s === "PENDING_CHECKIN" || s === "CONFIRMED" || s === "ACTIVE" || s === "ONGOING";

    const allTotal = grouped.reduce((acc, g) => acc + (g._count?._all || 0), 0);
    const completed = grouped.reduce((acc, g) => {
      const s = normalizeStatus((g as any).status);
      return acc + (isCompleted(s) ? (g._count?._all || 0) : 0);
    }, 0);
    const inProgress = grouped.reduce((acc, g) => {
      const s = normalizeStatus((g as any).status);
      return acc + (isInProgress(s) ? (g._count?._all || 0) : 0);
    }, 0);

    const [items, total] = await Promise.all([
      prisma.tourBooking.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: pageSize,
        select: {
          id: true,
          bookingCode: true,
          packageSnapshot: true,
          title: true,
          destination: true,
          category: true,
          startDate: true,
          status: true,
          paymentStatus: true,
          grossAmount: true,
          currency: true,
          travelerCount: true,
          guestName: true,
          nationality: true,
          metadata: true,
          paidAt: true,
          confirmedAt: true,
          payoutStatus: true,
          payoutRequestedAt: true,
          payoutApprovedAt: true,
          payoutPaidAt: true,
          operatorPayoutAmount: true,
          endDate: true,
          completedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.tourBooking.count({ where }),
    ]);

    return res.json({
      ok: true,
      page,
      pageSize,
      total: status ? total : allTotal,
      completed,
      inProgress,
      items: items.map((t) => {
        const md = (t.metadata as any) || null;
        const dep = md?.departureAirport || null;
        const airportDeparture = dep
          ? String(dep.shortLabel || dep.label || dep.iataCode || dep.city || "").trim() || null
          : null;
        const pickupValidatedAt = md?.pickupValidation?.validatedAt
          ? String(md.pickupValidation.validatedAt)
          : null;
        const plannedActivities = extractPlannedActivities(t.metadata, t.packageSnapshot);
        const checksRaw = md?.activityProgress?.checks && typeof md.activityProgress.checks === "object"
          ? md.activityProgress.checks
          : (md?.activityChecks && typeof md.activityChecks === "object" ? md.activityChecks : {});
        const activityChecks = Object.fromEntries(
          Object.entries(checksRaw as Record<string, any>)
            .map(([id, val]) => {
              if (typeof val === "string") {
                const iso = val.trim();
                return iso ? [id, iso] : null;
              }
              if (val && typeof val === "object") {
                const iso = String((val as any).checkedAt || "").trim();
                return iso ? [id, iso] : null;
              }
              return null;
            })
            .filter((entry): entry is [string, string] => !!entry)
        );
        const checklistLockedAt = md?.activityProgress?.lockedAt
          ? String(md.activityProgress.lockedAt)
          : null;
        // A ticked timetable is the operator finishing (OPERATOR_COMPLETED); only
        // the guest or the closed dispute window makes it COMPLETED.
        const resolvedStatus = checklistLockedAt && !["COMPLETED", "OPERATOR_COMPLETED", "CANCELED", "REFUNDED"].includes(String(t.status || "").toUpperCase())
          ? "OPERATOR_COMPLETED"
          : t.status;
        const resolvedCompletedAt = t.completedAt
          ? t.completedAt.toISOString()
          : (checklistLockedAt || null);
        const guestRating = guestRatingSummary(md);
        const selfRatingRaw = Number(md?.agentCompletionRating?.overallRating);
        const selfRating = Number.isFinite(selfRatingRaw) && selfRatingRaw > 0 ? selfRatingRaw : null;
        const issues = issueSummary(md);

        return {
          id: t.id,
          // Opaque address for page links: page URLs never carry the row id.
          ref: customerRecordReference("tour", t.id),
          bookingCode: t.bookingCode,
          airportDeparture,
          title: t.destination ? `${t.title} • ${t.destination}` : t.title,
          description: null,
          plannedActivities,
          activityPlan: buildOperatorActivityPlan({ metadata: t.metadata, packageSnapshot: t.packageSnapshot, plannedActivities }),
          packageSnapshot: t.packageSnapshot || null,
          metadata: t.metadata || null,
          activityChecks,
          checklistLocked: Boolean(checklistLockedAt),
          checklistLockedAt,
          status: resolvedStatus,
          paymentStatus: t.paymentStatus,
          paidAt: t.paidAt ? t.paidAt.toISOString() : null,
          confirmedAt: t.confirmedAt ? t.confirmedAt.toISOString() : null,
          payoutStatus: t.payoutStatus || null,
          payoutRequestedAt: t.payoutRequestedAt ? t.payoutRequestedAt.toISOString() : null,
          payoutApprovedAt: t.payoutApprovedAt ? t.payoutApprovedAt.toISOString() : null,
          payoutPaidAt: t.payoutPaidAt ? t.payoutPaidAt.toISOString() : null,
          pickupValidatedAt,
          createdAt: t.createdAt,
          tripDate: t.startDate ? t.startDate.toISOString() : null,
          amountPaid: t.grossAmount != null ? Number(t.grossAmount) : null,
          currency: t.currency,
          tripType: t.category || null,
          completedAt: resolvedCompletedAt,
          endDate: t.endDate ? t.endDate.toISOString() : null,
          operatorPayoutAmount: t.operatorPayoutAmount != null ? Number(t.operatorPayoutAmount) : null,
          // Guest itinerary ratings, averaged; `rating` stays for older readers.
          rating: guestRating.count > 0 ? Math.round(guestRating.average * 10) / 10 : null,
          guestRatingCount: guestRating.count,
          selfRating,
          issueSummary: issues,
          challenges: issues.latestTitle,
          source: "TOUR_BOOKING" as const,
          requester: {
            fullName: t.guestName || null,
            nationality: t.nationality || null,
            travelerCount: t.travelerCount,
          },
        };
      }),
    });
  })
);

// POST /api/agent/tour-bookings/:id/activity-checks
// Persists checklist completion state for a specific activity item with audit metadata.
router.post(
  "/tour-bookings/:id/activity-checks",
  requireRole("AGENT") as RequestHandler,
  limitAgentPortalRead as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;

    const paramsParsed = idParamsSchema.safeParse(req.params || {});
    if (!paramsParsed.success) return res.status(400).json({ error: "Invalid id" });

    const bodyParsed = activityCheckToggleSchema.safeParse(req.body || {});
    if (!bodyParsed.success) {
      return res.status(400).json({ error: "Invalid payload", details: bodyParsed.error.flatten() });
    }

    const idNum = Number(paramsParsed.data.id);
    if (!Number.isFinite(idNum) || idNum <= 0) return res.status(400).json({ error: "Invalid id" });

    const booking = await prisma.tourBooking.findFirst({
      where: { id: idNum, operatorAgentId: agent.id, ...paidTourBookingWhere() },
      select: { id: true, metadata: true, packageSnapshot: true, status: true, endDate: true, updatedAt: true },
    });
    if (!booking) return res.status(404).json({ error: "Not found" });

    const statusUpper = String(booking.status || "").toUpperCase();
    if (statusUpper.includes("CANCEL") || statusUpper.includes("COMPLETE") || ["REFUNDED", "REJECTED", "EXPIRED", "DONE", "FINISHED", "CHECKED_OUT"].includes(statusUpper)) {
      return res.status(400).json({ error: "Cannot update checklist for cancelled/completed booking" });
    }

    const { activityId, checked } = bodyParsed.data;
    const plan = buildOperatorActivityPlan({ metadata: booking.metadata, packageSnapshot: booking.packageSnapshot, plannedActivities: extractPlannedActivities(booking.metadata, booking.packageSnapshot) });
    const activityIds = plan.flatMap(day => day.items.map(item => item.id));
    if (!activityIds.length || new Set(activityIds).size !== activityIds.length || !activityIds.includes(activityId)) {
      return res.status(409).json({ ok: false, error: "Activity is not in the current booked itinerary. Refresh this booking." });
    }
    const nowIso = new Date().toISOString();
    const md = booking.metadata && typeof booking.metadata === "object" && !Array.isArray(booking.metadata)
      ? ({ ...(booking.metadata as any) } as Record<string, any>)
      : ({} as Record<string, any>);

    const progress = md.activityProgress && typeof md.activityProgress === "object" && !Array.isArray(md.activityProgress)
      ? ({ ...(md.activityProgress as any) } as Record<string, any>)
      : ({} as Record<string, any>);

    if (progress.lockedAt) {
      if (!["OPERATOR_COMPLETED", "COMPLETED"].includes(String(booking.status || "").toUpperCase())) {
        const operatorCompletedAt = new Date(String(progress.lockedAt));
        await prisma.tourBooking.update({
          where: { id: booking.id },
          data: {
            status: "OPERATOR_COMPLETED",
            operatorCompletedAt,
            disputeWindowEndsAt: balanceDisputeDeadline(operatorCompletedAt, booking.endDate),
          },
          select: { id: true },
        });
      }
      return res.status(409).json({
        error: "Checklist is locked after full completion",
        locked: true,
        lockedAt: String(progress.lockedAt),
        status: "OPERATOR_COMPLETED",
        completedAt: null,
      });
    }

    const checksSource = progress.checks && typeof progress.checks === "object" && !Array.isArray(progress.checks)
      ? progress.checks
      : (md.activityChecks && typeof md.activityChecks === "object" && !Array.isArray(md.activityChecks) ? md.activityChecks : {});
    const checks: Record<string, any> = Object.fromEntries(Object.entries(checksSource).flatMap(([id, value]) => {
      const at = typeof value === "string" ? value : (value as any)?.checkedAt;
      return typeof at === "string" && Number.isFinite(Date.parse(at)) ? [[id, typeof value === "string" ? { checkedAt: at } : value]] : [];
    }));

    if (checked) {
      checks[activityId] = {
        checkedAt: nowIso,
        checkedByAgentId: agent.id,
        checkedByUserId: req.user?.id ?? null,
      };
    } else {
      delete checks[activityId];
    }

    const prevHistory = Array.isArray(progress.history) ? progress.history : [];
    const historyEntry = {
      activityId,
      checked,
      at: nowIso,
      byAgentId: agent.id,
      byUserId: req.user?.id ?? null,
    };

    progress.checks = checks;
    progress.history = [...prevHistory, historyEntry].slice(-300);
    progress.updatedAt = nowIso;
    progress.updatedByAgentId = agent.id;

    const expectedCount = activityIds.length;
    const checkedCount = activityIds.filter(id => Boolean(checks[id])).length;
    if (expectedCount > 0 && checkedCount >= expectedCount) {
      progress.lockedAt = nowIso;
      progress.lockedByAgentId = agent.id;
      progress.lockReason = "FULLY_COMPLETED";
    }

    md.activityProgress = progress;

    const shouldMarkOperatorCompleted = Boolean(progress.lockedAt)
      && !["OPERATOR_COMPLETED", "COMPLETED"].includes(String(booking.status || "").toUpperCase());
    const operatorCompletedAt = new Date(nowIso);

    const saved = await prisma.tourBooking.updateMany({
      where: { id: booking.id, operatorAgentId: agent.id, updatedAt: booking.updatedAt, status: booking.status },
      data: {
        metadata: md as any,
        ...(shouldMarkOperatorCompleted ? {
          status: "OPERATOR_COMPLETED",
          operatorCompletedAt,
          disputeWindowEndsAt: balanceDisputeDeadline(operatorCompletedAt, booking.endDate),
        } : {}),
      },
    });
    if (saved.count !== 1) return res.status(409).json({ ok: false, error: "This booking changed on another device. Refresh before updating the checklist." });

    const flatChecks = Object.fromEntries(
      Object.entries(checks)
        .map(([id, val]) => {
          const iso = String((val as any)?.checkedAt || "").trim();
          return iso ? [id, iso] : null;
        })
        .filter((entry): entry is [string, string] => !!entry)
    );

    return res.json({
      ok: true,
      activityChecks: flatChecks,
      updatedAt: nowIso,
      locked: Boolean(progress.lockedAt),
      lockedAt: progress.lockedAt ? String(progress.lockedAt) : null,
      status: shouldMarkOperatorCompleted ? "OPERATOR_COMPLETED" : booking.status,
      completedAt: null,
    });
  })
);

// GET /api/agent/tour-bookings/:id
// Returns a single TourBooking where the logged-in agent is the operator.
router.get(
  "/tour-bookings/:id",
  requireRole("AGENT") as RequestHandler,
  limitAgentPortalRead as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;

    const paramsParsed = idParamsSchema.safeParse(req.params || {});
    if (!paramsParsed.success) {
      return res.status(400).json({ error: "Invalid id" });
    }

    const idNum = Number(paramsParsed.data.id);
    if (!Number.isFinite(idNum) || idNum <= 0) {
      return res.status(400).json({ error: "Invalid id" });
    }

    const t = await prisma.tourBooking.findFirst({
      where: { id: idNum, operatorAgentId: agent.id, OR: [paidTourBookingWhere(), { paymentStatus: "REFUNDED" }] },
      select: {
        id: true,
        bookingCode: true,
        packageId: true,
        packageSnapshot: true,
        operatorSnapshot: true,
        title: true,
        destination: true,
        category: true,
        status: true,
        paymentStatus: true,
        startDate: true,
        endDate: true,
        grossAmount: true,
        currency: true,
        travelerCount: true,
        guestName: true,
        guestEmail: true,
        guestPhone: true,
        nationality: true,
        notes: true,
        metadata: true,
        payoutStatus: true,
        payoutPaidAt: true,
        operatorPayoutAmount: true,
        completedAt: true,
        paidAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!t) return res.status(404).json({ error: "Not found" });

    const md = t.metadata && typeof t.metadata === "object" && !Array.isArray(t.metadata)
      ? (t.metadata as Record<string, any>)
      : ({} as Record<string, any>);
    const checklistLockedAt = md?.activityProgress?.lockedAt
      ? String(md.activityProgress.lockedAt)
      : null;
    // A ticked timetable is the operator finishing (OPERATOR_COMPLETED); only
        // the guest or the closed dispute window makes it COMPLETED.
        const resolvedStatus = checklistLockedAt && !["COMPLETED", "OPERATOR_COMPLETED", "CANCELED", "REFUNDED"].includes(String(t.status || "").toUpperCase())
          ? "OPERATOR_COMPLETED"
          : t.status;
    const resolvedCompletedAt = t.completedAt
      ? t.completedAt.toISOString()
      : (checklistLockedAt || null);

    return res.json({
      ok: true,
      item: {
        id: t.id,
        bookingCode: t.bookingCode,
        ref: customerRecordReference("tour", t.id),
        packageId: t.packageId || null,
        activityPlan: buildOperatorActivityPlan({ metadata: t.metadata, packageSnapshot: t.packageSnapshot, plannedActivities: extractPlannedActivities(t.metadata, t.packageSnapshot) }),
        packageSnapshot: t.packageSnapshot || null,
        operatorSnapshot: t.operatorSnapshot || null,
        title: t.destination ? `${t.title} • ${t.destination}` : t.title,
        description: t.notes || null,
        metadata: t.metadata || null,
        status: resolvedStatus,
        paymentStatus: t.paymentStatus,
        payoutStatus: t.payoutStatus || null,
        payoutPaidAt: t.payoutPaidAt ? t.payoutPaidAt.toISOString() : null,
        operatorPayoutAmount: t.operatorPayoutAmount != null ? Number(t.operatorPayoutAmount) : null,
        paidAt: t.paidAt ? t.paidAt.toISOString() : null,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
        tripDate: t.startDate ? t.startDate.toISOString() : null,
        endDate: t.endDate ? t.endDate.toISOString() : null,
        completedAt: resolvedCompletedAt,
        amountPaid: t.grossAmount != null ? Number(t.grossAmount) : null,
        currency: t.currency,
        tripType: t.category || null,
        source: "TOUR_BOOKING" as const,
        requester: {
          fullName: t.guestName || null,
          email: t.guestEmail || null,
          phone: t.guestPhone || null,
          nationality: t.nationality || null,
          travelerCount: t.travelerCount,
        },
      },
    });
  })
);

// POST /api/agent/tour-bookings/:id/validate-pickup
// Agent validates first client pickup/meet by entering booking code suffix.
router.post(
  "/tour-bookings/:id/validate-pickup",
  requireRole("AGENT") as RequestHandler,
  limitAgentPortalRead as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;

    const paramsParsed = idParamsSchema.safeParse(req.params || {});
    if (!paramsParsed.success) {
      return res.status(400).json({ error: "Invalid id" });
    }

    const bodyParsed = pickupValidateSchema.safeParse(req.body || {});
    if (!bodyParsed.success) {
      return res.status(400).json({ error: "Invalid payload", details: bodyParsed.error.flatten() });
    }

    const idNum = Number(paramsParsed.data.id);
    if (!Number.isFinite(idNum) || idNum <= 0) {
      return res.status(400).json({ error: "Invalid id" });
    }

    const booking = await prisma.tourBooking.findFirst({
      where: { id: idNum, operatorAgentId: agent.id, ...paidTourBookingWhere() },
      select: { id: true, bookingCode: true, metadata: true, status: true, updatedAt: true },
    });

    if (!booking) return res.status(404).json({ error: "Not found" });
    if (["OPERATOR_COMPLETED", "COMPLETED", "DONE", "FINISHED", "CHECKED_OUT", "CANCELED", "CANCELLED", "REFUNDED", "EXPIRED", "REJECTED"].includes(String(booking.status || "").toUpperCase())) {
      return res.status(409).json({ ok: false, error: "Pickup validation is closed for this booking" });
    }

    const expectedSuffix = String(booking.bookingCode || "")
      .replace(/[^a-zA-Z0-9]/g, "")
      .slice(-6)
      .toUpperCase();
    const providedSuffix = String(bodyParsed.data.codeSuffix || "")
      .replace(/[^a-zA-Z0-9]/g, "")
      .toUpperCase();

    if (!expectedSuffix || providedSuffix !== expectedSuffix) {
      return res.status(400).json({
        ok: false,
        error: "invalid_code_suffix",
        message: "Code suffix does not match this tour booking.",
      });
    }

    const md = booking.metadata && typeof booking.metadata === "object" && !Array.isArray(booking.metadata)
      ? ({ ...(booking.metadata as any) } as Record<string, any>)
      : ({} as Record<string, any>);

    if (md.pickupValidation?.validated === true) return res.json({ ok: true, pickupValidation: md.pickupValidation, status: booking.status });

    const nowIso = new Date().toISOString();
    const event = {
      at: nowIso,
      byAgentId: agent.id,
      byUserId: req.user?.id ?? null,
      method: "SUFFIX_MATCH",
      expectedSuffix,
      providedSuffix,
      note: bodyParsed.data.note ? String(bodyParsed.data.note).trim() : null,
    };

    const prevHistory = Array.isArray(md.pickupValidationHistory) ? md.pickupValidationHistory : [];
    const prevValidation = md.pickupValidation && typeof md.pickupValidation === "object" ? md.pickupValidation : {};
    const prevOperatorValidation = md.pickupValidationOperator && typeof md.pickupValidationOperator === "object" ? md.pickupValidationOperator : {};
    const prevCustomerValidation = md.pickupValidationCustomer && typeof md.pickupValidationCustomer === "object" ? md.pickupValidationCustomer : {};
    const operatorDisplayName = String((agent as any)?.fullName || (agent as any)?.displayName || (agent as any)?.name || "").trim();

    md.pickupValidationOperator = {
      ...prevOperatorValidation,
      validated: true,
      validatedAt: nowIso,
      validatedByAgentId: agent.id,
      validatedByAgentName: operatorDisplayName || undefined,
      expectedSuffix,
      providedSuffix,
      source: "OPERATOR",
    };
    // Operator confirmation should unlock customer side automatically.
    md.pickupValidationCustomer = {
      ...prevCustomerValidation,
      validated: true,
      validatedAt: prevCustomerValidation?.validatedAt || nowIso,
      autoValidatedFromOperator: true,
      syncedFromAgentId: agent.id,
      source: prevCustomerValidation?.source || "OPERATOR_SYNC",
    };
    md.pickupValidation = {
      ...prevValidation,
      validated: true,
      validatedAt: nowIso,
      validatedBy: "OPERATOR",
      validatedByAgentId: agent.id,
      validatedByAgentName: operatorDisplayName || undefined,
      expectedSuffix,
      providedSuffix,
      firstMeetValidated: true,
      note: event.note,
    };
    md.pickupValidationHistory = [...prevHistory, event].slice(-20);
    md.inProgressAt = nowIso;

    const currentStatus = String(booking.status || "").toUpperCase();
    const shouldAdvance = !currentStatus.includes("COMPLETE") && !currentStatus.includes("CANCEL") && !currentStatus.includes("PROGRESS");

    const prevClientTimeline = Array.isArray(md.clientTimelineEvents) ? md.clientTimelineEvents : [];
    md.clientTimelineEvents = [
      ...prevClientTimeline,
      {
        type: "PICKUP_VALIDATED",
        label: "Pickup validated by operator",
        at: nowIso,
        meta: { byAgentId: agent.id },
      },
      ...(shouldAdvance
        ? [
            {
              type: "IN_PROGRESS",
              label: "Package moved to In Progress",
              at: nowIso,
              meta: { byAgentId: agent.id },
            },
          ]
        : []),
    ].slice(-100);

    const saved = await prisma.tourBooking.updateMany({
      where: { id: booking.id, operatorAgentId: agent.id, updatedAt: booking.updatedAt, status: booking.status },
      data: {
        metadata: md as any,
        ...(shouldAdvance ? { status: "IN_PROGRESS" } : {}),
      },
    });
    if (saved.count !== 1) return res.status(409).json({ ok: false, error: "This booking changed on another device. Refresh before validating pickup." });

    if (shouldAdvance) {
      await alertAdminsAboutOperator("tour_trip_started", agent, { tourBookingId: booking.id, bookingCode: booking.bookingCode });
    }

    return res.json({
      ok: true,
      pickupValidation: md.pickupValidation,
      status: shouldAdvance ? "IN_PROGRESS" : booking.status,
    });
  })
);

// POST /api/agent/tour-bookings/:id/completion-rating
// Saves agent quality rating for a completed tour booking.
router.post(
  "/tour-bookings/:id/completion-rating",
  requireRole("AGENT") as RequestHandler,
  limitAgentPortalRead as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;

    const paramsParsed = idParamsSchema.safeParse(req.params || {});
    if (!paramsParsed.success) return res.status(400).json({ error: "Invalid id" });

    const bodyParsed = completionRatingSchema.safeParse(req.body || {});
    if (!bodyParsed.success) {
      return res.status(400).json({ error: "Invalid payload", details: bodyParsed.error.flatten() });
    }

    const idNum = Number(paramsParsed.data.id);
    if (!Number.isFinite(idNum) || idNum <= 0) return res.status(400).json({ error: "Invalid id" });

    const booking = await prisma.tourBooking.findFirst({
      where: { id: idNum, operatorAgentId: agent.id, ...paidTourBookingWhere() },
      select: { id: true, status: true, metadata: true, endDate: true },
    });
    if (!booking) return res.status(404).json({ error: "Not found" });

    const md = booking.metadata && typeof booking.metadata === "object" && !Array.isArray(booking.metadata)
      ? ({ ...(booking.metadata as any) } as Record<string, any>)
      : ({} as Record<string, any>);

    const statusUpper = String(booking.status || "").toUpperCase();
    const completedByStatus = statusUpper.includes("COMPLETE") || statusUpper.includes("DONE") || statusUpper.includes("FINISHED");
    const checklistLockedAt = md?.activityProgress?.lockedAt ? String(md.activityProgress.lockedAt) : null;
    const completedByChecklist = Boolean(checklistLockedAt);
    if (!completedByStatus && !completedByChecklist) {
      return res.status(409).json({ error: "Rating is allowed only for completed bookings" });
    }

    const nowIso = new Date().toISOString();
    const rating = bodyParsed.data;
    const overallRaw = (
      rating.taskQuality
      + rating.punctuality
      + rating.attentionToDetail
      + rating.communication
      + rating.professionalism
    ) / 5;

    const completionRating = {
      taskQuality: roundRating(rating.taskQuality),
      punctuality: roundRating(rating.punctuality),
      attentionToDetail: roundRating(rating.attentionToDetail),
      communication: roundRating(rating.communication),
      professionalism: roundRating(rating.professionalism),
      overallRating: roundRating(overallRaw),
      comment: rating.comment ? String(rating.comment).trim() : null,
      ratedAt: nowIso,
      ratedByAgentId: agent.id,
      ratedByUserId: req.user?.id ?? null,
    };

    md.agentCompletionRating = completionRating;

    await prisma.tourBooking.update({
      where: { id: booking.id },
      data: {
        metadata: md as any,
        // Finishing the timetable is OPERATOR_COMPLETED, never COMPLETED: only
        // the guest confirming, or the dispute window closing with no open case
        // (finalizeTourCompletion worker), completes a trip and opens the balance.
        ...(!completedByStatus && completedByChecklist
          ? (() => {
              const operatorCompletedAt = new Date(checklistLockedAt as string);
              return {
                status: "OPERATOR_COMPLETED",
                operatorCompletedAt,
                disputeWindowEndsAt: balanceDisputeDeadline(operatorCompletedAt, booking.endDate),
              };
            })()
          : {}),
      },
      select: { id: true },
    });

    if (!completedByStatus && completedByChecklist) {
      await alertAdminsAboutOperator("tour_trip_completed_by_operator", agent, { tourBookingId: booking.id });
    }

    return res.json({ ok: true, completionRating });
  })
);

// ============================================================
// GET /api/agent/tour-bookings/:id/travellers
// Returns the traveller roster and their documents for a booking.
// ============================================================
router.get(
  "/tour-bookings/:id/travellers",
  requireRole("AGENT") as RequestHandler,
  limitAgentPortalRead as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;

    const paramsParsed = idParamsSchema.safeParse({ id: req.params.id });
    if (!paramsParsed.success) return res.status(400).json({ error: "Invalid id" });

    const idNum = Number(paramsParsed.data.id);
    if (!Number.isFinite(idNum) || idNum <= 0) return res.status(400).json({ error: "Invalid id" });

    const booking = await prisma.tourBooking.findFirst({
      where: { id: idNum, operatorAgentId: agent.id, ...paidTourBookingWhere() },
      select: {
        id: true,
        bookingCode: true,
        title: true,
        destination: true,
        travelerCount: true,
        guestName: true,
        guestEmail: true,
        guestPhone: true,
        nationality: true,
        startDate: true,
        status: true,
        metadata: true,
      },
    });
    if (!booking) return res.status(404).json({ error: "Not found" });

    const md = booking.metadata && typeof booking.metadata === "object" && !Array.isArray(booking.metadata)
      ? (booking.metadata as Record<string, any>)
      : ({} as Record<string, any>);
    const members = Array.isArray(md.groupMembers) ? md.groupMembers : [];

    res.setHeader("Cache-Control", "private, no-store");
    return res.json({
      ok: true,
      bookingId: booking.id,
      bookingRef: customerRecordReference("tour", booking.id),
      bookingCode: booking.bookingCode,
      title: booking.title,
      destination: booking.destination || null,
      startDate: booking.startDate ? booking.startDate.toISOString() : null,
      status: booking.status,
      travelerCount: booking.travelerCount,
      bookingDocuments: Array.isArray(md.travellerDocuments) ? md.travellerDocuments.map((doc: any) => ({ ...doc, revisionToken: tripDocumentRevision(doc) })) : [],
      leadGuest: {
        fullName: booking.guestName || null,
        email: booking.guestEmail || null,
        phone: booking.guestPhone || null,
        nationality: booking.nationality || null,
      },
      members: members.map((m: any) => {
        let docs: Array<Record<string, unknown>> = [];
        if (Array.isArray(m.documents) && m.documents.length > 0) {
          docs = m.documents.map((d: any) => ({
            id: d.id || null,
            type: d.type || null,
            label: d.label || null,
            number: d.number || null,
            url: d.url || null,
            fileName: d.fileName || null,
            uploadedAt: d.uploadedAt || null,
          }));
        } else if (m.documentUrl) {
          docs = [{
            id: "legacy-doc",
            type: m.documentType || null,
            label: null,
            number: m.documentNumber || null,
            url: m.documentUrl,
            fileName: m.documentFileName || null,
            uploadedAt: m.createdAt || null,
          }];
        }
        return {
          id: m.id || null,
          revisionToken: travellerRevision(m),
          fullName: m.fullName || null,
          nationality: m.nationality || null,
          dateOfBirth: m.dateOfBirth || null,
          documentNumber: m.documentNumber || null,
          documentType: m.documentType || null,
          documentExpiry: m.documentExpiry || null,
          email: m.email || null,
          notes: m.notes || null,
          updatedAt: m.updatedAt || null,
          permitHistory: Array.isArray(m.permitHistory) ? m.permitHistory : [],
          documentConcerns: Array.isArray(m.documentConcerns) ? m.documentConcerns : [],
          phone: m.phone || null,
          relation: m.relation || null,
          photoUrl: m.photoUrl || null,
          documents: docs,
          permitStatus: m.permitStatus || "NOT_STARTED",
          permitNote: m.permitNote || null,
          permitUpdatedAt: m.permitUpdatedAt || null,
          createdAt: m.createdAt || null,
        };
      }),
    });
  })
);

router.post("/tour-bookings/:id/cases/:caseId/evidence/preview",requireRole("AGENT") as RequestHandler,limitAgentPortalRead as any,asyncHandler(async(req:any,res)=>{
  const gate=await getActiveAgent(req as AuthedRequest);if(!gate.ok)return res.status(gate.status).json({error:gate.error});
  const parsed=z.object({eventId:z.number().int().positive(),documentIndex:z.number().int().min(0).max(49),page:z.number().int().min(1).max(1000).default(1)}).strict().safeParse(req.body);
  const bookingId=Number(req.params.id),caseId=Number(req.params.caseId);
  if(!parsed.success||!Number.isSafeInteger(bookingId)||bookingId<=0||!Number.isSafeInteger(caseId)||caseId<=0)return res.status(400).json({error:"Invalid evidence preview request"});
  try{const result=await loadOperatorCasePreview(prisma,gate.agent.id,bookingId,caseId,parsed.data.eventId,parsed.data.documentIndex,parsed.data.page);res.setHeader("Cache-Control","private, no-store");return res.json({ok:true,...result});}
  catch(error:any){return res.status([400,403,404].includes(error.status)?error.status:503).json({error:[400,403,404].includes(error.status)?error.message:"Evidence preview could not load. Retry when the connection returns."});}
}));

const documentPreviewSchema = z.object({ scope: z.enum(["booking", "traveller"]), documentId: z.string().min(1).max(150).optional(), memberId: z.string().min(1).max(120).optional(), documentIndex: z.number().int().min(0).max(49).optional(), expectedRevision: z.string().regex(/^[a-f0-9]{64}$/).optional(), page: z.number().int().min(1).max(1000).default(1) }).strict();
router.post("/tour-bookings/:id/documents/preview", requireRole("AGENT") as RequestHandler, limitAgentPortalRead as any, asyncHandler(async (req: any, res) => {
  const gate = await getActiveAgent(req as AuthedRequest);
  if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error });
  const parsed = documentPreviewSchema.safeParse(req.body), id = Number(req.params.id);
  if (!parsed.success || !Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: "Invalid document preview request" });
  try { const preview = await loadTourDocumentPreview(prisma, gate.agent.id, id, parsed.data); res.setHeader("Cache-Control", "private, no-store"); return res.json({ ok: true, ...preview }); }
  catch (error: any) { return res.status([400, 403, 404, 409].includes(error?.status) ? error.status : 503).json({ ok: false, error: [400, 403, 404, 409].includes(error?.status) ? error.message : "Document preview is unavailable. Retry or open the original file." }); }
}));

const tripDocumentReviewSchema = z.object({ reviewStatus: z.enum(["PENDING_REVIEW", "ACCEPTED", "NEEDS_CORRECTION"]), reviewNote: z.string().max(500).default(""), expectedRevision: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict();
router.post("/tour-bookings/:id/documents/:documentId/review", requireRole("AGENT") as RequestHandler, limitAgentProfileWrite as any, asyncHandler(async (req: any, res) => {
  const gate = await getActiveAgent(req as AuthedRequest);
  if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error });
  const parsed = tripDocumentReviewSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid document review" });
  if (parsed.data.reviewStatus === "NEEDS_CORRECTION" && parsed.data.reviewNote.trim().length < 5) return res.status(400).json({ error: "Explain what the traveller needs to correct" });
  const id = Number(req.params.id), documentId = String(req.params.documentId || "");
  if (!Number.isSafeInteger(id) || id <= 0 || !documentId) return res.status(400).json({ error: "Invalid booking or document" });
  const booking = await prisma.tourBooking.findFirst({ where: { id, operatorAgentId: gate.agent.id, ...paidTourBookingWhere() }, select: { id: true, bookingCode: true, customerId: true, status: true, metadata: true, updatedAt: true } });
  if (!booking || !booking.customerId) return res.status(404).json({ error: "Booking not found" });
  if (["COMPLETED", "OPERATOR_COMPLETED", "CANCELED", "CANCELLED", "REFUNDED"].includes(booking.status)) return res.status(409).json({ error: "Document review is closed for this booking" });
  const md = booking.metadata && typeof booking.metadata === "object" && !Array.isArray(booking.metadata) ? { ...(booking.metadata as any) } : {};
  const docs: any[] = Array.isArray(md.travellerDocuments) ? md.travellerDocuments : [];
  const index = docs.findIndex(doc => String(doc.id) === documentId);
  if (index < 0) return res.status(404).json({ error: "Document not found in this booking" });
  if (parsed.data.expectedRevision && parsed.data.expectedRevision !== tripDocumentRevision(docs[index])) return res.status(409).json({ error: "The traveller replaced this file. Reload and review the latest version before saving." });
  const now = new Date().toISOString(), note = parsed.data.reviewNote.trim() || null;
  const document = { ...docs[index], correctionStatus: parsed.data.reviewStatus === "NEEDS_CORRECTION" ? "REQUESTED" : parsed.data.reviewStatus === "ACCEPTED" && docs[index].correctionStatus ? "RESOLVED" : docs[index].correctionStatus || null, correctionRequestedAt: parsed.data.reviewStatus === "NEEDS_CORRECTION" ? now : docs[index].correctionRequestedAt || null, correctionResolvedAt: parsed.data.reviewStatus === "NEEDS_CORRECTION" ? null : parsed.data.reviewStatus === "ACCEPTED" && docs[index].correctionStatus ? now : docs[index].correctionResolvedAt || null, reviewStatus: parsed.data.reviewStatus, reviewNote: note, reviewedAt: now, reviewHistory: [...(Array.isArray(docs[index].reviewHistory) ? docs[index].reviewHistory : []), { id: travellerEventId(), status: parsed.data.reviewStatus, note, at: now, revision: docs[index].revision || 1, byAgentId: gate.agent.id }].slice(-50) };
  md.travellerDocuments = docs.map((doc, i) => i === index ? document : doc);
  const notice = await prisma.$transaction(async tx => {
    const saved = await tx.tourBooking.updateMany({ where: { id: booking.id, operatorAgentId: gate.agent.id, updatedAt: booking.updatedAt }, data: { metadata: md } });
    if (saved.count !== 1) return null;
    return createUserNotification(tx, booking.customerId!, "tour_booking_document_reviewed", { ...travellerFeedbackTarget(booking), documentId, documentLabel: document.label, reviewStatus: parsed.data.reviewStatus, reviewNote: note });
  });
  if (!notice) return res.status(409).json({ error: "Trip documents changed. Reload before reviewing." });
  publishUserNotification(notice, "tour_booking_document_reviewed");
  return res.json({ ok: true, document });
}));

const permitStatusSchema = z.object({
  expectedRevision: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  permitStatus: z.enum(["NOT_STARTED", "PROCESSING", "APPROVED", "REJECTED"]),
  permitNote: z.string().max(500).optional().default(""),
});

// ============================================================
// PATCH /api/agent/tour-bookings/:id/travellers/:memberId/permit-status
// Operator updates the permit processing status for a traveller.
// ============================================================
router.patch(
  "/tour-bookings/:id/travellers/:memberId/permit-status",
  requireRole("AGENT") as RequestHandler,
  limitAgentProfileWrite as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;

    const paramsParsed = idParamsSchema.safeParse({ id: req.params.id });
    if (!paramsParsed.success) return res.status(400).json({ error: "Invalid id" });

    const idNum = Number(paramsParsed.data.id);
    if (!Number.isFinite(idNum) || idNum <= 0) return res.status(400).json({ error: "Invalid id" });

    const memberId = String(req.params?.memberId || "").trim();
    if (!memberId) return res.status(400).json({ error: "Missing member id" });

    const bodyParsed = permitStatusSchema.safeParse(req.body || {});
    if (!bodyParsed.success) {
      return res.status(400).json({ error: "Invalid payload", details: bodyParsed.error.flatten() });
    }

    const booking = await prisma.tourBooking.findFirst({
      where: { id: idNum, operatorAgentId: agent.id, ...paidTourBookingWhere() },
      select: { id: true, metadata: true, status: true, bookingCode: true, customerId: true, updatedAt: true },
    });
    if (!booking) return res.status(404).json({ error: "Not found" });
    if (["COMPLETED", "OPERATOR_COMPLETED", "DONE", "FINISHED", "CHECKED_OUT", "CANCELED", "CANCELLED", "REFUNDED", "EXPIRED", "REJECTED"].includes(String(booking.status || "").toUpperCase())) return res.status(409).json({ ok: false, error: "Permit processing is closed for this booking" });

    const md = booking.metadata && typeof booking.metadata === "object" && !Array.isArray(booking.metadata)
      ? ({ ...(booking.metadata as any) } as Record<string, any>)
      : ({} as Record<string, any>);
    const members = Array.isArray(md.groupMembers) ? [...md.groupMembers] : [];

    const memberIndex = members.findIndex((m: any) => String(m.id) === memberId);
    if (memberIndex < 0) return res.status(404).json({ error: "Traveller not found" });
    if (bodyParsed.data.expectedRevision && bodyParsed.data.expectedRevision !== travellerRevision(members[memberIndex])) return res.status(409).json({ error: "Traveller details changed. Reload and review the latest submission before saving." });

    if (bodyParsed.data.permitStatus === "REJECTED" && bodyParsed.data.permitNote.trim().length < 5) return res.status(400).json({ ok: false, error: "Explain what the traveller needs to correct." });
    const nowIso = new Date().toISOString();
    members[memberIndex] = {
      ...members[memberIndex],
      documentConcerns: ["PROCESSING", "APPROVED"].includes(bodyParsed.data.permitStatus) ? reviewCorrections(members[memberIndex], nowIso, agent.id) : members[memberIndex].documentConcerns || [],
      permitStatus: bodyParsed.data.permitStatus,
      permitNote: bodyParsed.data.permitNote?.trim() || null,
      permitUpdatedAt: nowIso,
      permitUpdatedByAgentId: agent.id,
      permitHistory: permitHistory(members[memberIndex], bodyParsed.data.permitStatus, bodyParsed.data.permitNote?.trim() || null, agent.id, nowIso),
    };
    md.groupMembers = members;

    const notice = await prisma.$transaction(async (tx) => {
      const saved = await tx.tourBooking.updateMany({ where: { id: booking.id, operatorAgentId: agent.id, updatedAt: booking.updatedAt }, data: { metadata: md as any } });
      if (saved.count !== 1) return null;
      if (!booking.customerId) throw new Error("No traveller account is linked to this booking");
      return createUserNotification(tx, booking.customerId, "tour_permit_status", { ...travellerFeedbackTarget(booking, memberId), memberName: members[memberIndex].fullName || null, permitStatus: bodyParsed.data.permitStatus, permitNote: bodyParsed.data.permitNote.trim() || null });
    });
    if (!notice) return res.status(409).json({ ok: false, error: "Traveller details changed. Reload before updating permit processing." });
    publishUserNotification(notice, "tour_permit_status");

    return res.json({
      ok: true,
      member: {
        id: members[memberIndex].id,
        fullName: members[memberIndex].fullName || null,
        permitStatus: members[memberIndex].permitStatus,
        permitNote: members[memberIndex].permitNote,
        permitUpdatedAt: nowIso,
      },
    });
  })
);

// ============================================================
// POST /api/agent/tour-bookings/:id/travellers/:memberId/document-concern
// Operator raises a document concern and notifies the customer.
// ============================================================
const documentConcernSchema = z.object({
  expectedRevision: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  message: z.string().trim().min(5).max(500),
  concernType: z.enum(["MISSING_DOCUMENT", "MISMATCH", "EXPIRED", "UNREADABLE", "OTHER"]).default("OTHER"),
});

router.post(
  "/tour-bookings/:id/travellers/:memberId/document-concern",
  requireRole("AGENT") as RequestHandler,
  limitAgentProfileWrite as any,
  asyncHandler(async (req: any, res) => {
    const gate = await getActiveAgent(req as AuthedRequest);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.error, message: gate.message });
    const agent = gate.agent;

    const paramsParsed = idParamsSchema.safeParse({ id: req.params.id });
    if (!paramsParsed.success) return res.status(400).json({ error: "Invalid id" });

    const idNum = Number(paramsParsed.data.id);
    if (!Number.isFinite(idNum) || idNum <= 0) return res.status(400).json({ error: "Invalid id" });

    const memberId = String(req.params?.memberId || "").trim();
    if (!memberId) return res.status(400).json({ error: "Missing member id" });

    const bodyParsed = documentConcernSchema.safeParse(req.body || {});
    if (!bodyParsed.success) {
      return res.status(400).json({ error: "Invalid payload", details: bodyParsed.error.flatten() });
    }

    const booking = await prisma.tourBooking.findFirst({
      where: { id: idNum, operatorAgentId: agent.id, ...paidTourBookingWhere() },
      select: { id: true, bookingCode: true, customerId: true, metadata: true, status: true, updatedAt: true },
    });
    if (!booking) return res.status(404).json({ error: "Not found" });
    if (["COMPLETED", "OPERATOR_COMPLETED", "DONE", "FINISHED", "CHECKED_OUT", "CANCELED", "CANCELLED", "REFUNDED", "EXPIRED", "REJECTED"].includes(String(booking.status || "").toUpperCase())) return res.status(409).json({ ok: false, error: "Permit processing is closed for this booking" });
    if (!booking.customerId) return res.status(400).json({ error: "No customer linked to this booking" });

    const md = booking.metadata && typeof booking.metadata === "object" && !Array.isArray(booking.metadata)
      ? (booking.metadata as Record<string, any>)
      : ({} as Record<string, any>);
    const members = Array.isArray(md.groupMembers) ? md.groupMembers : [];
    const member = members.find((m: any) => String(m.id) === memberId);
    if (!member) return res.status(404).json({ error: "Traveller not found" });
    if (bodyParsed.data.expectedRevision && bodyParsed.data.expectedRevision !== travellerRevision(member)) return res.status(409).json({ error: "Traveller details changed. Reload before requesting a correction." });

    const alreadyRecorded = (Array.isArray(member.documentConcerns) ? member.documentConcerns : []).some((entry: any) => (!entry.status || entry.status === "REQUESTED") && entry.concernType === bodyParsed.data.concernType && entry.message === bodyParsed.data.message.trim());
    if (alreadyRecorded) return res.json({ ok: true, sent: true, alreadyRecorded: true });
    const nowIso = new Date().toISOString();
    const concern = { id: travellerEventId(), status: "REQUESTED", requestedAt: nowIso, concernType: bodyParsed.data.concernType, message: bodyParsed.data.message.trim(), createdAt: nowIso, byAgentId: agent.id };
    md.groupMembers = members.map((m: any) => String(m.id) === memberId ? { ...m, permitStatus: "REJECTED", permitNote: concern.message, permitUpdatedAt: nowIso, permitHistory: permitHistory(m, "REJECTED", concern.message, agent.id, nowIso), documentConcerns: [...(Array.isArray(m.documentConcerns) ? m.documentConcerns : []), concern].slice(-50) } : m);
    const notice = await prisma.$transaction(async (tx) => {
      const saved = await tx.tourBooking.updateMany({ where: { id: booking.id, operatorAgentId: agent.id, updatedAt: booking.updatedAt }, data: { metadata: md as any } });
      if (saved.count !== 1) return null;
      return createUserNotification(tx, booking.customerId!, "document_concern", { ...travellerFeedbackTarget(booking, memberId), memberName: member.fullName || null, concernType: concern.concernType, message: concern.message, operatorAgentId: agent.id });
    });
    if (!notice) return res.status(409).json({ ok: false, error: "Traveller details changed. Reload before sending feedback." });
    publishUserNotification(notice, "document_concern");
    await alertAdminsAboutOperator("tour_traveller_document_concern", agent, {
      tourBookingId: booking.id,
      bookingCode: booking.bookingCode || "",
      memberName: member.fullName || "a traveller",
      concernType: bodyParsed.data.concernType,
      message: bodyParsed.data.message.trim().slice(0, 280),
    });

    return res.json({ ok: true, sent: true });
  })
);

export default router;

