import { prisma } from "@nolsaf/prisma";
import { Request } from "express";
import { auditRetentionFields } from "./auditRetention.js";

type AuditClient = Pick<typeof prisma, "auditLog">;

/** The trusted client address for audit rows: Express's trust-proxy result (and
 *  the signed-IP override), never the raw forgeable header. IPv4-mapped IPv6 is
 *  flattened so one client reads the same everywhere. */
export function requestIp(req: Request): string {
  const raw = (typeof req.ip === "string" && req.ip) ? req.ip : (req.socket?.remoteAddress || "");
  return raw.replace(/^::ffff:/, "");
}

function auditCreateArgs(req: Request, action: string, resource?: string, beforeJson?: any, afterJson?: any, entityId?: number | null) {
  const actorId = (req as any).user?.id as number | undefined;
  let actorRole = (req as any).user?.role as string | undefined;
  if (actorRole && (req as any).user?.imp) actorRole = `${actorRole}:IMP`;
  // Use req.ip, the same trusted address the rate limiter, network blocks and
  // admin allowlist use: Express resolves it with `trust proxy`, and the signed
  // client-IP middleware overrides it for browser traffic. The raw leftmost
  // X-Forwarded-For is attacker-controlled on a direct call, so a forged header
  // could frame a victim's address or dodge the IP-based rules that read this
  // field (R1, R2, R5, R16). See red-team attack 5 (2026-12-19).
  const ip = requestIp(req);
  // A support session saves the opened account as the actor, so keep who was really working.
  const supporter = Number((req as any).user?.imp ? (req as any).user?.impersonatorId : 0);
  const plainAfter = afterJson == null || (typeof afterJson === "object" && !Array.isArray(afterJson));
  const after = supporter > 0 && plainAfter ? { ...(afterJson ?? {}), supportAdminId: supporter } : afterJson;
  // The column is VARCHAR(255); a longer header would make the insert fail.
  const ua = String(req.headers["user-agent"] || "").slice(0, 255);
  const createdAt = new Date();
  return {
    data: {
      actorId: actorId ?? null,
      actorRole: actorRole ?? null,
      action,
      entity: resource || "SYSTEM",
      entityId: Number.isInteger(entityId as number) ? (entityId as number) : null,
      ip: ip || null,
      ua: ua || null,
      beforeJson: beforeJson ?? null,
      afterJson: after ?? null,
      createdAt,
      ...auditRetentionFields(action, resource || "SYSTEM", createdAt),
    },
  };
}

/** Strict variant for security-sensitive mutations. Any failure reaches the caller. */
export async function auditOrThrow(client: AuditClient, req: Request, action: string, resource?: string, beforeJson?: any, afterJson?: any, entityId?: number | null) {
  await client.auditLog.create(auditCreateArgs(req, action, resource, beforeJson, afterJson, entityId));
}

export async function audit(req: Request, action: string, resource?: string, beforeJson?: any, afterJson?: any, entityId?: number | null) {
  try {
    await auditOrThrow(prisma, req, action, resource, beforeJson, afterJson, entityId);
  } catch {
    // swallow
  }
}

export async function auditLog(params: {
  actorId: number;
  actorRole: string;
  action: string;
  entity: "PROPERTY";
  entityId: number;
  before?: any;
  after?: any;
  ip?: string;
  ua?: string;
}) {
  try {
    // write to the general AuditLog model for structured change history
    const createdAt = new Date();
    const created = await prisma.auditLog.create({
      data: {
        actorId: params.actorId,
        actorRole: params.actorRole,
        action: params.action,
        entity: params.entity,
        entityId: params.entityId,
        beforeJson: params.before ?? null,
        afterJson: params.after ?? null,
        ip: params.ip ?? null,
        ua: params.ua ?? null,
        createdAt,
        ...auditRetentionFields(params.action, params.entity, createdAt),
      },
    });
    console.log(`[audit] Created audit log: ${params.action} for ${params.entity} #${params.entityId} by ${params.actorRole} #${params.actorId}`);
    return created;
  } catch (e: any) {
    console.error("[audit fail] Failed to create audit log:", {
      error: e?.message || String(e),
      stack: e?.stack,
      code: e?.code,
      params: {
        action: params.action,
        entity: params.entity,
        entityId: params.entityId,
        actorId: params.actorId,
        actorRole: params.actorRole,
      }
    });
    // Don't throw - audit logging should not break the main operation
    return null;
  }
}
// swallow errors
