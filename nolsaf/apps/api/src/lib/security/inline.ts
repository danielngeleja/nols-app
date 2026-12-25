// Inline detection: rules that must see events as they happen, on the request
// path. Every hook here is cheap, never throws, and never changes the response
// of a legitimate request; only an active block (ENFORCE or an admin action)
// refuses anything.
//
//   onFailedSignIn   R1 credential stuffing, R2 account targeted, R21 identifier tripwire
//   beforeSmsCode    R10 OTP pumping, SMS pauses, R21 identifier tripwire
//   securityGate     IP blocks, R21 secret/link tripwires, and on response:
//                    R8 admin probing, R9 callback forgery, R16 signed link abuse,
//                    R24 suspicious account, R25 checkout abuse
import { callbackFinding } from "./callbackEvidence.js";
import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { prisma } from "@nolsaf/prisma";
import { MAX_IPS, openIncident } from "./incidents.js";
import { ruleConfig } from "./rules.js";
import { collectInWindow, countInWindow, distinctInWindow } from "./signals.js";
import { blockIp, ipBlock, isHomePrefix, normalizeIp, pauseSms, phonePrefix, smsPauseFor, type NetEntry } from "./network.js";
import { checkTripwire, tripwiresArmed } from "./tripwires.js";
import { setStepUp } from "./accountControls.js";
import { audit } from "../audit.js";
import { customerWarnings } from "../customerWarnings.js";
import { OPEN_ROUTES, doorFor } from "../../routes/doors.js";

const MIN = 60_000;
const shortHash = (v: string) => crypto.createHash("sha256").update(v).digest("hex").slice(0, 24);

export function maskIdentifier(identifier: string): string {
  const v = String(identifier || "").trim();
  const at = v.indexOf("@");
  if (at > 0) return `${v.slice(0, Math.min(2, at))}***${v.slice(at)}`;
  const digits = v.replace(/[^\d+]/g, "");
  if (digits.length >= 7) return `${digits.slice(0, 4)}***${digits.slice(-3)}`;
  return "***";
}

const quiet = (p: Promise<unknown>) => void p.catch((err) => console.error("[security] inline rule failed", err?.message || err));

// ---------------------------------------------------------------- sign-in

async function userForIdentifier(identifier: string) {
  const v = identifier.trim();
  try {
    return await prisma.user.findFirst({
      where: v.includes("@") ? { email: v.toLowerCase() } : { phone: v },
      select: { id: true, role: true },
    });
  } catch {
    return null;
  }
}

/** Call on every failed password sign-in. Fire and forget. */
export function onFailedSignIn(identifier: string, ip: string, ctx: { userAgent?: string } = {}) {
  const id = String(identifier || "").trim().toLowerCase();
  const addr = normalizeIp(ip || "");
  if (!id) return;
  checkTripwire("IDENTIFIER", id, { ip: addr, userAgent: ctx.userAgent, where: "sign-in" });
  quiet(signInRules(id, addr));
}

async function signInRules(id: string, ip: string) {
  const idHash = shortHash(id);
  const [r1, r2] = await Promise.all([ruleConfig("R1"), ruleConfig("R2")]);

  if (ip && r1.mode !== "OFF") {
    const accounts = await distinctInWindow(`r1:${ip}`, idHash, r1.thresholds.windowMinutes * MIN);
    if (accounts >= r1.thresholds.accounts) {
      await openIncident({
        ruleKey: "R1",
        subjectType: "ip",
        subjectKey: ip,
        subjectLabel: ip,
        eventKeys: [idHash],
        summary: { ip, distinctAccounts: accounts, windowMinutes: r1.thresholds.windowMinutes },
        throttleMs: MIN,
        respond: async () => {
          const e = await blockIp(ip, r1.thresholds.blockMinutes, "Credential stuffing (R1)", "rule:R1");
          return { action: "ip_blocked", target: e.target, until: new Date(e.until).toISOString() };
        },
      });
    }
  }

  if (r2.mode !== "OFF" && ip) {
    const ips = await distinctInWindow(`r2:${idHash}`, ip, r2.thresholds.windowMinutes * MIN);
    if (ips >= r2.thresholds.ips) {
      const user = await userForIdentifier(id);
      await openIncident({
        ruleKey: "R2",
        subjectType: user ? "user" : "identifier",
        subjectKey: user ? `user:${user.id}` : idHash,
        subjectLabel: `${maskIdentifier(id)}${user ? ` (${user.role.toLowerCase()})` : " (no account)"}`,
        eventKeys: [ip],
        summary: { distinctIps: ips, windowMinutes: r2.thresholds.windowMinutes, userId: user?.id ?? null, lastIp: ip },
        throttleMs: MIN,
        // Admins already need a passkey or authenticator after the password.
        respond: user && user.role !== "ADMIN"
          ? async () => {
              const until = await setStepUp(user.id, r2.thresholds.stepUpHours, "rule:R2");
              return { action: "step_up_required", target: `user:${user.id}`, until: until.toISOString() };
            }
          : undefined,
      });
    }
  }
}

