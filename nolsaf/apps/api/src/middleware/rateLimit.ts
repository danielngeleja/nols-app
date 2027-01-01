import { recordLoginProtection } from "../lib/loginProtectionAudit.js";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { prisma } from "@nolsaf/prisma";
import crypto from "node:crypto";
import { chatCookie } from "../lib/twiga/chatSession.js";
import { authDestinationRateKey } from "../lib/authDestination.js";

const rateDb = prisma as any;

function clientIpKey(req: any): string {
  return req.ip || req.socket?.remoteAddress || "unknown";
}

async function recordPublicQrRejection(req: any, kind: string) {
  try {
    const token = String(req.params?.token || "");
    const publicCode = String(req.params?.publicCode || "");
    const point = token ? await rateDb.nrmsOrderPoint.findUnique({ where: { token }, select: { propertyId: true } }) : null;
    const order = !point && publicCode ? await rateDb.nrmsOutletOrder.findUnique({ where: { publicCode }, select: { propertyId: true } }) : null;
    const propertyId = point?.propertyId ?? order?.propertyId;
    if (!propertyId) return;
    const now = new Date();
    const metricDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    await rateDb.nrmsPublicMetric.upsert({
      where: { propertyId_metricDate_kind: { propertyId, metricDate, kind } },
      update: { count: { increment: 1 } },
      create: { propertyId, metricDate, kind, count: 1 },
    });
  } catch (error: any) {
    console.warn("[nrms-rate-limit] Could not persist rejection metric:", error?.message ?? error);
  }
}

function publicQrLimitHandler(kind: string, message: string) {
  return (req: any, res: any) => {
    void recordPublicQrRejection(req, kind);
    res.status(429).json({ error: message });
  };
}

export const limitAgentPortalRead = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: 60, // 60 requests per minute per agent
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a moment and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    if (typeof userId === "number" && Number.isFinite(userId) && userId > 0) {
      return `agent:${userId}`;
    }
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

export const limitNrmsAgentBookingCreate = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many booking attempts. Please wait before trying again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return userId ? `nrms-agent-book:${userId}` : `nrms-agent-book-ip:${req.ip || "unknown"}`;
  },
});

export const limitAgentNotifyAdmin = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: 5, // prevent inbox spam
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many messages. Please wait a moment before sending another." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    if (typeof userId === "number" && Number.isFinite(userId) && userId > 0) {
      return `agent-notify-admin:${userId}`;
    }
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

export const limitAgentProfileWrite = rateLimit({
  windowMs: 15 * 60_000,
  // Autosave + manual edits can legitimately produce frequent writes for active operator sessions.
  // Keep abuse protection, but allow normal editing without hitting 429.
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many profile updates. Please wait before saving again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    if (typeof userId === "number" && Number.isFinite(userId) && userId > 0) {
      return `agent-profile-write:${userId}`;
    }
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

export const limitAgentRevenueClaim = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many payout claim requests. Please wait before trying again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    if (typeof userId === "number" && Number.isFinite(userId) && userId > 0) {
      return `agent-revenue-claim:${userId}`;
    }
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

export const limitCloudinarySign = rateLimit({
  windowMs: 60_000, // 1 minute
  // Allows bursts for multi-file uploads but blocks abuse
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many upload signature requests. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    if (typeof userId === "number" && Number.isFinite(userId) && userId > 0) {
      return `cloudinary-sign:${userId}`;
    }
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

export const limitUploadPresign = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many upload authorization requests. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    if (typeof userId === "number" && Number.isFinite(userId) && userId > 0) {
      return `upload-presign:${userId}`;
    }
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

export const limitPublicTourBookingCreate = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many tour booking requests. Please wait before creating another booking." },
  keyGenerator: (req) => {
    const phone = req.body?.guestPhone;
    const email = req.body?.guestEmail;
    if (phone) return `tour-booking:${String(phone).trim()}`;
    if (email) return `tour-booking:${String(email).trim().toLowerCase()}`;
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

/** Footer newsletter signups. Each accepted request can send a confirmation email,
 * so this also caps how much mail one client can make us send. */
export const limitNewsletterSubscribe = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many signup attempts. Please wait a few minutes and try again." },
  keyGenerator: (req) => `newsletter:${req.ip || req.socket.remoteAddress || "unknown"}`,
});

/** The stop page of a greeting SMS: room for a few taps, none for guessing codes. */
export const limitMessageStop = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many tries. Please wait a few minutes." },
  keyGenerator: (req) => `message-stop:${req.ip || req.socket.remoteAddress || "unknown"}`,
});

/** Page steps: roomy, as many phones share one address, yet no door for flooding the table. */
export const limitVisitSteps = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: false,
  legacyHeaders: false,
  message: { ok: false },
  keyGenerator: (req) => `visit-steps:${req.ip || req.socket.remoteAddress || "unknown"}`,
});

