/**
 * Public "Request a NoLSAF visit" for property owners (docs/SALES_VISIT_REQUESTS.md).
 *
 * GET  /api/public/visit-requests/regions   the regions an owner can pick
 * POST /api/public/visit-requests           without `code`: send a code by SMS to the phone (202)
 *                                           with it: save the request, answer with its VR- number
 *
 * No login. Nothing here lists, names or contacts a Sales Partner: NoLSAF
 * routes the request. A hidden form field catches simple bots (they get a
 * normal-looking answer and nothing is saved or sent), limits per connection
 * and per phone cap abuse and SMS cost, the code shows the phone is theirs, and
 * a repeat from the same phone returns the first request instead of a new one.
 */
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { sanitizeText } from "../lib/sanitize.js";
import { audit } from "../lib/audit.js";
import { maskPhone } from "../lib/guestCodeRequests.js";
import { notifyAdmins, notifyUser } from "../lib/notifications.js";
import { otpAuditDestinationFields, otpAuditEntity } from "../lib/otpAudit.js";
import { normalizeSalesLeadPhone } from "../lib/salesLeadMatching.js";
import { beforeSmsCode } from "../lib/security/inline.js";
import { sendSms } from "../lib/sms.js";
import { OWNER_ACTION } from "../lib/salesEventCredit.js";
import { VisitCodeUnavailable, VISIT_CODE_MINUTES, checkVisitCode, newVisitCode } from "../lib/visitPhoneCode.js";
import { hashResponseIp } from "../lib/salesOwnerConfirmation.js";
import {
  canRing,
  createVisitRequest,
  isMissingTable,
  newVisitRef,
  publicRegions,
  saysSomething,
  VISIT_INTERESTS,
  VisitRequestError,
} from "../lib/salesVisitRequests.js";

const router = Router();
const db = prisma as any;

/** Asking for a code costs an SMS; reading one back does not, and has its own wider limit. */
const readsCodeBack = (req: Request) => Boolean(req.body?.code);
const submitLimiter = rateLimit({
  redisPrefix: "rl:visit-send:",
  windowMs: 15 * 60_000,
  limit: 5,
  skip: readsCodeBack,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { ok: false, error: "Too many requests. Please wait a few minutes and try again." },
});
const codeLimiter = rateLimit({
  redisPrefix: "rl:visit-code:",
  windowMs: 15 * 60_000,
  limit: 20,
  skip: (req: Request) => !readsCodeBack(req),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { ok: false, error: "Too many tries. Please wait a few minutes and try again." },
});
/** Whatever connection it comes from, one phone gets few codes: nobody can be flooded through this form. */
const phoneLimiter = rateLimit({
  redisPrefix: "rl:visit-phone:",
  windowMs: 60 * 60_000,
  limit: 3,
  skip: readsCodeBack,
  keyGenerator: (_req: Request, res: any) => `visit:${normalizeSalesLeadPhone(res.locals.visit.contactPhone)}`,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { ok: false, error: "This number already got 3 codes. Please try again in an hour." },
});
const readLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false });

const UNAVAILABLE = { ok: false, error: "Visit requests are not open yet. Please contact NoLSAF support." };

const text = (min: number, max: number) => z.string().trim().min(min).max(max).transform((v) => sanitizeText(v).trim());
const realText = (max: number, message: string) => text(0, max).refine(saysSomething, message);
const optionalText = (max: number) =>
  z.union([z.string().trim().max(max), z.literal(""), z.null()]).optional().transform((v) => {
    const clean = v ? sanitizeText(v).trim() : "";
    return clean || null;
  });

