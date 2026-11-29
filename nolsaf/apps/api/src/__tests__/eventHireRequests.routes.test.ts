import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({
  session: { user: null as any, partnerId: 30 as number | null },
  db: { eventHireRequest: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() }, eventHireRequestEvent: { findFirst: vi.fn() }, salesPartnerProfile: { findUnique: vi.fn(), findMany: vi.fn() }, userWorkspaceAccess: { findUnique: vi.fn() }, user: { findMany: vi.fn() }, eventHireBlock: { updateMany: vi.fn() }, property: { findFirst: vi.fn() }, propertyEventHire: { findMany: vi.fn(), findFirst: vi.fn() },eventHireBooking:{findFirst:vi.fn()} },
  gate: { failure: null as string | null },
  create: vi.fn(), decide: vi.fn(),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../lib/customerBookingReference.js", () => ({ customerRecordReference: (_kind: string, id: number) => `pp_test_${id}` }));
vi.mock("../lib/redis.js", () => ({ getRedis: () => null }));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_req: any, _res: any, next: any) => next() }));
vi.mock("../lib/salesAgency.js", () => ({ agencyGateFailure: (g: any) => g.failure, loadAgencyGateInput: async () => h.gate }));
vi.mock("../lib/eventHireRequests.js", async (original) => ({ ...await original<any>(), createEventRequest: h.create, decideEventRequest: h.decide }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req: any, res: any, next: any) => { if (!h.session.user) return res.status(401).json({ error: "Unauthorized" }); req.user = h.session.user; next(); },
  requireRole: (role: string) => (req: any, res: any, next: any) => req.user.role === role ? next() : res.status(403).json({ error: "Forbidden" }),
  blockImpersonated: (req: any, res: any, next: any) => req.user.imp ? res.status(403).json({ error: "Impersonation blocked" }) : next(),
}));
vi.mock("../middleware/salesWorkspace.js", () => ({
  requireWorkspaceAccess: () => (_req: any, res: any, next: any) => h.session.partnerId ? next() : res.status(404).json({ error: "Not found" }),
  partnerIdFor: () => h.session.partnerId,
}));
import { csrfProtection } from "../middleware/csrf.js";
import ownerEventHireRouter from "../routes/owner.eventHire.js";
import { adminEventRequestsRouter, customerEventRequestsRouter, ownerEventRequestsRouter, ownerEventAvailabilityRouter, salesEventRequestsRouter } from "../routes/eventHire.requests.js";
const app = express();
app.use(express.json());
app.use(csrfProtection);
app.use("/api/customer/event-requests", customerEventRequestsRouter);
app.use("/api/owner/event-requests", ownerEventRequestsRouter);
app.use("/api/owner/properties", ownerEventAvailabilityRouter);
app.use("/api/sales/event-requests", salesEventRequestsRouter);
app.use("/api/admin/event-requests", adminEventRequestsRouter);
app.use("/api/owner/event-hire", ownerEventHireRouter);
app.use((error: any, _req: any, res: any, _next: any) => res.status(error.status || 500).json({ error: error.message }));
const ref = `er_${"a".repeat(32)}`;
beforeEach(() => {
  vi.clearAllMocks();
  process.env.EVENT_HIRE_REQUESTS_ENABLED = "true";
  h.session.user = { id: 10, role: "USER" }; h.session.partnerId = 30; h.gate.failure = null;
  h.db.eventHireRequest.findMany.mockResolvedValue([]);
  h.db.eventHireRequest.findFirst.mockResolvedValue(null);
  h.db.eventHireRequestEvent.findFirst.mockResolvedValue(null);
  h.db.propertyEventHire.findMany.mockResolvedValue([]);
  h.db.propertyEventHire.findFirst.mockResolvedValue(null);
  h.db.eventHireBooking.findFirst.mockResolvedValue(null);
});

