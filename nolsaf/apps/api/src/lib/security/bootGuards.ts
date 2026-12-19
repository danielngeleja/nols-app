// Startup checks for configuration that would open a back door
// (docs/SECURITY_CENTRE_SPEC.md, A8).
//
// SECURITY_BOOT_GUARD
//   warn (default): log every finding and publish it through posture.
//   enforce:        refuse to start when any critical finding exists.
//
// Start in warn, read the findings on every environment (production AND
// staging), fix them, then switch to enforce.
import { validateSecrets } from "../validateSecrets.js";
import { readSecurityFlags } from "./flagRegistry.js";

export type BootFinding = { id: string; severity: "critical" | "warning"; message: string };

/** Values that are public knowledge (in this repo or in tutorials). */
const KNOWN_DEFAULT_SECRETS = new Set(["dev_jwt_secret", "secret", "changeme", "jwt_secret", "your_jwt_secret", "test"]);

/** Environment markers set by hosts that expose the process to the internet. */
const HOSTED_MARKERS = ["RENDER", "RENDER_SERVICE_ID", "RAILWAY_ENVIRONMENT", "RAILWAY_ENVIRONMENT_NAME", "VERCEL", "DYNO", "K_SERVICE", "FLY_APP_NAME"];

export function bootGuardMode(): "warn" | "enforce" {
  return String(process.env.SECURITY_BOOT_GUARD || "").trim().toLowerCase() === "enforce" ? "enforce" : "warn";
}

function isHosted(): boolean {
  return HOSTED_MARKERS.some((m) => String(process.env[m] ?? "").trim() !== "");
}

/** The secret sessions are actually signed with, mirroring middleware/auth.ts. */
function effectiveJwtSecret(): string {
  return (
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV !== "production" ? process.env.DEV_JWT_SECRET || "dev_jwt_secret" : "")
  );
}

export function evaluateBootGuards(): BootFinding[] {
  const findings: BootFinding[] = [];
  const production = process.env.NODE_ENV === "production";
  const exposed = production || isHosted();

  if (!production && isHosted()) {
    findings.push({
      id: "hosted_non_production",
      severity: "critical",
      message: `NODE_ENV is "${process.env.NODE_ENV ?? ""}" on a hosted server. Development fallbacks (default signing keys, relaxed checks) are active. Set NODE_ENV=production.`,
    });
  }

  const secret = effectiveJwtSecret();
  if (exposed && (!secret || KNOWN_DEFAULT_SECRETS.has(secret.toLowerCase()) || secret.length < 32)) {
    findings.push({
      id: "weak_jwt_secret",
      severity: "critical",
      message: "Sessions are signed with a missing, default or short secret. Anyone could forge a sign-in. Set a random JWT_SECRET of 32+ characters.",
    });
  }

  const linkSecret = String(process.env.PUBLIC_LINK_TOKEN_SECRET || "");
  if (exposed && (!linkSecret || linkSecret === process.env.JWT_SECRET)) {
    findings.push({
      id: "public_links_share_session_key",
      severity: "warning",
      message: "Public links are signed with the session key. A leak of one exposes both. Set a separate PUBLIC_LINK_TOKEN_SECRET (rotation: list new,old).",
    });
  }

  if (production) {
    try {
      validateSecrets();
    } catch (err: any) {
      findings.push({
        id: "production_secrets",
        severity: "critical",
        message: String(err?.message || err).split("\n").filter(Boolean).slice(0, 8).join(" "),
      });
    }

    for (const flag of readSecurityFlags()) {
      if (flag.safe) continue;
      if (!["unset", "off"].includes(flag.target)) continue; // only "must stay off" flags are boot findings
      findings.push({
        id: `flag_${flag.name}`,
        severity: "warning",
        message: `${flag.name} is ${flag.state}; production should have it ${flag.target}. ${flag.purpose}.`,
      });
    }
  }

  return findings;
}

let lastFindings: BootFinding[] = [];

export function lastBootFindings(): BootFinding[] {
  return lastFindings;
}

/** Runs at startup. Throws only in enforce mode with a critical finding. */
export function runBootGuards(): BootFinding[] {
  lastFindings = evaluateBootGuards();
  const mode = bootGuardMode();
  for (const f of lastFindings) {
    console.warn(`[boot-guard] ${f.severity.toUpperCase()} ${f.id}: ${f.message}`);
  }
  const critical = lastFindings.filter((f) => f.severity === "critical");
  if (mode === "enforce" && critical.length) {
    throw new Error(`[boot-guard] Refusing to start: ${critical.map((f) => f.id).join(", ")}`);
  }
  if (!lastFindings.length) console.log("[boot-guard] No unsafe configuration found.");
  return lastFindings;
}
