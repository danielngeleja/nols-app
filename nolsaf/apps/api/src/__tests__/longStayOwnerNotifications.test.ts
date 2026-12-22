// What the landlord is told about a long stay, and that each message lands in
// the owner inbox and opens the right booking.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const db: any = {
    notification: { create: vi.fn(async ({ data }: any) => ({ id: 1, createdAt: new Date(), ...data })) },
    tenancy: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(async () => []), updateMany: vi.fn(async () => ({ count: 1 })) },
    tenancyEvent: { create: vi.fn(), count: vi.fn(async () => 0), findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
    property: { findUnique: vi.fn(async () => ({ title: "Sunrise Villa" })) },
    propertyAvailabilityBlock: { deleteMany: vi.fn(), findMany: vi.fn(async () => []), create: vi.fn(), updateMany: vi.fn() },
    user: { findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null) },
    disbursement: { findUnique: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) },
    disbursementEvent: { createMany: vi.fn(async () => ({ count: 1 })) },
  };
  db.$transaction = vi.fn(async (work: any) => work(db));
  return { db };
});
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../services/azampay/disbursement/client.js", () => ({ azamPayDisburse: vi.fn() }));
vi.mock("../lib/mailer.js", () => ({ sendMail: vi.fn() }));
vi.mock("../lib/revenueRecognition.js", () => ({ syncLongStayRevenue: vi.fn(async () => undefined) }));

import { notifyOwner } from "../lib/notifications.js";
import { closeRequest, disputeReplyRoute, disputeRoute } from "../lib/longStay/tenancyRoutes.js";
import { autoConfirmMoveIns } from "../lib/longStay/moveIn.js";
import { applyProviderEvent } from "../services/payouts/ledger.js";

const REF = "tn_abcdefghijklmnopqrstuv";
const row = { id: 7, publicRef: REF, propertyId: 9, landlordId: 3, tenantId: 20, version: 4, currency: "TZS", status: "ACTIVE", payoutStatus: "READY", paidAt: new Date(), termsSnapshot: {}, property: { title: "Sunrise Villa" } };
const app = express();
app.use(express.json());
app.use((req: any, _res, next) => { req.user = { id: 20, role: "CUSTOMER" }; next(); });
app.post("/:ref/dispute", disputeRoute("TENANT"));
app.post("/:ref/reply", disputeReplyRoute("TENANT"));
app.post("/:ref/close", closeRequest("TENANT"));

const ownerNotes = () => h.db.notification.create.mock.calls.map(([q]: any) => q.data).filter((d: any) => d.ownerId === 3);
const tenantNotes = () => h.db.notification.create.mock.calls.map(([q]: any) => q.data).filter((d: any) => d.userId === 20 && !d.ownerId);
const freeze = (code: string | null, side: string) => ({ tenancyId: 7, type: "STATUS_DISPUTED", actorRole: side, createdAt: new Date(), data: { code, side } });
const load = (over: any = {}) => { h.db.tenancy.findFirst.mockResolvedValue({ ...row, ...over }); h.db.tenancy.findUnique.mockResolvedValue({ ...row, ...over }); };

beforeEach(() => { vi.clearAllMocks(); h.db.tenancyEvent.findMany.mockResolvedValue([]); load(); });

describe("tenant reports", () => {
  const report = (code: string) => request(app).post(`/${REF}/dispute`).send({ code, note: "Private words from the tenant" });

  it("asks the landlord to answer a freeze, without the tenant's words", async () => {
    h.db.tenancy.findUnique.mockResolvedValue({ ...row, payoutStatus: "REVIEW" });
    h.db.tenancyEvent.findMany.mockResolvedValue([freeze("NOT_AS_LISTED", "TENANT")]);
    await report("NOT_AS_LISTED").expect(200);
    const [note] = ownerNotes();
    expect(note).toMatchObject({ title: "Booking under review", meta: { tenancyRef: REF, notificationKind: "long_stay_problem_owner" } });
    expect(note.body).toMatch(/not the one listed.*Give your side by .* EAT.*payout waits/);
    expect(JSON.stringify(note)).not.toContain("Private words");
    expect(tenantNotes()).toEqual([]);
  });
  it("does not say what was reported when the report has no reason to answer", async () => {
    h.db.tenancyEvent.findMany.mockResolvedValue([freeze(null, "TENANT")]);
    await request(app).post(`/${REF}/dispute`).send({ reason: "He came in at night and shouted" }).expect(200);
    expect(ownerNotes()[0].body).toContain("will tell you the decision");
    expect(JSON.stringify(ownerNotes())).not.toContain("shouted");
  });
  it("takes one answer from the side that was asked", async () => {
    load({ status: "DISPUTED" });
    const answer = () => request(app).post(`/${REF}/reply`).send({ text: "I paid on time by bank transfer" });
    h.db.tenancyEvent.findMany.mockResolvedValue([freeze("NOT_AS_LISTED", "TENANT")]);
    await answer().expect(409); // the reporter is not asked
    h.db.tenancyEvent.findMany.mockResolvedValue([freeze("BALANCE_UNPAID", "LANDLORD")]);
    await answer().expect(200);
    expect(h.db.tenancyEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ type: "DISPUTE_REPLY", actorRole: "TENANT" }) });
    h.db.tenancyEvent.findMany.mockResolvedValue([freeze("BALANCE_UNPAID", "LANDLORD"), { tenancyId: 7, type: "DISPUTE_REPLY", actorRole: "TENANT", createdAt: new Date(), data: { text: "I paid" } }]);
    await answer().expect(409);
    load({ status: "ACTIVE" });
    await answer().expect(409);
  });
  it("names repairs, which the landlord must act on", async () => {
    await report("REPAIRS").expect(200);
    expect(ownerNotes()[0].body).toContain("Something needs repair");
    expect(JSON.stringify(ownerNotes())).not.toContain("Private words");
  });
  it.each(["TENANT_DANGER", "LANDLORD_ENTRY", "TENANT_MONEY", "TENANT_OTHER"])("keeps %s between the tenant and NoLSAF", async (code) => {
    await report(code).expect(200);
    expect(ownerNotes()).toEqual([]);
  });
  it("tells the landlord when the tenant withdraws", async () => {
    load({ status: "OFFERED", paidAt: null });
    await request(app).post(`/${REF}/close`).send({ reason: "Found another home" }).expect(200);
    expect(ownerNotes()[0]).toMatchObject({ title: "Tenant withdrew", meta: { tenancyRef: REF } });
  });
});