/** Test messages an admin sends to themself. */
export const limitUserMessageTest = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Five tests in 15 minutes is the most. Please wait." },
  keyGenerator: (req: any) => `user-message-test:${req.user?.id ?? req.ip ?? "unknown"}`,
});

export const limitPublicCareerApply = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many application submissions. Please wait before trying again." },
  keyGenerator: (req) => req.ip || req.socket.remoteAddress || "unknown",
});

/** A tour booking code travels in vouchers and messages, so it is not a secret.
 * The roster lookup already answers 404 for any trip the caller does not own;
 * this keeps a stolen code from being used to sweep for live trips. */
export const limitAgentTourRosterLookup = rateLimit({
  windowMs: 10 * 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many tour code lookups. Please wait a few minutes and try again." },
  keyGenerator: (req) => `tour-roster:${(req as any).user?.id ?? req.ip ?? "unknown"}`,
});

export const limitCodeSearch = rateLimit({
  windowMs: 60_000, // 1 min
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
});

/** Exact public-channel checks are deliberately bounded to discourage bulk
 * enumeration while allowing normal recipients to correct formatting errors. */
export const limitPublicTrustChannelVerify = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many verification attempts. Please wait a moment and try again." },
  keyGenerator: (req) => `trust-channel:${req.ip || req.socket?.remoteAddress || "unknown"}`,
});

// Rate limiter for cancellation lookups (prevents brute-force / DoS on code validation).
// Keyed by authenticated userId so each account is budgeted independently;
// falls back to IP for unauthenticated traffic (should not reach here in practice).
export const limitCancellationLookup = rateLimit({
  windowMs: 60 * 60_000,     // 1-hour sliding window
  limit: 4,                  // max 4 wrong codes per user per hour
  standardHeaders: true,     // RateLimit-* headers (RFC 6585)
  legacyHeaders: false,
  skipSuccessfulRequests: true, // a guest opening their own booking is not guessing
  message: { error: "Too many code validation attempts. You are locked out for 1 hour." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    if (typeof userId === "number" && Number.isFinite(userId) && userId > 0) {
      return `cancel-lookup:${userId}`;
    }
    // Fallback: key by IP (should rarely be reached — route requires auth)
    return `cancel-lookup-ip:${req.ip || req.socket?.remoteAddress || "unknown"}`;
  },
});

// Rate limiter for cancellation submissions.
// Keyed by userId — prevents one account from spamming requests even through a proxy.
export const limitCancellationSubmit = rateLimit({
  windowMs: 15 * 60_000,     // 15-minute window
  limit: 3,                  // max 3 submission attempts per user per 15 min
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  message: { error: "Too many cancellation submissions. Please wait 15 minutes before trying again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    if (typeof userId === "number" && Number.isFinite(userId) && userId > 0) {
      return `cancel-submit:${userId}`;
    }
    return `cancel-submit-ip:${req.ip || req.socket?.remoteAddress || "unknown"}`;
  },
});

// Rate limiter for cancellation messages (prevents spam messaging)
export const limitCancellationMessages = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: 10, // 10 messages per minute per person: one hotel network is many guests
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `cancel-message:${(req as any)?.user?.id || req.ip || req.socket?.remoteAddress || "unknown"}`,
  message: { error: "Too many messages. Please wait a moment before sending another message." },
});

// Rate limiter for plan request messages (follow-up messages)
export const limitPlanRequestMessages = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: 5, // 5 messages per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many messages. Please wait a moment before sending another message." },
});

