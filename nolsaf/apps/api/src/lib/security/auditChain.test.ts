import { describe, expect, it } from "vitest";
import {
  canonical,
  checkpointsFor,
  genesisHash,
  rowHashOf,
  verifyChain,
  type ChainCheckpoint,
  type ChainClass,
  type ChainStore,
  type VerifyRow,
} from "./auditChain.js";
import { anchorDigest, anchorPointFor, eatDate, type AnchorPayload } from "./auditAnchor.js";

const NOW = new Date("2026-12-20T00:00:00Z");

function makeRow(id: number, extra: Partial<VerifyRow> = {}): VerifyRow {
  return {
    id: BigInt(id),
    actorId: 7,
    actorRole: "ADMIN",
    action: "SECURITY_IP_BLOCKED",
    entity: "ip:203.0.113.50",
    entityId: null,
    beforeJson: null,
    afterJson: { minutes: 60, nested: { b: 2, a: 1 } },
    ip: "154.74.192.106",
    ua: "test",
    retentionClass: "SECURITY",
    createdAt: new Date(`2026-12-19T10:00:${String(id % 60).padStart(2, "0")}.000Z`),
    chainSeq: 0n,
    prevHash: null,
    rowHash: null,
    ...extra,
  };
}

/** Builds a valid chain the same way the worker does. */
function buildChain(n: number, cls: ChainClass = "SECURITY") {
  const rows: VerifyRow[] = [];
  let prev = genesisHash(cls);
  for (let i = 1; i <= n; i++) {
    const seq = BigInt(i);
    const row = makeRow(100 + i, { retentionClass: cls, chainSeq: seq });
    row.prevHash = prev;
    row.rowHash = rowHashOf(prev, row, seq);
    prev = row.rowHash;
    rows.push(row);
  }
  return { rows, head: { seq: BigInt(n), headHash: prev, startAuditId: 100n, lastAuditId: BigInt(100 + n) } };
}

function store(
  chain: ReturnType<typeof buildChain>,
  opts: { checkpoints?: ChainCheckpoint[]; straggler?: bigint | null } = {},
): ChainStore {
  return {
    head: async () => chain.head,
    rowsFrom: async (_cls, from, take) =>
      chain.rows.filter((r) => r.chainSeq >= from).sort((a, b) => (a.chainSeq < b.chainSeq ? -1 : 1)).slice(0, take),
    checkpointAt: async (_cls, from) => opts.checkpoints?.find((c) => c.fromSeq === from) ?? null,
    firstStraggler: async () => opts.straggler ?? null,
  };
}

describe("canonical", () => {
  it("is independent of key order and handles bigint and dates", () => {
    expect(canonical({ b: 1, a: { d: 2n, c: new Date("2026-01-01T00:00:00Z") } })).toBe(
      canonical({ a: { c: new Date("2026-01-01T00:00:00Z"), d: 2n }, b: 1 }),
    );
    expect(canonical({ a: undefined, b: null })).toBe('{"b":null}');
  });
});

