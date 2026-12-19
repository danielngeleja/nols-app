// External door feed endpoints (docs/SECURITY_CENTRE_SPEC.md, A9).
//
//   POST /webhooks/security/aws     EventBridge API destination, CloudTrail events.
//                                   Header x-nolsaf-feed-key = SECURITY_FEED_AWS_KEY.
//   POST /webhooks/security/github  GitHub webhook, X-Hub-Signature-256 HMAC
//                                   with SECURITY_FEED_GITHUB_SECRET.
//
// Both refuse everything until their secret is set, check it before parsing,
// and answer without saying what was recorded.
import { Router, type Request, type RequestHandler, type Response } from "express";
import { classifyCloudTrail, classifyGitHub, feedKeyMatches, githubSignatureValid } from "../lib/security/externalFeed.js";
import { ingestExternalEvent } from "../lib/security/externalIngest.js";

export const router = Router();

const rawOf = (req: Request): Buffer =>
  Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {}));

function warn(event: string, extra: Record<string, unknown> = {}) {
  console.warn(JSON.stringify({ level: "warn", event, ...extra, timestamp: new Date().toISOString() }));
}

router.post("/aws", (async (req: Request, res: Response) => {
  const key = process.env.SECURITY_FEED_AWS_KEY;
  if (!key || key.length < 32) return res.status(503).json({ error: "not_configured" });
  if (!feedKeyMatches(req.header("x-nolsaf-feed-key"), key)) {
    warn("security_feed_rejected", { feed: "aws" });
    return res.sendStatus(401);
  }
  let envelope: unknown;
  try {
    envelope = JSON.parse(rawOf(req).toString("utf8"));
  } catch {
    return res.status(400).json({ error: "invalid_json" });
  }
  try {
    const ev = classifyCloudTrail(envelope);
    if (ev) await ingestExternalEvent(ev);
    return res.status(202).json({ received: true });
  } catch (err: any) {
    console.error("[security-feed] aws ingest failed", err?.message || err);
    // Non-2xx asks EventBridge to retry; nothing was acknowledged unrecorded.
    return res.status(503).json({ error: "not_recorded" });
  }
}) as RequestHandler);

router.post("/github", (async (req: Request, res: Response) => {
  const secret = process.env.SECURITY_FEED_GITHUB_SECRET;
  if (!secret || secret.length < 20) return res.status(503).json({ error: "not_configured" });
  const raw = rawOf(req);
  if (!githubSignatureValid(raw, req.header("x-hub-signature-256"), secret)) {
    warn("security_feed_rejected", { feed: "github" });
    return res.sendStatus(401);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw.toString("utf8"));
  } catch {
    return res.status(400).json({ error: "invalid_json" });
  }
  try {
    const ev = classifyGitHub(String(req.header("x-github-event") || ""), String(req.header("x-github-delivery") || ""), payload);
    if (ev) await ingestExternalEvent(ev);
    return res.status(202).json({ received: true });
  } catch (err: any) {
    console.error("[security-feed] github ingest failed", err?.message || err);
    return res.status(503).json({ error: "not_recorded" });
  }
}) as RequestHandler);

export default router;
