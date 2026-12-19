import { describe, it, expect } from "vitest";
import type { Request } from "express";
import { requestIp } from "./audit.js";

const reqWith = (parts: Partial<Request> & { ip?: any; headers?: any; socket?: any }): Request => parts as unknown as Request;

describe("requestIp", () => {
  it("uses req.ip, the trust-proxy and signed-IP result", () => {
    expect(requestIp(reqWith({ ip: "41.59.1.20", headers: { "x-forwarded-for": "203.0.113.250" }, socket: {} as any }))).toBe("41.59.1.20");
  });

  it("ignores a forged X-Forwarded-For (red-team attack 5)", () => {
    // A direct caller sets XFF to a victim's address; req.ip stays the real one.
    const req = reqWith({ ip: "154.74.192.91", headers: { "x-forwarded-for": "8.8.8.8, 1.1.1.1" }, socket: { remoteAddress: "154.74.192.91" } as any });
    expect(requestIp(req)).toBe("154.74.192.91");
    expect(requestIp(req)).not.toBe("8.8.8.8");
  });

  it("flattens an IPv4-mapped IPv6 address", () => {
    expect(requestIp(reqWith({ ip: "::ffff:41.59.1.20", socket: {} as any }))).toBe("41.59.1.20");
  });

  it("falls back to the socket address, never to the header", () => {
    expect(requestIp(reqWith({ ip: undefined, headers: { "x-forwarded-for": "9.9.9.9" }, socket: { remoteAddress: "10.0.0.5" } as any }))).toBe("10.0.0.5");
  });

  it("is an empty string when nothing is available", () => {
    expect(requestIp(reqWith({ ip: undefined, headers: {}, socket: {} as any }))).toBe("");
  });
});