// ---------------------------------------------------------------- SMS codes

/**
 * Call before sending a sign-in code by SMS. Returns the pause that applies,
 * if any: the caller must not send, and should offer email instead.
 */
export function beforeSmsCode(phone: string, ip: string, ctx: { userAgent?: string } = {}): NetEntry | null {
  const addr = normalizeIp(ip || "");
  checkTripwire("IDENTIFIER", phone, { ip: addr, userAgent: ctx.userAgent, where: "sms-code" });
  const paused = smsPauseFor(phone, addr);
  if (paused) return paused;
  quiet(smsRules(phone, addr));
  return null;
}

/** Same tripwire check for email codes (no pumping cost, no pause). */
export function beforeEmailCode(email: string, ip: string, ctx: { userAgent?: string } = {}) {
  checkTripwire("IDENTIFIER", email, { ip: normalizeIp(ip || ""), userAgent: ctx.userAgent, where: "email-code" });
}

async function smsRules(phone: string, ip: string) {
  const r10 = await ruleConfig("R10");
  if (r10.mode === "OFF") return;
  const t = r10.thresholds;
  const window = t.windowMinutes * MIN;
  const prefix = phonePrefix(phone);

  if (ip) {
    const n = await countInWindow(`r10ip:${ip}`, window);
    if (n >= t.perIp) {
      await openIncident({
        ruleKey: "R10",
        subjectType: "ip",
        subjectKey: ip,
        subjectLabel: ip,
        summary: { ip, smsCodes: n, windowMinutes: t.windowMinutes },
        throttleMs: MIN,
        respond: async () => {
          const e = await pauseSms(`ip:${ip}`, t.pauseMinutes, "OTP pumping from this IP (R10)", "rule:R10");
          return { action: "sms_paused", target: e.target, until: new Date(e.until).toISOString() };
        },
      });
    }
  }
  if (prefix) {
    const n = await countInWindow(`r10p:${prefix}`, window);
    const limit = isHomePrefix(prefix) ? t.perHomePrefix : t.perForeignPrefix;
    if (n >= limit) {
      await openIncident({
        ruleKey: "R10",
        subjectType: "prefix",
        subjectKey: prefix,
        subjectLabel: `+${prefix}`,
        summary: { prefix: `+${prefix}`, smsCodes: n, windowMinutes: t.windowMinutes, home: isHomePrefix(prefix) },
        throttleMs: MIN,
        // Never pause the home country automatically: that would stop every
        // Tanzanian SMS sign-in. A person decides that.
        respond: isHomePrefix(prefix)
          ? undefined
          : async () => {
              const e = await pauseSms(`prefix:${prefix}`, t.pauseMinutes, "OTP pumping to this prefix (R10)", "rule:R10");
              return { action: "sms_paused", target: e.target, until: new Date(e.until).toISOString() };
            },
      });
    }
  }
}

// ---------------------------------------------------------------- request gate

const TOKEN_SEGMENT = /^[A-Za-z0-9_.~-]{24,512}$/;

