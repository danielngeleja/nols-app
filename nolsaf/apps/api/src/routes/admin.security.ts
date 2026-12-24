// Security Centre API (docs/SECURITY_CENTRE_SPEC.md, sections 5 and 7).
//
// Read:  admins in PRIVILEGED_ADMIN_IDS; until that list is set, any admin
//        signed in with a passkey (interim, shown as a warning in the UI).
// Act:   the same people, with a passkey sign-in less than 5 minutes old.
//        Every action needs a reason and writes its audit row BEFORE it runs,
//        so nothing the Centre does can go unrecorded.
// Viewing a user's sessions, sign-in history or incident evidence writes a
// SECURITY_EVIDENCE_VIEW row.
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { z } from "zod";
import ipaddr from "ipaddr.js";
import { prisma } from "@nolsaf/prisma";
import { type AuthedRequest, blockImpersonated } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { auditOrThrow } from "../lib/audit.js";
import { freshPasskey, privileged, privilegedIds } from "../lib/privilegedPolicy.js";
import { RULES, invalidateRuleConfigCache, ruleConfig, validateRuleChange } from "../lib/security/rules.js";
import { transitionIncident } from "../lib/security/incidents.js";
import { MAX_BLOCK_MINUTES, blockIp, listIpBlocks, listSmsPauses, normalizeIp, parseBlockTarget, pauseSms, resumeSms, unblockIp } from "../lib/security/network.js";
import { TRIPWIRE_KINDS, reloadTripwires, tripwireHash, type TripwireKind } from "../lib/security/tripwires.js";
import { maskIdentifier } from "../lib/security/inline.js";
import { clearFailedAttempts } from "../lib/loginAttemptTracker.js";
import { revokeUserAuthorization } from "../lib/authorizationInvalidation.js";
import { invalidateAuthSessionCacheForUser } from "../lib/authSessionCache.js";
import { getRedis } from "../lib/redis.js";
import { hasFinanceGrant } from "../lib/financeGrantStore.js";
import { resetSignIn, signInResetFields } from "../lib/staffSignInReset.js";
import { approveRecovery } from "../lib/privilegedRecovery.js";
import { buildPostureSnapshot, readFleetPosture } from "../lib/security/posture.js";
import { proxyClientIpStats } from "../lib/proxyClientIp.js";
import { readBeats, type Watchman } from "../lib/security/heartbeat.js";
import { SECURITY_EVENTS } from "../lib/security/eventRegistry.js";
import { CHAIN_CLASSES, isMissingChainSchema } from "../lib/security/auditChain.js";
import { anchorConfig, anchorLabel, latestS3Anchor } from "../lib/security/auditAnchor.js";
import { verifyAllChains } from "../lib/security/auditChainVerify.js";
import { MAX_RELEASE_WINDOW_HOURS, closeReleaseWindow, openReleaseWindow, readReleaseWindow } from "../lib/security/externalIngest.js";
import {
  AccountControlError,
  cancelPasswordReset,
  clearStepUp,
  forcePasswordReset,
  holdPayouts,
  payoutHoldState,
  readAccountControl,
  releasePayouts,
} from "../lib/security/accountControls.js";

import { incidentIps, incidentTimeline } from "../lib/security/incidentTimeline.js";
import { incidentRecord, transactionHistory } from "../lib/security/transactionHistory.js";

const router = Router();
const db = prisma as any;

export function blocksAddress(target: string, ip: string): boolean {
  if (!ip) return false;
  if (!target.includes("/")) return target === ip;
  try {
    const [range, bits] = ipaddr.parseCIDR(target);
    const addr = ipaddr.parse(ip);
    return addr.kind() === range.kind() && addr.match(range, bits);
  } catch {
    return false;
  }
}

type Actor = { id: number; role?: string; imp?: boolean; adminMethod?: string; authenticatedAt?: number };
const actorOf = (req: Request) => (req as AuthedRequest).user as unknown as Actor;
const interim = () => {
  try {
    return privilegedIds().length === 0;
  } catch {
    return true;
  }
};

export function canReadSecurity(user: Actor | undefined): boolean {
  if (!user || user.role !== "ADMIN" || user.imp) return false;
  return interim() ? user.adminMethod === "passkey" : privileged(user.id);
}

export function canActSecurity(user: Actor | undefined): boolean {
  return canReadSecurity(user) && freshPasskey(user as any);
}

const requireRead: RequestHandler = (req, res, next) => {
  if (canReadSecurity(actorOf(req))) return next();
  return res.status(403).json({ error: "security_read_denied", message: "The Security Centre needs a privileged admin signed in with a passkey." });
};

const requireAct: RequestHandler = (req, res, next) => {
  if (canActSecurity(actorOf(req))) return next();
  return res.status(403).json({ error: "fresh_passkey_required", message: "Sign in again with your passkey (within the last 5 minutes) to take security actions." });
};

router.use(blockImpersonated as RequestHandler, requireRead);

const reason = z.string().trim().min(5, "Give a reason of at least 5 characters").max(500);
const incidentRef = z.string().regex(/^si_[A-Za-z0-9_-]{6,40}$/).optional().nullable();

function parse<T>(schema: z.ZodType<T>, body: unknown, res: Response): T | null {
  const r = schema.safeParse(body);
  if (r.success) return r.data;
  res.status(400).json({ error: "invalid_request", message: r.error.issues[0]?.message ?? "Invalid request" });
  return null;
}

/** Writes the audit row first; the action runs only if it is recorded. */
async function recorded(req: Request, action: string, entity: string, details: Record<string, unknown>) {
  await auditOrThrow(prisma, req, action, entity, null, details);
}

const views = new Map<string, number>();
/** One evidence-view row per admin and subject per 10 minutes. */
async function evidenceView(req: Request, subject: string, what: string) {
  const key = `${actorOf(req).id}:${subject}`;
  const now = Date.now();
  if ((views.get(key) ?? 0) > now) return;
  views.set(key, now + 10 * 60_000);
  if (views.size > 2000) for (const [k, t] of views) if (t < now) views.delete(k);
  await auditOrThrow(prisma, req, "SECURITY_EVIDENCE_VIEW", subject, null, { what });
}

// ------------------------------------------------------------ access

router.get("/access", asyncHandler(async (req, res) => {
  const user = actorOf(req);
  // With a single admin, interim access changes nothing, so the UI stays quiet.
  const activeAdmins = await prisma.user
    .count({ where: { role: "ADMIN", isDisabled: false, suspendedAt: null } as any })
    .catch(() => null);
  res.json({ canRead: true, canAct: canActSecurity(user), interimAccess: interim(), activeAdmins, passkeyFresh: freshPasskey(user as any) });
}));

