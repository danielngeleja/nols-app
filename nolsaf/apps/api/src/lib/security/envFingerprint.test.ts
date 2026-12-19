import { describe, it, expect } from "vitest";
import { valueTag, buildEnvFingerprint, diffFingerprint } from "./envFingerprint.js";

describe("valueTag", () => {
  it("is 'unset' for nothing", () => {
    expect(valueTag("")).toBe("unset");
    expect(valueTag(null)).toBe("unset");
    expect(valueTag("  ")).toBe("unset");
  });
  it("is stable, short, and not the value", () => {
    const t = valueTag("super-secret-value-abcdefg");
    expect(t).toBe(valueTag("super-secret-value-abcdefg"));
    expect(t).toHaveLength(16);
    expect(t).not.toContain("secret");
  });
  it("changes when the value changes, even at the same length", () => {
    // Rotating JWT_SECRET to another 32-char value: the old check only saw "set".
    const a = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const b = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    expect(valueTag(a)).not.toBe(valueTag(b));
  });
});

describe("buildEnvFingerprint", () => {
  it("tags each named variable", () => {
    const fp = buildEnvFingerprint({ JWT_SECRET: "x".repeat(40), SECURITY_ALERT_EMAIL: "a@b.c" } as any, ["JWT_SECRET", "SECURITY_ALERT_EMAIL", "MISSING"]);
    expect(fp.JWT_SECRET).toHaveLength(16);
    expect(fp.SECURITY_ALERT_EMAIL).toHaveLength(16);
    expect(fp.MISSING).toBe("unset");
  });
});

describe("diffFingerprint", () => {
  const base = buildEnvFingerprint({ JWT_SECRET: "a".repeat(40), SECURITY_ALERT_EMAIL: "ops@nolsaf.com" } as any, ["JWT_SECRET", "SECURITY_ALERT_EMAIL"]);

  it("has nothing to compare on the first run", () => {
    expect(diffFingerprint(null, base)).toEqual([]);
  });
  it("catches a rotated secret of the same strength (forge-tokens attack)", () => {
    const after = buildEnvFingerprint({ JWT_SECRET: "b".repeat(40), SECURITY_ALERT_EMAIL: "ops@nolsaf.com" } as any, ["JWT_SECRET", "SECURITY_ALERT_EMAIL"]);
    expect(diffFingerprint(base, after)).toEqual(["JWT_SECRET"]);
  });
  it("catches a redirected alert email (untracked before)", () => {
    const after = buildEnvFingerprint({ JWT_SECRET: "a".repeat(40), SECURITY_ALERT_EMAIL: "attacker@evil.test" } as any, ["JWT_SECRET", "SECURITY_ALERT_EMAIL"]);
    expect(diffFingerprint(base, after)).toEqual(["SECURITY_ALERT_EMAIL"]);
  });
  it("is quiet when nothing changed", () => {
    expect(diffFingerprint(base, { ...base })).toEqual([]);
  });
});