/** A path segment or value that looks like a signed token rather than a slug. */
export function looksLikeToken(seg: string): boolean {
  if (/^[a-z]{2}_[A-Za-z0-9_-]{16,200}$/.test(seg)) return true; // opaque references (bk_, iv_, ...)
  if (!TOKEN_SEGMENT.test(seg)) return false;
  if (seg.includes(".")) return true; // JWT-style
  if (/[A-Z]/.test(seg) && /[a-z]/.test(seg)) return true; // base64url
  if (/^[0-9a-f]{32,}$/i.test(seg)) return true; // hex
  return false;
}

function pathSegments(path: string) {
  return path.split("/").filter(Boolean).map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
}

function clientIp(req: Request) {
  return normalizeIp(req.ip || req.socket?.remoteAddress || "");
}

const QUERY_SECRET_KEYS = ["key", "api_key", "apikey", "access_token", "token", "t"];

function tripwireScan(req: Request, ip: string) {
  const ctx = { ip, path: req.path, userAgent: String(req.get("user-agent") || ""), where: "request" };
  if (tripwiresArmed("SECRET")) {
    const auth = String(req.get("authorization") || "");
    const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : auth.trim();
    if (bearer) checkTripwire("SECRET", bearer, ctx);
    const apiKey = req.get("x-api-key");
    if (apiKey) checkTripwire("SECRET", apiKey, ctx);
    for (const k of QUERY_SECRET_KEYS) {
      const v = (req.query as any)?.[k];
      if (typeof v === "string") checkTripwire("SECRET", v, ctx);
    }
  }
  if (tripwiresArmed("LINK")) {
    for (const seg of pathSegments(req.path)) if (seg.length >= 16) checkTripwire("LINK", seg, ctx);
    for (const v of Object.values(req.query || {})) if (typeof v === "string" && v.length >= 16) checkTripwire("LINK", v, ctx);
  }
}

/** Provider a rejected callback belongs to, or null if the path is not a callback door. */
export function callbackProvider(method: string, path: string): string | null {
  const door = doorFor(path);
  if (door?.door === "webhook") return door.prefix;
  const exact = OPEN_ROUTES[`${method.toUpperCase()} ${path}`] ?? OPEN_ROUTES[`ALL ${path}`];
  if (exact?.kind === "callback") return path;
  return null;
}

// ---------------------------------------------------------------- checkouts

/** What this request started, or null if it is not a checkout door. */
export function checkoutKind(method: string, path: string): "booking" | "payment" | null {
  if (method.toUpperCase() !== "POST") return null;
  if (/^\/api\/public\/bookings\/?$/.test(path)) return "booking";
  if (/^\/api\/payments\/(azampay(\/(bank|card))?|coralcommerce\/card(\/tenancy)?)\/initiate\/?$/.test(path)) return "payment";
  if (/^\/api\/customer\/group-stays\/[^/]+\/deposit\/initiate-(mno|bank|card)\/?$/.test(path)) return "payment";
  return null;
}

async function paidSince(userId: number, since: Date) {
  return (await prisma.paymentEvent.count({
    where: {
      status: "SUCCESS",
      updatedAt: { gte: since },
      OR: [{ invoice: { booking: { userId } } }, { tourBooking: { customerId: userId } }, { groupBooking: { userId } }],
    },
  })) > 0;
}