// Group stay requests: each one saves a list of people and asks owners to bid, so one account sends a few an hour.
export const limitGroupStayRequests = rateLimit({
  windowMs: 60 * 60_000,
  limit: 6,
  standardHeaders: true,
  legacyHeaders: false,
  skipFailedRequests: true,
  message: { success: false, error: "You have sent several requests in the last hour. Please wait a while before sending another one." },
  keyGenerator: (req) => {
    const userId = (req as any).user?.id;
    return userId ? `group-stay-request:${userId}` : req.ip || req.socket.remoteAddress || "unknown";
  },
});

// Rate limiter for owner group stay messages (prevents spam/abuse)
export const limitOwnerGroupStayMessages = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: 10, // 10 messages per minute per owner
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many messages. Please wait a moment before sending another message." },
  keyGenerator: (req) => {
    // Rate limit by owner ID if authenticated
    const ownerId = (req as any).user?.id;
    if (ownerId) {
      return `owner-group-stay-msg:${ownerId}`;
    }
    // Fallback to IP if not authenticated
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

// Chat limits. A visitor is their account, or the chat cookie we gave them; a
// new cookie buys a new allowance, so each address also has a ceiling. Phones on
// one mobile network share addresses, which is why the ceilings are roomy.
function chatVisitorKey(req: any): string {
  const userId = Number(req.user?.id);
  if (Number.isInteger(userId) && userId > 0) return `user:${userId}`;
  return chatCookie(req) ?? clientIpKey(req);
}

export const limitChatbotPerAddress = rateLimit({
  windowMs: 60_000,
  limit: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a moment and try again." },
  keyGenerator: (req) => `chat-address:${clientIpKey(req)}`,
});

export const limitChatbotMessagesPerAddress = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many messages. Please wait a moment before sending another message." },
  keyGenerator: (req) => `chat-messages:${clientIpKey(req)}`,
});

export const limitChatbotMessages = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many messages. Please wait a moment before sending another message." },
  keyGenerator: (req) => `chatbot:${chatVisitorKey(req)}`,
});

/** "Find one for me" puts work on the team's desk: a few an hour is plenty for one visitor. */
export const limitChatbotHomeRequests = rateLimit({
  windowMs: 60 * 60_000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "You have sent several requests already. Please try again in an hour." },
  keyGenerator: (req) => `chat-home:${chatVisitorKey(req)}`,
});

// Rate limiter for chatbot conversation history requests
export const limitChatbotConversations = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: 20, // 20 requests per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a moment and try again." },
});

/**
 * Poll for agent replies. Separate from the history limiter because an open
 * widget polls this on a timer, and a visitor with the site open in a couple of
 * tabs would otherwise exhaust the 20/min history budget and stop receiving
 * replies from a human who is actively typing to them.
 */
/**
 * The @ mention picker searches as the visitor types (debounced client-side).
 * Generous enough for a burst of typing, tight enough that it cannot be used to
 * walk the property catalogue.
 */
export const limitChatbotMentions = rateLimit({
  windowMs: 60_000,
  limit: 45,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a moment and try again." },
});

export const limitChatbotUpdates = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a moment and try again." },
  keyGenerator: (req) => `chatbot-updates:${chatVisitorKey(req)}`,
});

// Rate limiter for chatbot language changes
export const limitChatbotLanguageChange = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: 10, // 10 language changes per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many language changes. Please wait a moment and try again." },
});

// Rate limiter for OTP sending (prevents SMS spam and cost abuse)
export const limitOtpSend = rateLimit({
  windowMs: 15 * 60_000, // 15 minutes
  limit: 3, // 3 OTP requests per phone number per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: (req: any) => {
    const resetTime: Date | undefined = req.rateLimit?.resetTime;
    const retryAfterMs = resetTime ? Math.max(0, resetTime.getTime() - Date.now()) : 15 * 60_000;
    const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
    const message = "Too many OTP requests. Please wait before requesting another code.";
    return {
      error: message,
      code: "rate_limited",
      message,
      retryAfterMs,
      retryAfterSeconds,
      cooldownUntil: Date.now() + retryAfterMs,
    };
  },
  keyGenerator: (req) => {
    // Rate limit by the canonical destination the code is stored under, so
    // reformatting the same number ("0712…", "+255712…", "0712-…") shares one
    // budget instead of opening a fresh one per spelling.
    const destination = authDestinationRateKey(req.body);
    if (destination) return `otp:${destination}`;
    // Fallback to IP if no usable destination provided
    return clientIpKey(req);
  },
});