export const submitSchema = z.object({
  contactName: realText(160, "Write your name."),
  contactPhone: z.string().trim().max(40).regex(/^[+\d\s()-]+$/, "Write a full Tanzanian mobile number.").refine(canRing, "Write a full Tanzanian mobile number."),
  contactEmail: z.union([z.string().trim().email().max(190), z.literal(""), z.null()]).optional().transform((v) => (v ? v.toLowerCase() : null)),
  propertyName: realText(200, "Write the name of your property."),
  propertyType: realText(60, "Choose the type of property."),
  estimatedRooms: z.coerce.number({ message: "Write how many rooms you have." }).int("Write how many rooms you have.").min(1, "Write how many rooms you have.").max(5000, "Write how many rooms you have."),
  /** One of ours, or OTHER for a place outside them: that request has no region and NoLSAF routes it. */
  regionCode: z.string({ message: "Choose your region." }).trim().regex(/^[A-Za-z]{2,8}$/, "Choose your region.").transform((v) => v.toUpperCase()),
  location: realText(200, "Write the town or area."),
  interest: z.enum(VISIT_INTERESTS),
  message: optionalText(1000),
  /** Whoever asks says the property is theirs, or theirs to run. */
  owns: z.literal(true, { message: "Only the owner or manager of the property can ask for a visit." }),
  /** The owner agrees NoLSAF and one Sales Partner may contact them. */
  consent: z.literal(true, { message: "Please agree that NoLSAF may contact you about this visit." }),
  /** The event whose page for owners sent them, so its campaign can be measured. */
  event: z.string().trim().max(90).regex(/^[a-z0-9-]+$/).nullish().catch(null),
  city: z.string().trim().max(60).regex(/^[a-z0-9-]+$/).nullish().catch(null),
  /** The partner whose link opened that page. */
  by: z.string().regex(/^[a-f0-9]{20}$/).nullish().catch(null),
  /** Hidden from people; a filled value means a bot. */
  website: z.string().max(200).optional(),
  /** Read back from the SMS; left out when asking for one. */
  code: z.string().trim().regex(/^\d{6}$/, "Write the 6 numbers from the SMS.").optional(),
});

router.get("/regions", readLimiter, async (_req: Request, res: Response) => {
  try {
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.json({ ok: true, regions: await publicRegions(db) });
  } catch (error: any) {
    if (isMissingTable(error)) return res.json({ ok: true, regions: [] });
    console.error("[visit-requests] regions failed", error?.message || error);
    return res.status(500).json({ ok: false, error: "Could not load regions." });
  }
});

/** Only a complete request reaches the limit per phone, so a mistyped form never uses up a code. */
function complete(req: Request, res: Response, next: NextFunction) {
  res.setHeader("Cache-Control", "no-store");
  const parsed = submitSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || "Please check the form and try again." });
  }
  const { consent: _consent, owns: _owns, website, ...visit } = parsed.data;
  // A bot gets an answer that looks real, so it learns nothing.
  if (website && website.trim()) return res.status(201).json({ ok: true, ref: newVisitRef() });
  res.locals.visit = visit;
  return next();
}

/** Which event, and which partner's link, brought this owner. A report only: it never stands in the way of the request. */
async function noteEventOwner(req: Request, { slug, city, by }: { slug: string; city: string | null; by: string | null }, visitRequestId: number) {
  try {
    const event = await db.salesEvent?.findFirst({ where: { slug, status: "LIVE" }, select: { id: true, name: true } });
    if (!event) return;
    const sender = by ? await db.salesPartnerProfile.findFirst({ where: { distributionCode: by, status: "ACTIVE", distributionEnabled: true, distributionPausedAt: null }, select: { id: true, userId: true } }) : null;
    await audit(req as any, OWNER_ACTION, "SALES_EVENT", null, { visitRequestId, place: city, ...(sender ? { partnerId: sender.id } : {}) }, event.id);
    // No name or number: NoLSAF decides who goes, and only then does a partner see the owner.
    if (sender) await notifyUser(sender.userId, "sales_event_owner_asked", { eventName: event.name, actionPath: `/sales/events/${slug}?part=owners` });
  } catch (error: any) { console.warn("[visit-requests] event not noted:", error?.code || error?.message); }
}