describe("verifyChain", () => {
  it("passes an intact chain", async () => {
    const c = buildChain(25);
    const r = await verifyChain(store(c), "SECURITY", NOW);
    expect(r.break).toBeNull();
    expect(r.checked).toBe(25);
    expect(r.verifiedSeq).toBe("25");
  });

  it("names the first edited row (the S4 acceptance test)", async () => {
    const c = buildChain(10);
    c.rows[6].afterJson = { minutes: 5, nested: { a: 1, b: 2 } };
    const r = await verifyChain(store(c), "SECURITY", NOW);
    expect(r.break).toEqual({ seq: "7", reason: "The row was changed after it was recorded" });
    expect(r.verifiedSeq).toBe("6");
  });

  it("catches a row whose hash was recomputed but whose successor still points at the old one", async () => {
    const c = buildChain(10);
    c.rows[3].ip = "10.0.0.1";
    c.rows[3].rowHash = rowHashOf(c.rows[3].prevHash!, c.rows[3], 4n);
    const r = await verifyChain(store(c), "SECURITY", NOW);
    expect(r.break?.seq).toBe("5");
    expect(r.break?.reason).toMatch(/link/);
  });

  it("catches a deleted row", async () => {
    const c = buildChain(10);
    c.rows.splice(4, 1);
    const r = await verifyChain(store(c), "SECURITY", NOW);
    expect(r.break).toEqual({ seq: "5", reason: "Row 5 is missing" });
  });

  it("catches rows deleted from the end (head still says more)", async () => {
    const c = buildChain(10);
    c.rows.splice(8, 2);
    const r = await verifyChain(store(c), "SECURITY", NOW);
    expect(r.break?.seq).toBe("9");
  });

  it("catches a row moved out of its retention class", async () => {
    const c = buildChain(5);
    c.rows[2].retentionClass = "OPERATIONAL";
    const r = await verifyChain(store(c), "SECURITY", NOW);
    expect(r.break?.seq).toBe("3");
  });

  it("catches a row added outside the chain", async () => {
    const c = buildChain(5);
    const r = await verifyChain(store(c, { straggler: 103n }), "SECURITY", NOW);
    expect(r.break?.reason).toBe("Audit row 103 was added outside the chain");
  });

  it("ignores rows chained after the head was read", async () => {
    const c = buildChain(6);
    const visible = { ...c, head: { ...c.head, seq: 4n, headHash: c.rows[3].rowHash! } };
    const r = await verifyChain(store(visible), "SECURITY", NOW);
    expect(r.break).toBeNull();
    expect(r.checked).toBe(4);
  });

  it("accepts a lawful retention purge and refuses an early one", async () => {
    const c = buildChain(10);
    const gone = c.rows.splice(0, 4);
    const lawful: ChainCheckpoint = {
      fromSeq: 1n,
      toSeq: 4n,
      firstPrevHash: genesisHash("SECURITY"),
      lastHash: gone[3].rowHash!,
      maxCreatedAt: new Date("2026-12-19T10:00:00Z"),
      createdAt: new Date("2028-12-20T00:00:00Z"),
    };
    expect((await verifyChain(store(c, { checkpoints: [lawful] }), "SECURITY", NOW)).break).toBeNull();

    const early = { ...lawful, createdAt: new Date("2027-01-01T00:00:00Z") };
    const r = await verifyChain(store(c, { checkpoints: [early] }), "SECURITY", NOW);
    expect(r.break?.reason).toBe("Rows were removed before their retention ended");
  });

  it("compares the anchored row with the outside copy", async () => {
    const c = buildChain(8);
    const ok = await verifyChain(store(c), "SECURITY", NOW, { seq: 5n, headHash: c.rows[4].rowHash!, date: "2026-12-19" });
    expect(ok.break).toBeNull();

    // Someone rewrote the whole chain from row 1, so every link checks out,
    // but row 5 no longer matches the anchor kept outside the database.
    const bad = await verifyChain(store(c), "SECURITY", NOW, { seq: 5n, headHash: "f".repeat(64), date: "2026-12-19" });
    expect(bad.break).toEqual({ seq: "5", reason: "Differs from the anchor of 2026-12-19" });

    const shorter = await verifyChain(store(c), "SECURITY", NOW, { seq: 12n, headHash: "a".repeat(64), date: "2026-12-19" });
    expect(shorter.break?.reason).toBe("The chain is shorter than the anchor of 2026-12-19");
  });
});

describe("checkpointsFor", () => {
  it("splits purged rows into contiguous runs per class", () => {
    const c = buildChain(6);
    const purge = [c.rows[0], c.rows[1], c.rows[3]];
    const points = checkpointsFor(purge as any);
    expect(points.map((p) => [p.fromSeq, p.toSeq])).toEqual([[1n, 2n], [4n, 4n]]);
    expect(points[0].firstPrevHash).toBe(genesisHash("SECURITY"));
    expect(points[0].lastHash).toBe(c.rows[1].rowHash);
  });
});

describe("anchors", () => {
  it("digest covers every field and EAT dates roll at 21:00 UTC", () => {
    const p: AnchorPayload = { v: 1, system: "nolsaf-audit-chain", date: "2026-12-19", at: NOW.toISOString(), chains: [{ chain: "SECURITY", seq: "9", headHash: "a".repeat(64) }], prevDigest: null };
    expect(anchorDigest(p)).not.toBe(anchorDigest({ ...p, chains: [{ ...p.chains[0], seq: "8" }] }));
    expect(anchorPointFor(p, "SECURITY")).toEqual({ seq: 9n, headHash: "a".repeat(64), date: "2026-12-19" });
    expect(anchorPointFor(p, "FINANCIAL")).toBeNull();
    expect(eatDate(new Date("2026-12-19T20:59:00Z"))).toBe("2026-12-19");
    expect(eatDate(new Date("2026-12-19T21:00:00Z"))).toBe("2026-12-20");
  });
});
