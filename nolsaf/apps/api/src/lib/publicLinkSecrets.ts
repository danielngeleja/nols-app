// apps/api/src/lib/publicLinkSecrets.ts
//
// Signing material for public, no-login verification links.
//
// Every printed artefact NoLSAF issues (report seals, payout receipts, property
// and operator certificates, driver ID cards) is checked by signature alone,
// often long after it was printed. That makes rotation the hard problem: with a
// single secret, changing it invalidates every document ever issued, all at
// once, and there is no way to retire a possibly-leaked key without doing that.
//
// So the secret is read as an ordered list. The first entry signs; every entry
// verifies. To rotate: prepend the new secret, deploy, and drop the old entry
// once documents signed with it have aged out.
//
//   PUBLIC_LINK_TOKEN_SECRET="new-secret,previous-secret"
//
// A single value behaves exactly as it did before this file existed, so nothing
// needs to change at deploy time to keep working.

import { timingSafeEqual } from "node:crypto";
import jwt, { type Algorithm, type VerifyOptions } from "jsonwebtoken";

/**
 * Ordered signing material, newest first.
 *
 * The JWT_SECRET fallback is kept for continuity with tokens already in the
 * wild, but it is worth moving off: sharing key material between session auth
 * and a public signing surface means one compromise costs both.
 */
export function publicLinkSecrets(): string[] {
  const configured =
    process.env.PUBLIC_LINK_TOKEN_SECRET ||
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV !== "production" ? process.env.DEV_JWT_SECRET || "dev_jwt_secret" : "");

  const secrets = String(configured || "")
    .split(",")
    .map((secret) => secret.trim())
    .filter(Boolean);

  return Array.from(new Set(secrets));
}

/** The secret new tokens are signed with. Always the first configured entry. */
export function publicLinkSigningSecret(missingErrorCode: string): string {
  const [secret] = publicLinkSecrets();
  if (!secret) throw new Error(missingErrorCode);
  return secret;
}

/**
 * For printed references that are compared by eye and never looked up. They must
 * read the same after a key change, so they follow the oldest key still kept.
 */
export function publicLinkStableSecret(missingErrorCode: string): string {
  const secret = publicLinkSecrets().at(-1);
  if (!secret) throw new Error(missingErrorCode);
  return secret;
}

/**
 * Rebuild a link token whose hash was stored when the link was made. The key may
 * have changed since, so use whichever key gives the stored hash. Without a
 * match (a new link, or a key no longer kept) the current key is used.
 */
export function rebuildLinkToken(
  storedHash: string | null | undefined,
  compute: (secret: string) => string,
  hash: (token: string) => string,
  missingErrorCode: string,
): string {
  if (storedHash) {
    for (const secret of publicLinkSecrets()) {
      const token = compute(secret);
      if (hash(token) === storedHash) return token;
    }
  }
  return compute(publicLinkSigningSecret(missingErrorCode));
}

/**
 * Verify against every configured secret, newest first.
 *
 * Returns null rather than throwing so callers keep their "render a clean
 * could-not-verify state" behaviour instead of leaking a 500 to the public.
 */
export function verifyWithAnyPublicLinkSecret<T>(
  token: string,
  options: VerifyOptions & { algorithms: Algorithm[] },
): T | null {
  for (const secret of publicLinkSecrets()) {
    try {
      return jwt.verify(token, secret, options) as T;
    } catch {
      // Try the next secret. A token signed with a retired key is still valid
      // during its overlap window.
    }
  }
  return null;
}

/**
 * For plain HMAC codes (not JWTs): true when `supplied` equals the code that
 * `compute` derives from any configured secret, compared in constant time.
 * Signing stays with publicLinkSigningSecret(), so codes issued before a
 * rotation keep verifying during the overlap window.
 */
export function matchesAnyPublicLinkSecret(supplied: string, compute: (secret: string) => string): boolean {
  const given = Buffer.from(String(supplied ?? ""));
  if (!given.length) return false;
  for (const secret of publicLinkSecrets()) {
    const expected = Buffer.from(compute(secret));
    if (expected.length === given.length && timingSafeEqual(expected, given)) return true;
  }
  return false;
}
