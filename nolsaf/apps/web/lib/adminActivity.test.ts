import { describe, expect, it } from "vitest";
import { activityHref, sayActivity, type AdminActivity } from "./adminActivity";

const row = (action: string, subject: AdminActivity["subject"] = null, by: AdminActivity["by"] = { me: true, name: null }): AdminActivity => ({ action, at: "2026-12-24T15:10:00Z", by, subject });
const say = (item: AdminActivity) => { const s = sayActivity(item); return [s.who, s.did, s.name].filter(Boolean).join(" "); };

describe("admin activity", () => {
  it("reads as a sentence", () => {
    const hotel = { kind: "property" as const, ref: "pr_x", name: "Hotel A" };
    expect(say(row("PROPERTY_APPROVE", hotel))).toBe("You approved Hotel A");
    expect(say(row("PROPERTY_REJECT", { ...hotel, ref: null, name: null }, { me: false, name: "Asha" }))).toBe("Asha rejected a property");
    expect(say(row("APPROVE_OPERATOR_PROFILE", { kind: "agent", ref: "ag_x", name: "Guide" }))).toBe("You approved Guide");
    expect(say(row("DRIVER_DOCUMENT_REJECT", { kind: "driver", ref: "dr_x", name: "Juma" }))).toBe("You rejected driver document, Juma");
    expect(say(row("UNSUSPEND_USER", { kind: "user", ref: "us_x", name: "Neema" }))).toBe("You restored Neema");
    expect(say(row("REPORT_PRINT"))).toBe("You printed a report");
    expect(say(row("KARIBU_SETTINGS_CHANGED", null, null))).toBe("NoLSAF changed karibu settings");
    expect(say(row("NRMS_FISCAL_SUSPEND"))).toBe("You suspended NRMS fiscal");
    expect(say(row("OWNER_IMPERSONATE_ISSUE", { kind: "owner", ref: null, name: null }))).toBe("You opened a support session for an account");
    expect(say(row("USER_LOGIN"))).toBe("You signed in");
  });
  it("links only when there is a reference", () => {
    expect(activityHref(row("X", { kind: "property", ref: "pr_x", name: null }))).toBe("/admin/properties/previews?previewId=pr_x");
    expect(activityHref(row("X", { kind: "driver", ref: "dr_x", name: null }))).toBe("/admin/drivers/file/dr_x");
    expect(activityHref(row("X", { kind: "property", ref: null, name: null }))).toBeNull();
  });
});
