// Device binding for privileged sessions (docs/SECURITY_CENTRE_SPEC.md, S6 E2).
//
// Red-team attack 2 (2026-12-19): a copied admin token worked from another
// machine, another network and a forged user agent, and opened no incident.
// The server only knew the session was not revoked, not where it was being used.
//
// This ties a privileged session to the first device that uses it, and records
// one SESSION_MOVED event when the same session is later used from both a new
// network AND a new device. The rules worker turns that event into R22. It is
// detection, not prevention: it does not stop a thief who copies the device's
// user agent and works from the same network. Cryptographic proof of
// possession (a non-exportable device key) is the next layer.
import crypto from "crypto";
import { prisma } from "@nolsaf/prisma";
import { auditRetentionFields } from "../auditRetention.js";

/** A coarse network identity: IPv4 /24, IPv6 /48. Null when there is no usable address. */
export function ipPrefix(ip: string | null | undefined): string | null {
  const v = String(ip ?? "").trim();
  if (!v) return null;
  if (v.includes(":")) {
    const groups = v.split("%")[0].split(":").filter((g) => g !== "");
    if (groups.length < 2) return null;
    return groups.slice(0, 3).join(":").toLowerCase();
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(v);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : null;
}

/** A device fingerprint: the user agent, hashed so the raw string is not duplicated. */
export function uaHash(ua: string | null | undefined): string | null {
  const v = String(ua ?? "").trim();
  if (!v) return null;
  return crypto.createHash("sha256").update(v).digest("hex");
}

export type SessionBindState = { bindIpPrefix: string | null; bindUaHash: string | null; movedAt: Date | null };
export type Fingerprint = { ipPrefix: string | null; uaHash: string | null };

/**
 * What to do, given what was stored and the current request.
 *  - "bind": first use, record this device as the session's own.
 *  - "moved": used from a new network AND a new device; record it once.
 *  - "ok": nothing to do (matches, too little signal, or already recorded).
 * A move needs BOTH to change, like R5, so a user switching networks on the
 * same device, or the same network on a new device, is not flagged.
 */
export function bindingDecision(stored: SessionBindState, cur: Fingerprint): "bind" | "moved" | "ok" {
  if (!cur.ipPrefix && !cur.uaHash) return "ok";
  if (stored.bindIpPrefix == null && stored.bindUaHash == null) return "bind";
  if (stored.movedAt) return "ok";
  const ipChanged = Boolean(stored.bindIpPrefix && cur.ipPrefix && stored.bindIpPrefix !== cur.ipPrefix);
  const uaChanged = Boolean(stored.bindUaHash && cur.uaHash && stored.bindUaHash !== cur.uaHash);
  return ipChanged && uaChanged ? "moved" : "ok";
}

/**
 * Binds on first use, or records a move once. Only called for ADMIN and OWNER
 * sessions. Never throws into the request: a binding problem must not block a
 * valid sign-in. The updateMany guards (bind fields null / movedAt null) make
 * the write idempotent across concurrent requests.
 */
export async function applySessionBinding(
  sessionId: string,
  userId: number,
  role: string,
  stored: SessionBindState,
  ctx: { ip?: string | null; ua?: string | null },
): Promise<void> {
  const cur: Fingerprint = { ipPrefix: ipPrefix(ctx.ip), uaHash: uaHash(ctx.ua) };
  const decision = bindingDecision(stored, cur);
  if (decision === "ok") return;

  if (decision === "bind") {
    await (prisma.session as any).updateMany({
      where: { id: sessionId, userId, revokedAt: null, bindIpPrefix: null, bindUaHash: null },
      data: { bindIpPrefix: cur.ipPrefix, bindUaHash: cur.uaHash },
    }).catch(() => undefined);
    return;
  }

  // decision === "moved": claim the move atomically, then record it once.
  const claim = await (prisma.session as any).updateMany({
    where: { id: sessionId, userId, revokedAt: null, movedAt: null },
    data: { movedAt: new Date() },
  }).catch(() => ({ count: 0 }));
  if (!claim || claim.count < 1) return;

  await prisma.auditLog.create({
    data: {
      actorId: userId,
      actorRole: role,
      action: "SESSION_MOVED",
      entity: `session:${sessionId}`,
      entityId: null,
      ip: ctx.ip ?? null,
      ua: ctx.ua ?? null,
      afterJson: { fromIpPrefix: stored.bindIpPrefix, toIpPrefix: cur.ipPrefix, deviceChanged: true },
      ...auditRetentionFields("SESSION_MOVED", `session:${sessionId}`),
    },
  }).catch(() => undefined);
}
