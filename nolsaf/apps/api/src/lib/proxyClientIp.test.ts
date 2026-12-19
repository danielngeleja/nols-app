import crypto from "node:crypto";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { proxyClientIp, verifySignedClientIp } from "./proxyClientIp.js";

const SECRET = "a".repeat(64);
const OLD = "b".repeat(64);

// Same format as apps/web/lib/signedClientIp.ts: HMAC-SHA256 hex over "<seconds>.<ip>".
const sign = (ip: string, ts: number, key = SECRET) => crypto.createHmac("sha256", key).update(`${ts}.${ip}`).digest("hex");
const now = () => Math.floor(Date.now() / 1000);

function app() {
  const a = express();
  a.set("trust proxy", 2);
  a.use(proxyClientIp);
  a.get("/who", (req, res) =>
    res.json({
      ip: req.ip,
      xff: req.headers["x-forwarded-for"] ?? null,
      leaked: Object.keys(req.headers).filter((h) => h.startsWith("x-nolsaf-client-ip")),
      verified: (req as any).clientIpVerified === true,
    }),
  );
  return a;
}

const signed = (ip: string, ts = now(), key = SECRET) => ({
  "x-nolsaf-client-ip": ip,
  "x-nolsaf-client-ip-ts": String(ts),
  "x-nolsaf-client-ip-sig": sign(ip, ts, key),
});

describe("signed visitor address from the website", () => {
  const before = process.env.INTERNAL_PROXY_SECRET;
  beforeEach(() => { process.env.INTERNAL_PROXY_SECRET = SECRET; });
  afterEach(() => { process.env.INTERNAL_PROXY_SECRET = before; });

  it("a valid signature replaces the edge address everywhere", async () => {
    const r = await request(app())
      .get("/who")
      .set("x-forwarded-for", "41.59.1.2, 13.247.187.0, 10.0.0.1")
      .set(signed("41.75.200.9"));
    expect(r.body).toEqual({ ip: "41.75.200.9", xff: "41.75.200.9", leaked: [], verified: true });
  });

  it("a forged signature is ignored and the old reading stays", async () => {
    const h = { ...signed("41.75.200.9"), "x-nolsaf-client-ip": "8.8.8.8" };
    const r = await request(app()).get("/who").set("x-forwarded-for", "41.59.1.2, 13.247.187.0").set(h);
    expect(r.body.verified).toBe(false);
    expect(r.body.ip).not.toBe("8.8.8.8");
    expect(r.body.leaked).toEqual([]);
  });

  it("a signature made with another key is ignored", async () => {
    const r = await request(app()).get("/who").set(signed("41.75.200.9", now(), "c".repeat(64)));
    expect(r.body.verified).toBe(false);
  });

  it("an old signature cannot be replayed", async () => {
    const r = await request(app()).get("/who").set(signed("41.75.200.9", now() - 600));
    expect(r.body.verified).toBe(false);
  });

  it("without the secret on the API nothing is trusted", async () => {
    process.env.INTERNAL_PROXY_SECRET = "";
    const r = await request(app()).get("/who").set(signed("41.75.200.9"));
    expect(r.body.verified).toBe(false);
    expect(r.body.leaked).toEqual([]);
  });

  it("a short secret is never used", () => {
    process.env.INTERNAL_PROXY_SECRET = "short";
    const ts = now();
    expect(verifySignedClientIp("41.75.200.9", String(ts), sign("41.75.200.9", ts, "short"))).toBe(false);
  });

  it("rotation: the old secret still verifies while listed second", async () => {
    process.env.INTERNAL_PROXY_SECRET = `${SECRET},${OLD}`;
    const r = await request(app()).get("/who").set(signed("41.75.200.9", now(), OLD));
    expect(r.body.verified).toBe(true);
  });

  it("only plain addresses are accepted", () => {
    const ts = now();
    for (const bad of ["41.75.200.9, 1.1.1.1", "localhost", "999.1.1.1", "<script>"]) {
      expect(verifySignedClientIp(bad, String(ts), sign(bad, ts))).toBe(false);
    }
  });

  it("IPv4-mapped IPv6 is stored as plain IPv4", async () => {
    const r = await request(app()).get("/who").set(signed("::ffff:41.75.200.9"));
    expect(r.body.ip).toBe("41.75.200.9");
  });

  it("requests without the headers are untouched", async () => {
    const r = await request(app()).get("/who").set("x-forwarded-for", "41.59.1.2");
    expect(r.body).toMatchObject({ xff: "41.59.1.2", verified: false });
  });
});