async function checkoutRules(req: Request, kind: "booking" | "payment", ip: string) {
  const user = (req as any).user as { id?: number; role?: string; imp?: boolean } | undefined;
  if (user?.imp) return; // support acting for a customer
  const [r24, r25] = await Promise.all([ruleConfig("R24"), ruleConfig("R25")]);

  if (user?.id) {
    const entity = `user:${user.id}`;
    await audit(req, "CHECKOUT_STARTED", entity, null, { kind });
    const account = await prisma.user.findUnique({
      where: { id: user.id },
      select: { email: true, phone: true, emailVerifiedAt: true, phoneVerifiedAt: true, createdAt: true },
    });
    const label = maskIdentifier(account?.email || account?.phone || "");

    if (account && r24.mode !== "OFF") {
      const warnings = customerWarnings({ ...account, attemptsAt: [new Date()] });
      if (warnings.length) {
        await openIncident({
          ruleKey: "R24", subjectType: "user", subjectKey: entity, subjectLabel: label,
          summary: { reasons: warnings.map((w) => w.label), started: kind, joinedAt: new Date(account.createdAt).toISOString(), lastIp: ip },
          ips: ip ? [ip] : [],
          throttleMs: MIN,
        });
      }
    }

    if (kind === "payment" && r25.mode !== "OFF") {
      const window = r25.thresholds.windowMinutes * MIN;
      const n = await countInWindow(`r25u:${user.id}`, window);
      if (n >= r25.thresholds.perAccount && !(await paidSince(user.id, new Date(Date.now() - window)))) {
        await openIncident({
          ruleKey: "R25", subjectType: "user", subjectKey: entity, subjectLabel: label,
          summary: { paymentsStarted: n, completed: 0, windowMinutes: r25.thresholds.windowMinutes, lastIp: ip },
          ips: ip ? [ip] : [],
          throttleMs: MIN,
        });
      }
    }
  }

  if (kind === "payment" && ip && r25.mode !== "OFF") {
    const n = await countInWindow(`r25ip:${ip}`, r25.thresholds.windowMinutes * MIN);
    if (n >= r25.thresholds.perIp) {
      await openIncident({
        ruleKey: "R25", subjectType: "ip", subjectKey: ip, subjectLabel: ip,
        summary: { ip, paymentsStarted: n, windowMinutes: r25.thresholds.windowMinutes, note: "Many people can share one mobile network address" },
        throttleMs: MIN,
      });
    }
  }
}

