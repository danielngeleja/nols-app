import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => Object.fromEntries(["invoice", "tourBooking", "transportPayout", "groupBooking", "tenancy", "eventHireBooking", "nrmsServicePayment"].map((name) => [name, { findMany: vi.fn() }])) as Record<string, { findMany: ReturnType<typeof vi.fn> }>);
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../lib/invoiceMoneyStageIndex.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/invoiceMoneyStageIndex.js")>()),
  loadOwnerInvoiceDisbursements: vi.fn(async () => new Map()),
}));
vi.mock("../lib/fx.js", () => ({ BASE_CURRENCY: "TZS", getFxRates: vi.fn(async () => ({ tzsPerUnit: { TZS: 1, USD: 2500 } })) }));

import { getIncomeByProperty, getIncomeSteps, getMoney, MONEY_SOURCES } from "./adminMoney.js";
import { getRevenueSeries } from "./adminStats.js";

const at = new Date("2026-12-24T09:00:00Z");
const stay = (id: number, status: string, paidAt: Date | null) => ({ id, status, invoiceNumber: `INV-${id}`, total: 100_000, commissionAmount: 10_000, paidAt, issuedAt: at, booking: null });

beforeEach(() => {
  for (const table of Object.values(db)) table.findMany.mockReset().mockResolvedValue([]);
  db.invoice.findMany.mockResolvedValue([stay(1, "PAID", at), stay(2, "PENDING", null)]);
  db.tourBooking.findMany.mockResolvedValue([{ grossAmount: 100, commissionAmount: 12, currency: "USD", fxTzsPerUnit: 2000, paidAt: at }, { grossAmount: 10, commissionAmount: 1, currency: "USD", fxTzsPerUnit: null, paidAt: at }]);
  // 22:30 UTC on the 23rd is already the 24th in Dar es Salaam.
  db.transportPayout.findMany.mockResolvedValue([{ grossAmount: 20_000, commissionAmount: 3_000, currency: "TZS", createdAt: new Date("2026-12-23T22:30:00Z") }]);
  db.groupBooking.findMany.mockResolvedValue([
    { totalAmount: 500_000, ownerAmount: 450_000, depositAmount: 50_000, paymentMode: "DEPOSIT", currency: "TZS", depositPaidAt: at },
    { totalAmount: 300_000, ownerAmount: 270_000, depositAmount: null, paymentMode: "FULL", currency: "TZS", depositPaidAt: at },
  ]);
  db.tenancy.findMany.mockResolvedValue([{ paidAt: at, moveInConfirmedAt: at, currency: "TZS", bookingAmount: 420_000, tenantFee: 20_000, landlordCommission: 40_000, monthlyRent: 400_000 }]);
  db.eventHireBooking.findMany.mockResolvedValue([{ total: 1_200_000, deposit: 200_000, fee: 160_000, currency: "TZS", settlementPreparedAt: at }]);
  db.nrmsServicePayment.findMany.mockResolvedValue([{ amount: 5_000, currency: "TZS", verifiedAt: at }]);
});

describe("getMoney", () => {
  it("connects all seven sources, and keeps what was paid apart from what NoLSAF earned", async () => {
    const { days, totals, toursAbroad } = await getMoney("2026-12-23", "2026-12-24");
    expect(totals.income).toEqual({ stays: 10_000, tours: 26_500, transport: 3_000, groupStays: 80_000, longStays: 60_000, eventHire: 160_000, plans: 5_000 });
    expect(totals.paid).toEqual({ stays: 100_000, tours: 225_000, transport: 20_000, groupStays: 350_000, longStays: 420_000, eventHire: 1_000_000, plans: 5_000 });
    expect(toursAbroad).toEqual([{ currency: "USD", paid: 110, income: 13 }]);
    expect(days.map((day) => [day.day, MONEY_SOURCES.filter((key) => day.paid[key] > 0).length])).toEqual([["2026-12-23", 0], ["2026-12-24", 7]]);
  });

  it("gives the admin home the same income by month and by hour", async () => {
    const from = new Date("2026-11-30T21:00:00Z"), to = new Date("2026-12-24T18:00:00Z"), reports = (await getMoney("2026-12-01", "2026-12-24")).totals.income;
    expect(await getIncomeSteps(from, to, "month")).toEqual([{ label: "2026-12", income: reports }]);
    expect((await getIncomeSteps(from, to, "hour")).map((step) => step.label)).toEqual(["2026-12-24 01:00", "2026-12-24 12:00"]);
  });

  it("joins what one property earned, and leaves out what belongs to none", async () => {
    const hotel = { id: 7, title: "Hotel" }, home = { id: 8, title: "Home" };
    db.invoice.findMany.mockResolvedValue([{ ...stay(1, "PAID", at), booking: { property: hotel } }]);
    db.tenancy.findMany.mockResolvedValue([{ paidAt: at, moveInConfirmedAt: at, currency: "TZS", bookingAmount: 420_000, tenantFee: 20_000, landlordCommission: 40_000, monthlyRent: 400_000, property: home }]);
    db.nrmsServicePayment.findMany.mockResolvedValue([{ amount: 5_000, currency: "TZS", verifiedAt: at, token: { statement: { account: { property: hotel } } } }]);
    const places = await getIncomeByProperty(5);
    expect(places.map((place) => [place.label, place.income.stays, place.income.longStays, place.income.plans])).toEqual([["Home", 0, 60_000, 0], ["Hotel", 10_000, 0, 5_000]]);
  });

  it("still reads the rest when event hire is not on the database, but hides no other error", async () => {
    db.eventHireBooking.findMany.mockRejectedValueOnce({ code: "P2021" });
    expect((await getMoney("2026-12-24", "2026-12-24")).totals.income.eventHire).toBe(0);
    db.eventHireBooking.findMany.mockRejectedValueOnce(new Error("lost"));
    await expect(getMoney("2026-12-24", "2026-12-24")).rejects.toThrow("lost");
  });

  it("reads the whole last day, from midnight to midnight in EAT", async () => {
    await getRevenueSeries("2026-12-23", "2026-12-24");
    const paidAt = db.invoice.findMany.mock.lastCall![0].where.AND[1].OR[0].paidAt;
    expect([paidAt.gte.toISOString(), paidAt.lte.toISOString()]).toEqual(["2026-12-22T21:00:00.000Z", "2026-12-24T20:59:59.999Z"]);
  });
});
