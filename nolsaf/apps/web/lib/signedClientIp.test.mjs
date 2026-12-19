import assert from "node:assert/strict";
import test from "node:test";
import crypto from "node:crypto";
import { edgeClientIp, withSignedClientIp } from "./signedClientIp.ts";

const SECRET = "a".repeat(64);
const NOW = 1_766_150_000_000;

test("on the edge with the secret, the visitor's address is signed in the API's format", async () => {
  const h = await withSignedClientIp(new Headers({ "x-real-ip": "41.75.200.9" }), { secret: SECRET, onEdge: true }, NOW);
  const ts = String(Math.floor(NOW / 1000));
  assert.equal(h.get("x-nolsaf-client-ip"), "41.75.200.9");
  assert.equal(h.get("x-nolsaf-client-ip-ts"), ts);
  // apps/api/src/lib/proxyClientIp.ts verifies exactly this.
  assert.equal(h.get("x-nolsaf-client-ip-sig"), crypto.createHmac("sha256", SECRET).update(`${ts}.41.75.200.9`).digest("hex"));
});

test("rotation signs with the newest secret", async () => {
  const h = await withSignedClientIp(new Headers({ "x-real-ip": "41.75.200.9" }), { secret: `${SECRET},${"b".repeat(64)}`, onEdge: true }, NOW);
  const ts = String(Math.floor(NOW / 1000));
  assert.equal(h.get("x-nolsaf-client-ip-sig"), crypto.createHmac("sha256", SECRET).update(`${ts}.41.75.200.9`).digest("hex"));
});

test("anything a browser sends under these names is dropped", async () => {
  const forged = new Headers({ "x-nolsaf-client-ip": "8.8.8.8", "x-nolsaf-client-ip-ts": "1", "x-nolsaf-client-ip-sig": "f".repeat(64) });
  for (const env of [{ secret: "", onEdge: true }, { secret: SECRET, onEdge: false }]) {
    const h = await withSignedClientIp(forged, env, NOW);
    assert.equal(h.get("x-nolsaf-client-ip"), null);
    assert.equal(h.get("x-nolsaf-client-ip-sig"), null);
  }
});

test("off the hosting edge, or without the secret, nothing is signed", async () => {
  const incoming = new Headers({ "x-real-ip": "41.75.200.9" });
  assert.equal((await withSignedClientIp(incoming, { secret: SECRET, onEdge: false }, NOW)).get("x-nolsaf-client-ip"), null);
  assert.equal((await withSignedClientIp(incoming, { secret: undefined, onEdge: true }, NOW)).get("x-nolsaf-client-ip"), null);
});

test("the edge address must be a plain IP", () => {
  assert.equal(edgeClientIp(new Headers({ "x-forwarded-for": "41.75.200.9, 13.247.187.0" })), "41.75.200.9");
  assert.equal(edgeClientIp(new Headers({ "x-real-ip": "2c0f:fe38:2::1" })), "2c0f:fe38:2::1");
  assert.equal(edgeClientIp(new Headers({ "x-real-ip": "not-an-ip" })), null);
  assert.equal(edgeClientIp(new Headers({})), null);
});
