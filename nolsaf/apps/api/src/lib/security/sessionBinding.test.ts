import { describe, it, expect } from "vitest";
import { ipPrefix, uaHash, bindingDecision, type SessionBindState } from "./sessionBinding.js";

describe("ipPrefix", () => {
  it("keeps the IPv4 /24", () => {
    expect(ipPrefix("154.74.192.91")).toBe("154.74.192");
    expect(ipPrefix("154.74.192.250")).toBe("154.74.192"); // same network
  });
  it("keeps the IPv6 /48", () => {
    expect(ipPrefix("2001:db8:abcd:1234::1")).toBe("2001:db8:abcd");
  });
  it("is null for nothing usable", () => {
    expect(ipPrefix("")).toBeNull();
    expect(ipPrefix(null)).toBeNull();
    expect(ipPrefix("garbage")).toBeNull();
  });
});

describe("uaHash", () => {
  it("is stable and differs by device", () => {
    const a = uaHash("Mozilla/5.0 Chrome/120");
    expect(a).toBe(uaHash("Mozilla/5.0 Chrome/120"));
    expect(a).not.toBe(uaHash("curl/8.0 attacker-box"));
    expect(a).toHaveLength(64);
  });
  it("is null for an empty agent", () => {
    expect(uaHash(null)).toBeNull();
  });
});

describe("bindingDecision", () => {
  const unbound: SessionBindState = { bindIpPrefix: null, bindUaHash: null, movedAt: null };
  const bound: SessionBindState = { bindIpPrefix: "154.74.192", bindUaHash: uaHash("real-browser"), movedAt: null };

  it("binds on first use", () => {
    expect(bindingDecision(unbound, { ipPrefix: "154.74.192", uaHash: uaHash("real-browser") })).toBe("bind");
  });
  it("is ok when the same device returns, even on a new network", () => {
    expect(bindingDecision(bound, { ipPrefix: "41.59.1", uaHash: uaHash("real-browser") })).toBe("ok");
  });
  it("is ok on the same network with a new device", () => {
    expect(bindingDecision(bound, { ipPrefix: "154.74.192", uaHash: uaHash("curl/8.0 attacker-box") })).toBe("ok");
  });
  it("flags a move when BOTH network and device change (the stolen session)", () => {
    expect(bindingDecision(bound, { ipPrefix: "203.0.113", uaHash: uaHash("curl/8.0 attacker-box") })).toBe("moved");
  });
  it("records a move only once", () => {
    const already: SessionBindState = { ...bound, movedAt: new Date() };
    expect(bindingDecision(already, { ipPrefix: "203.0.113", uaHash: uaHash("curl/8.0 attacker-box") })).toBe("ok");
  });
  it("does nothing with no signal", () => {
    expect(bindingDecision(bound, { ipPrefix: null, uaHash: null })).toBe("ok");
  });
});