async function sendCode(req: Request, res: Response, phone: string) {
  if (beforeSmsCode(`+${phone}`, req.ip || "", { userAgent: String(req.get("user-agent") || "") })) {
    return res.status(429).json({ ok: false, error: "Codes to this number are paused for a short while. Please try again later." });
  }
  const code = await newVisitCode(phone);
  const sent = await sendSms(`+${phone}`, `Your NoLSAF code is ${code}. Enter it to request a visit to your property. It expires in ${VISIT_CODE_MINUTES} minutes. Do not share it.`)
    .catch((error: any) => ({ success: false, provider: undefined, error: String(error?.message || error) }));
  await audit(req as any, sent.success ? "NO4P_OTP_SENT" : "NO4P_OTP_SEND_FAILED", otpAuditEntity("PHONE", phone, code), null, {
    ...otpAuditDestinationFields("PHONE", phone), usedFor: "VISIT_REQUEST", provider: sent.provider ?? null, policyCompliant: true,
    ...(sent.success ? { expiresAt: new Date(Date.now() + VISIT_CODE_MINUTES * 60_000).toISOString() } : { reason: sent.error ?? "sms_failed" }),
  }).catch(() => undefined);
  if (!sent.success) return res.status(502).json({ ok: false, error: "The SMS could not be sent. Please check the number and try again." });
  return res.status(202).json({ ok: true, codeSent: true, phone: maskPhone(phone), minutes: VISIT_CODE_MINUTES });
}

router.post("/", submitLimiter, codeLimiter, complete, phoneLimiter, async (req: Request, res: Response) => {
  const { code, event, city, by, ...input } = res.locals.visit as Omit<z.infer<typeof submitSchema>, "consent" | "owns" | "website">;
  const phone = normalizeSalesLeadPhone(input.contactPhone)!;
  try {
    if (!code) return await sendCode(req, res, phone);
    const answer = await checkVisitCode(phone, code);
    if (answer !== "VALID") {
      return res.status(400).json(answer === "WRONG"
        ? { ok: false, code: "WRONG_CODE", error: "That is not the code we sent. Please check the SMS." }
        : { ok: false, code: "CODE_GONE", error: "That code no longer works. Please send a new one." });
    }
    await audit(req as any, "NO4P_OTP_USED", otpAuditEntity("PHONE", phone, code), null, { ...otpAuditDestinationFields("PHONE", phone), usedFor: "VISIT_REQUEST", policyCompliant: true }).catch(() => undefined);
    const outcome = await createVisitRequest(db, input, { ipHash: hashResponseIp(req.ip) });
    if (outcome.created) {
      if (event) await noteEventOwner(req, { slug: event, city: city ?? null, by: by ?? null }, outcome.request.id);
      const region = outcome.region ?? null;
      const leadUserId = region?.leadPartnerId
        ? (await db.salesPartnerProfile.findUnique({ where: { id: region.leadPartnerId }, select: { userId: true, status: true } }).catch(() => null))
        : null;
      const regionLead = leadUserId && leadUserId.status === "ACTIVE" ? leadUserId.userId : null;
      await notifyAdmins("sales_visit_request_new", {
        ref: outcome.request.publicRef,
        contactName: input.contactName,
        propertyName: input.propertyName,
        location: input.location,
        regionName: region?.name ?? null,
        regionLead: Boolean(regionLead),
        link: "/admin/sales/visit-requests",
      }).catch(() => undefined);
      if (regionLead) {
        await notifyUser(regionLead, "sales_region_visit_request", {
          ref: outcome.request.publicRef,
          propertyName: input.propertyName,
          location: input.location,
          actionPath: "/sales/region",
        }).catch(() => undefined);
      }
    }
    return res.status(outcome.created ? 201 : 200).json({ ok: true, ref: outcome.request.publicRef, repeat: !outcome.created });
  } catch (error: any) {
    if (error instanceof VisitRequestError) return res.status(error.status).json({ ok: false, error: error.message });
    if (isMissingTable(error)) return res.status(503).json(UNAVAILABLE);
    if (error instanceof VisitCodeUnavailable) {
      console.error("[visit-requests] codes are off: the shared store is away");
      return res.status(503).json({ ok: false, error: "We cannot check codes right now. Please try again in a few minutes." });
    }
    console.error("[visit-requests] submit failed", error?.message || error);
    return res.status(500).json({ ok: false, error: "Could not save your request. Please try again." });
  }
});

export default router;
