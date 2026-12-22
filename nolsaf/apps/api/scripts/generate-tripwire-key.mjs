#!/usr/bin/env node
/**
 * Generate a value for SECURITY_TRIPWIRE_KEY.
 *
 * Usage:
 *   node scripts/generate-tripwire-key.mjs
 *
 * What it is:
 *   The key that signs/keys the Security Centre decoy ("honeytoken") values, so
 *   the app can recognise a planted decoy and never confuse it with a real
 *   token. It is minted at random, not derived from anything. If left unset the
 *   code falls back to JWT_SECRET; giving it its own value keeps the two
 *   independent, so a leak of one does not expose the other.
 *
 * Security notes:
 *   - Generate once, store in the environment (EB config / secrets manager).
 *   - Never commit it. Use different values for staging and production.
 *   - It is fingerprinted (envFingerprint.ts): changing it in production opens
 *     R20 unless you are inside a release window.
 */

import crypto from "node:crypto";

const key = crypto.randomBytes(32).toString("hex"); // 64 hex chars, well over the 32-char minimum

console.log("\nSecurity tripwire key generated\n");
console.log(key);
console.log("\nSet it as an environment variable:");
console.log(`SECURITY_TRIPWIRE_KEY=${key}`);
console.log("\nKeep it secret. Never commit it to version control.\n");