describe("approved event hire navigation", () => {
  it("includes a requested approved venue outside the default chooser results", async () => {
    const bookingKey = "a".repeat(24);
    h.db.propertyEventHire.findFirst.mockResolvedValue({
      status: "APPROVED", termsFingerprint: "approved", approvedFingerprint: "approved",
      property: { id: 7, title: "Renamed hall", nrmsBookingKey: bookingKey,
        photos: ["https://example.com/bedroom.jpg", "https://example.com/hall.jpg"],
        photoAreas: { "https://example.com/bedroom.jpg": "BEDROOM", "https://example.com/hall.jpg": "EVENT_SPACE" },
      },
      terms: { spaceType: "HALL", fullDayPrice: 500000 },
    });
    const response = await request(app).get("/api/customer/event-requests/venues/approved").query({ venue: `original-hall-${bookingKey}` });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ selectedVenueId: 7, venues: [{ propertyId: 7, photo: "https://example.com/hall.jpg", terms: { fullDayPrice: 500000 } }] });
    expect(h.db.propertyEventHire.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: {
      status: "APPROVED", property: { status: "APPROVED", rentalMode: "NIGHTLY", ownerId: { not: 10 }, nrmsBookingKey: bookingKey },
    } }));
  });
  it("requires an owner session", async () => {
    h.session.user = null;
    expect((await request(app).get("/api/owner/event-hire/approved")).status).toBe(401);
    h.session.user = { id: 10, role: "USER" };
    expect((await request(app).get("/api/owner/event-hire/approved")).status).toBe(403);
    expect(h.db.propertyEventHire.findMany).not.toHaveBeenCalled();
  });
  it("includes only the owner's approved event hire under approved nightly properties", async () => {
    h.session.user.role = "OWNER";
    h.db.propertyEventHire.findMany.mockResolvedValue([{ property: { id: 7, title: "Hotel hall" }, terms: { spaceType: "HALL", capacitySeated: 80, capacityStanding: 100 } }]);
    const response = await request(app).get("/api/owner/event-hire/approved");
    expect(response.status).toBe(200);
    expect(h.db.propertyEventHire.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: "APPROVED", property: { ownerId: 10, status: "APPROVED", rentalMode: "NIGHTLY" } } }));
    expect(response.body.items).toEqual([{ ref: "pp_test_7", title: "Hotel hall", spaceType: "HALL", capacitySeated: 80, capacityStanding: 100, photo: null, location: [], fromPrice: null, priceLabel: null, eventTypes: [] }]);
    expect(response.headers["cache-control"]).toContain("no-store");
  });
  it("does not depend on enabling event payments or requests", async () => {
    delete process.env.EVENT_HIRE_REQUESTS_ENABLED;
    h.session.user.role = "OWNER";
    expect((await request(app).get("/api/owner/event-hire/approved")).body.items).toEqual([]);
  });
  it("uses an event-space photo and the lowest offered hire rate", async () => {
    h.session.user.role = "OWNER";
    h.db.propertyEventHire.findMany.mockResolvedValue([{ property: { id: 7, title: "Hotel hall", ward: "Upanga", district: "Ilala", regionName: "Dar es Salaam", photos: ["https://example.com/bedroom.jpg", "https://example.com/hall.jpg"], photoAreas: { "https://example.com/bedroom.jpg": "BEDROOM", "https://example.com/hall.jpg": "EVENT_SPACE" } }, terms: { spaceType: "HALL", halfDayPrice: 300000, fullDayPrice: 500000, eveningPrice: 250000, eventTypes: ["MEETING"] } }]);
    const response = await request(app).get("/api/owner/event-hire/approved");
    expect(response.status).toBe(200);
    expect(response.body.items[0]).toMatchObject({ photo: "https://example.com/hall.jpg", fromPrice: 250000, priceLabel: "Evening", location: ["Upanga", "Ilala", "Dar es Salaam"], eventTypes: ["MEETING"] });
  });
  it("fails closed when the listing table is unavailable", async () => {
    h.session.user.role = "OWNER";
    h.db.propertyEventHire.findMany.mockRejectedValue({ code: "P2021" });
    expect((await request(app).get("/api/owner/event-hire/approved")).status).toBe(503);
  });
});

