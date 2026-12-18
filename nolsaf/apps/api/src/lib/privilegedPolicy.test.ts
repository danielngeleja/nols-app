import { afterEach, describe, expect, it, vi } from "vitest";
import { adminMethodAllowed, freshPasskey, highValue, validatePrivilegedPolicy } from "./privilegedPolicy";
import { setFinanceGrant, hasFinanceGrant } from "./financeGrantStore";
vi.mock("./redis.js", () => ({ getRedis: () => null }));

describe("privileged rollout", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("preserves ordinary admin TOTP but requires privileged passkeys", () => {
    vi.stubEnv("PRIVILEGED_ADMIN_IDS", "41,42");
    expect(adminMethodAllowed(41, "totp")).toBe(false);
    expect(adminMethodAllowed(41, "passkey")).toBe(true);
    expect(adminMethodAllowed(43, "totp")).toBe(true);
    expect(adminMethodAllowed(43, "sms")).toBe(false);
  });
  it("requires recent non-impersonated authentication", () => {
    const actor = { id: 41, role: "ADMIN", authenticatedAt: 100, adminMethod: "passkey" };
    expect(freshPasskey(actor, 100000)).toBe(true);
    expect(freshPasskey(actor, 400000)).toBe(false);
    expect(freshPasskey(actor, 99000)).toBe(false);
    expect(freshPasskey({ ...actor, imp: true }, 100000)).toBe(false);
  });
  it.each([["PRIVILEGED_ADMIN_IDS","41,41"], ["PRIVILEGED_ADMIN_IDS","a,2"],
    ["OWNER_MFA_POLICY_START","2026-02-30"], ["PAYOUT_DUAL_CONTROL_LIMITS","TZS:0"],
    ["PAYOUT_DUAL_CONTROL_LIMITS","USD:5,USD:8"], ["FINANCE_GRANT_REQUIRE_REDIS","yes"]])("rejects invalid %s %s", (key, value) => {
    vi.stubEnv(key, value);
    expect(validatePrivilegedPolicy).toThrow();
  });
  it("requires a live owner policy only when enforcement is enabled", () => {
    vi.stubEnv("OWNER_MFA_POLICY_REQUIRED","true");
    vi.stubEnv("OWNER_MFA_POLICY_START","");
    expect(validatePrivilegedPolicy).toThrow();
    vi.stubEnv("OWNER_MFA_POLICY_START","2020-01-01T00:00:00+03:00");
    expect(validatePrivilegedPolicy).not.toThrow();
  });
  it("compares exact currency thresholds inclusively", () => {
    vi.stubEnv("PAYOUT_DUAL_CONTROL_LIMITS","USD:10.01,TZS:25000");
    expect(highValue({ currency: "USD", totalAmount: "10" })).toBe(false);
    expect(highValue({ currency: "USD", totalAmount: "10.01" })).toBe(true);
    expect(highValue({ currency: "EUR", totalAmount: "1" })).toBe(true);
  });
  it("isolates grants by session and refuses local grants under strict policy", async () => {
    const req: any = { user: { id: 1, sessionId: "one" } };
    await setFinanceGrant(req, Date.now() + 60000);
    expect(await hasFinanceGrant(req)).toBe(true);
    expect(await hasFinanceGrant({ user: { id: 1, sessionId: "two" } } as any)).toBe(false);
    vi.stubEnv("FINANCE_GRANT_REQUIRE_REDIS","true");
    expect(await hasFinanceGrant(req)).toBe(false);
    await expect(setFinanceGrant(req, Date.now() + 60000)).rejects.toThrow();
  });
});