// ------------------------------------------------------------ incidents

const incidentView = (i: any) => ({
  ref: i.ref,
  ruleKey: i.ruleKey,
  ruleTitle: RULES[i.ruleKey]?.title ?? i.ruleKey,
  severity: i.severity,
  status: i.status,
  subjectType: i.subjectType,
  subjectLabel: i.subjectLabel ?? i.subjectType,
  firstSeenAt: i.firstSeenAt,
  lastSeenAt: i.lastSeenAt,
  eventCount: i.eventCount,
  autoResponse: i.autoResponse ?? null,
  resolution: i.resolution ?? null,
});

router.get("/overview", asyncHandler(async (_req, res) => {
  const open = await db.securityIncident.groupBy({ by: ["severity"], where: { status: { in: ["OPEN", "ACKNOWLEDGED"] } }, _count: { _all: true } });
  const bySeverity: Record<string, number> = { P1: 0, P2: 0, P3: 0 };
  for (const g of open) bySeverity[g.severity] = g._count._all;
  res.json({ open: bySeverity });
}));

router.get("/incidents", asyncHandler(async (req, res) => {
  const status = String(req.query.status || "open");
  const severity = String(req.query.severity || "");
  const rule = String(req.query.rule || "");
  const where: any = {};
  if (status === "open") where.status = { in: ["OPEN", "ACKNOWLEDGED"] };
  else if (status === "closed") where.status = { in: ["RESOLVED", "FALSE_POSITIVE"] };
  if (status === "escalated") {
    const escalations = await prisma.auditLog.findMany({
      where: { action: "SECURITY_INCIDENT_ESCALATED", entityId: { not: null } }, select: { entityId: true }, distinct: ["entityId"],
    });
    where.status = "ACKNOWLEDGED";
    where.ruleKey = "R9";
    where.id = { in: escalations.flatMap(row => row.entityId == null ? [] : [row.entityId]) };
  }
  if (["P1", "P2", "P3"].includes(severity)) where.severity = severity;
  if (status !== "escalated" && RULES[rule]) where.ruleKey = rule;
  const rows = await db.securityIncident.findMany({
    where,
    orderBy: status !== "closed" ? [{ severity: "asc" }, { lastSeenAt: "desc" }] : [{ resolvedAt: "desc" }],
    take: 200,
  });
  const callbackIds = rows.filter((i: any) => i.ruleKey === "R9").map((i: any) => i.id);
  const flagged = new Set(callbackIds.length && status === "open" ? (await prisma.auditLog.findMany({
    where: { action: "SECURITY_INCIDENT_ESCALATED", entityId: { in: callbackIds } }, select: { entityId: true },
  })).map(row => row.entityId) : []);
  res.json({ incidents: rows.map((i: any) => ({ ...incidentView(i), escalated: status === "escalated" || flagged.has(i.id) })) });
}));

// Read-only. The client supplies only an incident reference, never an arbitrary transaction ID.
router.get("/incidents/:ref/transaction", asyncHandler(async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const incident = await prisma.securityIncident.findUnique({
    where: { ref: String(req.params.ref) },
    select: { ruleKey: true, evidence: true, ref: true, lastSeenAt: true },
  });
  const target = incident && incidentRecord(incident);
  if (!incident || !target) return res.status(404).json({ error: "No verified record link for this incident." });
  await evidenceView(req, "security_incident:" + incident.ref + ":" + target.kind + ":" + target.id, "transaction history");
  const history = await transactionHistory(target, incident.lastSeenAt);
  if (!history) return res.status(404).json({ error: "This financial record is no longer available." });
  return res.json(history);
}));

router.get("/incidents/:ref", asyncHandler(async (req, res) => {
  const incident = await db.securityIncident.findUnique({ where: { ref: String(req.params.ref) } });
  if (!incident) return res.status(404).json({ error: "Incident not found" });
  await evidenceView(req, `security_incident:${incident.ref}`, "incident evidence");
  const ev = (incident.evidence ?? {}) as { auditIds?: string[]; summary?: unknown };
  const ids = (ev.auditIds ?? []).filter((x) => /^\d+$/.test(String(x))).map((x) => BigInt(x));
  const audits = ids.length
    ? await prisma.auditLog.findMany({
        where: { id: { in: ids } },
        orderBy: { id: "asc" },
        select: { id: true, action: true, actorId: true, actorRole: true, entity: true, ip: true, ua: true, afterJson: true, createdAt: true },
      })
    : [];
  const investigation = incident.ruleKey === "R9" ? await prisma.auditLog.findMany({
    where: { entity: "security_incident:" + incident.ref, entityId: incident.id,
      action: { in: ["SECURITY_INCIDENT_ACKNOWLEDGED", "SECURITY_INCIDENT_ESCALATED", "SECURITY_INCIDENT_NOTE", "SECURITY_INCIDENT_RESOLVED"] } },
    select: { action: true, actorId: true, actor: { select: { name: true } }, createdAt: true, afterJson: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  }) : [];
  // Extra context: a problem building it never hides the incident itself.
  const timeline = await incidentTimeline(incident).catch((err) => {
    console.error("[admin.security] timeline failed", err?.message || err);
    return null;
  });
  const people = [incident.acknowledgedById, incident.resolvedById].filter(Boolean) as number[];
  const names = people.length ? await prisma.user.findMany({ where: { id: { in: people } }, select: { id: true, name: true } }) : [];
  const nameOf = (id: number | null) => (id ? names.find((n) => n.id === id)?.name ?? `admin ${id}` : null);
  const def = RULES[incident.ruleKey];
  res.json({
    incident: {
      ...incidentView(incident),
      summary: ev.summary ?? null,
      investigation: investigation.map(row => {
        const data = row.afterJson as { status?: string; note?: string } | null;
        return { action: row.action, at: row.createdAt, actor: row.actor?.name || (row.actorId ? "Admin #" + row.actorId : "Admin"),
          status: data?.status, note: typeof data?.note === "string" ? data.note : "" };
      }),
      linkedRecord: incidentRecord(incident),
      note: incident.note ?? null,
      acknowledgedBy: nameOf(incident.acknowledgedById),
      acknowledgedAt: incident.acknowledgedAt,
      resolvedBy: nameOf(incident.resolvedById),
      resolvedAt: incident.resolvedAt,
      subjectType: incident.subjectType,
      subjectKey: ["ip", "user", "admin", "prefix", "provider"].includes(incident.subjectType) ? incident.subjectKey : null,
    },
    rule: def ? { key: def.key, title: def.title, watches: def.watches, enforce: def.enforce, mode: (await ruleConfig(def.key)).mode } : null,
    timeline,
    audits: audits.map((a) => ({ ...a, id: String(a.id), ua: a.ua ? a.ua.slice(0, 120) : null })),
  });
}));

router.post("/incidents/:ref/investigation", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ action: z.enum(["ESCALATE", "NOTE"]), note: reason }), req.body, res);
  if (!body) return;
  const user = actorOf(req);
  const result = await transitionIncident(String(req.params.ref), body.action,
    { id: user.id, role: String(user.role), ip: req.ip, ua: req.get("user-agent") }, body.note);
  if (!result.ok) return res.status(result.code).json({ error: result.error });
  res.json({ ok: true, status: result.status });
}));