/** Passkey sign-in: each start is remembered for a few minutes, so starts are capped. Wide, as many phones share one address. */
export const limitPasskeyLogin = rateLimit({
  windowMs: 5 * 60_000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please wait before trying again." },
  keyGenerator: (req) => `passkey-login:${req.ip || req.socket.remoteAddress || "unknown"}`,
});

// Rate limiter for the forgot-password account existence check. Keyed by IP
// (not destination) so a caller cannot enumerate accounts by rotating
// phone numbers or emails.
export const limitAccountCheck = rateLimit({
  windowMs: 15 * 60_000, // 15 minutes
  limit: 20, // 20 lookups per IP per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please wait before trying again." },
  keyGenerator: (req) => `account-check:${req.ip || req.socket.remoteAddress || "unknown"}`,
});

// Rate limiter for OTP verification attempts (prevents brute force)
export const limitOtpVerify = rateLimit({
  windowMs: 15 * 60_000, // 15 minutes
  limit: 10, // 10 verification attempts per phone number per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: (req: any) => {
    const resetTime: Date | undefined = req.rateLimit?.resetTime;
    const retryAfterMs = resetTime ? Math.max(0, resetTime.getTime() - Date.now()) : 15 * 60_000;
    return {
      error: "Too many verification attempts. Please wait before trying again.",
      retryAfterMs,
      cooldownUntil: Date.now() + retryAfterMs,
    };
  },
  keyGenerator: (req) => {
    // Same canonical destination as the OTP store (see limitOtpSend).
    const destination = authDestinationRateKey(req.body);
    if (destination) return `otp-verify:${destination}`;
    return clientIpKey(req);
  },
});

// Password reset links cost an email or SMS each and replace the previous
// link, so cap them per account destination and per IP.
export const limitPasswordResetRequest = rateLimit({
  redisPrefix: "rl:pw-reset-dest:",
  windowMs: 60 * 60_000, // 1 hour
  limit: 3, // 3 reset requests per account destination per hour
  standardHeaders: true,
  legacyHeaders: false,
  message: (req: any) => {
    const resetTime: Date | undefined = req.rateLimit?.resetTime;
    const retryAfterMs = resetTime ? Math.max(0, resetTime.getTime() - Date.now()) : 60 * 60_000;
    const message = "Too many password reset requests. Please wait before requesting another link.";
    return { error: message, code: "rate_limited", message, retryAfterMs, cooldownUntil: Date.now() + retryAfterMs };
  },
  keyGenerator: (req) => {
    // forgot-password reads email before phone.
    const destination = authDestinationRateKey(req.body, "email");
    if (destination) return `pw-reset:${destination}`;
    return `pw-reset-ip:${clientIpKey(req)}`;
  },
});

// Submitting a new password, or checking a link before showing the form. The
// token is 192 random bits, so this only stops a scripted flood.
export const limitPasswordResetSubmit = rateLimit({
  redisPrefix: "rl:pw-reset-submit:",
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please wait a few minutes and try again.", code: "rate_limited" },
  keyGenerator: (req) => `pw-reset-submit:${clientIpKey(req)}`,
});

export const limitPasswordResetRequestPerIp = rateLimit({
  redisPrefix: "rl:pw-reset-ip:",
  windowMs: 15 * 60_000, // 15 minutes
  // Generous because mobile carriers put many customers behind one address.
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many password reset requests. Please wait before trying again.", code: "rate_limited" },
  keyGenerator: (req) => `pw-reset-ip:${clientIpKey(req)}`,
});

// Owner phone verification texts whatever number the owner enters, so cap it
// per owner AND per target number: one owner cannot spam a number, and many
// owner accounts cannot gang up on the same number.
export const limitOwnerPhoneOtpSendPerUser = rateLimit({
  redisPrefix: "rl:owner-phone-otp-user:",
  windowMs: 15 * 60_000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many verification codes requested. Wait a few minutes and try again.", code: "rate_limited" },
  keyGenerator: (req: any) => `owner-phone-otp-user:${req.user?.id ?? clientIpKey(req)}`,
});