describe("partner record Hired events", () => {
  const path = "/api/admin/event-requests/assignment/partners/30/requests";

  it("restricts assignment history to admins and respects the request feature switch", async () => {
    expect((await request(app).get(path)).status).toBe(403);
    h.session.user.role = "ADMIN";
    delete process.env.EVENT_HIRE_REQUESTS_ENABLED;
    expect((await request(app).get(path)).status).toBe(404);
    expect(h.db.salesPartnerProfile.findUnique).not.toHaveBeenCalled();
  });

  it("scopes both counts and records to the selected partner and uses the most recent assignment action", async () => {
    h.session.user.role = "ADMIN";
    h.db.salesPartnerProfile.findUnique.mockResolvedValue({ userId: 31 });
    h.db.eventHireRequest.count.mockResolvedValueOnce(11).mockResolvedValueOnce(2);
    const row = { reference: ref, status: "WAITING_OWNER", startsAt: new Date(Date.now() + 7_200_000),
      endsAt: new Date(Date.now() + 10_800_000), expiresAt: new Date(Date.now() + 3_600_000), holdExpiresAt: null,
      property: { title: "Hotel hall" }, eventType: "MEETING", people: 45 };
    h.db.eventHireRequest.findMany.mockResolvedValue([
      { ...row, events: [{ action: "ACCEPT", actorUserId: 31 }] },
      { ...row, reference: `er_${"b".repeat(32)}`, events: [{ action: "ASSIGN", actorUserId: 10 }] },
    ]);
    const result = await request(app).get(path).query({ view: "open", page: 9 });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ openCount: 11, closedCount: 2, page: 2, requests: [
      { reference: ref, propertyTitle: "Hotel hall", status: "WAITING_OWNER", partnerAccepted: true },
      { partnerAccepted: false },
    ] });
    const openWhere = expect.objectContaining({ salesPartnerId: 30, OR: [
      { status: "PAYMENT_REVIEW" },
      expect.objectContaining({ expiresAt: { gt: expect.any(Date) }, startsAt: { gt: expect.any(Date) }, OR: [
        { holdExpiresAt: null }, { holdExpiresAt: { gt: expect.any(Date) } },
      ] }),
    ] });
    expect(h.db.eventHireRequest.count).toHaveBeenNthCalledWith(1, { where: openWhere });
    expect(h.db.eventHireRequest.count).toHaveBeenNthCalledWith(2, { where: { salesPartnerId: 30, NOT: expect.objectContaining({ OR: expect.any(Array) }) } });
    expect(h.db.eventHireRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: openWhere, skip: 10, take: 10,
      select: expect.objectContaining({ events: expect.objectContaining({ take: 1, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }) }),
    }));
  });
});

