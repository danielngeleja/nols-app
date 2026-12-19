// Tamper-evident audit chain (docs/SECURITY_CENTRE_SPEC.md, A4 and M2).
//
// Rows in the SECURITY, FINANCIAL and COMPLIANCE retention classes are linked
// into one hash chain per class:
//
//   rowHash = sha256(prevHash + "\n" + canonical(row, chainSeq))
//
// Changing, removing or adding a row anywhere in a chain breaks every link
// after it. The verifier re-walks each chain; the daily anchor copies each
// chain head outside the database, so even someone who can rewrite the whole
// table cannot rewrite history without the anchors disagreeing.
//
// Rows are chained by a worker within about a minute of being written, not on
// the request path: audit rows are written from hundreds of places, and a lock
// on every insert would put one global queue in front of sign-in and payment.
// The worker takes the chain head with SELECT ... FOR UPDATE, so two
// instances can never fork a chain, and (retentionClass, chainSeq) is unique.
//
// Every function here is a no-op until migration M2 is applied.
import crypto from "node:crypto";
import { prisma } from "@nolsaf/prisma";
import { retentionExpiresAt, type AuditRetentionClass } from "../auditRetention.js";

export const CHAIN_CLASSES = ["SECURITY", "FINANCIAL", "COMPLIANCE"] as const;
export type ChainClass = (typeof CHAIN_CLASSES)[number];
export const isChainClass = (v: unknown): v is ChainClass => CHAIN_CLASSES.includes(v as ChainClass);

/** Rows younger than this are left for the next pass, so a slow commit is never skipped. */
export const SETTLE_MS = 60_000;
/** An unchained row older than this inside a chained range is reported. */
export const STRAGGLER_MS = 10 * 60_000;
const CHAIN_BATCH = 200;
const VERIFY_BATCH = 2000;
const MAX_VERIFY_ROWS = 5_000_000;

export const genesisHash = (cls: string) => sha256(`nolsaf-audit-chain:v1:${cls}`);

