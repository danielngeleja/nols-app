// Recording what was done with an owner, and what that does to the lead.
import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: {} as any, lead: null as any }));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../middleware/auth.js", () => { const pass = (req: any, _s: any, n: any) => { req.user = { id: 50 }; n(); }; return { requireAuth: pass, blockImpersonated: pass }; });
vi.mock("../middleware/salesWorkspace.js", () => ({ partnerIdFor: () => 3, requireActivePartnerContract: (_q: any, _s: any, n: any) => n(), requireWorkspaceAccess: () => (_q: any, _s: any, n: any) => n() }));
vi.mock("../middleware/rateLimit.js", () => { const pass = (_q: any, _s: any, n: any) => n(); return { limitSalesLeadCheck: pass, limitSalesLeadRead: pass, limitSalesLeadWrite: pass }; });
vi.mock("../lib/audit.js", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: vi.fn(async () => undefined) }));
vi.mock("../lib/salesReference.js", async (real) => ({ ...(await real<object>()), resolvePartnerLead: async () => 7, leadRef: () => "sl_x" }));
import router from "../routes/sales.leads.js";

const app = express().use(express.json()).use(router);
const record = (body: object) => request(app).post("/leads/sl_x/activities").send(body);
const saved = () => h.db.salesLead.update.mock.calls[0][0].data;

beforeEach(() => {
  h.lead = { id: 7, status: "NEW", protectionExpiresAt: null };
  Object.assign(h.db, {
    salesLead: { findFirst: vi.fn(async () => h.lead), update: vi.fn(async ({ data }: any) => ({ id: 7, ...data })) },
    salesLeadActivity: { create: vi.fn(async ({ data }: any) => ({ id: 1, ...data })) },
    salesLeadVisit: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(async (work: any) => work(h.db)),
  });
});

describe("recording what was done", () => {
  it("moves a new lead on once the owner was reached, and clears the first deadline", async () => {
    expect((await record({ type: "CALL", description: "Spoke to the owner.", nextFollowUpAt: null })).status).toBe(201);
    expect(saved()).toMatchObject({ status: "CONTACTED", nextFollowUpAt: null });
  });
  it("leaves it new, with its deadline, when nobody answered", async () => {
    expect((await record({ type: "NOTE", description: "Called the owner, no answer." })).status).toBe(201);
    expect(saved().status).toBe("NEW"); expect(saved()).not.toHaveProperty("nextFollowUpAt");
  });
  it("never moves a lead back", async () => {
    h.lead.status = "TRIAL_STARTED"; await record({ type: "CALL", description: "Spoke again." });
    expect(saved().status).toBe("TRIAL_STARTED");
  });
  it("does not take a visit typed by hand", async () => {
    expect((await record({ type: "VISIT", description: "I was there" })).status).toBe(400);
    expect(h.db.salesLeadActivity.create).not.toHaveBeenCalled();
  });
  it("shows the visit NoLSAF accepted before a later one still being checked", async () => {
    h.lead = { ...h.lead, activities: [], assistedListing: null };
    h.db.salesLeadVisit.findMany.mockResolvedValue([{ status: "FLAGGED", capturedAt: new Date("2026-12-26T09:00:00Z") }, { status: "VERIFIED", capturedAt: new Date("2026-12-25T09:00:00Z") }]);
    expect((await request(app).get("/leads/sl_x")).body.lead.visit).toEqual({ verified: true, at: "2026-12-25T09:00:00.000Z" });
  });
});