router.post("/incidents/:ref/acknowledge", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ note: reason }), req.body, res);
  if (!body) return;
  const user = actorOf(req);
  const r = await transitionIncident(String(req.params.ref), "ACKNOWLEDGE", { id: user.id, role: String(user.role), ip: req.ip, ua: req.get("user-agent") }, body.note);
  if (!r.ok) return res.status(r.code).json({ error: r.error });
  res.json({ ok: true, status: r.status });
}));

router.post("/incidents/:ref/resolve", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ resolution: z.enum(["RESOLVED", "FALSE_POSITIVE"]), note: reason }), req.body, res);
  if (!body) return;
  const user = actorOf(req);
  const r = await transitionIncident(String(req.params.ref), body.resolution, { id: user.id, role: String(user.role), ip: req.ip, ua: req.get("user-agent") }, body.note);
  if (!r.ok) return res.status(r.code).json({ error: r.error });
  res.json({ ok: true, status: r.status });
}));

// ------------------------------------------------------------ accounts at risk (D2)

async function lockedIdentifiers(): Promise<Array<{ identifier: string; lockedForSeconds: number }>> {
  const redis = getRedis();
  if (!redis || redis.status !== "ready") return [];
  const out: Array<{ identifier: string; lockedForSeconds: number }> = [];
  let cursor = "0";
  let rounds = 0;
  do {
    const [next, keys] = await redis.scan(cursor, "MATCH", "login:lock:*", "COUNT", 200);
    cursor = next;
    for (const k of keys) {
      const ttl = await redis.pttl(k);
      if (ttl > 0) out.push({ identifier: k.slice("login:lock:".length), lockedForSeconds: Math.round(ttl / 1000) });
      if (out.length >= 200) return out;
    }
  } while (cursor !== "0" && ++rounds < 50);
  return out;
}

router.get("/accounts", asyncHandler(async (req, res) => {
  const [locked, atRisk] = await Promise.all([
    lockedIdentifiers(),
    db.securityIncident.findMany({
      where: { status: { in: ["OPEN", "ACKNOWLEDGED"] }, ruleKey: { in: ["R2", "R3", "R4", "R8"] }, subjectType: { in: ["user", "identifier"] } },
      orderBy: [{ severity: "asc" }, { lastSeenAt: "desc" }],
      take: 200,
    }),
  ]);
  if (locked.length) await evidenceView(req, "login-locks", "locked sign-in identifiers");
  res.json({ locked, atRisk: atRisk.map((i: any) => ({ ...incidentView(i), userId: i.subjectType === "user" ? Number(String(i.subjectKey).split(":")[1]) : null })) });
}));

router.post("/accounts/unlock", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ identifier: z.string().trim().min(3).max(191).optional(), userId: z.number().int().positive().optional(), reason, incidentRef }).refine((b) => b.identifier || b.userId, "Give an identifier or a user"), req.body, res);
  if (!body) return;
  const identifiers = new Set<string>();
  if (body.identifier) identifiers.add(body.identifier.toLowerCase());
  if (body.userId) {
    const u = await prisma.user.findUnique({ where: { id: body.userId }, select: { email: true, phone: true } });
    if (!u) return res.status(404).json({ error: "User not found" });
    if (u.email) identifiers.add(u.email.toLowerCase());
    if (u.phone) identifiers.add(u.phone.toLowerCase());
  }
  await recorded(req, "SECURITY_ACCOUNT_UNLOCKED", body.userId ? `user:${body.userId}` : "login-lock", {
    identifiers: [...identifiers].map(maskIdentifier),
    reason: body.reason,
    incidentRef: body.incidentRef ?? null,
  });
  for (const id of identifiers) await clearFailedAttempts(id);
  res.json({ ok: true, cleared: identifiers.size });
}));

// ------------------------------------------------------------ sessions (D4)

router.post("/users/lookup", asyncHandler(async (req, res) => {
  const body = parse(z.object({ q: z.string().trim().min(1).max(191) }), req.body, res);
  if (!body) return;
  const q = body.q;
  const where = /^\d+$/.test(q) && q.length < 10 ? { id: Number(q) } : q.includes("@") ? { email: q.toLowerCase() } : { phone: q.startsWith("+") ? q : `+${q.replace(/^0+/, "")}` };
  const user = await prisma.user.findFirst({
    where: where as any,
    select: { id: true, name: true, email: true, phone: true, role: true, isDisabled: true, suspendedAt: true, tokensValidAfter: true, twoFactorEnabled: true } as any,
  });
  if (!user) return res.status(404).json({ error: "No account matches" });
  const userId = (user as any).id as number;
  await evidenceView(req, `user:${userId}`, "sessions and sign-in history");
  const [sessions, signIns, incidents, accountControl, payouts, passkeys] = await Promise.all([
    prisma.session.findMany({ where: { userId }, orderBy: { lastSeenAt: "desc" }, take: 30, select: { id: true, createdAt: true, lastSeenAt: true, revokedAt: true } }),
    prisma.auditLog.findMany({
      where: { actorId: userId, action: { in: ["USER_LOGIN", "ADMIN_MFA_VERIFIED", "USER_LOGOUT"] } },
      orderBy: { id: "desc" },
      take: 25,
      select: { id: true, action: true, ip: true, ua: true, afterJson: true, createdAt: true },
    }),
    db.securityIncident.findMany({ where: { subjectKey: `user:${userId}` }, orderBy: { lastSeenAt: "desc" }, take: 20 }),
    readAccountControl(userId).catch(() => null),
    payoutHoldState(userId).catch(() => ({ owner: null, sales: null })),
    prisma.passkey.count({ where: { userId } }),
  ]);
  const stepUpActive = accountControl?.stepUpUntil && new Date(accountControl.stepUpUntil).getTime() > Date.now();
  res.json({
    user,
    passkeys,
    controls: {
      forceResetAt: accountControl?.forceResetAt ?? null,
      stepUpUntil: stepUpActive ? accountControl!.stepUpUntil : null,
      stepUpSource: stepUpActive ? accountControl!.stepUpSource : null,
    },
    payouts,
    sessions,
    signIns: signIns.map((s) => ({
      id: String(s.id),
      action: s.action,
      ip: s.ip,
      device: s.ua ? s.ua.slice(0, 120) : null,
      success: (s.afterJson as any)?.success !== false,
      method: (s.afterJson as any)?.loginMethod ?? null,
      at: s.createdAt,
    })),
    incidents: incidents.map(incidentView),
  });
}));

