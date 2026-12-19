// Live security posture (docs/SECURITY_CENTRE_SPEC.md, A5).
//
// Every API instance publishes what it actually loaded, every minute, to
// Redis `security:posture:<instance>` (expires after 3 minutes, so a dead
// instance disappears). States only, never secret values.
//
// `controlsHash` covers the configuration that must be identical on every
// instance. Two live instances with different hashes = config drift.
import crypto from "node:crypto";
import { getRedis } from "../redis.js";
import { getReleaseMetadata } from "../releaseMetadata.js";
import { INSTANCE_ID, securityStoreFallbackCounts, securityStoreMode } from "../securityStore.js";
import { lastBootFindings, bootGuardMode, type BootFinding } from "./bootGuards.js";
import { readSecurityFlags, type FlagReport } from "./flagRegistry.js";

export const POSTURE_KEY_PREFIX = "security:posture:";
const PUBLISH_INTERVAL_MS = 60 * 1000;
const POSTURE_TTL_SECONDS = 180;
const BOOTED_AT = new Date().toISOString();

/** Fixed dates that break things if missed. */
export const EXPIRING_ITEMS: Array<{ id: string; label: string; date: string }> = [
  { id: "mobile_tls_leaf_pin", label: "Rotate the mobile app TLS leaf pin (apps break after)", date: "2027-02-28" },
];

export type PostureSnapshot = {
  instance: string;
  revision: string | null;
  nodeEnv: string;
  bootedAt: string;
  reportedAt: string;
  redis: string;
  storeMode: string;
  bootGuardMode: string;
  storeFallbacks: Record<string, number>;
  bootFindings: BootFinding[];
  flags: FlagReport[];
  /** Callback auth for AzamPay disbursements: secret or IP allowlist. */
  azamDisburseCallbackAuth: "secret" | "ip_allowlist" | "both" | "none";
  expiring: Array<{ id: string; label: string; date: string; daysLeft: number }>;
  controlsHash: string;
};

function azamDisburseCallbackAuth(): PostureSnapshot["azamDisburseCallbackAuth"] {
  const secret = String(process.env.AZAMPAY_DISBURSE_CALLBACK_SECRET || "").trim() !== "";
  const ips = String(process.env.AZAMPAY_DISBURSE_CALLBACK_ALLOWED_IPS || "").trim() !== "";
  return secret && ips ? "both" : secret ? "secret" : ips ? "ip_allowlist" : "none";
}

export function buildPostureSnapshot(now = new Date()): PostureSnapshot {
  let redisStatus = "not_configured";
  try {
    const r = getRedis();
    if (r) redisStatus = r.status;
  } catch {
    redisStatus = "error";
  }
  const flags = readSecurityFlags();
  const revision = getReleaseMetadata().revision;
  // The code revision is reported but kept out of the hash: during a rolling
  // deploy two revisions are normal, two configurations are not.
  const controls = {
    nodeEnv: process.env.NODE_ENV ?? "",
    storeMode: securityStoreMode(),
    bootGuardMode: bootGuardMode(),
    flags: flags.map((f) => [f.name, f.state]),
    azam: azamDisburseCallbackAuth(),
  };
  const controlsHash = crypto.createHash("sha256").update(JSON.stringify(controls)).digest("hex");
  return {
    instance: INSTANCE_ID,
    revision,
    nodeEnv: controls.nodeEnv,
    bootedAt: BOOTED_AT,
    reportedAt: now.toISOString(),
    redis: redisStatus,
    storeMode: controls.storeMode,
    bootGuardMode: controls.bootGuardMode,
    storeFallbacks: securityStoreFallbackCounts(),
    bootFindings: lastBootFindings(),
    flags,
    azamDisburseCallbackAuth: controls.azam,
    expiring: EXPIRING_ITEMS.map((item) => ({
      ...item,
      daysLeft: Math.floor((Date.parse(`${item.date}T00:00:00Z`) - now.getTime()) / 86_400_000),
    })),
    controlsHash,
  };
}

export async function publishPosture(): Promise<boolean> {
  const redis = getRedis();
  if (!redis || redis.status !== "ready") return false;
  try {
    const snap = buildPostureSnapshot();
    await redis.set(`${POSTURE_KEY_PREFIX}${snap.instance}`, JSON.stringify(snap), "EX", POSTURE_TTL_SECONDS);
    return true;
  } catch {
    return false;
  }
}

let timer: NodeJS.Timeout | null = null;

export function startPostureReporter(): void {
  if (timer || process.env.NODE_ENV === "test") return;
  void publishPosture();
  timer = setInterval(() => void publishPosture(), PUBLISH_INTERVAL_MS);
  timer.unref?.();
}

/** All live instances' snapshots, plus whether their controls differ. */
export type FleetPosture = { instances: PostureSnapshot[]; drift: boolean; hashes: string[]; revisions: string[] };

export async function readFleetPosture(): Promise<FleetPosture> {
  const redis = getRedis();
  if (!redis || redis.status !== "ready") {
    const self = buildPostureSnapshot();
    return { instances: [self], drift: false, hashes: [self.controlsHash], revisions: [String(self.revision)] };
  }
  const keys: string[] = [];
  let cursor = "0";
  do {
    const [next, batch] = await redis.scan(cursor, "MATCH", `${POSTURE_KEY_PREFIX}*`, "COUNT", 100);
    cursor = next;
    keys.push(...batch);
  } while (cursor !== "0" && keys.length < 500);
  const values = keys.length ? await redis.mget(...keys) : [];
  const instances = values
    .filter((v): v is string => typeof v === "string")
    .map((v) => {
      try {
        return JSON.parse(v) as PostureSnapshot;
      } catch {
        return null;
      }
    })
    .filter((v): v is PostureSnapshot => v !== null);
  const hashes = [...new Set(instances.map((i) => i.controlsHash))];
  const revisions = [...new Set(instances.map((i) => String(i.revision)))];
  return { instances, drift: hashes.length > 1, hashes, revisions };
}
