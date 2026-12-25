import { beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({ findMany: vi.fn(), createMany: vi.fn(), updateMany: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { adminWorkItem: db } }));
import {
  deadlineFrom,
  isActionableOwnerPayout,
  isActionOverdue,
  normalizeSeverity,
  slaTargetFor,
  sortActionItems,
  actionPage,
  type ActionCenterItem,
} from "../lib/adminActionCenter";
import { retryAdminWorkItemWrite, synchronizeAdminWorkItems } from "../lib/adminSlaWorkItems";

const now = new Date("2026-08-01T12:00:00.000Z");

function item(overrides: Partial<ActionCenterItem>): ActionCenterItem {
  return {
    id: "one",
    category: "PAYMENTS",
    severity: "MEDIUM",
    title: "Review",
    summary: "Review item",
    subject: "Subject",
    sourceType: "TEST",
    sourceId: "1",
    createdAt: "2026-08-01T08:00:00.000Z",
    dueAt: null,
    detailHref: "/admin",
    actionLabel: "Review",
    exposure: null,
    ...overrides,
  };
}

function workflow(overrides: Partial<NonNullable<ActionCenterItem["workflow"]>> = {}): NonNullable<ActionCenterItem["workflow"]> {
  return {
    id: 1,
    status: "OPEN",
    assignedTo: null,
    resolvedAt: null,
    resolutionNote: null,
    ...overrides,
  };
}

describe("admin action center helpers", () => {
  it("never treats an unpaid guest checkout attempt as an owner payout", () => {
    expect(isActionableOwnerPayout(
      { invoiceNumber: "INV-2026-001", status: "PROCESSING", netPayable: 80_000 },
      undefined,
    )).toBe(false);
    expect(isActionableOwnerPayout(
      { invoiceNumber: "OINV-2026-001", status: "APPROVED", netPayable: 80_000 },
      undefined,
    )).toBe(false);
    expect(isActionableOwnerPayout(
      { invoiceNumber: "OINV-2026-001", status: "APPROVED", netPayable: 80_000 },
      { confirmedTzs: 79_999, hasOtherCurrency: false },
    )).toBe(false);
  });

  it("shows only funded owner claims awaiting payout", () => {
    const funded = { confirmedTzs: 100_000, hasOtherCurrency: false };
    expect(isActionableOwnerPayout(
      { invoiceNumber: "OINV-2026-001", status: "APPROVED", netPayable: 80_000 }, funded,
    )).toBe(true);
    expect(isActionableOwnerPayout(
      { invoiceNumber: "OINV-2026-001", status: "PROCESSING", netPayable: 80_000 }, funded,
    )).toBe(true);
    expect(isActionableOwnerPayout(
      { invoiceNumber: "OINV-2026-001", status: "PROCESSING", netPayable: null }, funded,
    )).toBe(false);
    expect(isActionableOwnerPayout(
      { invoiceNumber: "OINV-2026-001", status: "PAID", netPayable: 80_000 }, funded,
    )).toBe(false);
    expect(isActionableOwnerPayout(
      { invoiceNumber: "OINV-2026-001", status: "APPROVED", netPayable: 80_000 },
      { confirmedTzs: 100_000, hasOtherCurrency: true },
    )).toBe(false);
  });

  it("detects deadlines and overdue work deterministically", () => {
    const dueAt = deadlineFrom(new Date("2026-08-01T08:00:00.000Z"), 2);
    expect(dueAt.toISOString()).toBe("2026-08-01T10:00:00.000Z");
    expect(isActionOverdue(item({ dueAt: dueAt.toISOString() }), now)).toBe(true);
  });

  it("orders severity before deadline", () => {
    const sorted = sortActionItems([
      item({ id: "medium-overdue", dueAt: "2026-08-01T10:00:00.000Z" }),
      item({ id: "critical", severity: "CRITICAL", dueAt: "2026-08-02T10:00:00.000Z" }),
      item({ id: "high", severity: "HIGH" }),
    ], now);
    expect(sorted.map((entry) => entry.id)).toEqual(["critical", "high", "medium-overdue"]);
  });

  it("groups open work by what is wrong and counts money still owed only", () => {
    const page = actionPage([
      item({ id: "a", title: "Refund to send", severity: "HIGH", dueAt: "2026-08-01T10:00:00.000Z", exposure: { amount: 50_000, currency: "TZS" }, workflow: workflow({ assignedTo: { id: 8, name: "One" } }) }),
      item({ id: "b", title: "Refund to send", severity: "HIGH", exposure: { amount: 25_000, currency: "TZS" } }),
      item({ id: "c", title: "Refund to send", exposure: { amount: 1_400_000, currency: "TZS" }, workflow: workflow({ status: "RESOLVED", resolvedAt: now.toISOString() }) }),
      item({ id: "d", title: "Property to approve" }),
    ], { view: "", kind: "", q: "", page: 1, size: 10, me: 8 }, now);
    expect(page).toMatchObject({ open: 3, late: 1, mine: 1, money: { TZS: 75_000 }, found: 3 });
    expect(page.kinds).toEqual([{ title: "Refund to send", category: "PAYMENTS", count: 2, late: 1 }, { title: "Property to approve", category: "PAYMENTS", count: 1, late: 0 }]);
  });

  it("answers mine, closed, one kind, search and pages, and never sends a record number", () => {
    const many = Array.from({ length: 27 }, (_, i) => item({ id: String(i), sourceId: `secret-${i}`, title: i % 2 ? "Odd" : "Even", subject: `Guest ${i}` }));
    const ask = { view: "", kind: "", q: "", page: 1, size: 10, me: 8 };
    expect(actionPage(many, { ...ask, page: 9 }, now)).toMatchObject({ page: 3, found: 27 });
    expect(actionPage(many, { ...ask, kind: "Odd" }, now).found).toBe(13);
    expect(actionPage(many, { ...ask, q: "guest 26" }, now).found).toBe(1);
    expect(actionPage(many, { ...ask, view: "mine" }, now).found).toBe(0);
    expect(actionPage([item({ workflow: workflow({ status: "RESOLVED", resolvedAt: now.toISOString() }) })], { ...ask, view: "closed" }, now).found).toBe(1);
    expect(JSON.stringify(actionPage(many, ask, now))).not.toContain("secret-");
  });

  it("normalizes external severity labels", () => {
    expect(normalizeSeverity("ERROR")).toBe("CRITICAL");
    expect(normalizeSeverity("warning")).toBe("MEDIUM");
    expect(normalizeSeverity("unknown", "LOW")).toBe("LOW");
  });

  it("uses progressively tighter SLA targets for higher severity", () => {
    expect(slaTargetFor("CRITICAL")).toEqual({ responseMinutes: 15, resolutionMinutes: 60 });
    expect(slaTargetFor("HIGH")).toEqual({ responseMinutes: 60, resolutionMinutes: 240 });
    expect(slaTargetFor("MEDIUM")).toEqual({ responseMinutes: 240, resolutionMinutes: 1440 });
    expect(slaTargetFor("LOW")).toEqual({ responseMinutes: 1440, resolutionMinutes: 4320 });
  });

  it("retries Prisma write conflicts and then succeeds", async () => {
    let attempts = 0;
    const result = await retryAdminWorkItemWrite(async () => {
      attempts += 1;
      if (attempts < 3) throw Object.assign(new Error("write conflict"), { code: "P2034" });
      return "created";
    }, { maxAttempts: 4, baseDelayMs: 0 });

    expect(result).toBe("created");
    expect(attempts).toBe(3);
  });

  it("does not retry non-conflict database errors", async () => {
    let attempts = 0;
    await expect(retryAdminWorkItemWrite(async () => {
      attempts += 1;
      throw Object.assign(new Error("invalid query"), { code: "P2009" });
    }, { maxAttempts: 4, baseDelayMs: 0 })).rejects.toThrow("invalid query");
    expect(attempts).toBe(1);
  });
});