/** Alerts where one of these addresses was the source: IP alerts, and any alert whose evidence names it. */
async function incidentsFromAddresses(addresses: string[], exclude: Set<string>) {
  if (!addresses.length) return [];
  const known = new Set(addresses);
  // Newest alerts only: evidence is JSON, so it is compared here rather than in SQL.
  const recent: any[] = await db.securityIncident.findMany({ orderBy: { lastSeenAt: "desc" }, take: 500 });
  return recent.flatMap((i) => {
    if (exclude.has(i.ref)) return [];
    const ip = incidentIps(i).find((v) => known.has(v));
    return ip ? [{ ...incidentView(i), sharedIp: ip }] : [];
  }).slice(0, 20);
}

// Security tab on the customer record. Same access rule and the same
// evidence-view record as the lookup above.
router.get("/customers/:id", asyncHandler(async (req, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: "invalid id" });
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) return res.status(404).json({ error: "User not found" });
  await evidenceView(req, `user:${userId}`, "customer security tab");

  const [sessions, signIns, activity, about] = await Promise.all([
    prisma.session.findMany({ where: { userId, revokedAt: null }, orderBy: { lastSeenAt: "desc" }, take: 30, select: { id: true, createdAt: true, lastSeenAt: true, revokedAt: true } }),
    prisma.auditLog.findMany({
      where: { actorId: userId, action: { in: ["USER_LOGIN", "USER_LOGOUT"] } },
      orderBy: { id: "desc" },
      take: 25,
      select: { id: true, action: true, ip: true, ua: true, afterJson: true, createdAt: true },
    }),
    prisma.auditLog.findMany({ where: { actorId: userId, ip: { not: null } }, orderBy: { id: "desc" }, take: 500, select: { ip: true, createdAt: true } }),
    db.securityIncident.findMany({ where: { subjectKey: `user:${userId}` }, orderBy: { lastSeenAt: "desc" }, take: 20 }),
  ]);

  const addresses = new Map<string, { ip: string; count: number; lastSeenAt: Date }>();
  for (const row of activity) {
    const ip = row.ip?.trim();
    if (!ip) continue;
    const seen = addresses.get(ip);
    if (!seen) addresses.set(ip, { ip, count: 1, lastSeenAt: row.createdAt });
    else {
      seen.count += 1;
      if (row.createdAt > seen.lastSeenAt) seen.lastSeenAt = row.createdAt;
    }
  }
  const sameIp = await incidentsFromAddresses([...addresses.keys()], new Set(about.map((i: any) => i.ref)));

  res.json({
    isSelf: actorOf(req).id === userId,
    sessions,
    signIns: signIns.map((s) => ({
      id: String(s.id),
      action: s.action,
      ip: s.ip,
      device: s.ua ? s.ua.slice(0, 120) : null,
      success: (s.afterJson as any)?.success !== false,
      at: s.createdAt,
    })),
    addresses: [...addresses.values()].slice(0, 20),
    incidents: { about: about.map(incidentView), sameIp },
  });
}));

router.post("/sessions/revoke-all", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ userId: z.number().int().positive(), reason, incidentRef }), req.body, res);
  if (!body) return;
  if (body.userId === actorOf(req).id) return res.status(400).json({ error: "Use your own account settings to sign yourself out everywhere." });
  const exists = await prisma.user.findUnique({ where: { id: body.userId }, select: { id: true } });
  if (!exists) return res.status(404).json({ error: "User not found" });
  await recorded(req, "SECURITY_SESSIONS_REVOKED", `user:${body.userId}`, { reason: body.reason, incidentRef: body.incidentRef ?? null });
  await revokeUserAuthorization(body.userId);
  res.json({ ok: true });
}));

router.post("/sessions/revoke", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ sessionId: z.string().uuid(), reason, incidentRef }), req.body, res);
  if (!body) return;
  const session = await prisma.session.findUnique({ where: { id: body.sessionId }, select: { id: true, userId: true, revokedAt: true } });
  if (!session) return res.status(404).json({ error: "Session not found" });
  if (session.revokedAt) return res.status(409).json({ error: "Session already ended" });
  await recorded(req, "SECURITY_SESSION_REVOKED", `user:${session.userId}`, { session: session.id.slice(0, 8), reason: body.reason, incidentRef: body.incidentRef ?? null });
  await prisma.session.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: new Date() } });
  await invalidateAuthSessionCacheForUser(session.userId).catch(() => {});
  res.json({ ok: true });
}));

// ------------------------------------------------------------ network

router.get("/network", asyncHandler(async (_req, res) => {
  const [blocks, smsPauses] = await Promise.all([listIpBlocks(), listSmsPauses()]);
  res.json({ blocks, smsPauses, maxMinutes: MAX_BLOCK_MINUTES });
}));

router.post("/network/block", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ target: z.string().trim().min(3).max(64), minutes: z.number().int().min(1).max(MAX_BLOCK_MINUTES), reason, incidentRef }), req.body, res);
  if (!body) return;
  const target = parseBlockTarget(body.target);
  if (!target) return res.status(400).json({ error: "Give one IP address, or a range no wider than /16 (IPv4) or /32 (IPv6)." });
  if (blocksAddress(target, normalizeIp(req.ip || ""))) return res.status(400).json({ error: "That would block your own connection." });
  await recorded(req, "SECURITY_IP_BLOCKED", `ip:${target}`, { target, minutes: body.minutes, reason: body.reason, incidentRef: body.incidentRef ?? null });
  const entry = await blockIp(target, body.minutes, body.reason, `admin:${actorOf(req).id}`, body.incidentRef);
  res.json({ ok: true, block: entry });
}));

router.post("/network/unblock", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ target: z.string().trim().min(3).max(64), reason }), req.body, res);
  if (!body) return;
  await recorded(req, "SECURITY_IP_UNBLOCKED", `ip:${body.target}`, { target: body.target, reason: body.reason });
  const removed = await unblockIp(body.target);
  res.json({ ok: true, removed });
}));

