import "./env";
// Express 4 promise rejection containment must be installed before route modules
// are evaluated and create their Router layers.
import "./middleware/asyncRouteContainment";
import express from "express";
import http from "http";
import morgan from "morgan";
import { adminOriginGuard } from "./middleware/adminOriginGuard.js";
import { csrfProtection, csrfTokenHeader } from "./middleware/csrf.js";
import { ownerMfaSetupGuard, ownerSupportReadOnly } from "./middleware/auth.js";
import { performanceMiddleware } from "./middleware/performance.js";
import { requestIdMiddleware } from "./middleware/requestId.js";
import { getRedis } from "./lib/redis.js";
import { redactSensitiveUrl } from "./lib/safeAccessLog.js";
import {
  registerApiRoutes,
  registerEarlyRoutes,
  registerFallbackHandlers,
  registerRouteBodyParsers,
} from "./routes";
import { configureSecurity } from "./security";
import { createSocketServer } from "./sockets";
import { startBackgroundWorkers } from "./workers";

export { emitReferralNotification, emitReferralUpdate } from "./sockets";

function isEnabled(value: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes(String(value || "").trim().toLowerCase());
}

function shouldStartSocketServer(): boolean {
  const configured = process.env.SOCKET_SERVER_ENABLED ?? process.env.RUN_SOCKET_SERVER;
  if (configured == null || String(configured).trim() === "") {
    return process.env.NODE_ENV !== "test";
  }
  return isEnabled(configured);
}

import { validatePrivilegedPolicy } from "./lib/privilegedPolicy.js";
import { runBootGuards } from "./lib/security/bootGuards.js";
import { startPostureReporter } from "./lib/security/posture.js";
import { securityGate } from "./lib/security/inline.js";
import { proxyClientIp } from "./lib/proxyClientIp.js";
import { checkDoorChanges } from "./lib/security/doorChanges.js";
validatePrivilegedPolicy();
// Unsafe configuration checks (warn by default; SECURITY_BOOT_GUARD=enforce refuses to start).
if (process.env.NODE_ENV !== "test") runBootGuards();
const app = express();

morgan.token("safe-url", (req) =>
  redactSensitiveUrl((req as express.Request).originalUrl || req.url),
);

// Do not advertise the application framework in every response.
app.disable("x-powered-by");

app.use(requestIdMiddleware);
// The visitor's real address for traffic proxied by the website. Must run
// before anything reads req.ip (rate limits, IP blocks, allowlist, rules).
app.use(proxyClientIp);
registerEarlyRoutes(app);

// ─── MAINTENANCE MODE ───
// Set MAINTENANCE_MODE=true in environment to block all non-health traffic.
if (process.env.MAINTENANCE_MODE === "true") {
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    // Allow health checks through so load balancers stay happy
    if (req.path === "/health" || req.path === "/api/health") return next();
    res.status(503).json({
      error: "maintenance",
      message: "NoLSAF is currently undergoing scheduled maintenance. Please try again shortly.",
    });
  });
}
// ────

const server = http.createServer(app);
const io = shouldStartSocketServer() ? createSocketServer(server, app) : null;

if (io) {
  startBackgroundWorkers(io);
} else if (process.env.NODE_ENV !== "test") {
  console.log("[socket] Socket server disabled for this process.");
  if (String(process.env.RUN_BACKGROUND_WORKERS || "").trim().toLowerCase() === "true") {
    console.warn("[workers] RUN_BACKGROUND_WORKERS=true but socket server is disabled, so background workers were not started.");
  }
}

// Global security middleware (CSP, CORS, HPP, rate limit).
configureSecurity(app);
// Security Centre gate: temporary IP blocks, tripwires, and response-time rules
// (admin probing, callback forgery, signed link abuse).
app.use(securityGate);

// Admin CSRF mitigation (production): block cross-site state-changing requests.
app.use(adminOriginGuard as express.RequestHandler);
// Compatibility-safe CSRF layer: emits tokens on GET and blocks explicit cross-site
// cookie-auth mutations while existing same-site app requests continue to work.
app.use(csrfTokenHeader as express.RequestHandler);
app.use(csrfProtection as express.RequestHandler);

registerRouteBodyParsers(app);

// JSON parser with size limits for security (applied after route-specific limits).
app.use(express.json({
  limit: "100kb",
  strict: true,
}));
app.use(express.urlencoded({
  extended: true,
  limit: "100kb",
  parameterLimit: 50,
}));
app.use(ownerSupportReadOnly as express.RequestHandler);
app.use(ownerMfaSetupGuard as express.RequestHandler);
app.use(
  process.env.NODE_ENV === "production"
    ? morgan(':remote-addr :method :safe-url :status :res[content-length] - :response-time ms', {
        skip: (_req, res) => res.statusCode < 400,
      })
    : morgan("dev")
);
// Performance monitoring middleware should be early to capture all requests.
app.use(performanceMiddleware);

// Generic rate limit is already applied via configureSecurity; route-specific
// limits are kept inside the mounted routers/route registrar.
registerApiRoutes(app);
registerFallbackHandlers(app);

export { app, server };

// Start server (skip during tests so Vitest can import this module safely).
if (process.env.NODE_ENV !== "test") {
  // Eagerly initialize Redis so the client reaches "ready" before the first
  // request; otherwise lazyConnect keeps it at "wait" and cache checks are bypassed.
  getRedis();
  // Publish this instance's security posture so drift between instances is visible.
  startPostureReporter();
  // R17: compare the open doors of this build with the last one seen.
  setTimeout(() => void checkDoorChanges(app), 30_000).unref();

  const PORT = Number(process.env.PORT) || 4000;
  const HOST = process.env.HOST;

  if (HOST) {
    server.listen(PORT, HOST, () => {
      console.log(`Server listening on http://${HOST}:${PORT}`);
    });
  } else {
    server.listen(PORT, () => {
      console.log(`Server listening on port ${PORT}`);
    });
  }

  server.on("error", (err) => {
    console.error("HTTP server error:", err);
  });
}
