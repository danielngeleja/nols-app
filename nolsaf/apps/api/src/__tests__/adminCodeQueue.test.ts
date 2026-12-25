import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => { const table = () => ({ findMany: vi.fn(), count: vi.fn(async () => 1), groupBy: vi.fn(async () => []) }); return { db: { bookingPaymentCase: table(), guestCodeRequest: table(), user: { findMany: vi.fn(async () => []) } } as any }; });
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../middleware/auth.js", () => ({ requireAuth: (_q: any, _s: any, next: any) => next(), requireRole: () => (_q: any, _s: any, next: any) => next(), blockImpersonated: (_q: any, _s: any, next: any) => next() }));
vi.mock("../middleware/financeGrant.js", () => ({ requireAdminFinanceGrant: (_q: any, _s: any, next: any) => next() }));
vi.mock("../lib/bookingPaymentCaseReference.js", () => ({ bookingPaymentCaseReference: (id: number) => `pc_${id}`, resolveBookingPaymentCaseReference: async () => null }));
vi.mock("../lib/adminBookingReference.js", () => ({ adminBookingReference: (id: number) => `bk_${id}` }));
vi.mock("../lib/bookingPaymentCaseDelivery.js", () => ({ deliverBookingCaseConfirmation: vi.fn() }));
vi.mock("../lib/bookingCodeService.js", () => ({ generateBookingCodeForBooking: vi.fn() }));
vi.mock("../lib/nolsafMarketplaceNrms.js", () => ({ confirmNoLsafBooking: vi.fn(), NoLsafInventoryConflictError: class extends Error {} }));
vi.mock("../lib/notifications.js", () => ({ notifyUser: vi.fn(), notifyAdmins: vi.fn(), notifyOwner: vi.fn() }));
vi.mock("../routes/webhooks.payments.js", () => ({ markInvoicePaid: vi.fn() }));
import router from "../routes/admin.codeQueue.js";

const app = express().use("/q", router), soon = new Date(Date.now() + 86_400_000);
const booking = (id: number, over: any = {}) => ({ id, status: "CONFIRMED", guestName: "Asha Demo", guestPhone: "+255712345678", totalAmount: "180000", checkIn: soon, checkOut: new Date(+soon + 86_400_000), user: null, invoices: [], code: { status: "ACTIVE", code: "SECRET99", codeVisible: "SECRET99" }, property: { title: "Bahari Lodge", owner: { fullName: "Juma Owner", phone: "+255700000000" } }, ...over });

describe("GET code queue", () => {
  beforeEach(() => {
    const rows = (all: any[]) => async ({ where, include }: any) => (include ? all.filter((r) => where.id.in.includes(r.id)) : all);
    h.db.bookingPaymentCase.findMany.mockImplementation(rows([{ id: 1, status: "OPEN", createdAt: new Date(1000), updatedAt: new Date(), booking: booking(11) }]));
    h.db.guestCodeRequest.findMany.mockImplementation(rows([{ id: 2, status: "UNREACHABLE", createdAt: new Date(500), booking: booking(12) }]));
  });
  it("joins both, longest wait first, without the code or a full phone", async () => {
    const res = await request(app).get("/q");
    expect(res.status).toBe(200);
    expect(res.body.items).toMatchObject([{ kind: "ASK", key: "2", stop: 3, why: "UNREACHABLE", owner: "Juma Owner", bookingRef: "bk_12" }, { kind: "CASE", key: "pc_1", stop: 3, why: "READY", amount: 180000 }]);
    expect(JSON.stringify(res.body)).not.toMatch(/SECRET99|712345678|700000000/);
  });
  it("refuses unknown tabs", async () => { expect((await request(app).get("/q?tab=X")).status).toBe(400); });
});
