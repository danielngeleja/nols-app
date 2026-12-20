import crypto from "node:crypto";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ingest = vi.fn(async () => ({ recorded: true }));
vi.mock("../lib/security/externalIngest.js", () => ({ ingestExternalEvent: (...a: any[]) => (ingest as any)(...a) }));

import router from "./webhooks.security.js";

function app() {
  const a = express();
  a.use("/webhooks/security", express.raw({ type: () => true }), router);
  return a;
}

const KEY = "a".repeat(40);
const SECRET = "b".repeat(32);
const iamEvent = JSON.stringify({
  detail: { eventID: "e-9", eventSource: "iam.amazonaws.com", eventName: "CreateAccessKey", recipientAccountId: "1", userIdentity: { type: "IAMUser", arn: "arn:x" }, requestParameters: { userName: "ci" } },
});

describe("security feed webhooks", () => {
  beforeEach(() => ingest.mockClear());
  afterEach(() => {
    delete process.env.SECURITY_FEED_AWS_KEY;
    delete process.env.SECURITY_FEED_GITHUB_SECRET;
  });

  it("refuses everything while unconfigured", async () => {
    expect((await request(app()).post("/webhooks/security/aws").set("content-type", "application/json").send(iamEvent)).status).toBe(503);
    expect((await request(app()).post("/webhooks/security/github").send("{}")).status).toBe(503);
    expect(ingest).not.toHaveBeenCalled();
  });

  it("AWS: wrong key is 401, right key records", async () => {
    process.env.SECURITY_FEED_AWS_KEY = KEY;
    const bad = await request(app()).post("/webhooks/security/aws").set("x-nolsaf-feed-key", "nope").set("content-type", "application/json").send(iamEvent);
    expect(bad.status).toBe(401);
    expect(ingest).not.toHaveBeenCalled();
    const ok = await request(app()).post("/webhooks/security/aws").set("x-nolsaf-feed-key", KEY).set("content-type", "application/json").send(iamEvent);
    expect(ok.status).toBe(202);
    expect(ingest).toHaveBeenCalledTimes(1);
    expect((ingest.mock.calls[0] as any)[0].action).toBe("EXTERNAL_AWS_IAM_CHANGE");
  });

  it("GitHub: signature over the raw body", async () => {
    process.env.SECURITY_FEED_GITHUB_SECRET = SECRET;
    const body = JSON.stringify({ action: "created", key: { title: "ci" }, repository: { full_name: "o/r" } });
    const sig = `sha256=${crypto.createHmac("sha256", SECRET).update(body).digest("hex")}`;
    const bad = await request(app()).post("/webhooks/security/github").set("x-hub-signature-256", sig).set("x-github-event", "deploy_key").set("x-github-delivery", "d1").set("content-type", "application/json").send(body.replace("ci", "cj"));
    expect(bad.status).toBe(401);
    const ok = await request(app()).post("/webhooks/security/github").set("x-hub-signature-256", sig).set("x-github-event", "deploy_key").set("x-github-delivery", "d1").set("content-type", "application/json").send(body);
    expect(ok.status).toBe(202);
    expect((ingest.mock.calls[0] as any)[0].rule).toBe("R18");
  });

  it("a failed write asks the sender to retry", async () => {
    process.env.SECURITY_FEED_AWS_KEY = KEY;
    ingest.mockRejectedValueOnce(new Error("db down"));
    const r = await request(app()).post("/webhooks/security/aws").set("x-nolsaf-feed-key", KEY).set("content-type", "application/json").send(iamEvent);
    expect(r.status).toBe(503);
  });
});
