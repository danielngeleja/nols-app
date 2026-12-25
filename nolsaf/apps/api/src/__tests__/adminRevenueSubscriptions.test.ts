import express from "express";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => Object.fromEntries(["invoice", "tourBooking", "transportPayout", "groupBooking", "tenancy", "eventHireBooking", "nrmsServicePayment"].map((name) => [name, { findMany: vi.fn() }])) as Record<string, { findMany: ReturnType<typeof vi.fn> }>);
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../lib/invoiceMoneyStageIndex.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/invoiceMoneyStageIndex.js")>()),
  loadOwnerInvoiceDisbursements: vi.fn(async () => new Map()),
}));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (_req: any, _res: any, next: any) => next(),
  requireRole: () => (_req: any, _res: any, next: any) => next(),
}));
vi.mock("../lib/fx.js", () => ({
  BASE_CURRENCY: "TZS",
  getFxRates: vi.fn(async () => ({ tzsPerUnit: { TZS: 1, USD: 2500 } })),
}));

const HOTEL = { id: 1, title: "Mixed hotel" };
const invoice = (id: number, status: string, commission: number, paidAt: string | null, issuedAt: string) => ({
  id, status, invoiceNumber: `INV-${id}`, total: commission * 10, commissionAmount: commission,
  paidAt: paidAt ? new Date(paidAt) : null, issuedAt: new Date(issuedAt), booking: { property: HOTEL },
});
const plan = (amount: number, currency: string, verifiedAt: Date, property: typeof HOTEL) => ({ amount, currency, verifiedAt, token: { statement: { account: { property } } } });

let app: express.Express;

beforeAll(async () => {
  const { default: router } = await import("../routes/admin.revenue.js");
  app = express();
  app.use("/api/admin/revenue", router);
});

beforeEach(() => {
  for (const table of Object.values(db)) table.findMany.mockReset().mockResolvedValue([]);
  db.invoice.findMany.mockResolvedValue([
    // Issued the day before, paid on the 29th in EAT: dated by payment.
    invoice(1, "PAID", 3000, "2026-09-29T08:00:00Z", "2026-09-28T08:00:00Z"),
    // Guest paid, owner is now claiming it: the commission is still earned.
    invoice(2, "REQUESTED", 1000, "2026-09-29T09:00:00Z", "2026-09-28T09:00:00Z"),
    // Guest has not paid yet: nothing earned.
    invoice(3, "PENDING", 9000, null, "2026-09-29T10:00:00Z"),
  ]);
});

describe("admin home income", () => {
  it("joins commission and NRMS plans by property, including NRMS-only properties", async () => {
    vi.useFakeTimers({ now: new Date("2026-10-02T08:00:00Z"), toFake: ["Date"] });
    const at = new Date("2026-09-29T08:00:00Z");
    db.nrmsServicePayment.findMany.mockResolvedValue([plan(10000, "TZS", at, HOTEL), plan(2, "USD", at, { id: 2, title: "NRMS-only hotel" })]);
    const { body } = await request(app).get("/api/admin/revenue/properties?top=2").expect(200);
    vi.useRealTimers();
    expect(body.map((row: any) => [row.label, row.income.stays, row.income.plans])).toEqual([["Mixed hotel", 4000, 10000], ["NRMS-only hotel", 0, 5000]]);
    // No database id is sent to the page.
    expect(JSON.stringify(body)).not.toContain('"id"');
  });

  it("dates every source by when it was earned, in EAT", async () => {
    db.nrmsServicePayment.findMany.mockResolvedValue([plan(10000, "TZS", new Date("2026-09-29T12:00:00Z"), HOTEL), plan(2000, "TZS", new Date("2026-09-29T22:00:00Z"), HOTEL)]);
    db.tourBooking.findMany.mockResolvedValue([{ grossAmount: 100, commissionAmount: 10, currency: "USD", fxTzsPerUnit: null, paidAt: new Date("2026-09-30T08:00:00Z") }]);
    const { body } = await request(app).get("/api/admin/revenue/series?from=2026-09-29&to=2026-10-01&interval=day").expect(200);
    expect(body.map((row: any) => [row.label, row.income.stays, row.income.tours, row.income.plans])).toEqual([["2026-09-29", 4000, 0, 10000], ["2026-09-30", 0, 25000, 2000]]);
    // Owner claims (OINV-) restate a booking invoice, so they are never read as commission.
    expect(JSON.stringify(db.invoice.findMany.mock.calls[0][0].where)).toContain("OINV-");
    expect(db.nrmsServicePayment.findMany.mock.calls[0][0].where.status).toEqual({ in: ["VERIFIED", "MANUALLY_VERIFIED"] });
    await request(app).get("/api/admin/revenue/series?from=nonsense").expect(400);
  });

  it("compares today with yesterday from every source", async () => {
    const now = new Date(), before = new Date(now.getTime() - 86_400_000);
    db.invoice.findMany.mockResolvedValue([invoice(1, "PAID", 4000, now.toISOString(), now.toISOString()), invoice(2, "PAID", 1000, before.toISOString(), before.toISOString())]);
    db.nrmsServicePayment.findMany.mockResolvedValue([plan(10000, "TZS", now, HOTEL)]);
    expect((await request(app).get("/api/admin/revenue/summary").expect(200)).body).toMatchObject({ today: 14000, yesterday: 1000 });
  });
});
