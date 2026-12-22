#!/usr/bin/env node
// aws-config-check.mjs
//
// Reads the current environment and reports what the API still needs
// configured, grouped by concern, with special attention to the Security
// Centre (audit anchor, external feeds, env fingerprint, boot guard) and the
// AWS resources behind it. It NEVER prints a secret value: only "set",
// "missing", "weak", or a short non-secret state.
//
// Run it where the real environment is present:
//   On Elastic Beanstalk  : SSH in, then  `node aws-config-check.mjs`
//     (EB injects the env into the shell; if not, `source /opt/elasticbeanstalk/deployment/env`)
//   Locally against a file : `node aws-config-check.mjs path/to/.env`
//
// Exit code is non-zero when a production-required secret is missing or weak,
// so it is safe to use in a release pre-check.

import fs from "node:fs";

// --- optional .env file (first argument) ----------------------------------
const envFile = process.argv[2];
if (envFile) {
  try {
    const text = fs.readFileSync(envFile, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!m) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (process.env[m[1]] === undefined) process.env[m[1]] = v;
    }
    console.log(`Loaded overrides from ${envFile} (only vars not already in the environment).\n`);
  } catch (err) {
    console.error(`Could not read ${envFile}: ${err.message}`);
    process.exit(2);
  }
}

const env = process.env;
const raw = (k) => String(env[k] ?? "").trim();
const has = (k) => raw(k) !== "";
const onOff = (k) => (["1", "true", "yes", "on"].includes(raw(k).toLowerCase()) ? "on" : has(k) ? "off" : "unset");

const C = { red: "\x1b[31m", yellow: "\x1b[33m", green: "\x1b[32m", dim: "\x1b[2m", reset: "\x1b[0m", bold: "\x1b[1m" };
const mark = { ok: `${C.green}OK${C.reset}`, miss: `${C.red}MISSING${C.reset}`, weak: `${C.yellow}WEAK${C.reset}`, warn: `${C.yellow}REVIEW${C.reset}` };

let hardFail = 0;
let softWarn = 0;

function line(label, status, note = "") {
  const pad = label.padEnd(38);
  console.log(`  ${pad} ${status}${note ? `  ${C.dim}${note}${C.reset}` : ""}`);
}

// Required = must be set (and long enough) for production to be safe.
// minLen 0 means presence only.
function required(key, minLen, note) {
  const v = raw(key);
  if (!v) { line(key, mark.miss, note); hardFail++; return; }
  if (minLen && v.length < minLen) { line(key, mark.weak, `shorter than ${minLen} chars. ${note}`); hardFail++; return; }
  line(key, mark.ok);
}

// Recommended = the Security Centre or an integration is degraded without it,
// but the app still boots.
function recommended(key, minLen, note) {
  const v = raw(key);
  if (!v) { line(key, mark.warn, note); softWarn++; return; }
  if (minLen && v.length < minLen) { line(key, mark.warn, `shorter than ${minLen} chars. ${note}`); softWarn++; return; }
  line(key, mark.ok);
}

// A flag that MUST stay off/unset in production.
function mustBeOff(key, note) {
  const s = onOff(key);
  if (s === "on") { line(key, mark.warn, `is ON. ${note}`); softWarn++; }
  else line(key, `${C.green}off${C.reset}`);
}

// A flag that SHOULD be on in a hardened production.
function shouldBeOn(key, note) {
  const s = onOff(key);
  if (s === "on") line(key, mark.ok);
  else { line(key, mark.warn, `is ${s}. ${note}`); softWarn++; }
}

console.log(`${C.bold}NoLSAF API configuration check${C.reset}  (NODE_ENV=${env.NODE_ENV || "unset"})`);
console.log(`${C.dim}No secret values are printed. OK = set, MISSING/WEAK = fix before go-live, REVIEW = decide.${C.reset}`);

console.log(`\n${C.bold}1. Core secrets (app refuses to boot in production without these)${C.reset}`);
required("JWT_SECRET", 32, "random 32+ chars; signs every session");
required("ENCRYPTION_KEY", 32, "application encryption key");
required("DATABASE_URL", 0, "mysql:// connection string");
required("INTERNAL_PROXY_SECRET", 32, "shared with the web app; signs the real client IP (red-team attack 5)");
required("PUBLIC_LINK_TOKEN_SECRET", 32, "separate from JWT_SECRET; signs public links");
required("WEB_ORIGIN", 0, "https:// public web origin");
required("APP_ORIGIN", 0, "https:// app origin");
required("CORS_ORIGIN", 0, "comma-separated https origins");

