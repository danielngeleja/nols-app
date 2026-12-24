import { describe, expect, it } from "vitest";
import { ago, alertStep, alertTitle, finishedBy, since, sortAlerts, type AdminAlert } from "./adminAlerts";

const now = Date.parse("2026-12-24T12:00:00Z");
const back = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
let id = 0;
const alert = (over: Partial<AdminAlert>, hours = 1): AdminAlert => ({ id: ++id, title: "T", createdAt: back(hours), unread: true, requiresAction: true, severity: "attention", ...over });

describe("admin alerts", () => {
  it("puts critical work first and counts a repeat once", () => {
    const sorted = sortAlerts([alert({ title: "Visit" }), alert({ title: "Errors", severity: "critical" }, 30), alert({ title: "Errors", severity: "critical" }, 1800)], now);
    expect(sorted.needs.map((g) => [g.latest.title, g.members.length])).toEqual([["Errors", 2], ["Visit", 1]]);
    expect(since(sorted.needs[0].oldest.createdAt, now)).toBe("75 days");
  });
  it("folds old work but never a critical one", () => {
    const sorted = sortAlerts([alert({ title: "Old" }, 24 * 9), alert({ title: "Old critical", severity: "critical" }, 24 * 9)], now);
    expect(sorted.needs.map((g) => g.latest.title)).toEqual(["Old critical"]);
    expect(sorted.older.map((g) => g.latest.title)).toEqual(["Old"]);
  });
  it("keeps read work open, and separates news from finished", () => {
    const sorted = sortAlerts([
      alert({ title: "Seen", unread: false, state: "open" }), alert({ title: "News", requiresAction: false }),
      alert({ title: "Read news", requiresAction: false, unread: false, state: "resolved" }), alert({ title: "Done", unread: false, state: "resolved", resolvedAt: back(0) }),
    ], now);
    expect([sorted.needs, sorted.news].map((list) => list.map((g) => g.latest.title))).toEqual([["Seen"], ["News"]]);
    expect(sorted.finished.map((g) => g.latest.title)).toEqual(["Done", "Read news"]);
  });
  it("words it plainly", () => {
    expect(ago(back(0), now)).toBe("just now");
    expect(alertTitle(alert({ kind: "observability_repeated_5xx" }))).toBe("Server errors keep coming back");
    expect(alertStep(alert({ kind: "observability_repeated_5xx" }), true)).toBe("See the errors");
    expect(alertStep(alert({ kind: "observability_repeated_5xx" }), false)).toBe("Open messages");
    expect(finishedBy(alert({ resolvedBy: "Asha", clearsAt: new Date(now + 5 * 86_400_000).toISOString() }), now)).toBe("Done by Asha. Leaves in 5 days.");
  });
});
