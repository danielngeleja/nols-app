import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: { siteUpdate: { findUnique: vi.fn() }, user: { findUnique: vi.fn() }, newsletterSubscriber: { count: vi.fn() }, newsletterIssue: { deleteMany: vi.fn(), create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() }, $transaction: vi.fn() },
  ask: vi.fn(), proven: vi.fn(), audit: vi.fn(), attempt: vi.fn(), ready: vi.fn(), sendMail: vi.fn(),
  pass: (_q: any, _s: any, next: any) => next(),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../lib/adminProof.js", () => ({ askForProof: h.ask, isProven: h.proven, PROOF_MS: 600_000 }));
vi.mock("../lib/audit.js", () => ({ audit: h.audit, auditOrThrow: h.audit }));
vi.mock("../lib/mailer.js", () => ({ mailReady: h.ready, sendMail: h.sendMail }));
vi.mock("../lib/otpAttempts.js", () => ({ OTP_MAX_ATTEMPTS: 5, registerOtpAttempt: h.attempt }));
vi.mock("../middleware/auth.js", () => ({ blockImpersonated: h.pass }));
vi.mock("../middleware/rateLimit.js", () => ({ limitUserMessageTest: h.pass }));
import router from "./admin.newsletterIssues.js";

const app = express().use(express.json()).use((req: any, _res, next) => { req.user = { id: 1 }; next(); }).use("/i", router);
const text = { subject: "New stays", body: "We added lodges in Zanzibar.", photo: null, button: "STAYS" };
const photo = "https://res.cloudinary.com/n/image/upload/v1/a.jpg";
beforeEach(() => {
  vi.resetAllMocks();
  h.ready.mockReturnValue(true); h.attempt.mockResolvedValue(1);
  h.ask.mockResolvedValue({ passkey: { challengeHash: "c".repeat(64), publicKey: {} }, code: false });
  h.db.newsletterSubscriber.count.mockResolvedValue(3);
  h.db.$transaction.mockImplementation((work: any) => work(h.db));
  h.db.newsletterIssue.updateMany.mockResolvedValue({ count: 1 });
});

describe("sending a newsletter", () => {
  it("is only a draft until the admin proves it", async () => {
    const made = await request(app).post("/i").send({ ...text, sendAt: null });
    expect(made.status).toBe(201);
    expect(h.db.newsletterIssue.create.mock.calls[0][0].data).toMatchObject({ state: "DRAFT", expected: 3, photoUrl: null });
    h.db.newsletterIssue.findFirst.mockResolvedValue({ id: 4, reference: "nl_x", subject: "s", expected: 3, sendAt: new Date(), proofHash: "c", proofUntil: new Date(Date.now() + 60_000) });
    h.proven.mockResolvedValue(false);
    expect((await request(app).post("/i/nl_x/confirm").send({ passkey: {} })).status).toBe(400);
    expect(h.db.newsletterIssue.updateMany).not.toHaveBeenCalled();
    h.proven.mockResolvedValue(true);
    expect((await request(app).post("/i/nl_x/confirm").send({ passkey: {} })).body).toEqual({ ok: true });
    expect(h.audit).toHaveBeenCalledTimes(1);
  });
  it("refuses when nobody is on the list, or the time has passed", async () => {
    expect((await request(app).post("/i").send({ ...text, sendAt: "2020-01-01T09:00" })).status).toBe(400);
    h.db.newsletterSubscriber.count.mockResolvedValue(0);
    expect((await request(app).post("/i").send({ ...text, sendAt: null })).status).toBe(409);
    expect(h.db.newsletterIssue.create).not.toHaveBeenCalled();
  });
  it("takes a photo only from an update on the site", async () => {
    h.db.siteUpdate.findUnique.mockResolvedValue({ images: [photo] });
    await request(app).post("/i").send({ ...text, photo: { update: "u", index: 0 }, sendAt: null });
    expect(h.db.newsletterIssue.create.mock.calls[0][0].data.photoUrl).toBe(photo);
    expect((await request(app).post("/i").send({ ...text, photo: { update: "u", index: 4 }, sendAt: null })).status).toBe(400);
  });
  it("sends the test to the admin alone, and says so when no service is set", async () => {
    h.db.user.findUnique.mockResolvedValue({ email: "admin@example.com" });
    expect((await request(app).post("/i/test").send(text)).body).toEqual({ ok: true, to: "admin@example.com" });
    expect(h.sendMail).toHaveBeenCalledTimes(1);
    h.ready.mockReturnValue(false);
    expect((await request(app).post("/i/test").send(text)).status).toBe(503);
    expect(h.sendMail).toHaveBeenCalledTimes(1);
  });
});
