import express from "express";
import request from "supertest";
import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ rows: [] as any[], notification: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() } }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { notification: h.notification } }));
vi.mock("../middleware/auth.js", () => ({ requireAuth: (req: any, _res: any, next: any) => { req.user = { id: 7, role: "AGENT" }; next(); }, requireRole: () => (_q: any, _s: any, next: any) => next() }));
vi.mock("../middleware/rateLimit.js", () => ({ limitAgentPortalRead: (_q: any, _s: any, next: any) => next() }));
import router from "../routes/agent.notifications.js";
type Truth = boolean | null;
const and = (values: Truth[]): Truth => values.includes(false) ? false : values.includes(null) ? null : true;
const or = (values: Truth[]): Truth => values.includes(true) ? true : values.includes(null) ? null : false;
/** Keep JSON missing-path comparisons unknown, as in SQL, rather than hiding scope bugs. */
function matches(row: any, where: any): Truth {
  return and(Object.entries(where).map(([key, value]: [string, any]): Truth => {
    if (key === "AND") return and((Array.isArray(value) ? value : [value]).map(rule => matches(row, rule)));
    if (key === "OR") return or(value.map((rule: any) => matches(row, rule)));
    if (key === "NOT") { const result = matches(row, value); return result == null ? null : !result; }
    if (key === "meta") { const field = value.path.slice(2), actual = row.meta?.[field]; if (actual == null) return null; if ("equals" in value) return actual === value.equals; if ("string_starts_with" in value) return typeof actual === "string" && actual.startsWith(value.string_starts_with); if ("gt" in value) return typeof actual === "number" && actual > value.gt; throw new Error("Unknown JSON predicate"); }
    if (value === null) return row[key] == null;
    if (typeof value === "object" && value && "in" in value) return value.in.includes(row[key]);
    return row[key] === value;
  }));
}
const notice = (id: number, type: string, kind: string, extra = {}) => ({ id, userId: 7, ownerId: null, type, title: kind, body: "Saved update", unread: true, createdAt: new Date("2026-12-12T10:00:00Z"), meta: { notificationKind: kind, ...extra } });
beforeEach(() => {
  vi.clearAllMocks();
  h.rows = [notice(1, "agent", "agent_tour_booking_paid", { tourBookingId: 9 }), notice(2, "system", "property_approved", { propertyId: 5 }), { ...notice(3, "system", "property_submitted"), ownerId: 7 }, notice(4, "system", "nrms_agent_booking_request"), notice(5, "agent", "agent_assignment_assigned"), { ...notice(6, "cancellation", ""), meta: { kind: "EVIDENCE_REQUESTED", tourBookingId: 9, caseId: 12, bookingCode: "TOURABC" } }, { ...notice(7, "agent", "agent_profile_approved"), userId: 99 }, notice(8, "agent", "agent_payout_approved", { tourBookingId: 9, bookingCode: "TOURABC" })];
  h.notification.findFirst.mockImplementation(async ({ where }) => h.rows.find(row => matches(row, where) === true) || null);
  h.notification.findMany.mockImplementation(async ({ where, skip, take }) => h.rows.filter(row => matches(row, where) === true).slice(skip, skip + take));
  h.notification.count.mockImplementation(async ({ where }) => h.rows.filter(row => matches(row, where) === true).length);
  h.notification.updateMany.mockImplementation(async ({ where, data }) => { const rows = h.rows.filter(row => matches(row, where) === true); rows.forEach(row => Object.assign(row, data)); return { count: rows.length }; });
  h.notification.deleteMany.mockImplementation(async ({ where }) => { const rows = h.rows.filter(row => matches(row, where) === true); h.rows = h.rows.filter(row => !rows.includes(row)); return { count: rows.length }; });
});
function app() { const a = express(); a.use(express.json()); a.use("/api/agent/notifications", router); return a; }
it("filters owner, NRMS, retired assignment and other-user records before pagination and unread counts", async () => {
  const response = await request(app()).get("/api/agent/notifications?tab=unread&page=1&pageSize=2");
  expect(response.status).toBe(200); expect(response.body.items.map((row: any) => row.id)).toEqual([1, 6]); expect(response.body.total).toBe(3); expect(response.body.totalUnread).toBe(3);
  expect(response.body.items[0].meta.operatorShortcut).toMatchObject({ kind: "booking", section: "tasks" });
  expect(response.body.items[1].meta.operatorShortcut).toMatchObject({ kind: "booking", section: "cases", caseId: 12 });
});
it("marks only operator updates read, leaving property-owner notifications untouched", async () => {
  expect((await request(app()).post("/api/agent/notifications/2/mark-read")).status).toBe(404);
  expect((await request(app()).post("/api/agent/notifications/mark-all-read")).body.updated).toBe(3);
  expect(h.rows.find(row => row.id === 2).unread).toBe(true); expect(h.rows.find(row => row.id === 5).unread).toBe(true);
  expect((await request(app()).get("/api/agent/notifications?tab=unread")).body.totalUnread).toBe(0);
});
it("limits both single and bulk deletion to the same tour inbox scope", async () => {
  h.rows.forEach(row => { row.unread = false; });
  expect((await request(app()).delete("/api/agent/notifications/2")).status).toBe(404);
  expect((await request(app()).delete("/api/agent/notifications/read")).body.deleted).toBe(3);
  expect(h.rows.map(row => row.id)).toEqual([2, 3, 4, 5, 7]);
});
it("returns an unavailable inbox rather than an invented empty success when the database fails", async () => {
  h.notification.findMany.mockRejectedValueOnce(new Error("Database unavailable"));
  expect((await request(app()).get("/api/agent/notifications")).status).toBe(503);
});
it("keeps NoLSAF's role-addressed operator messages without admitting owner broadcasts", async () => {
  h.rows.push(notice(9, "system", "admin_message", { recipientRole: "AGENT" }), notice(10, "system", "admin_message", { recipientRole: "OWNER", href: "/owner/properties" }));
  const response = await request(app()).get("/api/agent/notifications?tab=unread");
  expect(response.body.items.map((row: any) => row.id)).toEqual([1, 6, 8, 9]);
  expect(response.body.totalUnread).toBe(4);
});

it("resolves a device notification by ID only inside the current operator inbox scope",async()=>{
 const found=await request(app()).get("/api/agent/notifications/6");expect(found.status).toBe(200);expect(found.body.item.meta.operatorShortcut).toMatchObject({kind:"booking",section:"cases",caseId:12});
 for(const id of [2,3,4,5,7])expect((await request(app()).get(`/api/agent/notifications/${id}`)).status).toBe(404);
});