console.log(`\n${C.bold}2. Payments (AzamPay / Coral)${C.reset}`);
required("AZAMPAY_CLIENT_ID", 5);
required("AZAMPAY_CLIENT_SECRET", 20);
required("AZAMPAY_WEBHOOK_SECRET", 20, "verifies collection callbacks");
required("AZAMPAY_CARD_RETURN_URL", 0, "https://");
recommended("AZAMPAY_WEBHOOK_ALLOWED_IPS", 0, "AzamPay source IPs for the collection webhook");
recommended("AZAMPAY_DISBURSE_CALLBACK_SECRET", 24, "authenticates disbursement callbacks (or set the IP allowlist)");
recommended("AZAMPAY_DISBURSE_CALLBACK_ALLOWED_IPS", 0, "IP allowlist for disbursement callbacks");
shouldBeOn("AZAMPAY_WEBHOOK_ENFORCE_TIMESTAMP", "rejects replayed webhooks older than 5 min");

console.log(`\n${C.bold}3. Uploads / media (Cloudinary)${C.reset}`);
required("CLOUDINARY_CLOUD_NAME", 2);
required("CLOUDINARY_API_KEY", 6);
required("CLOUDINARY_API_SECRET", 16);

console.log(`\n${C.bold}4. Redis (security store, heartbeats, finance grants, rate limits, sockets)${C.reset}`);
recommended("REDIS_URL", 0, "ElastiCache / managed Redis; required before SECURITY_STORE_MODE=strict");
recommended("REDIS_CA_CERT_PATH", 0, "only if your Redis uses a private CA for TLS");
shouldBeOn("FINANCE_GRANT_REQUIRE_REDIS", "keeps finance access grants in shared Redis, not one server's memory");

console.log(`\n${C.bold}5. Security Centre - audit anchor (AWS S3 Object Lock)${C.reset}`);
recommended("AUDIT_ANCHOR_S3_BUCKET", 0, "S3 bucket with Object Lock in COMPLIANCE mode; holds the hourly outside anchor");
recommended("AUDIT_ANCHOR_S3_REGION", 0, `defaults to AWS_REGION (${raw("AWS_REGION") || "unset"})`);
recommended("AUDIT_ANCHOR_EMAIL", 0, "address that receives the daily anchor email");
line("AUDIT_ANCHOR_RETAIN_DAYS", has("AUDIT_ANCHOR_RETAIN_DAYS") ? `${C.green}${raw("AUDIT_ANCHOR_RETAIN_DAYS")}d${C.reset}` : `${C.dim}default${C.reset}`);

console.log(`\n${C.bold}6. Security Centre - external door feeds${C.reset}`);
recommended("SECURITY_FEED_AWS_KEY", 32, "shared key for POST /webhooks/security/aws (EventBridge -> CloudTrail)");
recommended("SECURITY_FEED_GITHUB_SECRET", 20, "HMAC secret for POST /webhooks/security/github");

console.log(`\n${C.bold}7. Security Centre - alerts, tripwires, env fingerprint, posture${C.reset}`);
recommended("SECURITY_ALERT_EMAIL", 0, "where security alerts are sent (fingerprinted, attack 4)");
recommended("EMAIL_FROM_SECURITY", 0, "sender for security emails, e.g. security@nolsaf.com");
recommended("SECURITY_TRIPWIRE_KEY", 32, "keys the decoy tokens; falls back to JWT_SECRET if unset");
recommended("PRIVILEGED_ADMIN_IDS", 0, "at least two admin ids held to passkey-only sign-in");
recommended("PAYOUT_DUAL_CONTROL_LIMITS", 0, "e.g. TZS:5000000; large payouts need a second releaser");
recommended("OWNER_MFA_POLICY_START", 0, "ISO date paid owners must have strong sign-in");