describe("private event routes", () => {
  it("forwards a rejected Sales access lookup to Express instead of leaving the request open", async () => {
    const { requireWorkspaceAccess } = await vi.importActual<typeof import("../middleware/salesWorkspace.js")>("../middleware/salesWorkspace.js");
    const failure = new Error("Database connection lost");
    const next = vi.fn();
    h.db.userWorkspaceAccess.findUnique.mockRejectedValueOnce(failure);
    requireWorkspaceAccess("SALES")({ user: { id: 10, role: "USER" } } as any, {} as any, next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledWith(failure));
  });

  it("identifies the current partner and historical assignment actors and targets for admins only", async () => {
    h.session.user.role = "ADMIN";
    const createdAt = new Date("2026-11-29T01:15:00Z");
    h.db.eventHireRequest.findFirst.mockResolvedValue({ id: 12, reference: ref, status: "OWNER_CONFIRMED", salesPartnerId: 30, property: { title: "Venue" }, events: [
      { id: 3, action: "ASSIGN", actorUserId: 10, createdAt, details: { partnerId: 30 } },
      { id: 2, action: "ASSIGN", actorUserId: 10, createdAt, details: { partnerId: 25 } },
      { id: 1, action: "EXPIRED", actorUserId: null, createdAt, details: {} },
    ] });
    h.db.eventHireRequestEvent.findFirst.mockResolvedValue({ action: "ACCEPT", actorUserId: 31, createdAt });
    h.db.user.findMany.mockResolvedValue([{ id: 10, fullName: "Admin One" }]);
    h.db.salesPartnerProfile.findMany.mockResolvedValue([
      { id: 30, agentCode: "NSA-DAR-0030", userId: 31, user: { fullName: "Current Partner" } },
      { id: 25, agentCode: "NSA-DAR-0025", userId: 26, user: { name: "Previous Partner" } },
    ]);
    const admin = await request(app).get(`/api/admin/event-requests/${ref}`);
    expect(admin.status).toBe(200);
    expect(admin.body).toMatchObject({ assignedPartnerId: 30, assignedPartner: { name: "Current Partner", agentCode: "NSA-DAR-0030", accepted: true, acceptedAt: createdAt.toISOString() }, events: [
      { id: 3, actor: { name: "Admin One" }, assignedPartner: { id: 30, name: "Current Partner" }, createdAt: createdAt.toISOString() },
      { id: 2, actor: { name: "Admin One" }, assignedPartner: { id: 25, name: "Previous Partner" } },
      { id: 1, actor: null },
    ] });
    h.session.user.role = "USER";
    const customer = await request(app).get(`/api/customer/event-requests/${ref}`);
    expect(customer.status).toBe(200);
    expect(customer.body.assignedPartner).toBeUndefined();
    expect(customer.body.events[0]).toEqual({ action: "ASSIGN", createdAt: createdAt.toISOString() });
  });

  it("projects partner acceptance and the booking outcome for the assigned request queue", async () => {
    const row = { id: 12, reference: ref, salesPartnerId: 30, status: "BOOKED", property: { title: "Venue" }, booking: { status: "COMPLETED" } };
    h.db.eventHireRequest.findMany.mockResolvedValue([
      { ...row, events: [{ action: "ACCEPT", actorUserId: 10 }] },
      { ...row, events: [{ action: "ASSIGN", actorUserId: 40 }] },
    ]);
    const response = await request(app).get("/api/sales/event-requests");
    expect(response.status).toBe(200);
    expect(response.headers["server-timing"]).toEqual(expect.stringMatching(/ip_limit;dur=\d+.*authentication;dur=\d+.*sales_access;dur=\d+.*agency_access;dur=\d+.*assignment_query;dur=\d+/));
    expect(response.body.requests).toMatchObject([{ partnerAccepted: true, bookingStatus: "COMPLETED" }, { partnerAccepted: false }]);
    expect(h.db.eventHireRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { salesPartnerId: 30 }, include: expect.objectContaining({
      events: expect.objectContaining({ where: { action: { in: ["ASSIGN", "ACCEPT"] } }, take: 1 }),
    }) }));

    h.db.eventHireRequest.findFirst.mockResolvedValue({ ...row, events: [{ action: "VENUES_RECOMMENDED", details: { recommendationNote: "Two local options" } }] });
    h.db.eventHireRequestEvent.findFirst.mockResolvedValue({ action: "ACCEPT", actorUserId: 10 });
    const detail = await request(app).get(`/api/sales/event-requests/${ref}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ partnerAccepted: true, bookingStatus: "COMPLETED", recommendationNote: "Two local options" });
    expect(h.db.eventHireRequestEvent.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { requestId: 12, action: { in: ["ASSIGN", "ACCEPT"] } } }));
  });

  it.each(["customer", "owner", "sales", "admin"])("requires authentication on %s", async (area) => {
    h.session.user = null;
    expect((await request(app).get(`/api/${area}/event-requests`)).status).toBe(401);
    expect(h.db.eventHireRequest.findMany).not.toHaveBeenCalled();
  });
  it("is closed by default", async () => {
    delete process.env.EVENT_HIRE_REQUESTS_ENABLED;
    expect((await request(app).get("/api/customer/event-requests")).status).toBe(404);
    expect(h.db.eventHireRequest.findMany).not.toHaveBeenCalled();
  });
  it.each(["owner", "admin"])("a client cannot enter the %s workspace", async (area) => {
    expect((await request(app).get(`/api/${area}/event-requests`)).status).toBe(403);
  });
  it("sales workspace membership alone is insufficient", async () => {
    h.gate.failure = "NO_CAPABILITY";
    expect((await request(app).get("/api/sales/event-requests")).status).toBe(404);
    expect(h.db.eventHireRequest.findMany).not.toHaveBeenCalled();
  });
  it.each([
    ["customer", "USER", { clientUserId: 10 }],
    ["owner", "OWNER", { property: { ownerId: 10 } }],
    ["sales", "USER", { salesPartnerId: 30 }],
  ])("applies %s scope to list and detail", async (area, role, scope) => {
    h.session.user.role = role;
    const list = await request(app).get(`/api/${area}/event-requests`);
    expect(list.status).toBe(200); expect(list.headers["cache-control"]).toContain("no-store");
    expect(h.db.eventHireRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: scope }));
    expect((await request(app).get(`/api/${area}/event-requests/${ref}`)).status).toBe(404);
    expect(h.db.eventHireRequest.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { reference: ref, ...scope } }));
  });
  it("rejects guessed numeric request IDs before querying", async () => {
    expect((await request(app).get("/api/customer/event-requests/123")).status).toBe(404);
    expect(h.db.eventHireRequest.findFirst).not.toHaveBeenCalled();
  });
  it("blocks impersonated mutation sessions", async () => {
    h.session.user.imp = true;
    expect((await request(app).post("/api/customer/event-requests").send({})).status).toBe(403);
    expect(h.create).not.toHaveBeenCalled();
  });
  it("uses the authenticated identity for creation", async () => {
    h.create.mockResolvedValue({ reference: ref, status: "WAITING_OWNER" });
    const result = await request(app).post("/api/customer/event-requests").send({ propertyId: 7 });
    expect(result.status).toBe(201);
    expect(h.create).toHaveBeenCalledWith(h.db, { kind: "CLIENT", userId: 10 }, { propertyId: 7 });
    expect(result.body.canPay).toBe(false);
  });
  it("does not exempt event writes from CSRF", async () => {
    const result = await request(app).post("/api/customer/event-requests").set("Cookie", "nolsaf_token=test-session").set("Origin", "https://untrusted.example").set("Sec-Fetch-Site", "cross-site").send({});
    expect(result.status).toBe(403); expect(result.body.code).toBe("CSRF_TOKEN_MISSING");
    expect(h.create).not.toHaveBeenCalled();
  });
  it("does not let a foreign owner cancel a blocked slot", async () => {
    h.session.user.role = "OWNER"; h.db.eventHireBlock.updateMany.mockResolvedValue({ count: 0 });
    expect((await request(app).delete(`/api/owner/properties/7/event-availability/eb_${"a".repeat(32)}`)).status).toBe(404);
    expect(h.db.eventHireBlock.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ property: { ownerId: 10 } }) }));
  });
  it("never sends private owner contacts or call evidence to the client", async () => {
    h.db.eventHireRequest.findFirst.mockResolvedValue({ reference: ref, status: "WAITING_OWNER", property: { title: "Venue", owner: { name: "Owner", phone: "secret-phone" } }, events: [{ action: "RECORD_CALL", createdAt: new Date(), details: { note: "secret-note" } }] });
    const result = await request(app).get(`/api/customer/event-requests/${ref}`);
    expect(result.status).toBe(200);
    expect(JSON.stringify(result.body)).not.toContain("secret");
  });
});