router.post("/network/sms-pause", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ target: z.string().trim().min(3).max(64), minutes: z.number().int().min(1).max(MAX_BLOCK_MINUTES), reason, incidentRef }), req.body, res);
  if (!body) return;
  await recorded(req, "SECURITY_SMS_PAUSED", `sms:${body.target}`, { target: body.target, minutes: body.minutes, reason: body.reason, incidentRef: body.incidentRef ?? null });
  try {
    const entry = await pauseSms(body.target, body.minutes, body.reason, `admin:${actorOf(req).id}`, body.incidentRef);
    res.json({ ok: true, pause: entry });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Invalid target" });
  }
}));

router.post("/network/sms-resume", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ target: z.string().trim().min(3).max(64), reason }), req.body, res);
  if (!body) return;
  await recorded(req, "SECURITY_SMS_RESUMED", `sms:${body.target}`, { target: body.target, reason: body.reason });
  const removed = await resumeSms(body.target);
  res.json({ ok: true, removed });
}));

// ------------------------------------------------------------ rules (D8)

router.get("/rules", asyncHandler(async (_req, res) => {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const counts = await db.securityIncident.groupBy({
    by: ["ruleKey", "status"],
    where: { firstSeenAt: { gte: since } },
    _count: { _all: true },
  });
  const stored = await db.securityRuleConfig.findMany().catch(() => []);
  const rules = await Promise.all(
    Object.values(RULES).map(async (def) => {
      const cfg = await ruleConfig(def.key);
      const mine = counts.filter((c: any) => c.ruleKey === def.key);
      const sum = (statuses: string[]) => mine.filter((c: any) => statuses.includes(c.status)).reduce((n: number, c: any) => n + c._count._all, 0);
      const row = stored.find((s: any) => s.ruleKey === def.key);
      return {
        key: def.key,
        title: def.title,
        severity: def.severity,
        watches: def.watches,
        enforce: def.enforce,
        alwaysOn: Boolean(def.alwaysOn),
        mode: cfg.mode,
        thresholds: cfg.thresholds,
        defaults: def.defaults,
        updatedAt: row?.updatedAt ?? null,
        last30Days: { total: sum(["OPEN", "ACKNOWLEDGED", "RESOLVED", "FALSE_POSITIVE"]), falsePositive: sum(["FALSE_POSITIVE"]), open: sum(["OPEN", "ACKNOWLEDGED"]) },
      };
    }),
  );
  res.json({ rules });
}));

router.put("/rules/:key", requireAct, asyncHandler(async (req, res) => {
  const key = String(req.params.key);
  const body = parse(z.object({ mode: z.string(), thresholds: z.record(z.string(), z.number()).optional().nullable(), reason }), req.body, res);
  if (!body) return;
  const invalid = validateRuleChange(key, body.mode, body.thresholds ?? null);
  if (invalid) return res.status(400).json({ error: invalid });
  const before = await ruleConfig(key);
  const thresholds = body.thresholds ? { ...before.thresholds, ...body.thresholds } : before.thresholds;
  await recorded(req, "SECURITY_RULE_CHANGED", `security_rule:${key}`, { before, after: { mode: body.mode, thresholds }, reason: body.reason });
  await db.securityRuleConfig.upsert({
    where: { ruleKey: key },
    create: { ruleKey: key, mode: body.mode, thresholds, updatedById: actorOf(req).id },
    update: { mode: body.mode, thresholds, updatedById: actorOf(req).id },
  });
  invalidateRuleConfigCache();
  res.json({ ok: true, rule: await ruleConfig(key) });
}));

// ------------------------------------------------------------ tripwires

router.get("/tripwires", asyncHandler(async (_req, res) => {
  const rows = await db.securityTripwire.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, kind: true, label: true, active: true, hitCount: true, lastHitAt: true, createdAt: true },
  });
  res.json({ tripwires: rows });
}));

router.post("/tripwires", requireAct, asyncHandler(async (req, res) => {
  const body = parse(
    z.object({
      kind: z.enum(TRIPWIRE_KINDS as [TripwireKind, ...TripwireKind[]]),
      value: z.string().trim().min(8, "A decoy value needs at least 8 characters").max(512),
      label: z.string().trim().min(3).max(120),
      reason,
    }),
    req.body,
    res,
  );
  if (!body) return;
  const valueHash = tripwireHash(body.kind, body.value);
  const exists = await db.securityTripwire.findUnique({ where: { valueHash }, select: { id: true } });
  if (exists) return res.status(409).json({ error: "That decoy is already armed" });
  // The value itself is never stored or logged; only its keyed hash.
  await recorded(req, "SECURITY_TRIPWIRE_ADDED", "security_tripwire", { kind: body.kind, label: body.label, reason: body.reason });
  const row = await db.securityTripwire.create({
    data: { kind: body.kind, valueHash, label: body.label, createdById: actorOf(req).id },
    select: { id: true, kind: true, label: true, active: true, hitCount: true, lastHitAt: true, createdAt: true },
  });
  await reloadTripwires();
  res.json({ ok: true, tripwire: row });
}));

router.post("/tripwires/disable", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ id: z.number().int().positive(), reason }), req.body, res);
  if (!body) return;
  const row = await db.securityTripwire.findUnique({ where: { id: body.id }, select: { id: true, label: true, active: true } });
  if (!row) return res.status(404).json({ error: "Tripwire not found" });
  if (!row.active) return res.status(409).json({ error: "Already disabled" });
  await recorded(req, "SECURITY_TRIPWIRE_DISABLED", "security_tripwire", { label: row.label, reason: body.reason });
  await db.securityTripwire.update({ where: { id: row.id }, data: { active: false } });
  await reloadTripwires();
  res.json({ ok: true });
}));

// ------------------------------------------------------------ account controls (S3)

const userAction = z.object({ userId: z.number().int().positive(), reason, incidentRef });

/** Runs an account control, mapping its refusals to clean answers. */
async function control(res: Response, fn: () => Promise<unknown>) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AccountControlError) {
      res.status(err.status).json({ error: err.message });
      return undefined;
    }
    throw err;
  }
}

/** Refuses actions on the acting admin's own account. */
function notSelf(req: Request, res: Response, userId: number) {
  if (userId !== actorOf(req).id) return true;
  res.status(400).json({ error: "Use your own account settings for your own account." });
  return false;
}

async function existingUser(res: Response, userId: number) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
  if (!u) res.status(404).json({ error: "User not found" });
  return u;
}

router.post("/accounts/force-reset", requireAct, asyncHandler(async (req, res) => {
  const body = parse(userAction, req.body, res);
  if (!body || !notSelf(req, res, body.userId)) return;
  const u = await existingUser(res, body.userId);
  if (!u) return;
  if (u.role === "ADMIN") return res.status(400).json({ error: "Admin passwords are reset through approved recovery on the Privileged access screen." });
  await recorded(req, "SECURITY_PASSWORD_RESET_FORCED", `user:${body.userId}`, { reason: body.reason, incidentRef: body.incidentRef ?? null });
  await control(res, () => forcePasswordReset(body.userId, actorOf(req).id));
  if (!res.headersSent) res.json({ ok: true });
}));

