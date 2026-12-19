// Daily anchor of the audit chain (docs/SECURITY_CENTRE_SPEC.md, A4).
//
// Once a day (East Africa Time) the head of every chain is written outside the
// database. Someone who can rewrite the whole auditlog table, and the chain
// heads with it, still cannot change a copy they cannot reach:
//
//   - S3 with Object Lock in compliance mode (AUDIT_ANCHOR_S3_BUCKET): nobody,
//     not even the AWS root user, can change or delete it before it expires.
//   - Email (AUDIT_ANCHOR_EMAIL): the digest lands in a mailbox outside AWS.
//
// Each anchor carries the digest of the one before, so the anchors form their
// own chain. The local audit_chain_anchor row is only a convenience copy.
// With neither destination set, anchors are still kept locally and the
// Security Centre says that no outside copy exists.
import { prisma } from "@nolsaf/prisma";
import { CHAIN_CLASSES, canonical, isMissingChainSchema, sha256, type ChainAnchorPoint, type ChainClass } from "./auditChain.js";
import { auditRetentionFields } from "../auditRetention.js";

export const ANCHOR_PREFIX = "audit-anchors";
const DEFAULT_RETAIN_DAYS = 2555; // seven years, the longest retention class

export type AnchorPayload = {
  v: 1;
  system: "nolsaf-audit-chain";
  date: string;
  at: string;
  chains: Array<{ chain: string; seq: string; headHash: string }>;
  prevDigest: string | null;
};

export function eatDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function eatHour(now = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", hour: "2-digit", hourCycle: "h23" }).format(now));
}

export const anchorDigest = (p: AnchorPayload) => sha256(canonical(p));
export const anchorKey = (date: string) => `${ANCHOR_PREFIX}/${date.slice(0, 4)}/${date}.json`;

export function anchorConfig() {
  const bucket = String(process.env.AUDIT_ANCHOR_S3_BUCKET || "").trim();
  const region = String(process.env.AUDIT_ANCHOR_S3_REGION || process.env.AWS_REGION || "").trim();
  const email = String(process.env.AUDIT_ANCHOR_EMAIL || "").trim();
  const days = Number(process.env.AUDIT_ANCHOR_RETAIN_DAYS || DEFAULT_RETAIN_DAYS);
  return {
    bucket: bucket || null,
    region: region || "eu-north-1",
    email: email || null,
    retainDays: Number.isFinite(days) && days >= 1 ? Math.floor(days) : DEFAULT_RETAIN_DAYS,
  };
}

let s3: any = null;
async function s3Client(region: string) {
  if (!s3) {
    const { S3Client } = await import("@aws-sdk/client-s3");
    s3 = new S3Client({ region });
  }
  return s3;
}

async function putToS3(payload: AnchorPayload, digest: string): Promise<string> {
  const cfg = anchorConfig();
  const { PutObjectCommand } = await import("@aws-sdk/client-s3");
  const client = await s3Client(cfg.region);
  const key = anchorKey(payload.date);
  const retainUntil = new Date(Date.now() + cfg.retainDays * 86_400_000);
  await client.send(new PutObjectCommand({
    Bucket: cfg.bucket!,
    Key: key,
    Body: JSON.stringify({ ...payload, digest }),
    ContentType: "application/json",
    ChecksumAlgorithm: "SHA256",
    ObjectLockMode: "COMPLIANCE",
    ObjectLockRetainUntilDate: retainUntil,
    // Never replace an anchor that already exists.
    IfNoneMatch: "*",
  }));
  return key;
}

/** The newest anchor kept in S3, its digest checked. null: none, or S3 not set. */
export async function latestS3Anchor(now = new Date()): Promise<(AnchorPayload & { digest: string; key: string }) | null> {
  const cfg = anchorConfig();
  if (!cfg.bucket) return null;
  const { ListObjectsV2Command, GetObjectCommand } = await import("@aws-sdk/client-s3");
  const client = await s3Client(cfg.region);
  const year = Number(eatDate(now).slice(0, 4));
  for (const y of [year, year - 1]) {
    const list = await client.send(new ListObjectsV2Command({ Bucket: cfg.bucket, Prefix: `${ANCHOR_PREFIX}/${y}/` }));
    const keys = (list.Contents ?? []).map((o: any) => String(o.Key)).filter((k: string) => k.endsWith(".json")).sort();
    const key = keys[keys.length - 1];
    if (!key) continue;
    const obj = await client.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key }));
    const text = await obj.Body.transformToString();
    const parsed = JSON.parse(text);
    const { digest, ...payload } = parsed;
    if (anchorDigest(payload as AnchorPayload) !== digest) throw new Error(`S3 anchor ${key} does not match its own digest`);
    return { ...(payload as AnchorPayload), digest, key };
  }
  return null;
}

