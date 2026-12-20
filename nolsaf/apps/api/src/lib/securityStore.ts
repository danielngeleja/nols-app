// Shared storage policy for security state (lockouts, cooldowns, counters).
//
// SECURITY_STORE_MODE
//   lenient (default): use Redis; if it is not ready, fall back to this
//                      process's memory and report the fallback.
//   strict:            in production, refuse instead of falling back. Callers
//                      treat "unavailable" as locked, so a Redis outage can
//                      never weaken a security check.
//
// Every fallback is counted (posture reporter) and recorded as a
// SECURITY_STORE_FALLBACK audit row, at most once per area per instance per
// five minutes.
import os from "node:os";
import type Redis from "ioredis";
import { prisma } from "@nolsaf/prisma";
import { getRedis } from "./redis.js";
import { auditRetentionFields } from "./auditRetention.js";

export type SecurityStoreMode = "lenient" | "strict";

export function securityStoreMode(): SecurityStoreMode {
  return String(process.env.SECURITY_STORE_MODE || "").trim().toLowerCase() === "strict" ? "strict" : "lenient";
}

export const INSTANCE_ID = `${os.hostname()}:${process.pid}`;

const fallbackCounts = new Map<string, number>();
const lastFallbackAudit = new Map<string, number>();
const FALLBACK_AUDIT_INTERVAL_MS = 5 * 60 * 1000;

export function securityStoreFallbackCounts(): Record<string, number> {
  return Object.fromEntries(fallbackCounts);
}

/** Test helper. */
export function __resetSecurityStoreState() {
  fallbackCounts.clear();
  lastFallbackAudit.clear();
}

export function reportSecurityStoreFallback(area: string, reason: string): void {
  fallbackCounts.set(area, (fallbackCounts.get(area) ?? 0) + 1);
  const now = Date.now();
  if ((lastFallbackAudit.get(area) ?? 0) + FALLBACK_AUDIT_INTERVAL_MS > now) return;
  lastFallbackAudit.set(area, now);
  console.warn(`[security-store] ${area} using process memory: ${reason}`);
  if (process.env.NODE_ENV !== "production") return;
  const createdAt = new Date();
  void prisma.auditLog
    .create({
      data: {
        actorId: null,
        actorRole: null,
        entity: "SECURITY_STORE",
        entityId: null,
        action: "SECURITY_STORE_FALLBACK",
        createdAt,
        afterJson: { area, reason: reason.slice(0, 120), instance: INSTANCE_ID, mode: securityStoreMode() },
        ...auditRetentionFields("SECURITY_STORE_FALLBACK", "SECURITY_STORE", createdAt),
      } as any,
    })
    .catch(() => {});
}

export type StoreChoice =
  | { kind: "redis"; redis: Redis }
  | { kind: "memory" }
  | { kind: "unavailable" };

/**
 * Picks where security state for `area` lives for this call. A Redis client
 * that is still connecting or closed is not an available store.
 */
export function chooseSecurityStore(area: string): StoreChoice {
  let redis: Redis | null = null;
  try {
    redis = getRedis();
  } catch {
    redis = null;
  }
  if (redis && redis.status === "ready") return { kind: "redis", redis };
  return degraded(area, redis ? `redis ${redis.status}` : "redis not configured");
}

/** Call when a Redis command failed mid-operation. */
export function degraded(area: string, reason: string): StoreChoice {
  if (process.env.NODE_ENV === "production" && securityStoreMode() === "strict") {
    reportSecurityStoreFallback(area, `refused (strict): ${reason}`);
    return { kind: "unavailable" };
  }
  reportSecurityStoreFallback(area, reason);
  return { kind: "memory" };
}