router.post("/accounts/cancel-reset", requireAct, asyncHandler(async (req, res) => {
  const body = parse(userAction, req.body, res);
  if (!body || !notSelf(req, res, body.userId)) return;
  if (!(await existingUser(res, body.userId))) return;
  await recorded(req, "SECURITY_PASSWORD_RESET_CANCELLED", `user:${body.userId}`, { reason: body.reason });
  await control(res, () => cancelPasswordReset(body.userId));
  if (!res.headersSent) res.json({ ok: true });
}));

router.post("/accounts/step-up/clear", requireAct, asyncHandler(async (req, res) => {
  const body = parse(userAction, req.body, res);
  if (!body || !notSelf(req, res, body.userId)) return;
  if (!(await existingUser(res, body.userId))) return;
  await recorded(req, "SECURITY_STEP_UP_CLEARED", `user:${body.userId}`, { reason: body.reason, incidentRef: body.incidentRef ?? null });
  await control(res, () => clearStepUp(body.userId));
  if (!res.headersSent) res.json({ ok: true });
}));

router.post("/accounts/reset-mfa", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ userId: z.number().int().positive(), incidentRef, ...signInResetFields }), req.body, res);
  if (!body || !notSelf(req, res, body.userId)) return;
  const u = await existingUser(res, body.userId);
  if (!u) return;
  if (u.role === "ADMIN") return res.status(400).json({ error: "Admin passkeys are replaced through approved recovery, so an admin is never left with no way in." });
  await recorded(req, "SECURITY_MFA_RESET", `user:${body.userId}`, { reason: body.reason, checks: body.checks, incidentRef: body.incidentRef ?? null });
  const done = await control(res, () => resetSignIn({ userId: body.userId, adminId: actorOf(req).id, checks: body.checks, reason: body.reason }));
  if (!res.headersSent) res.json({ ok: true, ...(done as object) });
}));

// ------------------------------------------------------------ payouts (D6)

router.post("/payouts/hold", requireAct, asyncHandler(async (req, res) => {
  const body = parse(userAction, req.body, res);
  if (!body || !notSelf(req, res, body.userId)) return;
  if (!(await existingUser(res, body.userId))) return;
  const state = await payoutHoldState(body.userId);
  if (!state.owner && !state.sales) return res.status(400).json({ error: "This account has no owner payouts or sales withdrawals to hold." });
  await recorded(req, "SECURITY_PAYOUTS_HELD", `user:${body.userId}`, { reason: body.reason, incidentRef: body.incidentRef ?? null });
  const done = await control(res, () => holdPayouts(body.userId, `Security Centre: ${body.reason}`, actorOf(req).id));
  if (!res.headersSent) res.json({ ok: true, result: done });
}));

/** Lifting a hold lets money move again, so it needs the finance code too. */
router.post("/payouts/release", requireAct, asyncHandler(async (req, res) => {
  const body = parse(userAction, req.body, res);
  if (!body || !notSelf(req, res, body.userId)) return;
  if (!(await hasFinanceGrant(req))) return res.status(403).json({ error: "finance_grant_required", message: "Releasing a hold needs your finance code. Unlock finance, then try again." });
  if (!(await existingUser(res, body.userId))) return;
  await recorded(req, "SECURITY_PAYOUTS_RELEASED", `user:${body.userId}`, { reason: body.reason, incidentRef: body.incidentRef ?? null });
  const done = await control(res, () => releasePayouts(body.userId, `Security Centre: ${body.reason}`, actorOf(req).id));
  if (!res.headersSent) res.json({ ok: true, result: done });
}));

router.get("/money", asyncHandler(async (req, res) => {
  const since = new Date(Date.now() - 7 * 86_400_000);
  const [ownerHolds, salesHolds, changes, incidents] = await Promise.all([
    db.ownerPayoutControl
      ? db.ownerPayoutControl.findMany({ where: { holdAt: { not: null } }, orderBy: { holdAt: "desc" }, take: 100, select: { ownerId: true, holdAt: true, holdReason: true, holdById: true } }).catch(() => [])
      : [],
    db.salesPartnerProfile.findMany({ where: { payoutHoldAt: { not: null } }, orderBy: { payoutHoldAt: "desc" }, take: 100, select: { userId: true, agentCode: true, payoutHoldAt: true, payoutHoldReason: true } }).catch(() => []),
    prisma.auditLog.findMany({
      where: { action: { in: ["USER_PAYOUT_DESTINATION_VERIFIED"] }, createdAt: { gte: since } },
      orderBy: { id: "desc" },
      take: 50,
      select: { id: true, actorId: true, entity: true, ip: true, createdAt: true },
    }),
    db.securityIncident.findMany({ where: { ruleKey: { in: ["R3", "R4"] }, status: { in: ["OPEN", "ACKNOWLEDGED"] } }, orderBy: [{ severity: "asc" }, { lastSeenAt: "desc" }], take: 100 }),
  ]);
  const ids = [...new Set<number>([
    ...ownerHolds.map((h: any) => h.ownerId),
    ...salesHolds.map((h: any) => h.userId),
    ...changes.map((c) => Number(String(c.entity).split(":")[1]) || c.actorId || 0),
  ].filter((n) => n > 0))];
  const people = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, role: true } }) : [];
  const who = (id: number) => {
    const p = people.find((x) => x.id === id);
    return { userId: id, name: p?.name ?? `Account ${id}`, role: p?.role ?? null };
  };
  await evidenceView(req, "payout-holds", "payout holds and destination changes");
  res.json({
    financeUnlocked: await hasFinanceGrant(req),
    holds: [
      ...ownerHolds.map((h: any) => ({ ...who(h.ownerId), kind: "owner", at: h.holdAt, reason: h.holdReason, byRule: h.holdById == null })),
      ...salesHolds.map((h: any) => ({ ...who(h.userId), kind: "sales", at: h.payoutHoldAt, reason: h.payoutHoldReason, byRule: String(h.payoutHoldReason || "").includes("security rule"), agentCode: h.agentCode })),
    ],
    destinationChanges: changes.map((c) => {
      const userId = Number(String(c.entity).split(":")[1]) || c.actorId || 0;
      return { id: String(c.id), ...who(userId), at: c.createdAt, ip: c.ip };
    }),
    incidents: incidents.map(incidentView),
  });
}));

// ------------------------------------------------------------ privileged access (D3)

