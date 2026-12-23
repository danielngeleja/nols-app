import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ me: { id: 9, role: "OWNER", name: "Asha" } as any, audit: vi.fn(async (..._args: any[]) => undefined) }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { user: { findUnique: async () => null }, adminAudit: { create: async () => ({}) } } }));
vi.mock("../middleware/auth.js", () => ({ requireAuth: (req: any, _res: any, next: any) => { req.user = h.me; next(); } }));
vi.mock("../lib/audit.js", () => ({ auditOrThrow: h.audit }));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_q: any, _s: any, next: any) => next() }));

import sealRouter from "../routes/reports.seal.js";
import publicRouter from "../routes/public.reports.js";
import { signReportSeal, verifyReportSeal } from "../lib/reportSeal.js";
import { nrmsReportTickets, operatorEarningsTicket, ownerStaysTicket, readReportSealTicket, salesStatementTicket, signReportSealTicket } from "../lib/reportSealTicket.js";

const app = express().use(express.json()).use("/r", sealRouter).use("/p", publicRouter);
const seal = (body: object) => request(app).post("/r/seal").send(body);
const madeUp = { title: "Income", figures: [{ label: "Total revenue", value: "TZS 999,000,000" }] };
const stays = {
  header: { from: "2026-11-30T21:00:00.000Z", to: "2026-12-23T00:00:00.000Z", groupBy: "day", property: { title: "Sea House" } },
  stats: { revenueTzs: 1250000.4, nolsafBookings: 3 },
};

beforeEach(() => {
  process.env.PUBLIC_LINK_TOKEN_SECRET = "seal-test-secret";
  h.me = { id: 9, role: "OWNER", name: "Asha" };
  h.audit.mockClear();
});

