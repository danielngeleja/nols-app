/**
 * Performance Monitoring Middleware
 * 
 * Tracks request/response times and logs slow requests
 */

import type { Request, Response, NextFunction } from "express";
import { normalizeRoute, storablePath, visitorMark } from "../lib/routeShape.js";
import {
  getObservabilitySummary,
  recordObservedRequest,
  slowRequestThresholdMs,
  clearObservedRequests,
  maskIpAddress,
} from "../lib/observability.js";

/**
 * Middleware to measure request/response time
 */
export function performanceMiddleware(req: Request, res: Response, next: NextFunction) {
  const start = performance.now();
  const method = req.method;
  const path = req.path;
  res.on('finish', () => {
    const duration = performance.now() - start;
    const statusCode = res.statusCode;
    if (path.startsWith("/api/admin/observability")) return;

    // The matched route names the changing parts, so a private link is never kept.
    const pattern = req.route?.path;
    const route = normalizeRoute(path, pattern);
    const safePath = storablePath(path, pattern);
    const clientIp = req.headers["x-forwarded-for"]?.toString()?.split(",")[0]?.trim() || req.socket.remoteAddress || null;
    const metric = {
      requestId: String((req as any).requestId || ""),
      method,
      path: safePath,
      route,
      statusCode,
      durationMs: duration,
      ip: maskIpAddress(clientIp),
      userAgent: req.headers["user-agent"]?.toString() || null,
      visitor: visitorMark(clientIp, req.headers["user-agent"]?.toString()),
      actorId: (req as any).user?.id ?? null,
      actorRole: (req as any).user?.role ?? null,
      exceptionCaptured: Boolean((req as any).exceptionCaptured),
      timestamp: new Date().toISOString(),
    };

    recordObservedRequest(metric);

    if (duration > slowRequestThresholdMs || statusCode >= 500) {
      const level = statusCode >= 500 ? "error" : "warn";
      const payload = {
        level,
        event: statusCode >= 500 ? "request_error" : "slow_request",
        requestId: metric.requestId,
        method,
        path: safePath,
        route: metric.route,
        statusCode,
        durationMs: Number(duration.toFixed(2)),
        timestamp: metric.timestamp,
      };
      const line = JSON.stringify(payload);
      if (level === "error") console.error(line);
      else console.warn(line);
    }
  });

  next();
}

/**
 * Get performance metrics
 */
export function getPerformanceMetrics() {
  return getObservabilitySummary();
}

/**
 * Clear performance metrics
 */
export function clearPerformanceMetrics() {
  clearObservedRequests();
}


