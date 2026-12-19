import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  NOT_SECURITY_EVENTS,
  SECURITY_ACTION_PATTERN,
  SECURITY_EVENTS,
  securityActionsIn,
  securityEvent,
} from "./eventRegistry.js";

const SRC = path.resolve(__dirname, "../..");
// audit(req, "ACTION", ...), auditOrThrow(tx, req, "ACTION", ...), recorded(req, "ACTION", ...)
// (Security Centre helper), or `action: "ACTION"` in an audit row.
const ACTION_LITERAL =
  /(?:(?:audit(?:OrThrow)?|recorded)\(\s*(?:[\w.]+\s*(?:as\s+\w+\s*)?,\s*){1,2}|action\s*:\s*)["']([A-Z][A-Z0-9_]{3,79})["']/g;

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "testing" || entry.name === "node_modules") continue;
      sourceFiles(full, out);
    } else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") && !entry.name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

function auditedActions(): Set<string> {
  const found = new Set<string>();
  for (const file of sourceFiles(SRC)) {
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(ACTION_LITERAL)) found.add(m[1]);
  }
  return found;
}

describe("security event registry", () => {
  const actions = auditedActions();

  it("finds the audit actions in the source (scanner sanity check)", () => {
    expect(actions.size).toBeGreaterThan(200);
    expect(actions.has("USER_LOGIN")).toBe(true);
  });

  it("every security-looking audit action is registered or exempted with a reason", () => {
    const unclassified = [...actions]
      .filter((a) => SECURITY_ACTION_PATTERN.test(a))
      .filter((a) => !SECURITY_EVENTS[a] && !NOT_SECURITY_EVENTS[a])
      .sort();
    expect(unclassified, "Add these to SECURITY_EVENTS or NOT_SECURITY_EVENTS in eventRegistry.ts").toEqual([]);
  });

  it("no action is both registered and exempted", () => {
    expect(Object.keys(NOT_SECURITY_EVENTS).filter((a) => SECURITY_EVENTS[a])).toEqual([]);
    for (const reason of Object.values(NOT_SECURITY_EVENTS)) expect(reason.length).toBeGreaterThan(10);
  });

  it("registry entries that no longer appear in the source are reported, not silently kept", () => {
    // Actions written via template strings or helpers are not visible to the
    // scanner; list them here explicitly when they are added.
    const writtenIndirectly = new Set<string>([
      // lib/security/incidents.ts transitionIncident picks one of these by status.
      "SECURITY_INCIDENT_ACKNOWLEDGED",
      "SECURITY_INCIDENT_RESOLVED",
      // lib/security/auditAnchor.ts picks one by whether an outside copy failed.
      "AUDIT_CHAIN_ANCHORED",
      "AUDIT_CHAIN_ANCHOR_FAILED",
      // lib/security/externalFeed.ts picks these by event shape.
      "EXTERNAL_AWS_ROOT_SIGNIN",
      "EXTERNAL_AWS_CONSOLE_SIGNIN",
      "EXTERNAL_AWS_PORT_OPENED",
      "EXTERNAL_AWS_NETWORK_CHANGE",
      "EXTERNAL_AWS_ENV_CHANGE",
      "EXTERNAL_AWS_DEPLOY_CHANGE",
    ]);
    const stale = Object.keys(SECURITY_EVENTS).filter((a) => !actions.has(a) && !writtenIndirectly.has(a));
    expect(stale).toEqual([]);
  });

  it("lookups", () => {
    expect(securityEvent("user_login")?.category).toBe("AUTH");
    expect(securityEvent("PROPERTY_APPROVE")).toBeNull();
    expect(securityActionsIn(["IMPERSONATION"])).toContain("IMPERSONATE_ISSUE");
  });
});