export function sha256(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

/** Deterministic JSON: sorted keys, bigint as string, dates as ISO. */
export function canonical(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "bigint") return JSON.stringify(value.toString());
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.keys(value as Record<string, unknown>)
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`);
    return `{${entries.join(",")}}`;
  }
  if (typeof value === "number" && !Number.isFinite(value)) return "null";
  return JSON.stringify(value);
}

export type ChainRow = {
  id: bigint;
  actorId: number | null;
  actorRole: string | null;
  action: string;
  entity: string;
  entityId: number | null;
  beforeJson: unknown;
  afterJson: unknown;
  ip: string | null;
  ua: string | null;
  retentionClass: string;
  createdAt: Date;
};

export const CHAIN_SELECT = {
  id: true, actorId: true, actorRole: true, action: true, entity: true, entityId: true,
  beforeJson: true, afterJson: true, ip: true, ua: true, retentionClass: true, createdAt: true,
} as const;

/**
 * What the hash covers: everything that says what happened, by whom, from
 * where and when. Retention and legal hold fields are left out on purpose:
 * placing or releasing a legal hold is a lawful change to them.
 */
export function rowHashOf(prevHash: string, row: ChainRow, seq: bigint): string {
  const body = canonical({
    v: 1,
    seq,
    id: row.id,
    actorId: row.actorId,
    actorRole: row.actorRole,
    action: row.action,
    entity: row.entity,
    entityId: row.entityId,
    beforeJson: row.beforeJson,
    afterJson: row.afterJson,
    ip: row.ip,
    ua: row.ua,
    retentionClass: row.retentionClass,
    createdAt: row.createdAt,
  });
  return sha256(`${prevHash}\n${body}`);
}

let missingLogged = false;
/** True when M2 is not applied yet (table or column missing). */
export function isMissingChainSchema(err: any): boolean {
  const code = err?.code;
  const msg = String(err?.message || "");
  const missing = code === "P2021" || code === "P2022" || /audit_chain_head|chainSeq|doesn't exist|Unknown column/i.test(msg);
  if (missing && !missingLogged) {
    missingLogged = true;
    console.warn("[audit-chain] Migration M2 is not applied; the audit chain is idle.");
  }
  return missing;
}

/** Highest audit id whose every row is old enough to be committed. */
export async function settledMaxId(client: any, now: Date): Promise<bigint> {
  const settle = new Date(now.getTime() - SETTLE_MS);
  const fresh = await client.auditLog.findFirst({ where: { createdAt: { gt: settle } }, orderBy: { id: "asc" }, select: { id: true } });
  if (fresh) return BigInt(fresh.id) - 1n;
  const last = await client.auditLog.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  return last ? BigInt(last.id) : 0n;
}

async function ensureHeads(client: any, settled: bigint) {
  const heads = await client.auditChainHead.findMany({ select: { chainClass: true } });
  const have = new Set(heads.map((h: any) => h.chainClass));
  for (const cls of CHAIN_CLASSES) {
    if (have.has(cls)) continue;
    try {
      // The chain starts now: rows written before it stay unchained.
      await client.auditChainHead.create({
        data: { chainClass: cls, seq: 0n, headHash: genesisHash(cls), lastAuditId: settled, startAuditId: settled },
      });
    } catch (err: any) {
      if (err?.code !== "P2002") throw err;
    }
  }
}

/** Chains one batch of settled rows for one class. Returns how many it chained. */
async function chainClass(client: any, cls: ChainClass, settled: bigint): Promise<number> {
  return client.$transaction(async (tx: any) => {
    const locked = await tx.$queryRaw`SELECT seq, headHash, lastAuditId FROM audit_chain_head WHERE chainClass = ${cls} FOR UPDATE`;
    const head = locked?.[0];
    if (!head) return 0;
    const from = BigInt(head.lastAuditId);
    if (settled <= from) return 0;
    let seq = BigInt(head.seq);
    let hash = String(head.headHash);
    const rows: ChainRow[] = await tx.auditLog.findMany({
      where: { id: { gt: from, lte: settled }, retentionClass: cls, chainSeq: null },
      orderBy: { id: "asc" },
      take: CHAIN_BATCH,
      select: CHAIN_SELECT,
    });
    for (const row of rows) {
      seq += 1n;
      const rowHash = rowHashOf(hash, row, seq);
      const done = await tx.auditLog.updateMany({ where: { id: row.id, chainSeq: null }, data: { chainSeq: seq, prevHash: hash, rowHash } });
      if (done.count !== 1) throw new Error(`audit row ${row.id} changed while chaining`);
      hash = rowHash;
    }
    const reached = rows.length === CHAIN_BATCH ? BigInt(rows[rows.length - 1].id) : settled;
    await tx.auditChainHead.update({ where: { chainClass: cls }, data: { seq, headHash: hash, lastAuditId: reached } });
    return rows.length;
  }, { timeout: 30_000, maxWait: 10_000 });
}

/** One chaining pass over every class. null when M2 is not applied. */
export async function chainPending(client: any = prisma, now = new Date(), maxBatches = 10): Promise<Record<string, number> | null> {
  try {
    const settled = await settledMaxId(client, now);
    await ensureHeads(client, settled);
    const chained: Record<string, number> = {};
    for (const cls of CHAIN_CLASSES) {
      chained[cls] = 0;
      for (let i = 0; i < maxBatches; i++) {
        const n = await chainClass(client, cls, settled);
        chained[cls] += n;
        if (n < CHAIN_BATCH) break;
      }
    }
    return chained;
  } catch (err) {
    if (isMissingChainSchema(err)) return null;
    throw err;
  }
}

// ------------------------------------------------------------ retention

type PurgeRow = { id: bigint; retentionClass: string; chainSeq: bigint | null; prevHash: string | null; rowHash: string | null; createdAt: Date };

/** Contiguous runs of chained rows about to be purged, one checkpoint each. */
export function checkpointsFor(rows: PurgeRow[]) {
  const byClass = new Map<string, PurgeRow[]>();
  for (const r of rows) {
    if (r.chainSeq == null || !r.prevHash || !r.rowHash || !isChainClass(r.retentionClass)) continue;
    const list = byClass.get(r.retentionClass) ?? [];
    list.push(r);
    byClass.set(r.retentionClass, list);
  }
  const out: Array<{ chainClass: string; fromSeq: bigint; toSeq: bigint; firstPrevHash: string; lastHash: string; maxCreatedAt: Date }> = [];
  for (const [cls, list] of byClass) {
    list.sort((a, b) => (a.chainSeq! < b.chainSeq! ? -1 : 1));
    let run: PurgeRow[] = [];
    const flush = () => {
      if (!run.length) return;
      out.push({
        chainClass: cls,
        fromSeq: run[0].chainSeq!,
        toSeq: run[run.length - 1].chainSeq!,
        firstPrevHash: run[0].prevHash!,
        lastHash: run[run.length - 1].rowHash!,
        maxCreatedAt: new Date(Math.max(...run.map((r) => new Date(r.createdAt).getTime()))),
      });
      run = [];
    };
    for (const r of list) {
      if (run.length && r.chainSeq !== run[run.length - 1].chainSeq! + 1n) flush();
      run.push(r);
    }
    flush();
  }
  return out;
}

/** Called by the retention worker before it deletes a batch of audit rows. */
export async function recordPurgeCheckpoints(client: any, ids: Array<bigint | number>): Promise<number> {
  if (!ids.length) return 0;
  let rows: PurgeRow[];
  try {
    rows = await client.auditLog.findMany({
      where: { id: { in: ids }, chainSeq: { not: null } },
      select: { id: true, retentionClass: true, chainSeq: true, prevHash: true, rowHash: true, createdAt: true },
    });
  } catch (err) {
    if (isMissingChainSchema(err)) return 0;
    throw err;
  }
  const points = checkpointsFor(rows);
  for (const p of points) await client.auditChainCheckpoint.create({ data: p });
  return points.length;
}

// ------------------------------------------------------------ verification

export type ChainHead = { seq: bigint; headHash: string; startAuditId: bigint; lastAuditId: bigint };
export type ChainCheckpoint = { fromSeq: bigint; toSeq: bigint; firstPrevHash: string; lastHash: string; maxCreatedAt: Date; createdAt: Date };
export type VerifyRow = ChainRow & { chainSeq: bigint; prevHash: string | null; rowHash: string | null };
export type ChainAnchorPoint = { seq: bigint; headHash: string; date: string };

/** Data the verifier reads. Tests give an in-memory one. */
export interface ChainStore {
  head(cls: ChainClass): Promise<ChainHead | null>;
  rowsFrom(cls: ChainClass, fromSeq: bigint, take: number): Promise<VerifyRow[]>;
  checkpointAt(cls: ChainClass, fromSeq: bigint): Promise<ChainCheckpoint | null>;
  /** First unchained row of this class inside the chained id range, written before `before`. */
  firstStraggler(cls: ChainClass, startId: bigint, lastId: bigint, before: Date): Promise<bigint | null>;
}

export type ChainBreak = { seq: string | null; reason: string };
export type VerifyResult = { chain: ChainClass; checked: number; headSeq: string; verifiedSeq: string; break: ChainBreak | null };

const short = (s: bigint) => s.toString();

/** A purge is lawful only for rows that had reached the end of their retention. */
function lawfulPurge(cls: ChainClass, cp: ChainCheckpoint): boolean {
  const expires = retentionExpiresAt(cls as AuditRetentionClass, new Date(cp.maxCreatedAt));
  return expires.getTime() <= new Date(cp.createdAt).getTime() + 86_400_000;
}

/**
 * Re-walks one chain from the start. Stops at the first break and names it.
 * `anchor` is the latest copy kept outside the database, when there is one.
 */
export async function verifyChain(store: ChainStore, cls: ChainClass, now = new Date(), anchor?: ChainAnchorPoint | null): Promise<VerifyResult> {
  const head = await store.head(cls);
  if (!head) return { chain: cls, checked: 0, headSeq: "0", verifiedSeq: "0", break: null };
  let expectSeq = 1n;
  let expectPrev = genesisHash(cls);
  let checked = 0;
  let anchorSeen = false;
  const fail = (seq: bigint | null, reason: string): VerifyResult => ({
    chain: cls, checked, headSeq: short(head.seq), verifiedSeq: short(expectSeq - 1n), break: { seq: seq === null ? null : short(seq), reason },
  });

  // Skip runs that retention removed, if each one was lawful and joins up.
  const skipPurged = async (upTo: bigint | null): Promise<VerifyResult | null> => {
    while (upTo === null || expectSeq < upTo) {
      const cp = await store.checkpointAt(cls, expectSeq);
      if (!cp) {
        if (upTo === null) return null;
        return fail(expectSeq, upTo === expectSeq + 1n ? `Row ${short(expectSeq)} is missing` : `Rows ${short(expectSeq)} to ${short(upTo - 1n)} are missing`);
      }
      if (cp.firstPrevHash !== expectPrev) return fail(expectSeq, "A retention purge record does not join the chain");
      if (!lawfulPurge(cls, cp)) return fail(expectSeq, "Rows were removed before their retention ended");
      if (upTo !== null && cp.toSeq >= upTo) return fail(expectSeq, "A retention purge record overlaps rows that still exist");
      if (anchor && anchor.seq >= expectSeq && anchor.seq <= cp.toSeq) {
        if (anchor.seq === cp.toSeq && cp.lastHash !== anchor.headHash) return fail(anchor.seq, `Differs from the anchor of ${anchor.date}`);
        anchorSeen = true;
      }
      expectPrev = cp.lastHash;
      expectSeq = cp.toSeq + 1n;
    }
    return null;
  };

  while (expectSeq <= head.seq && checked < MAX_VERIFY_ROWS) {
    const rows = await store.rowsFrom(cls, expectSeq, VERIFY_BATCH);
    if (!rows.length) break;
    let pastHead = false;
    for (const row of rows) {
      const seq = BigInt(row.chainSeq);
      // Chained after the head was read: the next run checks it.
      if (seq > head.seq) {
        pastHead = true;
        break;
      }
      if (seq > expectSeq) {
        const gap = await skipPurged(seq);
        if (gap) return gap;
      }
      if (row.retentionClass !== cls) return fail(seq, "A chained row was moved to another retention class");
      if (row.prevHash !== expectPrev) return fail(seq, "The link to the previous row is broken");
      if (rowHashOf(expectPrev, row, seq) !== row.rowHash) return fail(seq, "The row was changed after it was recorded");
      if (anchor && anchor.seq === seq) {
        if (row.rowHash !== anchor.headHash) return fail(seq, `Differs from the anchor of ${anchor.date}`);
        anchorSeen = true;
      }
      expectPrev = row.rowHash!;
      expectSeq = seq + 1n;
      checked += 1;
    }
    if (pastHead) break;
  }
  // Trailing rows removed by retention (rare: the newest rows expire last).
  if (expectSeq <= head.seq) {
    const tail = await skipPurged(null);
    if (tail) return tail;
  }
  if (checked >= MAX_VERIFY_ROWS && expectSeq <= head.seq) {
    return { chain: cls, checked, headSeq: short(head.seq), verifiedSeq: short(expectSeq - 1n), break: null };
  }
  if (expectSeq - 1n !== head.seq) return fail(expectSeq, expectSeq - 1n < head.seq ? `Rows from ${short(expectSeq)} are missing` : "The chain is longer than its head");
  if (expectPrev !== head.headHash) return fail(head.seq, "The chain head does not match the last row");
  if (anchor && !anchorSeen && anchor.seq > 0n) {
    return fail(anchor.seq, anchor.seq > head.seq ? `The chain is shorter than the anchor of ${anchor.date}` : `The anchored row of ${anchor.date} is gone`);
  }
  const straggler = await store.firstStraggler(cls, head.startAuditId, head.lastAuditId, new Date(now.getTime() - STRAGGLER_MS));
  if (straggler !== null) return fail(null, `Audit row ${straggler.toString()} was added outside the chain`);
  return { chain: cls, checked, headSeq: short(head.seq), verifiedSeq: short(head.seq), break: null };
}

export const prismaChainStore = (client: any = prisma): ChainStore => ({
  async head(cls) {
    const h = await client.auditChainHead.findUnique({ where: { chainClass: cls } });
    return h ? { seq: BigInt(h.seq), headHash: h.headHash, startAuditId: BigInt(h.startAuditId), lastAuditId: BigInt(h.lastAuditId) } : null;
  },
  async rowsFrom(cls, fromSeq, take) {
    return client.auditLog.findMany({
      where: { retentionClass: cls, chainSeq: { gte: fromSeq } },
      orderBy: { chainSeq: "asc" },
      take,
      select: { ...CHAIN_SELECT, chainSeq: true, prevHash: true, rowHash: true },
    });
  },
  async checkpointAt(cls, fromSeq) {
    return client.auditChainCheckpoint.findFirst({ where: { chainClass: cls, fromSeq }, orderBy: { id: "asc" } });
  },
  async firstStraggler(cls, startId, lastId, before) {
    if (lastId <= startId) return null;
    const row = await client.auditLog.findFirst({
      where: { retentionClass: cls, chainSeq: null, id: { gt: startId, lte: lastId }, createdAt: { lt: before } },
      orderBy: { id: "asc" },
      select: { id: true },
    });
    return row ? BigInt(row.id) : null;
  },
});
