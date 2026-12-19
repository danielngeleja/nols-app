import { describe, it, expect } from "vitest";
import { modeStrength, reconcileRuleModes, approvedModesFromAudit } from "./ruleConfigReconcile.js";

describe("modeStrength", () => {
  it("orders OFF < OBSERVE < ENFORCE", () => {
    expect(modeStrength("OFF")).toBeLessThan(modeStrength("OBSERVE"));
    expect(modeStrength("OBSERVE")).toBeLessThan(modeStrength("ENFORCE"));
  });
  it("treats missing or unknown as OBSERVE (the default)", () => {
    expect(modeStrength(null)).toBe(modeStrength("OBSERVE"));
    expect(modeStrength("nonsense")).toBe(modeStrength("OBSERVE"));
  });
});

describe("approvedModesFromAudit", () => {
  it("takes the newest change per rule (rows are newest first)", () => {
    const rows = [
      { entity: "security_rule:R1", afterJson: { after: { mode: "OFF" } } },   // newest
      { entity: "security_rule:R1", afterJson: { after: { mode: "ENFORCE" } } },
      { entity: "security_rule:R3", afterJson: { after: { mode: "ENFORCE" } } },
      { entity: "unrelated:x", afterJson: { after: { mode: "OFF" } } },
    ];
    const m = approvedModesFromAudit(rows);
    expect(m.get("R1")).toBe("OFF");
    expect(m.get("R3")).toBe("ENFORCE");
    expect(m.has("x")).toBe(false);
  });
});

describe("reconcileRuleModes", () => {
  it("flags a rule silently weakened below its approved mode (attack 3)", () => {
    const live = new Map([["R1", "OFF"]]);          // set OFF by a direct DB write
    const approved = new Map<string, string>();     // never changed in the app: default OBSERVE
    const out = reconcileRuleModes(["R1", "R3"], live, approved);
    expect(out).toEqual([{ ruleKey: "R1", live: "OFF", approved: "OBSERVE" }]);
  });

  it("flags a deleted ENFORCE row (live falls back to OBSERVE)", () => {
    const live = new Map<string, string>();         // row deleted
    const approved = new Map([["R3", "ENFORCE"]]);  // audit says it was set to ENFORCE
    const out = reconcileRuleModes(["R3"], live, approved);
    expect(out).toEqual([{ ruleKey: "R3", live: "OBSERVE", approved: "ENFORCE" }]);
  });

  it("does not flag a legitimate OFF that was approved in the app", () => {
    const live = new Map([["R1", "OFF"]]);
    const approved = new Map([["R1", "OFF"]]);
    expect(reconcileRuleModes(["R1"], live, approved)).toEqual([]);
  });

  it("does not flag a stored mode stronger than approved", () => {
    const live = new Map([["R1", "ENFORCE"]]);
    const approved = new Map([["R1", "OBSERVE"]]);
    expect(reconcileRuleModes(["R1"], live, approved)).toEqual([]);
  });

  it("is quiet when everything matches the defaults", () => {
    expect(reconcileRuleModes(["R1", "R3", "R5"], new Map(), new Map())).toEqual([]);
  });
});
