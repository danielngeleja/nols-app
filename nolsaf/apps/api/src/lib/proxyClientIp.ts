// The visitor's real address for requests that come through the website.
//
// Browser traffic reaches the API through the web app's rewrite, so Express
// sees the hosting edge as its caller and `trust proxy` hop counting lands on
// an edge address that changes from request to request. The web middleware
// (apps/web/lib/signedClientIp.ts) sends the address it knows for certain,
// signed with INTERNAL_PROXY_SECRET. When the signature checks out and is
// recent, that address becomes req.ip and the only x-forwarded-for entry, so
// every reader (rate limits, the admin allowlist, Security Centre rules, audit
// rows) sees the same real address without changes of its own.
//
// Anything unsigned, stale or forged is dropped and the request keeps the
// address Express worked out, exactly as before. Direct callers (mobile apps,
// payment providers) are unaffected.

import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import ipaddr from "ipaddr.js";

export const CLIENT_IP_HEADER = "x-nolsaf-client-ip";
export const CLIENT_IP_TS_HEADER = "x-nolsaf-client-ip-ts";
export const CLIENT_IP_SIG_HEADER = "x-nolsaf-client-ip-sig";
const MAX_AGE_SECONDS = 300;

const stats = { accepted: 0, rejected: 0, lastRejectLogAt: 0 };

/** Counts since boot, for posture. */
export function proxyClientIpStats() {
  return { accepted: stats.accepted, rejected: stats.rejected, configured: secrets().length > 0 };
}

function secrets(): string[] {
  // Rotation: "new,old". Both verify; the web app signs with the first.
  return String(process.env.INTERNAL_PROXY_SECRET || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length >= 32);
}

function headerValue(req: Request, name: string): string {
  const v = req.headers[name];
  return (Array.isArray(v) ? v[0] : v || "").trim();
}

export function verifySignedClientIp(ip: string, ts: string, sig: string, nowMs: number = Date.now()): boolean {
  const keys = secrets();
  if (!keys.length || !ip || !/^\d{9,11}$/.test(ts) || !/^[0-9a-f]{64}$/.test(sig)) return false;
  if (!ipaddr.isValid(ip)) return false;
  if (Math.abs(Math.floor(nowMs / 1000) - Number(ts)) > MAX_AGE_SECONDS) return false;
  const given = Buffer.from(sig, "hex");
  return keys.some((key) => {
    const expected = crypto.createHmac("sha256", key).update(`${ts}.${ip}`).digest();
    return expected.length === given.length && crypto.timingSafeEqual(expected, given);
  });
}

export function proxyClientIp(req: Request, _res: Response, next: NextFunction) {
  const ip = headerValue(req, CLIENT_IP_HEADER);
  const ts = headerValue(req, CLIENT_IP_TS_HEADER);
  const sig = headerValue(req, CLIENT_IP_SIG_HEADER);
  // Never let these reach handlers or logs, signed or not.
  delete req.headers[CLIENT_IP_HEADER];
  delete req.headers[CLIENT_IP_TS_HEADER];
  delete req.headers[CLIENT_IP_SIG_HEADER];
  if (!ip && !ts && !sig) return next();

  if (verifySignedClientIp(ip, ts, sig)) {
    stats.accepted += 1;
    const real = ipaddr.process(ip).toString();
    Object.defineProperty(req, "ip", { value: real, configurable: true, enumerable: true, writable: true });
    Object.defineProperty(req, "ips", { value: [real], configurable: true, enumerable: true, writable: true });
    req.headers["x-forwarded-for"] = real;
    (req as any).clientIpVerified = true;
    return next();
  }

  stats.rejected += 1;
  const now = Date.now();
  if (now - stats.lastRejectLogAt > 60_000) {
    stats.lastRejectLogAt = now;
    console.warn(
      `[client-ip] Ignored an unverified visitor address (${stats.rejected} since boot). ` +
        "If this repeats, INTERNAL_PROXY_SECRET differs between the web app and the API, or their clocks disagree.",
    );
  }
  return next();
}
