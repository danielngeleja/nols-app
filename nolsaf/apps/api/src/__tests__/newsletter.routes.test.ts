import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ row: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn(), create: vi.fn() }, sendMail: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { newsletterSubscriber: h.row } }));
vi.mock("../lib/mailer.js", () => ({ sendMail: h.sendMail }));
vi.mock("../middleware/rateLimit.js", () => { const pass = (_q: any, _s: any, next: any) => next(); return { limitNewsletterSubscribe: pass, limitMessageStop: pass }; });
import router from "../routes/public.newsletter.js";

const app = express().use(express.json()).use("/n", router), token = "a".repeat(64);
beforeEach(() => { vi.resetAllMocks(); process.env.FRONTEND_URL = "https://www.nolsaf.com"; });

describe("newsletter path", () => {
  it("says so when the email did not leave, and lets them ask again at once", async () => {
    h.row.findUnique.mockResolvedValue(null);
    h.sendMail.mockRejectedValue(new Error("down"));
    const answer = await request(app).post("/n").send({ email: "a@example.com" });
    expect(answer.status).toBe(503);
    expect(h.row.updateMany).toHaveBeenCalledWith({ where: { email: "a@example.com" }, data: { lastConfirmationSentAt: null } });
  });
  it("keeps saying confirmed when the link is opened a second time", async () => {
    h.row.findUnique.mockResolvedValue({ id: 1, status: "SUBSCRIBED", confirmTokenExpiresAt: new Date(0) });
    const answer = await request(app).get(`/n/confirm?token=${token}`);
    expect(answer.headers.location).toBe("https://www.nolsaf.com/newsletter?status=confirmed");
    expect(h.row.update).not.toHaveBeenCalled();
  });
  it("refuses an old link that was never used", async () => {
    h.row.findUnique.mockResolvedValue({ id: 1, status: "PENDING", confirmTokenExpiresAt: new Date(0) });
    expect((await request(app).get(`/n/confirm?token=${token}`)).headers.location).toMatch(/status=invalid$/);
  });
  it("unsubscribes on the button only, never on opening the link", async () => {
    const opened = await request(app).get(`/n/unsubscribe?token=${token}`);
    expect(opened.headers.location).toBe(`https://www.nolsaf.com/newsletter?status=leave&token=${token}`);
    expect(h.row.updateMany).not.toHaveBeenCalled();
    h.row.updateMany.mockResolvedValue({ count: 1 });
    expect((await request(app).post(`/n/unsubscribe?token=${token}`)).body).toEqual({ ok: true });
    expect(h.row.updateMany.mock.calls[0][0].data.status).toBe("UNSUBSCRIBED");
  });
});