describe("report sealing", () => {
  it.each(["CUSTOMER", "OWNER", "AGENT", "DRIVER", "SALES"])("refuses figures sent by a %s", async (role) => {
    h.me = { id: 9, role, name: "Asha" };
    for (const kind of ["REVENUE", "OWNER", "OWNER_STATEMENT", "ANYTHING"]) {
      const res = await seal({ kind, ...madeUp });
      expect(res.status).toBe(403);
      expect(res.body.token).toBeUndefined();
    }
    expect(h.audit).not.toHaveBeenCalled();
  });

  it("seals the server's figures and ignores any sent beside the ticket", async () => {
    const res = await seal({ ticket: ownerStaysTicket(9, stays), ref: "own-2026<b>", role: "ADMIN", ...madeUp });
    expect(res.status).toBe(200);
    const sealed = verifyReportSeal(res.body.token)!;
    expect(sealed).toMatchObject({ kind: "OWNER", title: "Property Stays Report", role: "OWNER", ref: "OWN-2026B", figuresFrom: "NOLSAF_RECORDS" });
    expect(sealed.figures).toContainEqual({ label: "Revenue (TZS)", value: "TZS 1,250,000" });
    expect(JSON.stringify(sealed)).not.toContain("999");
  });

  it("refuses another user's, a changed or an expired ticket, and a seal used as a ticket", async () => {
    const mine = ownerStaysTicket(9, stays)!;
    const [head, , signature] = mine.split(".");
    const changed = [head, Buffer.from(JSON.stringify({ typ: "REPORT_SEAL_TICKET", sub: "9", iss: "nolsaf-report-ticket", figures: [] })).toString("base64url"), signature].join(".");
    const oldSeal = signReportSeal({ kind: "OWNER", title: "T", ref: "R", from: "a", to: "b", generatedAt: "x", generatedBy: "y", role: "OWNER", figures: [] });
    for (const ticket of [ownerStaysTicket(10, stays), changed, oldSeal]) expect((await seal({ ticket })).status).toBe(409);
    vi.useFakeTimers({ now: Date.now() + 13 * 3600_000, toFake: ["Date"] });
    try {
      expect(readReportSealTicket(mine, 9)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not let a ticket pass the public check", async () => {
    const res = await request(app).get("/p/verify").query({ token: ownerStaysTicket(9, stays) });
    expect(res.body.valid).toBe(false);
  });

  it("lets an admin seal the admin reports only", async () => {
    h.me = { id: 1, role: "ADMIN", name: "Admin" };
    expect((await seal({ kind: "REVENUE", ...madeUp })).status).toBe(200);
    expect((await seal({ kind: "OWNER", ...madeUp })).status).toBe(403);
  });

  it("does not vouch for figures on older seals a user supplied", async () => {
    const old = { kind: "OWNER", title: "T", ref: "R", from: "a", to: "b", generatedAt: "x", generatedBy: "y", figures: [] };
    const check = async (token: string) => (await request(app).get("/p/verify").query({ token })).body.report.figuresConfirmed;
    expect(await check(signReportSeal({ ...old, role: "OWNER" }))).toBe(false);
    expect(await check(signReportSeal({ ...old, role: "ADMIN" }))).toBe(true);
    expect(await check((await seal({ ticket: ownerStaysTicket(9, stays) })).body.token)).toBe(true);
  });
});

describe("report figures", () => {
  const figure = (ticket: string | null, label: string) => readReportSealTicket(ticket, 9)!.figures.find((f) => f.label === label)?.value;

  it("counts operator earnings in EAT days", () => {
    const items = [
      { completedAt: "2026-11-30T21:30:00.000Z", agentEarning: 100, budget: 120, commissionAmount: 20, tripType: "Safari", currency: "USD" },
      { completedAt: "2026-12-23T20:59:00.000Z", agentEarning: 50, budget: 60, commissionAmount: 10, tripType: "Beach", currency: "USD" },
      { completedAt: "2026-12-23T21:01:00.000Z", agentEarning: 999, budget: 999, commissionAmount: 0, tripType: "Beach", currency: "USD" },
    ];
    const ticket = operatorEarningsTicket(9, items, "2026-12-01", "2026-12-23");
    expect(figure(ticket, "Total earning (USD)")).toBe("USD 150");
    expect(figure(ticket, "Earning: SAFARI")).toBe("USD 100");
    expect(operatorEarningsTicket(9, items, undefined, undefined)).toBeNull();
  });

  it("reads the sales statement and every hotel currency", () => {
    const sales = salesStatementTicket(9, { month: "2026-11", currency: "TZS", period: { from: "2026-10-31T21:00:00Z", to: "2026-11-30T21:00:00Z" }, partner: { agentCode: "NSA-1" }, summary: { earned: 1500.5, reversed: 0, grossPaid: 0, withholdingTax: 0, netReceived: 0 } });
    expect(figure(sales, "Earned (TZS)")).toBe("TSh 1,500.5");
    expect(figure(sales, "Month")).toBe("November 2026");
    const money = { summary: { totalRevenue: 5000, totalCollected: 1, amountDue: 0 }, collectionTiming: { currentPeriodCollections: 0, priorStayCollections: 0, advanceDeposits: 0 } };
    const hotel = nrmsReportTickets(9, {
      property: { title: "Hotel" }, range: { from: "2026-12-01", to: "2026-12-23" }, occupancy: { occupancyRate: 42.25 },
      currencies: [{ currency: "TZS", ...money }, { currency: "USD", ...money }],
      reservationSources: [{ currency: "USD", reservations: 2 }], guestBalances: [], outlets: { rows: [] },
      control: { status: "BALANCED", financialChecks: [{ currency: "USD", passed: true }], warnings: [] },
    });
    expect(Object.keys(hotel)).toEqual(["TZS", "USD"]);
    expect(figure(hotel.TZS, "Total revenue")).toContain("5,000");
    expect(figure(hotel.USD, "Financial checks passed")).toBe("1/1");
  });

  it("keeps a full report inside the length the public check accepts", () => {
    const figures = Array.from({ length: 24 }, (_, i) => ({ label: `Figure number ${i} with a long label`, value: "TZS 1,000,000,000" }));
    const report = readReportSealTicket(signReportSealTicket(9, { kind: "OWNER", title: "T", from: "a", to: "b", figures }), 9)!;
    const token = signReportSeal({ ...report, ref: "R", generatedAt: "x", generatedBy: "y", role: "OWNER", figuresFrom: "NOLSAF_RECORDS" });
    expect(verifyReportSeal(token)?.figures).toHaveLength(24);
  });
});
