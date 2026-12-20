// Environment fingerprint (docs/SECURITY_CENTRE_SPEC.md, S6 E4; red-team attack 4).
//
// Attack 4: an attacker with the Render, Vercel or EB console changes an
// environment variable. The flag registry (flagRegistry.ts) shows a weakened
// flag on the Posture screen, but only passively, and it never notices a secret
// whose VALUE changed while its strength stayed the same (rotating JWT_SECRET to
// a value the attacker knows, so they can forge admin tokens), nor a change to a
// variable it does not track (redirecting SECURITY_ALERT_EMAIL).
//
// This records a fingerprint of every sensitive value (a short salted hash,
// never the value). The worker compares it to the last one in the audit log; a
// change outside a release window opens R20. The audit log is chained and
// anchored (S4), so the history of env state cannot be forged or erased without
// breaking R14.
import crypto from "crypto";

const SALT = "nolsaf-env-fingerprint:v1";

/**
 * Sensitive environment whose VALUE change must be noticed. Secrets and the
 * destinations that alerts, anchors and auth depend on. Never the value itself.
 */
export const FINGERPRINTED_ENV = [
  "JWT_SECRET",
  "PUBLIC_LINK_TOKEN_SECRET",
  "INTERNAL_PROXY_SECRET",
  "SECURITY_TRIPWIRE_KEY",
  "SECURITY_FEED_AWS_KEY",
  "SECURITY_FEED_GITHUB_SECRET",
  "AZAMPAY_DISBURSE_CALLBACK_SECRET",
  "DATABASE_URL",
  "SECURITY_ALERT_EMAIL",
  "AUDIT_ANCHOR_EMAIL",
  "AUDIT_ANCHOR_S3_BUCKET",
  "SECURITY_BOOT_GUARD",
  "SECURITY_STORE_MODE",
  "COOKIE_DOMAIN",
  "OWNER_MFA_POLICY_START",
] as const;

/** A short salted tag of a value, or "unset". Never reversible to the value. */
export function valueTag(v: string | undefined | null): string {
  const s = String(v ?? "").trim();
  if (!s) return "unset";
  return crypto.createHash("sha256").update(SALT).update("\n").update(s).digest("hex").slice(0, 16);
}

export type EnvFingerprint = Record<string, string>;

export function buildEnvFingerprint(env: NodeJS.ProcessEnv = process.env, names: readonly string[] = FINGERPRINTED_ENV): EnvFingerprint {
  const out: EnvFingerprint = {};
  for (const n of names) out[n] = valueTag(env[n]);
  return out;
}

/** The names whose tag differs from the previous fingerprint. Empty when there is no previous one. */
export function diffFingerprint(prev: EnvFingerprint | null | undefined, cur: EnvFingerprint): string[] {
  if (!prev) return [];
  const changed: string[] = [];
  for (const k of Object.keys(cur)) {
    if ((prev[k] ?? "absent") !== cur[k]) changed.push(k);
  }
  return changed;
}