describe("work follows its record", () => {
  const old = new Date(now.getTime() - 3_600_000);
  const row = (over: any) => ({ id: 1, sourceType: "CANCELLATION_REQUEST", sourceId: "1", category: "CANCELLATIONS", status: "OPEN", resolvedById: null, lastObservedAt: old, openedAt: old, ...over });
  const run = async (stored: any[], active: ActionCenterItem[], read = ["CANCELLATION_REQUEST", "BOOKING_HEALTH"]) => {
    db.findMany.mockImplementation(async (ask: any) => (ask.select?.resolvedById ? stored : ask.select ? active : []));
    await synchronizeAdminWorkItems(active, read, now);
    return db.updateMany.mock.calls.map(([call]) => call).filter((call: any) => call.where.id);
  };
  beforeEach(() => { vi.clearAllMocks(); db.updateMany.mockResolvedValue({ count: 1 }); });

  it("closes work whose record is finished", async () => {
    const [call] = await run([row({})], []) as any[];
    expect(call).toMatchObject({ where: { id: { in: [1] } }, data: { status: "RESOLVED", resolvedById: null, retentionClass: "FINANCIAL" } });
  });
  it("closes nothing that was added a moment ago", async () => {
    expect(await run([row({ lastObservedAt: now })], [])).toEqual([]);
  });
  it("brings back a refund somebody closed before it was sent", async () => {
    const [call] = await run([row({ status: "RESOLVED", resolvedById: 7 })], [item({ sourceType: "CANCELLATION_REQUEST", sourceId: "1" })]) as any[];
    expect(call).toMatchObject({ where: { id: { in: [1] } }, data: { status: "OPEN", resolvedAt: null } });
  });
  it("keeps a booking check closed when a person reviewed it", async () => {
    const check = { sourceType: "BOOKING_HEALTH", sourceId: "stays:1:PAID_NOT_CONFIRMED" };
    expect(await run([row({ ...check, status: "RESOLVED", resolvedById: 7 })], [item(check)])).toEqual([]);
    expect(await run([row({ ...check, status: "RESOLVED" })], [item(check)])).toHaveLength(1);
  });
});