console.log(`\n${C.bold}8. Hardening switches (flip these ON once posture is clean)${C.reset}`);
shouldBeOn("OWNER_MFA_POLICY_REQUIRED", "refuse to boot unless owner MFA policy is active (after the start date)");
{
  const s = raw("SECURITY_STORE_MODE").toLowerCase() === "strict" ? "strict" : "lenient";
  if (s === "strict") line("SECURITY_STORE_MODE", mark.ok, "strict");
  else { line("SECURITY_STORE_MODE", mark.warn, "lenient; set to strict after 7 days of healthy Redis"); softWarn++; }
}
{
  const s = raw("SECURITY_BOOT_GUARD").toLowerCase() === "enforce" ? "enforce" : "warn";
  if (s === "enforce") line("SECURITY_BOOT_GUARD", mark.ok, "enforce");
  else { line("SECURITY_BOOT_GUARD", mark.warn, "warn; set to enforce once this check and the Posture screen are clean"); softWarn++; }
}

console.log(`\n${C.bold}9. Must stay OFF in production${C.reset}`);
mustBeOff("DRIVER_APP_ONLY_LOGIN", "broke web sign-in before");
mustBeOff("ALLOW_DEV_PAYMENTS", "production-like payments in dev");
mustBeOff("DB_ALLOW_PUBLIC_KEY_RETRIEVAL", "MITM risk on the DB connection");
mustBeOff("ALLOW_MANUAL_AGENT_CREATION", "agent accounts outside the hiring flow");
mustBeOff("PAYROLL_ALLOW_SELF_APPROVAL", "one admin prepares and approves payroll");
mustBeOff("MAINTENANCE_MODE", "blocks all traffic except health checks");

console.log(`\n${C.bold}10. AWS resources these imply (not env; check in the console)${C.reset}`);
const awsNote = (label, ok, note) => line(label, ok ? mark.ok : mark.warn, note);
awsNote("AWS credentials", has("AWS_ACCESS_KEY_ID") && has("AWS_SECRET_ACCESS_KEY"), "IAM user/role for the S3 buckets + KMS below");
awsNote("AWS_REGION", has("AWS_REGION"), "e.g. eu-north-1");
line("S3: audit anchor bucket", has("AUDIT_ANCHOR_S3_BUCKET") ? `${C.green}${raw("AUDIT_ANCHOR_S3_BUCKET")}${C.reset}` : mark.warn, "Object Lock COMPLIANCE; PutObject + Retention IAM");
line("S3: media/images bucket", (has("AWS_S3_BUCKET") || has("IMAGES_BUCKET")) ? `${C.green}set${C.reset}` : `${C.dim}n/a if Cloudinary only${C.reset}`);
line("S3: source-map bucket", has("SOURCE_MAP_BUCKET") ? `${C.green}set${C.reset}` : `${C.dim}optional${C.reset}`);
line("S3 + KMS: sales contracts", has("SALES_CONTRACT_S3_BUCKET") ? `${C.green}set${C.reset}` : `${C.dim}optional${C.reset}`, raw("SALES_CONTRACT_S3_KMS_KEY_ID") ? "KMS key set" : "needs SALES_CONTRACT_S3_KMS_KEY_ID");
console.log(`  ${C.dim}Also confirm in the console (this script cannot see them):${C.reset}`);
console.log(`  ${C.dim}- CloudTrail is on and an EventBridge rule posts to /webhooks/security/aws with header x-nolsaf-feed-key${C.reset}`);
console.log(`  ${C.dim}- A stable egress IP (NAT GW / EIP) is allowlisted with AzamPay for disbursement${C.reset}`);
console.log(`  ${C.dim}- SES (or Resend) can send from the security + anchor sender addresses${C.reset}`);
console.log(`  ${C.dim}- GitHub repo webhook -> /webhooks/security/github with the shared secret${C.reset}`);

console.log(`\n${C.bold}Summary${C.reset}`);
if (hardFail === 0 && softWarn === 0) console.log(`  ${C.green}All checked items are set.${C.reset}`);
else {
  if (hardFail) console.log(`  ${C.red}${hardFail} required item(s) missing or weak - fix before production.${C.reset}`);
  if (softWarn) console.log(`  ${C.yellow}${softWarn} recommended/hardening item(s) to review.${C.reset}`);
}
console.log(`  ${C.dim}The app's own live view is Security Centre -> Posture and Audit integrity (admin + passkey).${C.reset}`);

process.exit(hardFail > 0 ? 1 : 0);
