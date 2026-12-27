import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildOperatorActivityPlan } from "./operatorActivityPlan.js";

describe("shared operator activity identifiers", () => {
  it("keeps the exact web parser so existing saved checklist keys work in the app", () => {
    const web = readFileSync(resolve(__dirname, "../../../web/app/account/agent/bookings/page.tsx"), "utf8").replace(/\r\n/g, "\n");
    const own = readFileSync(resolve(__dirname, "operatorActivityPlan.ts"), "utf8").replace(/\r\n/g, "\n");
    const parser = web.slice(web.indexOf("type ActivityPeriod ="), web.indexOf("function formatMilestoneTime(")).replace(/BookingItem/g, "ActivityPlanSource").replace("function getActivityPlan(", "export function buildOperatorActivityPlan(");
    expect(own.slice(own.indexOf("type ActivityPeriod =")).trimEnd()).toBe(parser.trimEnd());
  });
  it("uses the agreed itinerary ahead of the package snapshot", () => {
    const plan = buildOperatorActivityPlan({ metadata: { agreedPlan: { itinerary: [{ day: 2, title: "Game drive", timeline: [{ time: "07:00", endTime: "09:00", label: "Morning drive" }] }] } }, packageSnapshot: { itinerary: [{ day: 1, timeline: [{ label: "Old package" }] }] } });
    expect(plan[0].items[0]).toMatchObject({ id: "d2-1-07-00-09-00-morning-drive", label: "Morning drive", timeLabel: "07:00 - 09:00" });
  });
  it("preserves distinct task IDs for repeated services and never inserts example activities", () => {
    expect(buildOperatorActivityPlan({})).toEqual([]);
    const plan = buildOperatorActivityPlan({ packageSnapshot: { itinerary: [{ day: 1, timeline: [{ label: "Transfer" }, { label: "Transfer" }] }, { day: 2, timeline: [{ label: "Transfer" }] }] } });
    expect(new Set(plan.flatMap(day => day.items.map(item => item.id))).size).toBe(3);
  });
  it("retains legacy timed plan IDs used by web", () => {
    const plan = buildOperatorActivityPlan({ plannedActivities: "DAY 1: Arrival\n08:00 Breakfast\n10:00 - 11:00 Transfer\nDAY 2: Safari\n06:00 Game drive" });
    expect(plan.map(day => day.items.map(item => item.id))).toEqual([["d1-1-08-00-breakfast", "d1-2-10-00-11-00-transfer"], ["d2-1-06-00-game-drive"]]);
  });
});
