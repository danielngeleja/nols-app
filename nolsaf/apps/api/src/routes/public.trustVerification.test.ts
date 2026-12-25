import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { find } = vi.hoisted(() => ({ find: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { officialCompanyChannel: { findMany: find }, companyVerification: { findMany: vi.fn() } } }));
vi.mock("../middleware/rateLimit.js", () => ({ limitPublicTrustChannelVerify: (_q: unknown, _s: unknown, next: () => void) => next() }));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_q: unknown, _s: unknown, next: () => void) => next() }));
import router from "./public.trustVerification.js";

const app = express().use(express.json(), router);
const ask = (channelType: unknown, value: unknown) => request(app).post("/channel").send({ channelType, value } as object);

const listed = [
  { channelType: "EMAIL", label: "Support", value: "support@nolsaf.com", href: null, notes: null, confirmedAt: null },
  { channelType: "PHONE", label: "Phone", value: "+255 736 766 726", href: null, notes: null, confirmedAt: null },
  { channelType: "WEBSITE", label: "Website", value: "nolsaf.com", href: null, notes: null, confirmedAt: null },
];

describe("POST /public/verify/channel with hostile input", () => {
  beforeEach(() => {
    process.env.TRUST_VERIFICATION_PUBLIC = "1";
    find.mockReset().mockImplementation(async ({ where }: { where: { channelType: string } }) => listed.filter((c) => c.channelType === where.channelType));
  });

  it.each([
    ["EMAIL", { contains: "" }], ["EMAIL", ["support@nolsaf.com"]], ["EMAIL", null], ["EMAIL", 7], [{ not: "x" }, "support@nolsaf.com"], ["__proto__", "x"],
    ["EMAIL", "' OR 1=1 --"], ["EMAIL", "<img src=x onerror=alert(1)>@a.com"], ["EMAIL", "a@b.com\r\nBcc: c@d.com"], ["EMAIL", "support@nol\u200bsaf.com"],
    ["WEBSITE", "javascript:alert(1)"], ["WEBSITE", "data:text/html,<script>alert(1)</script>"], ["WEBSITE", "file:///etc/passwd"], ["WEBSITE", "https://nolsaf.com\\@fake.example"], ["WEBSITE", "nolsaf.com\u202Emoc.live"],
    ["SOCIAL", "https://x.com/\"><script>"], ["PHONE", "07879078769999"], ["PHONE", "4111 1111 1111 1111"], ["PHONE", "+255 736 766 7261"],
    ["WEBSITE", `https://nolsaf.com/${"a".repeat(600)}`],
  ])("refuses %j %j before it reaches the database", async (type, value) => {
    const res = await ask(type, value);
    expect(res.status).toBe(400);
    expect(find).not.toHaveBeenCalled();
    // Nothing they sent comes back to them.
    expect(JSON.stringify(res.body)).not.toMatch(/script|onerror|nolsaf\.com/i);
  });

  it.each([
    ["EMAIL", "Support@NoLSAF.com "], ["PHONE", "\u202A+255 736 766 726\u202C"], ["PHONE", "0736766726"], ["PHONE", "https://wa.me/255736766726?text=hi"],
    ["WEBSITE", "https://www.nolsaf.com/public/events?x=1"],
  ])("still says yes to %j %j", async (type, value) => {
    const res = await ask(type, value);
    expect(res.status).toBe(200);
    expect(res.body.data.matched).toBe(true);
  });

  it("says no without hinting at what is on the list", async () => {
    for (const [type, value] of [["EMAIL", "suport@nolsaf.com"], ["WEBSITE", "nols\u0430f.com"], ["WEBSITE", "https://nolsaf.com@fake.example/pay"], ["PHONE", "0736766727"]]) {
      expect((await ask(type, value)).body).toEqual({ ok: true, data: { matched: false, channel: null } });
    }
  });

  it("answers a very long hostile value at once", async () => {
    const start = Date.now();
    for (const value of ["a.".repeat(250), "@".repeat(500), `${"/".repeat(499)}x`, `a@${"b.".repeat(125)}`]) for (const type of ["EMAIL", "WEBSITE", "SOCIAL", "PHONE"]) await ask(type, value);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});