export const limitOwnerPhoneOtpSendPerPhone = rateLimit({
  redisPrefix: "rl:owner-phone-otp-dest:",
  windowMs: 60 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many verification codes have been sent to this number. Try again later.", code: "rate_limited" },
  keyGenerator: (req: any) => {
    const destination = authDestinationRateKey({ phone: req.body?.phone });
    return destination ? `owner-phone-otp:${destination}` : `owner-phone-otp-user:${req.user?.id ?? clientIpKey(req)}`;
  },
});

export const limitOwnerPhoneOtpVerify = rateLimit({
  redisPrefix: "rl:owner-phone-otp-verify:",
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many verification attempts. Wait before trying again.", code: "rate_limited" },
  keyGenerator: (req: any) => `owner-phone-otp-verify:${req.user?.id ?? clientIpKey(req)}`,
});

// Rate limiter for authenticated contact (phone/email) change requests.
// Prevents abuse of the OTP-based change flow on /api/account/contact/*.
export const limitContactChangeOtp = rateLimit({
  windowMs: 15 * 60_000, // 15 minutes
  limit: 3, // 3 change requests per field per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: (req: any) => {
    const resetTime: Date | undefined = req.rateLimit?.resetTime;
    const retryAfterMs = resetTime ? Math.max(0, resetTime.getTime() - Date.now()) : 15 * 60_000;
    return {
      error: "Too many requests. Please wait before requesting another code.",
      retryAfterMs,
      cooldownUntil: Date.now() + retryAfterMs,
    };
  },
  keyGenerator: (req: any) => {
    const userId = req.user?.id;
    const field = req.body?.field || "unknown";
    return `contact-change:${userId ?? req.ip ?? "unknown"}:${field}`;
  },
});

// A copy of personal data is sensitive: at most three codes per account every 15 minutes.
export const limitDataExportCode = rateLimit({
  windowMs: 15 * 60_000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many code requests. Wait a few minutes and try again." },
  keyGenerator: (req: any) => `data-export-code:${req.user?.id ?? req.ip ?? "unknown"}`,
});

// Code confirmations are separately limited so the three-request issuance
// budget is not consumed by the required authorize + verify stages. The
// challenge itself additionally locks after five wrong codes.
export const limitContactChangeConfirm = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many verification attempts. Wait before trying again." },
  keyGenerator: (req: any) => {
    const userId = req.user?.id;
    const field = req.body?.field || "unknown";
    return `contact-change-confirm:${userId ?? req.ip ?? "unknown"}:${field}`;
  },
});

// Rate limiter for login attempts (IP-based to prevent brute force)
export const limitLoginAttempts = rateLimit({
  windowMs: 15 * 60_000, // 15 minutes
  limit: 10, // 10 login attempts per IP per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: (req: any) => {
    const reset = req.rateLimit?.resetTime;
    const until = reset instanceof Date ? reset.getTime() : NaN;
    return {
      error: "Too many login attempts. Please wait before trying again.",
      code: "LOGIN_RATE_LIMITED",
      ...(Number.isFinite(until) ? { cooldownUntil: until, retryAfterSeconds: Math.max(0, Math.ceil((until - Date.now()) / 1000)) } : {}),
    };
  },
  handler: async (req: any, res: any) => {
    const until=req.rateLimit?.resetTime instanceof Date?req.rateLimit.resetTime.getTime():Date.now()+15*60_000;
    res.status(429).json({error:"Too many login attempts. Please wait before trying again.",code:"LOGIN_RATE_LIMITED",cooldownUntil:until,retryAfterSeconds:Math.max(0,Math.ceil((until-Date.now())/1000))});
    await recordLoginProtection({identifier:typeof req.body?.email==="string"?req.body.email:"",ip:req.ip||req.socket?.remoteAddress||"unknown",userAgent:req.get?.("user-agent"),client:req.get?.("x-nolsaf-client"),requestId:req.requestId},{action:"LOGIN_RATE_LIMITED",until,limit:req.rateLimit?.limit});
  },
  skipSuccessfulRequests: true, // Don't count successful logins
});

// A guest adding a ride to a booked stay
export const limitTransportBooking = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many tries. Please wait 15 minutes and try again." },
  keyGenerator: (req) => `transport-booking:${(req as any).user?.id || req.ip || req.socket.remoteAddress || "unknown"}`,
});