const SIGN_IN_ACTIONS = ["USER_LOGIN", "ADMIN_MFA_VERIFIED"];

router.get("/privileged", asyncHandler(async (req, res) => {
  const now = Date.now();
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN" },
    orderBy: { id: "asc" },
    take: 100,
    select: {
      id: true, name: true, email: true, isDisabled: true, suspendedAt: true, twoFactorEnabled: true, twoFactorMethod: true,
      resetPasswordExpires: true, tokensValidAfter: true,
    } as any,
  });
  const keys = admins.length
    ? await prisma.passkey.findMany({ where: { userId: { in: (admins as any[]).map((a) => a.id) } }, select: { userId: true, createdAt: true } })
    : [];
  const dormantDays = (await ruleConfig("R15")).thresholds.days ?? 45;
  const rows = await Promise.all((admins as any[]).map(async (admin) => {
    const mine = keys.filter((k) => k.userId === admin.id).sort((x, y) => new Date(y.createdAt).getTime() - new Date(x.createdAt).getTime());
    const a = { ...admin, passkeys: mine };
    const [signIns, sessions, approvals] = await Promise.all([
      prisma.auditLog.findMany({ where: { actorId: a.id, action: { in: SIGN_IN_ACTIONS } }, orderBy: { id: "desc" }, take: 10, select: { createdAt: true, ip: true, afterJson: true } }),
      prisma.session.count({ where: { userId: a.id, revokedAt: null, lastSeenAt: { gte: new Date(now - 30 * 86_400_000) } } }),
      prisma.adminOtp.findMany({ where: { purpose: `ADMIN_RECOVERY:${a.id}`, usedAt: null, expiresAt: { gt: new Date(now) } }, select: { adminId: true, expiresAt: true } }),
    ]);
    const last = signIns.find((s) => (s.afterJson as any)?.success !== false) ?? null;
    const lastAt = last?.createdAt ?? null;
    return {
      userId: a.id,
      name: a.name ?? `Admin ${a.id}`,
      email: a.email ? maskIdentifier(a.email) : null,
      privileged: (() => { try { return privileged(a.id); } catch { return false; } })(),
      active: !a.isDisabled && !a.suspendedAt,
      passkeys: a.passkeys.length,
      newestPasskeyAt: a.passkeys[0]?.createdAt ?? null,
      backupReady: a.passkeys.length >= 2,
      authenticatorApp: Boolean(a.twoFactorEnabled && String(a.twoFactorMethod || "").toUpperCase() === "TOTP"),
      lastSignInAt: lastAt,
      lastSignInIp: last?.ip ?? null,
      openSessions: sessions,
      dormant: !lastAt || now - new Date(lastAt).getTime() > dormantDays * 86_400_000,
      recovery: approvals.length ? { approvedBy: approvals[0].adminId, expiresAt: approvals[0].expiresAt } : null,
    };
  }));
  const actor = actorOf(req);
  await evidenceView(req, "privileged-admins", "admin access state");
  res.json({
    admins: rows,
    policy: { privilegedCount: (() => { try { return privilegedIds().length; } catch { return 0; } })(), interim: interim(), dormantDays },
    you: { userId: actor.id, privileged: (() => { try { return privileged(actor.id); } catch { return false; } })() },
  });
}));

/**
 * Approve another privileged admin's recovery. Uses the existing two-person
 * flow (lib/privilegedRecovery): a 10-minute reset link goes to the target's
 * verified email, and only the approver's recorded approval completes it.
 */
router.post("/privileged/recovery", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ userId: z.number().int().positive(), identityVerified: z.literal(true, { message: "Confirm you verified who is asking, outside the app" }), reason }), req.body, res);
  if (!body || !notSelf(req, res, body.userId)) return;
  await recorded(req, "SECURITY_RECOVERY_APPROVAL", `user:${body.userId}`, { reason: body.reason, identityVerified: true });
  const ok = await approveRecovery(req, body.userId);
  if (!ok) {
    return res.status(403).json({
      error: "Recovery needs both of you in PRIVILEGED_ADMIN_IDS, a fresh passkey sign-in, and a verified email on the other admin's account.",
    });
  }
  res.json({ ok: true });
}));

// ------------------------------------------------------------ posture (D7)

// The always-on watchmen and how long each may go between runs before its tile
// turns from fresh to stale (a little over its own cadence, to allow one miss).
const WATCHMEN: Array<{ key: Watchman; label: string; staleMinutes: number }> = [
  { key: "auditChain", label: "Chain extended", staleMinutes: 5 },
  { key: "envFingerprint", label: "Env fingerprint", staleMinutes: 8 },
  { key: "ruleReconcile", label: "Rules reconciled", staleMinutes: 15 },
  { key: "auditAnchor", label: "Anchored outside", staleMinutes: 130 },
  { key: "chainVerify", label: "Chain verified", staleMinutes: 1560 },
];

router.get("/posture", asyncHandler(async (req, res) => {
  const fleet = await readFleetPosture();
  const beats = await readBeats(WATCHMEN.map((w) => w.key)).catch(() => ({}) as Record<string, string | null>);
  const now = Date.now();
  const watchmen = WATCHMEN.map((w) => {
    const at = beats[w.key] ?? null;
    const ok = at ? now - new Date(at).getTime() < w.staleMinutes * 60_000 : false;
    return { key: w.key, label: w.label, at, ok };
  });
  // Nothing reported yet (just booted, or the reporter is off): show this instance.
  if (!fleet.instances.length) {
    const self = buildPostureSnapshot();
    Object.assign(fleet, { instances: [self], hashes: [self.controlsHash], revisions: [String(self.revision)], drift: false });
  }
  const drift = await db.securityIncident.findFirst({ where: { ruleKey: "R13", status: { in: ["OPEN", "ACKNOWLEDGED"] } }, select: { ref: true } }).catch(() => null);
  res.json({
    ...fleet,
    access: { interim: interim(), privilegedCount: (() => { try { return privilegedIds().length; } catch { return 0; } })() },
    alertEmailSet: String(process.env.SECURITY_ALERT_EMAIL || "").trim() !== "",
    tripwireKeySet: String(process.env.SECURITY_TRIPWIRE_KEY || "").trim() !== "",
    auditAnchorS3: Boolean(anchorConfig().bucket),
    watchmen,
    driftIncident: drift?.ref ?? null,
    // This very request came through the website: was its address verified?
    clientIp: { ...proxyClientIpStats(), thisRequest: (req as any).clientIpVerified === true },
  });
}));

// ------------------------------------------------------------ audit integrity (D9)

const EXTERNAL_ACTIONS = Object.keys(SECURITY_EVENTS).filter((a) => a.startsWith("EXTERNAL_"));

