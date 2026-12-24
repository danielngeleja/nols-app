import { describe, expect, it, vi } from "vitest";
import { activityDetails, recentAdminActivity } from "./adminActivityFeed.js";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));
process.env.JWT_SECRET ||= "test-secret-for-activity-feed-0123456789";

const at = new Date("2026-12-24T15:10:00Z");
const fake = (rows: any[]) => ({
  adminAudit: { findMany: vi.fn(async () => rows.map((row, i) => ({ id: i + 1, ...row }))) },
  auditLog: { findMany: vi.fn(async (): Promise<any[]> => []) },
  property: { findMany: vi.fn(async () => [{ id: 5, title: "Hotel A" }]) },
  user: { findMany: vi.fn(async () => [{ id: 1, name: "Admin One", role: "ADMIN" }, { id: 2, fullName: "Admin Two", role: "ADMIN" }, { id: 9, name: "Driver", role: "DRIVER" }, { id: 8, name: "Guide", role: "AGENT" }]) },
  agent: { findMany: vi.fn(async () => [{ id: 80, userId: 8 }]) },
});

describe("admin activity feed", () => {
  it("reads details saved in any shape", () => {
    expect(activityDetails('{"propertyId":5}')).toEqual({ propertyId: 5 });
    expect(activityDetails("Submitted operator profile approved")).toEqual({});
    expect(activityDetails(null)).toEqual({});
  });
  it("names the admin and the record, and never sends row ids or details", async () => {
    const items = await recentAdminActivity(fake([
      { adminId: 1, targetUserId: null, action: "PROPERTY_APPROVE", details: { propertyId: 5, secret: "x" }, createdAt: at },
      { adminId: 2, targetUserId: null, action: "PROPERTY_REJECT", details: { propertyId: 77 }, createdAt: at },
      { adminId: 1, targetUserId: 9, action: "SUSPEND_DRIVER", details: "late", createdAt: at },
      { adminId: null, targetUserId: 8, action: "APPROVE_OPERATOR_PROFILE", details: "ok", createdAt: at },
      { adminId: 1, targetUserId: null, action: "REPORT_PRINT", details: null, createdAt: at },
    ]), 1, 8);
    expect(items[0]).toMatchObject({ by: { me: true, name: null }, subject: { kind: "property", name: "Hotel A" } });
    expect(items[0].subject?.ref).toBeTruthy();
    expect(items[1]).toMatchObject({ by: { me: false, name: "Admin Two" }, subject: { kind: "property", ref: null, name: null } });
    expect(items[2].subject).toMatchObject({ kind: "driver", name: "Driver" });
    expect(items[3]).toMatchObject({ by: null, subject: { kind: "agent", name: "Guide" } });
    expect(items[4].subject).toBeNull();
    expect(JSON.stringify(items)).not.toMatch(/secret|"id"|adminId|propertyId/);
  });
  it("asks for nothing more when the log is empty", async () => {
    const db = fake([]);
    expect(await recentAdminActivity(db, 1, 8)).toEqual([]);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });
});
