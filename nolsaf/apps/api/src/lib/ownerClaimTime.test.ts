import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: { auditLog: { findMany: vi.fn(), create: vi.fn() }, invoice: { findMany: vi.fn(), findFirst: vi.fn() } },
  notifyAdmins: vi.fn(async () => {}),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: m.prisma }));
vi.mock("./notifications.js", () => ({ notifyAdmins: m.notifyAdmins }));
import { alertOverdueOwnerClaims, ownerClaimTime, recordOwnerClaimSent } from "./ownerClaimTime.js";

const NOW = new Date("2026-12-27T12:00:00Z");
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);
const sent = (entityId: number, hours: number) => ({ action: "OWNER_CLAIM_SENT", entityId, createdAt: ago(hours) });
const told = (entityId: number) => ({ action: "OWNER_CLAIM_OVERDUE_ALERTED", entityId, createdAt: ago(0) });

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.invoice.findFirst.mockImplementation(async ({ where }: any) => ({ id: where.id, invoiceNumber: `OINV-${where.id}`, status: "REQUESTED", total: 1_800_000, netPayable: null, owner: { name: "Neema", fullName: null } }));
});

describe("owner claim time", () => {
  it("records the sent time inside the sending transaction, kept as a money record", async () => {
    const tx = { auditLog: { create: vi.fn() } };
    await recordOwnerClaimSent(tx as any, 5, 9, NOW);
    expect(tx.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ actorId: 5, action: "OWNER_CLAIM_SENT", entityId: 9, createdAt: NOW, retentionClass: "FINANCIAL" }) });
    expect(m.prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it("is late from 5 hours on, only while the claim is open", async () => {
    m.prisma.auditLog.findMany.mockResolvedValue([sent(1, 4.99)]);
    expect((await ownerClaimTime(1, "REQUESTED", NOW)).late).toBe(false);
    m.prisma.auditLog.findMany.mockResolvedValue([sent(1, 5), told(1)]);
    expect(await ownerClaimTime(1, "APPROVED", NOW)).toEqual({ sentAt: ago(5), late: true, nolsafAlerted: true });
    expect((await ownerClaimTime(1, "PAID", NOW)).late).toBe(false);
    expect((await ownerClaimTime(1, "REJECTED", NOW)).late).toBe(false);
  });

  it("never calls a claim late when its sent time is unknown", async () => {
    m.prisma.auditLog.findMany.mockResolvedValue([]);
    expect(await ownerClaimTime(1, "REQUESTED", NOW)).toEqual({ sentAt: null, late: false, nolsafAlerted: false });
  });

  it("alerts once for each claim past 5 hours", async () => {
    m.prisma.invoice.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
    m.prisma.auditLog.findMany.mockResolvedValue([sent(1, 6), sent(2, 4), sent(3, 30), told(3)]);
    expect(await alertOverdueOwnerClaims(NOW)).toBe(1);
    expect(m.notifyAdmins).toHaveBeenCalledTimes(1);
    expect(m.notifyAdmins).toHaveBeenCalledWith("owner_payout_claim_overdue", expect.objectContaining({ invoiceId: 1, hoursWaiting: 6, amountText: "TZS 1,800,000", waitingFor: "the stay to be checked" }));
    expect(m.prisma.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it("stays quiet when the claim was paid a moment ago", async () => {
    m.prisma.invoice.findMany.mockResolvedValue([{ id: 1 }]);
    m.prisma.auditLog.findMany.mockResolvedValue([sent(1, 6)]);
    m.prisma.invoice.findFirst.mockResolvedValue(null);
    expect(await alertOverdueOwnerClaims(NOW)).toBe(0);
    expect(m.notifyAdmins).not.toHaveBeenCalled();
  });
});