// Rate limiter for authenticated driver trip list endpoints (prevents scraping/spam)
export const limitDriverTripsList = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: 120, // 120 requests/minute per driver
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a moment and try again." },
  keyGenerator: (req) => {
    const driverId = (req as any).user?.id || (req as any).userId;
    if (driverId) return `driver-trips-list:${String(driverId)}`;
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

// Rate limiter for driver trip claim endpoint (prevents claim spamming / brute forcing)
export const limitDriverTripClaim = rateLimit({
  windowMs: 10 * 60_000, // 10 minutes
  limit: 15, // 15 claims/10 minutes per driver
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many claim attempts. Please wait and try again." },
  keyGenerator: (req) => {
    const driverId = (req as any).user?.id || (req as any).userId;
    if (driverId) return `driver-trip-claim:${String(driverId)}`;
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

// Rate limiter for driver trip actions (accept/decline/cancel)
export const limitDriverTripAction = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: 60, // 60 actions/minute per driver
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a moment and try again." },
  keyGenerator: (req) => {
    const driverId = (req as any).user?.id || (req as any).userId;
    if (driverId) return `driver-trip-action:${String(driverId)}`;
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

// Rate limiter for driver location updates (high-frequency but must be bounded)
export const limitDriverLocationUpdate = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: 240, // ~4 updates/sec per driver
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many location updates. Please slow down." },
  keyGenerator: (req) => {
    const driverId = (req as any).user?.id || (req as any).userId;
    if (driverId) return `driver-location:${String(driverId)}`;
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

// Rate limiter for driver availability toggles (prevents spam/flapping)
export const limitDriverAvailabilityToggle = rateLimit({
  windowMs: 60_000, // 1 minute
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many availability changes. Please wait a moment." },
  keyGenerator: (req) => {
    const driverId = (req as any).user?.id || (req as any).userId;
    if (driverId) return `driver-availability:${String(driverId)}`;
    return req.ip || req.socket.remoteAddress || "unknown";
  },
});

// Public QR menu browsing (guests scanning room/table codes; generous but bounded)
export const limitPublicQrMenu = rateLimit({
  windowMs: 5 * 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  handler: publicQrLimitHandler("QR_RATE_LIMIT_MENU", "Too many menu requests. Please wait a moment and scan again."),
  keyGenerator: (req) => `qr-menu:${req.ip || req.socket.remoteAddress || "unknown"}`,
});

// Public QR order placement (abuse cap: a table places a handful of orders, not dozens)
export const limitPublicQrOrderCreate = rateLimit({
  windowMs: 10 * 60_000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  handler: publicQrLimitHandler("QR_RATE_LIMIT_ORDER", "Too many orders placed from this device. Please ask a staff member for help."),
  keyGenerator: (req) => `qr-order:${req.ip || req.socket.remoteAddress || "unknown"}`,
});

// Public QR order status polling (guest page polls every few seconds)
export const limitPublicQrOrderStatus = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: publicQrLimitHandler("QR_RATE_LIMIT_STATUS", "Too many status checks. Please wait a moment."),
  keyGenerator: (req) => `qr-status:${req.ip || req.socket.remoteAddress || "unknown"}`,
});

export const limitSalesContractRead = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many contract requests. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `sales-contract-read:${userId}`
      : `sales-contract-read:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

export const limitSalesContractAccept = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many contract acceptance attempts. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `sales-contract-accept:${userId}`
      : `sales-contract-accept:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

export const limitSalesLeadRead = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many lead requests. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `sales-lead-read:${userId}`
      : `sales-lead-read:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

/**
 * The new-lead "is this property free?" lookup. Tight on purpose: it answers
 * about other partners' prospects, so typing names to map the market must run
 * out quickly. The form debounces, so honest use stays far below this.
 */
export const limitSalesLeadCheck = rateLimit({
  windowMs: 15 * 60_000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many property checks. Please wait a few minutes and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `sales-lead-check:${userId}`
      : `sales-lead-check:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

/** The owner's "Not expecting this?" link on an assisted listing SMS. Public, so bounded per IP. */
export const limitAssistedListingNotice = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please wait a moment and try again." },
  keyGenerator: (req) => `assisted-notice:${req.ip || req.socket?.remoteAddress || "unknown"}`,
});

export const limitSalesLeadWrite = rateLimit({
  windowMs: 15 * 60_000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many lead changes. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `sales-lead-write:${userId}`
      : `sales-lead-write:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

export const limitSalesAdminRead = rateLimit({
  windowMs: 60_000,
  limit: 180,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many sales administration requests. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `sales-admin-read:${userId}`
      : `sales-admin-read:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

export const limitSalesAdminWrite = rateLimit({
  windowMs: 15 * 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many sales administration changes. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `sales-admin-write:${userId}`
      : `sales-admin-write:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

export const limitSalesPropertyRead = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many sales property requests. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `sales-property-read:${userId}`
      : `sales-property-read:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

// Public QR post-service feedback (one submission per completed order)
export const limitPublicQrOrderFeedback = rateLimit({
  windowMs: 10 * 60_000,
  limit: 6,
  standardHeaders: true,
  legacyHeaders: false,
  handler: publicQrLimitHandler("QR_RATE_LIMIT_FEEDBACK", "Too many feedback attempts. Please wait a moment."),
  keyGenerator: (req) => `qr-feedback:${req.ip || req.socket.remoteAddress || "unknown"}`,
});

export const limitPublicNrmsDirectQuote = rateLimit({
  windowMs: 5 * 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many live-rate searches. Please wait a moment." },
});

export const limitPublicNrmsDirectHold = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many room hold requests. Please wait before trying again." },
  keyGenerator: (req) => `nrms-direct:${String(req.body?.guest?.phone || req.ip || req.socket.remoteAddress || "unknown").trim()}`,
});

export const limitPublicNrmsGuestCapability = rateLimit({
  windowMs: 5 * 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many guest-link requests. Please wait a moment." },
});

/** OTA calendar pollers may share one egress IP across many properties. */
export const limitPublicNrmsCalendarCapability = rateLimit({
  windowMs: 5 * 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const token = String(req.params?.token || "");
    if (/^[A-Za-z0-9_-]{24,80}$/.test(token)) {
      return `nrms-calendar:${crypto.createHash("sha256").update(token).digest("hex")}`;
    }
    return `nrms-calendar-invalid:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
  message: { error: "Calendar polling is temporarily limited. Please retry shortly." },
});

// A rooming list is submitted a handful of times at most: once, plus fixes
// after the desk sends it back. Reads use the shared capability limiter.
export const limitPublicNrmsRoomingListSubmit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many rooming list submissions. Please wait a moment before sending again." },
});

export const limitDisbursementAdminRead = rateLimit({
  windowMs: 60_000,
  limit: 180,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many disbursement administration requests. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `disbursement-admin-read:${userId}`
      : `disbursement-admin-read:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

export const limitDisbursementAdminWrite = rateLimit({
  windowMs: 15 * 60_000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many disbursement administration changes. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `disbursement-admin-write:${userId}`
      : `disbursement-admin-write:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

/** Owner answers to sales partner confirmations: few per owner, so guessing is pointless. */
/** Leaderboard and team reads. The boards are cached server-side; this caps scripted polling per account. */
export const limitSalesLeaderboard = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a moment and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId) ? `sales-leaderboard:${userId}` : `sales-leaderboard:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

export const limitOwnerSalesConfirmation = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `owner-sales-confirmation:${userId}`
      : `owner-sales-confirmation:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

/** A client confirming an Agency Desk group request: few legitimate tries, so a tight cap. */
export const limitAgencyGroupConfirm = rateLimit({
  windowMs: 15 * 60_000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `agency-group-confirm:${userId}`
      : `agency-group-confirm:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

/** Owner replies to guest reviews: public text, so a sane cap per owner. */
export const limitOwnerReviewReply = rateLimit({
  windowMs: 15 * 60_000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many replies in a short time. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `owner-review-reply:${userId}`
      : `owner-review-reply:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

export const limitOwnerPayoutRead = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many payout requests. Please wait and try again." },
  keyGenerator: (req) => {
    const userId = (req as any)?.user?.id;
    return Number.isInteger(userId)
      ? `owner-payout-read:${userId}`
      : `owner-payout-read:${req.ip || req.socket.remoteAddress || "unknown"}`;
  },
});

export const limitAzampayDisbursementCallback = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many callback requests." },
});
