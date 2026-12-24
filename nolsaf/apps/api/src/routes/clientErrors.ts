import { Router } from "express";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { prisma } from "@nolsaf/prisma";
import { maskIpAddress } from "../lib/observability.js";
import { normalizeRoute, storablePath, visitorMark } from "../lib/routeShape.js";
import { redactSensitiveUrl } from "../lib/safeAccessLog.js";
import { appSender } from "../lib/phoneApps.js";
import { buildErrorDiagnostic } from "../lib/errorDiagnostics.js";

const router = Router();

const limitClientErrors = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "Too many client error reports" },
});

router.post("/", limitClientErrors, async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const message = redactSecrets(trimText(body.message, 500))?.replace(/(?:https?:\/)?\/[^\s"'()]+/g, redactSensitiveUrl) ?? null;
    const source = trimText(body.source, 300);
    const stack = redactSecrets(trimText(body.stack, 12_000));
    const componentStack = redactSecrets(trimText(body.componentStack, 6_000));
    const phone = appSender(body);
    const path = phone ? phone.route : trimText(body.path, 300);
    const release = phone ? phone.version : trimText(body.release, 160);
    const line = positiveInteger(body.line);
    const column = positiveInteger(body.column);
    const userAgent = trimText(req.headers["user-agent"], 255);

    if (!message && !stack) {
      return res.status(400).json({ ok: false, error: "Missing error message" });
    }

    const diagnostic = await buildErrorDiagnostic({
      service: "web",
      message,
      source,
      stack,
      line,
      column,
      release,
    });

    await prisma.auditLog.create({
      data: {
        actorId: (req as any).user?.id ?? null,
        actorRole: (req as any).user?.role ?? null,
        action: "CLIENT_ERROR",
        entity: "CLIENT",
        entityId: null,
        ip: maskIpAddress(req.headers["x-forwarded-for"]?.toString()?.split(",")[0]?.trim() || req.socket.remoteAddress || null),
        ua: userAgent,
        beforeJson: null,
        afterJson: {
          message,
          source,
          stack,
          componentStack,
          path: path ? storablePath(path) : null,
          visitor: phone?.visitor ?? visitorOf(req),
          ...(phone ? { app: phone.app, os: phone.os, fatal: body.fatal === true } : {}),
          route: path ? normalizeRoute(path) : null,
          line,
          column,
          release,
          requestId: String((req as any).requestId || "") || null,
          diagnostic,
          timestamp: new Date().toISOString(),
        },
      },
    });

    res.status(202).json({ ok: true });
  } catch (err: any) {
    console.warn("[client-errors] failed to record client error", err?.message || err);
    res.status(202).json({ ok: true });
  }
});

router.post("/health", limitClientErrors, async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const path = trimText(body.path, 300);
    const userAgent = trimText(req.headers["user-agent"], 255);

    if (!path) {
      return res.status(400).json({ ok: false, error: "Missing route path" });
    }

    await prisma.auditLog.create({
      data: {
        actorId: (req as any).user?.id ?? null,
        actorRole: (req as any).user?.role ?? null,
        action: "CLIENT_ROUTE_HEALTH",
        entity: "CLIENT",
        entityId: null,
        ip: maskIpAddress(req.headers["x-forwarded-for"]?.toString()?.split(",")[0]?.trim() || req.socket.remoteAddress || null),
        ua: userAgent,
        beforeJson: null,
        afterJson: {
          path: storablePath(path),
          route: normalizeRoute(path),
          visitor: visitorOf(req),
          release: trimText(body.release, 160),
          timestamp: new Date().toISOString(),
        },
      },
    });

    res.status(202).json({ ok: true });
  } catch (err: any) {
    console.warn("[client-errors] failed to record client route health", err?.message || err);
    res.status(202).json({ ok: true });
  }
});

// A phone app opened: one row per phone and app a day, so the Observability page
// knows which versions are in use, and that "no crash" is not just silence.
router.post("/opened", limitClientErrors, async (req, res) => {
  const phone = appSender(req.body && typeof req.body === "object" ? req.body : {});
  if (!phone?.visitor) return res.status(400).json({ ok: false, error: "Unknown app" });
  try {
    await prisma.auditLog.create({
      data: {
        actorId: null, actorRole: null, action: "APP_OPENED_HEALTH", entity: "CLIENT", entityId: null, beforeJson: null,
        ip: maskIpAddress(req.headers["x-forwarded-for"]?.toString()?.split(",")[0]?.trim() || req.socket.remoteAddress || null),
        ua: trimText(req.headers["user-agent"], 255),
        afterJson: { app: phone.app, release: phone.version, os: phone.os, visitor: phone.visitor },
      },
    });
  } catch (err: any) {
    console.warn("[client-errors] failed to record an app opening", err?.message || err);
  }
  res.status(202).json({ ok: true });
});

function visitorOf(req: { headers: Record<string, unknown>; socket: { remoteAddress?: string } }) {
  const ip = req.headers["x-forwarded-for"]?.toString()?.split(",")[0]?.trim() || req.socket.remoteAddress;
  return visitorMark(ip, req.headers["user-agent"]?.toString());
}

function trimText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function positiveInteger(value: unknown) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function redactSecrets(value: string | null) {
  if (!value) return value;
  return value
    .replace(/([?&](?:token|key|secret|password|authorization)=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/(bearer\s+)[a-z0-9._~+\/-]+=*/gi, "$1[REDACTED]");
}

export default router;