describe("move-in", () => {
  it("reports an automatic confirmation with its mismatch", async () => {
    const told = vi.fn(async () => undefined);
    h.db.tenancy.findMany.mockResolvedValue([{ ...row, status: "MOVE_IN", landlordConfirmedAt: new Date("2026-12-01"), landlordBalanceAmount: 5 }]);
    await autoConfirmMoveIns(h.db, new Date("2026-12-10"), undefined, told);
    expect(told).toHaveBeenCalledWith(expect.objectContaining({ publicRef: REF }), expect.any(Boolean));
  });
  it("does not promise the payout next when the balances differ", async () => {
    await notifyOwner(3, "long_stay_moved_in_owner", { mismatch: true, review: true });
    expect(ownerNotes()[0].body).toContain("do not match");
    expect(ownerNotes()[0].body).not.toContain("payout next");
  });
});

describe("payout result", () => {
  const event = (status: string) => ({ eventType: "STATUS_POLL" as const, callback: { status, message: "Balance can not be negative", pgReferenceId: "PG-1", amount: "1000" } as any });
  const transfer = (status: string) => ({ id: 1, sourceType: "TENANCY", sourceId: 7, status, amount: 1000, currency: "TZS", externalReferenceId: "NoLSAF-L-1", pgReferenceId: "PG-1" });

  it("tells the landlord once when the transfer fails, without the provider's words", async () => {
    h.db.disbursement.findUnique.mockResolvedValueOnce(transfer("PROCESSING")).mockResolvedValue(transfer("FAILED"));
    load({ payoutStatus: "APPROVED" });
    await applyProviderEvent(1, event("failure"));
    expect(ownerNotes()).toHaveLength(1);
    expect(ownerNotes()[0]).toMatchObject({ title: "Long-stay payout did not go through", meta: { tenancyRef: REF } });
    expect(JSON.stringify(ownerNotes())).not.toContain("negative");
    h.db.disbursementEvent.createMany.mockResolvedValueOnce({ count: 0 });
    await applyProviderEvent(1, event("failure"));
    expect(ownerNotes()).toHaveLength(1);
  });
});

describe("every long-stay owner message", () => {
  const read = (path: string) => readFileSync(join(__dirname, path), "utf8");
  const files = ["../lib/longStay/disputeNotices.ts", "../lib/longStay/tenancyRoutes.ts", "../routes/admin.longStay.ts", "../workers/longStayPayments.ts", "../routes/payments.coralcommerce.card.ts", "../services/payouts/ledger.ts"];
  const kinds = [...new Set(files.flatMap((f) => [...read(f).matchAll(/"(long_stay_\w+)"/g)].map((m) => m[1])))]
    .filter((k) => /_owner$|^long_stay_(message|lease_waiting|payout_paid|addon_decided|inspection_passed|inspection_failed|reinspection_requested)$/.test(k));

  it.each(kinds)("%s has its own words and reaches the owner inbox", async (kind) => {
    await notifyOwner(3, kind, { propertyTitle: "Sunrise Villa" });
    const [note] = ownerNotes();
    expect(note.title).not.toBe("Notification");
    expect(note.body).not.toMatch(/undefined|null|\u2014/);
  });
  it("carries the booking in every booking message", () => {
    const calls = files.flatMap((f) => [...read(f).matchAll(/notifyOwner\([^;]*?"(long_stay_\w+)"[^;]*;/g)]);
    const about = /addon|inspection|access_owner/;
    const missing = calls.filter(([text, kind]) => !about.test(kind) && !/tenancyRef|\.\.\.(data|about)|, data\)/.test(text)).map((m) => m[1]);
    expect(calls.length).toBeGreaterThan(15);
    expect(missing).toEqual([]);
  });
});