/** Newest S3 anchor, cached a minute so the page does not list S3 on every load. */
let s3AnchorCache: { at: number; value: { label: string; at: string; seqs: Record<string, string> } | null; error: string | null } | null = null;
async function outsideAnchor() {
  if (s3AnchorCache && Date.now() - s3AnchorCache.at < 60_000) return s3AnchorCache;
  try {
    const a = await latestS3Anchor();
    s3AnchorCache = { at: Date.now(), value: a ? { label: anchorLabel(a), at: a.at, seqs: Object.fromEntries(a.chains.map((c) => [c.chain, c.seq])) } : null, error: null };
  } catch (err: any) {
    s3AnchorCache = { at: Date.now(), value: null, error: String(err?.name || err?.message || err).slice(0, 120) };
  }
  return s3AnchorCache;
}

router.get("/audit", asyncHandler(async (_req, res) => {
  const anchorCfg = anchorConfig();
  const outside = anchorCfg.bucket ? await outsideAnchor() : null;
  let chains: any[] | null = null;
  let anchors: any[] = [];
  try {
    const heads = await db.auditChainHead.findMany();
    chains = CHAIN_CLASSES.map((cls) => {
      const h = heads.find((x: any) => x.chainClass === cls);
      return h
        ? {
            chain: cls,
            rows: String(h.seq),
            verifiedRows: h.verifiedSeq === null ? null : String(h.verifiedSeq),
            verifiedAt: h.verifiedAt,
            broken: h.brokenReason ? { row: h.brokenSeq === null ? null : String(h.brokenSeq), reason: h.brokenReason } : null,
            lastLinkedAt: h.updatedAt,
            // Rows a forger with database access could still rewrite undetected.
            unanchored: outside?.value ? String(BigInt(h.seq) - BigInt(outside.value.seqs[cls] ?? "0")) : String(h.seq),
          }
        : { chain: cls, rows: "0", verifiedRows: null, verifiedAt: null, broken: null, lastLinkedAt: null, unanchored: "0" };
    });
    anchors = await db.auditChainAnchor.findMany({ orderBy: { anchorDate: "desc" }, take: 7, select: { anchorDate: true, digest: true, s3Key: true, emailedAt: true, createdAt: true } });
  } catch (err) {
    if (!isMissingChainSchema(err)) throw err;
  }
  const [external, chainIncident, releaseWindow] = await Promise.all([
    prisma.auditLog.findMany({
      where: { action: { in: EXTERNAL_ACTIONS } },
      orderBy: { id: "desc" },
      take: 20,
      select: { id: true, action: true, entity: true, ip: true, afterJson: true, createdAt: true },
    }),
    db.securityIncident.findFirst({ where: { ruleKey: "R14", status: { in: ["OPEN", "ACKNOWLEDGED"] } }, select: { ref: true } }).catch(() => null),
    readReleaseWindow(),
  ]);
  const lastOf = (prefix: string) => external.find((e) => e.action.startsWith(prefix))?.createdAt ?? null;
  res.json({
    migrated: chains !== null,
    chains: chains ?? [],
    anchors: anchors.map((a) => ({ date: a.anchorDate, digest: a.digest, s3: Boolean(a.s3Key), emailed: Boolean(a.emailedAt), at: a.createdAt })),
    anchorTargets: { s3: Boolean(anchorCfg.bucket), email: Boolean(anchorCfg.email), retainDays: anchorCfg.retainDays },
    outsideAnchor: outside?.value ? { label: outside.value.label, at: outside.value.at } : null,
    outsideAnchorError: outside?.error ?? null,
    chainIncident: chainIncident?.ref ?? null,
    feeds: {
      aws: { configured: String(process.env.SECURITY_FEED_AWS_KEY || "").length >= 32, lastEventAt: lastOf("EXTERNAL_AWS_") },
      github: { configured: String(process.env.SECURITY_FEED_GITHUB_SECRET || "").length >= 20, lastEventAt: lastOf("EXTERNAL_GITHUB_") },
    },
    releaseWindow: releaseWindow ? { until: releaseWindow.until, reason: releaseWindow.reason } : null,
    external: external.map((e) => {
      const s = (e.afterJson ?? {}) as Record<string, any>;
      return {
        id: String(e.id),
        action: e.action,
        source: e.entity,
        event: s.event ?? null,
        by: s.by ?? null,
        change: s.change ?? null,
        ip: e.ip,
        at: e.createdAt,
        failed: s.failed ?? null,
        coveredByReleaseWindow: Boolean(s.releaseWindow),
      };
    }),
  });
}));

router.post("/audit/verify", requireAct, asyncHandler(async (req, res) => {
  await recorded(req, "SECURITY_CHAIN_VERIFY_REQUESTED", "AUDIT_CHAIN", {});
  const run = await verifyAllChains("manual", { actorId: actorOf(req).id });
  if (!run) return res.status(409).json({ error: "verify_unavailable", message: "Verification is already running, or the audit chain migration is not applied yet." });
  res.json({
    at: run.at,
    anchor: run.anchor,
    anchorError: run.anchorError,
    results: run.results.map((r) => ({ chain: r.chain, rows: r.checked, ok: !r.break, row: r.break?.seq ?? null, reason: r.break?.reason ?? null })),
  });
}));

const releaseWindowBody = z.object({ hours: z.number().int().min(1).max(MAX_RELEASE_WINDOW_HOURS), reason });

router.post("/release-window", requireAct, asyncHandler(async (req, res) => {
  const body = parse(releaseWindowBody, req.body, res);
  if (!body) return;
  await recorded(req, "SECURITY_RELEASE_WINDOW_OPENED", "RELEASE_WINDOW", { hours: body.hours, reason: body.reason });
  try {
    const w = await openReleaseWindow(body.hours, actorOf(req).id, body.reason);
    res.json({ ok: true, until: w?.until });
  } catch {
    res.status(503).json({ error: "redis_unavailable", message: "The shared security store is not ready, so a release window cannot be opened." });
  }
}));

router.post("/release-window/close", requireAct, asyncHandler(async (req, res) => {
  const body = parse(z.object({ reason }), req.body, res);
  if (!body) return;
  await recorded(req, "SECURITY_RELEASE_WINDOW_CLOSED", "RELEASE_WINDOW", { reason: body.reason });
  try {
    await closeReleaseWindow();
    res.json({ ok: true });
  } catch {
    res.status(503).json({ error: "redis_unavailable", message: "The shared security store is not ready." });
  }
}));

router.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);
  console.error("[admin.security]", err?.message || err);
  res.status(500).json({ error: "The Security Centre could not complete that request." });
});

export default router;