async function afterResponse(req: Request, path: string, status: number, ip: string) {
  // R8 admin probing
  if (status === 403 && (path.startsWith("/api/admin") || path.startsWith("/admin"))) {
    const r8 = await ruleConfig("R8");
    if (r8.mode !== "OFF") {
      const userId = (req as any).user?.id as number | undefined;
      const subject = userId ? `user:${userId}` : ip;
      const n = await countInWindow(`r8:${subject}`, r8.thresholds.windowMinutes * MIN);
      if (n >= r8.thresholds.denials) {
        await openIncident({
          ruleKey: "R8",
          subjectType: userId ? "user" : "ip",
          subjectKey: subject,
          subjectLabel: userId ? `user ${userId}` : ip,
          summary: { denials: n, windowMinutes: r8.thresholds.windowMinutes, lastPath: path.slice(0, 120), ip, role: (req as any).user?.role ?? null },
          throttleMs: MIN,
          respond: userId
            ? async () => {
                const { revokeUserAuthorization } = await import("../authorizationInvalidation.js");
                await revokeUserAuthorization(userId);
                return { action: "sessions_revoked", userId };
              }
            : undefined,
        });
      }
    }
  }

  // R9: keep unrelated failures separate, including discrepancies acknowledged with HTTP 200.
  const finding = callbackFinding(req);
  if (finding || status === 400 || status === 401 || status === 403) {
    const route = callbackProvider(req.method, path);
    if (route || finding) {
      const r9 = await ruleConfig("R9");
      if (r9.mode !== "OFF") {
        const endpoint = route ?? "callback";
        const provider = (finding || endpoint.includes("azampay")) ? "AzamPay"
          : endpoint.includes("coralcommerce") ? "CoralCommerce"
          : endpoint.includes("nrms") ? "NRMS" : endpoint;
        const channel = finding?.channel ?? endpoint;
        const category = finding?.classification ?? "Unclassified rejection";
        // A later callback on a different record must never overwrite this incident's link.
        const linked = finding?.linkedRecord;
        const subject = finding ? [endpoint, channel, category, ...(linked ? [linked.kind, linked.id] : [])].join(":") : endpoint;
        const n = await countInWindow("r9:" + subject, r9.thresholds.windowMinutes * MIN);
        // Every sender counts as evidence, not only the last one.
        const senders = ip ? await collectInWindow("r9ip:" + subject, ip, r9.thresholds.windowMinutes * MIN, MAX_IPS) : { members: [], added: false };
        const immediate = category === "Reconciliation needed" || category === "Processing error" || category === "Integration error";
        if (immediate || n >= r9.thresholds.failures) {
          await openIncident({
            ruleKey: "R9", subjectType: "provider", subjectKey: subject,
            subjectLabel: finding ? [provider, channel, category].join(" · ") : endpoint,
            summary: {
              provider, channel, classification: category, reason: finding?.reason ?? "Handler did not report a cause",
              signature: finding?.signature ?? "Unknown", authentication: finding?.authentication ?? "Unknown",
              transactionRef: finding?.transactionRef ?? null, paymentRef: finding?.paymentRef ?? null,
              linkedRecord: linked ?? null, record: finding?.record ?? null, impact: finding?.impact ?? "Unknown — check financial records",
              observations: n, windowMinutes: r9.thresholds.windowMinutes, lastStatus: status, lastIp: ip,
            },
            ips: senders.members,
            // A sender not seen before is written at once, or it would be lost.
            throttleMs: senders.added ? undefined : MIN,
          });
        }
      }
    }
  }

  // R16 signed link abuse
  if (path.startsWith("/api/public/")) {
    const tokens = pathSegments(path).filter(looksLikeToken);
    if (!tokens.length) return;
    const r16 = await ruleConfig("R16");
    if (r16.mode === "OFF") return;
    const t = r16.thresholds;
    if (status >= 200 && status < 300) {
      for (const token of tokens) {
        const h = shortHash(token);
        const ips = await distinctInWindow(`r16t:${h}`, ip, t.tokenWindowMinutes * MIN);
        if (ips >= t.ipsPerToken) {
          await openIncident({
            ruleKey: "R16",
            subjectType: "link",
            subjectKey: h,
            subjectLabel: `link ${token.slice(0, 6)}... on ${pathSegments(path).slice(0, 3).join("/")}`,
            eventKeys: [ip],
            summary: { case: "one_token_many_ips", distinctIps: ips, windowMinutes: t.tokenWindowMinutes, lastIp: ip },
            throttleMs: MIN,
          });
        }
      }
    } else if (status === 401 || status === 403 || status === 404 || status === 410) {
      const n = await countInWindow(`r16i:${ip}`, t.invalidWindowMinutes * MIN);
      if (n >= t.invalidPerIp) {
        await openIncident({
          ruleKey: "R16",
          subjectType: "ip",
          subjectKey: ip,
          subjectLabel: ip,
          summary: { case: "invalid_tokens", invalid: n, windowMinutes: t.invalidWindowMinutes, lastPath: path.slice(0, 120) },
          throttleMs: MIN,
          respond: async () => {
            const e = await blockIp(ip, t.blockMinutes, "Signed link guessing (R16)", "rule:R16");
            return { action: "ip_blocked", target: e.target, until: new Date(e.until).toISOString() };
          },
        });
      }
    }
  }
}

/** Mounted once, before every API route (after the health routes). */
export function securityGate(req: Request, res: Response, next: NextFunction) {
  const ip = clientIp(req);
  const block = ipBlock(ip);
  if (block) {
    return res.status(403).json({ error: "blocked", message: "Access from your network is temporarily blocked. Contact NoLSAF support if you think this is wrong." });
  }
  try {
    tripwireScan(req, ip);
  } catch {
    // never block on a scan error
  }
  // Routers rewrite req.path while they run; keep the path as it arrived.
  const path = String(req.originalUrl || req.url || "").split("?")[0];
  res.on("finish", () => {
    const status = res.statusCode;
    const checkout = status < 300 ? checkoutKind(req.method, path) : null;
    if (checkout) quiet(checkoutRules(req, checkout, ip));
    if (status < 400 && !callbackFinding(req) && !path.startsWith("/api/public/")) return;
    quiet(afterResponse(req, path, status, ip));
  });
  next();
}