/** The anchor point for one chain, for the verifier. */
export function anchorPointFor(anchor: AnchorPayload | null, cls: ChainClass): ChainAnchorPoint | null {
  const c = anchor?.chains.find((x) => x.chain === cls);
  return c && anchor ? { seq: BigInt(c.seq), headHash: c.headHash, date: anchor.date } : null;
}

async function emailAnchor(payload: AnchorPayload, digest: string) {
  const to = anchorConfig().email!;
  const { sendMail, SECURITY_EMAIL_FROM } = await import("../mailer.js");
  const rows = payload.chains.map((c) => `<tr><td style="padding:2px 12px 2px 0">${c.chain}</td><td style="padding:2px 12px 2px 0">${c.seq}</td><td style="font-family:monospace">${c.headHash}</td></tr>`).join("");
  await sendMail(
    to,
    `NoLSAF audit anchor ${payload.date}`,
    `<p>Daily audit anchor for ${payload.date} (East Africa Time). Keep this email: it proves what the audit log held on this day.</p>
<p>Anchor digest: <code>${digest}</code><br/>Previous digest: <code>${payload.prevDigest ?? "none"}</code></p>
<table style="font-size:12px;border-collapse:collapse"><tr><th align="left">Chain</th><th align="left">Rows</th><th align="left">Head</th></tr>${rows}</table>`,
    undefined,
    { bypassEligibilityCheck: true, from: SECURITY_EMAIL_FROM },
  );
}

/**
 * Writes today's anchor once, and retries an outside copy that failed earlier
 * today. Returns what it did, or null when M2 is not applied.
 */
export async function writeDailyAnchor(client: any = prisma, now = new Date()) {
  const cfg = anchorConfig();
  const date = eatDate(now);
  try {
    let row = await client.auditChainAnchor.findUnique({ where: { anchorDate: date } });
    let created = false;
    if (!row) {
      const heads = await client.auditChainHead.findMany({ where: { chainClass: { in: [...CHAIN_CLASSES] } } });
      if (!heads.length) return { date, skipped: "chain not started" };
      const prev = await client.auditChainAnchor.findFirst({ orderBy: { anchorDate: "desc" }, select: { digest: true } });
      const payload: AnchorPayload = {
        v: 1,
        system: "nolsaf-audit-chain",
        date,
        at: now.toISOString(),
        chains: heads
          .map((h: any) => ({ chain: h.chainClass, seq: String(h.seq), headHash: h.headHash }))
          .sort((a: any, b: any) => a.chain.localeCompare(b.chain)),
        prevDigest: prev?.digest ?? null,
      };
      const digest = anchorDigest(payload);
      try {
        row = await client.auditChainAnchor.create({ data: { anchorDate: date, digest, payload } });
        created = true;
      } catch (err: any) {
        if (err?.code !== "P2002") throw err;
        row = await client.auditChainAnchor.findUnique({ where: { anchorDate: date } });
      }
    }
    const payload = row.payload as AnchorPayload;
    let s3Key: string | null = row.s3Key ?? null;
    let emailed = Boolean(row.emailedAt);
    const errors: string[] = [];
    if (cfg.bucket && !s3Key) {
      try {
        s3Key = await putToS3(payload, row.digest);
        await client.auditChainAnchor.update({ where: { id: row.id }, data: { s3Key } });
      } catch (err: any) {
        // 412: an earlier attempt already wrote it.
        if (err?.$metadata?.httpStatusCode === 412) {
          s3Key = anchorKey(date);
          await client.auditChainAnchor.update({ where: { id: row.id }, data: { s3Key } });
        } else {
          errors.push(`s3: ${String(err?.name || err?.message || err).slice(0, 120)}`);
        }
      }
    }
    if (cfg.email && !emailed) {
      try {
        await emailAnchor(payload, row.digest);
        await client.auditChainAnchor.update({ where: { id: row.id }, data: { emailedAt: new Date() } });
        emailed = true;
      } catch (err: any) {
        errors.push(`email: ${String(err?.message || err).slice(0, 120)}`);
      }
    }
    if (created || errors.length) {
      await client.auditLog.create({
        data: {
          actorId: null,
          actorRole: "SYSTEM",
          action: errors.length ? "AUDIT_CHAIN_ANCHOR_FAILED" : "AUDIT_CHAIN_ANCHORED",
          entity: "AUDIT_CHAIN",
          entityId: null,
          afterJson: { date, digest: row.digest, s3: Boolean(s3Key), emailed, errors: errors.length ? errors : undefined },
          ...auditRetentionFields("SECURITY_AUDIT_CHAIN"),
        },
      }).catch(() => undefined);
    }
    return { date, digest: row.digest, created, s3: Boolean(s3Key), emailed, errors };
  } catch (err) {
    if (isMissingChainSchema(err)) return null;
    throw err;
  }
}
