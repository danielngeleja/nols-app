import { describe, expect, it, vi } from "vitest";
vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));
process.env.JWT_SECRET ||= "test-secret-for-audit-book-0123456789";
import { auditArea, auditBook, auditBookRows } from "./auditLogBook.js";
import { auditFacts } from "../lib/auditFacts.js";

const now = new Date("2026-12-24T18:00:00Z"), at = (days: number, ms = 0) => new Date(now.getTime() - days * 86_400_000 + ms);
const admin = [
  { id: 1, adminId: 52, targetUserId: null, action: "PROPERTY_APPROVE", details: { title: "Hotel A", propertyId: 5, fromStatus: "PENDING", toStatus: "APPROVED" }, createdAt: at(1) },
  { id: 2, adminId: 52, targetUserId: null, action: "INVOICE_MARK_PAID", details: { note: "sent" }, createdAt: at(2) },
  { id: 3, adminId: null, targetUserId: 9, action: "SUSPEND_DRIVER", details: "late three times", createdAt: at(3) },
];
const log = [
  { id: 10n, actorId: 52, actorRole: "ADMIN", action: "INVOICE_MARK_PAID", entity: "INVOICE", entityId: 4, beforeJson: { status: "APPROVED" }, afterJson: { status: "PAID", token: "abc123" }, ip: "10.0.0.1", ua: "Mozilla/5.0 (Windows NT 10.0) Chrome/120", rowHash: "h", createdAt: at(2, 200) },
  { id: 11n, actorId: 7, actorRole: "OWNER:IMP", action: "PROPERTY_UPDATE", entity: "PROPERTY", entityId: 5, afterJson: { supportAdminId: 53 }, createdAt: at(0) },
  { id: 12n, actorId: 53, actorRole: "ADMIN", action: "USER_LOGIN", entity: "user:53", createdAt: at(0) },
];
/** Honours the ids asked for, and the light first read. */
const pick = (rows: any[]) => vi.fn(async ({ where, select }: any) => rows.filter((row) => !where.id || where.id.in.includes(row.id)).filter((row) => !where.createdAt || row.createdAt >= where.createdAt.gte).map((row) => Object.fromEntries(Object.keys(select).map((key) => [key, row[key] ?? null]))));
const db = () => ({ adminAudit: { findMany: pick(admin) }, auditLog: { findMany: pick(log) }, property: { findMany: async () => [{ id: 5, title: "Hotel A" }] }, agent: { findMany: async () => [] }, user: { findMany: async ({ where }: any) => [{ id: 52, name: "Asha", role: "ADMIN" }, { id: 53, name: "Juma", role: "ADMIN" }, { id: 7, name: "Owner X", role: "OWNER" }, { id: 9, name: "Driver Y", role: "DRIVER" }].filter((one) => where.id.in.includes(one.id)) } });
const book = (ask: any = {}) => auditBook(db(), 53, { size: 10, ...ask }, now);

describe("the audit log", () => {
  it("reads both tables as one trail and shows work saved in both only once", async () => {
    const all = await book();
    expect(all.found).toBe(5);
    expect(all.items.map((one) => one.action)).toEqual(["PROPERTY_UPDATE", "USER_LOGIN", "PROPERTY_APPROVE", "INVOICE_MARK_PAID", "SUSPEND_DRIVER"]);
    expect(all.items[3]).toMatchObject({ sealed: true, by: { name: "Asha" }, area: "money", ip: "10.0.0.1" });
    expect(all.items[3].facts).toEqual(expect.arrayContaining([{ label: "Status", was: "Approved", now: "Paid" }, { label: "Note", was: null, now: "sent" }, { label: "Token", was: null, now: "Hidden" }]));
  });
  it("names the admin behind a support session, not the owner", async () => {
    expect((await book()).items[0]).toMatchObject({ support: true, by: { me: true }, subject: { kind: "owner", name: "Owner X" } });
  });
  it("filters by area, person, day and words, and fills every day of the graph", async () => {
    expect((await book({ area: "money" })).found).toBe(1);
    const all = await book({ period: "week" }), asha = all.people.find((one) => one.name === "Asha")!;
    expect(all.bars).toHaveLength(7);
    expect(all.bars.at(-1)).toEqual({ key: "2026-12-24", count: 2 });
    expect((await book({ who: asha.ref })).found).toBe(2);
    expect((await book({ who: "system" })).items[0]).toMatchObject({ by: null, action: "SUSPEND_DRIVER" });
    expect((await book({ day: "2026-12-23" })).found).toBe(1);
    expect((await book({ q: "hotel a" })).found).toBe(1);
    expect((await book({ q: "driver y" })).found).toBe(1);
    // A hidden value cannot be found by guessing it.
    expect((await book({ q: "abc123" })).found).toBe(0);
  });
  it("counts the year by month", async () => {
    expect((await book({ period: "year" })).bars.at(-1)).toEqual({ key: "2026-12", count: 5 });
  });
  it("sends no row number and no secret, on the page or in the file", async () => {
    const text = JSON.stringify([await book(), await auditBookRows(db(), 53, { size: 10 }, now)]);
    expect(text).not.toMatch(/"id"|adminId|AdminId|propertyId|abc123/);
  });
});

it("turns saved details into plain words without contacts, links or keys", () => {
  const facts = auditFacts({ details: { reason: "Call +255700000123 or a.person@example.test at https://x.test/doc?token=1", impactKey: "problem:1", ownerId: 4, locationVerified: false, at: "2026-12-24T18:00:00.000Z", amount: 813234, rooms: [{ a: 1 }] } });
  expect(JSON.stringify(facts)).not.toMatch(/700000|a\.person|x\.test|problem|ownerId/i);
  expect(facts).toEqual(expect.arrayContaining([{ label: "Location verified", was: null, now: "No" }, { label: "Amount", was: null, now: "813,234" }, { label: "At", was: null, now: "24 Dec 2026, 21:00" }, { label: "Rooms", was: null, now: "1 item" }]));
});
it("puts each action where an auditor would look", () => {
  expect(["LONG_STAY_TENANT_ID_VIEW", "ADMIN_USER_PROMOTED_TO_ADMIN", "OWNER_IMPERSONATE_ISSUE", "NRMS_PAYMENT_TOKEN_VOID", "SALES_PARTNER_SUSPEND", "PROPERTY_REJECT", "TRUST_VERIFICATION_REVIEW", "KYC_REJECT"].map(auditArea)).toEqual(["taken", "access", "access", "money", "sales", "places", "rest", "people"]);
});
