import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: { visitStep: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), groupBy: vi.fn(), deleteMany: vi.fn() }, visitDayTotal: { createMany: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() }, user: { findMany: vi.fn(), findUnique: vi.fn() }, $queryRaw: vi.fn() },
  user: { now: null as any }, audit: vi.fn(),
  pass: (_q: any, _s: any, next: any) => next(),
}));
const auth = vi.hoisted(() => (req: any, _res: any, next: any) => { if (h.user.now) req.user = h.user.now; next(); });
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../lib/redis.js", () => ({ getRedis: () => null }));
vi.mock("../lib/audit.js", () => ({ auditOrThrow: h.audit }));
vi.mock("../middleware/rateLimit.js", () => ({ limitVisitSteps: h.pass }));
vi.mock("../middleware/auth.js", () => ({ maybeAuth: auth, requireAuth: auth, requireRole: () => h.pass, blockImpersonated: h.pass }));
import { getActiveSnapshot, touchActiveUser } from "../lib/activePresence.js";
import { candles, candleSize, eatDay, endings, visitHash } from "../lib/visitSteps.js";
import { forgetDeleted, runVisitSteps } from "../workers/visitSteps.js";
import adminRouter from "./admin.online.js";
import publicRouter from "./public.visitSteps.js";

const app = express().use(express.json()).use("/s", publicRouter).use("/o", adminRouter), visit = "a".repeat(32);
beforeEach(() => {
  vi.resetAllMocks(); h.user.now = null;
  process.env.VISIT_STEPS = "1"; delete process.env.PRIVILEGED_ADMIN_IDS; process.env.VISIT_TRACK_ADMIN_IDS = "1";
  h.db.visitStep.findFirst.mockResolvedValue(null); h.db.user.findMany.mockResolvedValue([]); h.db.visitStep.findMany.mockResolvedValue([]); h.db.visitStep.groupBy.mockResolvedValue([]);
});

describe("recording a step", () => {
  it("keeps the page and never the browser's own key", async () => {
    await request(app).post("/s").set("User-Agent", "Mozilla/5.0 (Linux; Android 14) Mobile").send({ visit, step: "SEARCH", subject: "Zanzibar" });
    expect(h.db.visitStep.create.mock.calls[0][0].data).toEqual({ visit: visitHash(visit), userId: null, role: "VISITOR", step: "SEARCH", subject: "Zanzibar", device: "PHONE" });
    expect((await getActiveSnapshot()).visitors).toBe(1);
  });
  it("refuses numbers, unknown pages and extra details", async () => {
    for (const body of [{ visit, step: "HOUSE", subject: "0712345678" }, { visit, step: "SECRET" }, { visit, step: "PAY", card: "x" }, { visit, step: "TROUBLE", subject: "anything" }]) expect((await request(app).post("/s").send(body)).status).toBe(400);
    expect(h.db.visitStep.create).not.toHaveBeenCalled();
  });
  it("records nothing while switched off, or while a colleague looks through an account", async () => {
    process.env.VISIT_STEPS = "0";
    expect((await request(app).post("/s").send({ visit, step: "PAY" })).body.off).toBe(true);
    process.env.VISIT_STEPS = "1"; h.user.now = { id: 7, role: "USER", imp: true };
    await request(app).post("/s").send({ visit, step: "PAY" });
    expect(h.db.visitStep.create).not.toHaveBeenCalled();
  });
  it("starts a new visit when someone else uses the same phone", async () => {
    h.db.visitStep.findFirst.mockResolvedValue({ userId: 7 });
    expect((await request(app).post("/s").send({ visit, step: "HOME" })).body.again).toBe(true);
    expect(h.db.visitStep.create).not.toHaveBeenCalled();
  });
});

describe("looking at it", () => {
  const step = { userId: 7, visit: "v", role: "USER", step: "PAY", subject: null, device: "PHONE", createdAt: new Date() };
  it("lists people without any id", async () => {
    h.user.now = { id: 1, role: "ADMIN" }; touchActiveUser(7, "CUSTOMER", "iPhone Mobile");
    h.db.user.findMany.mockResolvedValue([{ id: 7, fullName: "Asha", name: null }]); h.db.visitStep.findMany.mockResolvedValue([{ ...step, step: "HOUSE", subject: "sea view house" }, step]);
    const { body } = await request(app).get("/o"), asha = body.people.find((one: any) => one.name === "Asha");
    expect(asha).toMatchObject({ role: "USER", device: "PHONE", visit: "v", steps: [{ step: "HOUSE", subject: null }] });
    expect(JSON.stringify(body)).not.toContain("userId");
    h.user.now = { id: 2, role: "ADMIN" };
    expect((await request(app).get("/o")).body.people.every((one: any) => one.visit === null)).toBe(true);
  });
  it("opens one person's steps for chosen admins only, and records it first", async () => {
    h.db.visitStep.findMany.mockResolvedValue([step]); h.db.user.findUnique.mockResolvedValue({ fullName: "Asha", name: null });
    h.user.now = { id: 2, role: "ADMIN" };
    expect((await request(app).get(`/o/visit/${visit}`)).status).toBe(403);
    h.user.now = { id: 1, role: "ADMIN" };
    expect((await request(app).get(`/o/visit/${visit}`)).body.name).toBe("Asha");
    expect(h.audit).toHaveBeenCalledTimes(1);
    h.audit.mockRejectedValue(new Error("no record"));
    expect((await request(app).get(`/o/visit/${visit}`)).status).toBe(500);
  });
  it("shows every admin what stands in someone's way", async () => {
    h.user.now = { id: 2, role: "ADMIN" }; touchActiveUser(7, "CUSTOMER", "iPhone Mobile");
    h.db.visitStep.findMany.mockResolvedValue([{ ...step, step: "TROUBLE", subject: "NO_ANSWER" }, step]);
    expect((await request(app).get("/o")).body.people.find((one: any) => one.role === "USER").trouble).toBe("NO_ANSWER");
    h.db.visitStep.findMany.mockResolvedValue([{ ...step, step: "TRY" }, { ...step, step: "TROUBLE", subject: "NO_ANSWER" }]);
    expect((await request(app).get("/o")).body.people.find((one: any) => one.role === "USER").trouble).toBe(null);
  });
  it("joins the old totals with the days still kept step by step", async () => {
    h.user.now = { id: 1, role: "ADMIN" };
    const day = eatDay(3);
    h.db.visitDayTotal.findMany.mockResolvedValue([{ day: new Date("2026-06-01T00:00:00Z"), reached: 1401, visits: 9 }]);
    h.db.$queryRaw.mockResolvedValue([{ lane: 3n, reached: 5n, trouble: null, began: day, ended: day }]);
    const { body } = await request(app).get(`/o/road?from=2026-05-01T00:00:00Z&to=${new Date().toISOString()}`), first = new Date("2026-05-31T21:00:00Z").getTime();
    expect(body.line).toBe(true);
    expect(body.rows).toEqual([{ slot: first, lane: 1, reached: 4, trouble: 1, here: false, visits: 9 }, { slot: day.getTime(), lane: 3, reached: 5, trouble: 0, here: false, visits: 1 }]);
    expect(body.candles.find(([time]: number[]) => time === first)[4]).toBe(9);
    expect((await request(app).get("/o/road?from=2026-05-01&to=2026-04-01")).status).toBe(400);
  });
  it("counts people on the site moment by moment", () => {
    const at = (minute: number) => Date.UTC(2027, 0, 1, 9, minute), visit = (began: number, ended: number, reached = 1) => ({ lane: 1, reached, trouble: 0, began: at(began), ended: at(ended) });
    const size = candleSize(60 * 60_000), now = at(40);
    expect(size).toBe(5 * 60_000);
    // Two come, one leaves at once, one stays on; a third is still here.
    expect(candles([visit(1, 1), visit(2, 11), visit(33, 39)], at(0), at(60), size, now).map(([, ...people]) => people)).toEqual([[0, 2, 0, 1], [1, 1, 1, 1], [1, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 1, 0, 1], [1, 1, 1, 1]]);
    expect(endings([visit(1, 1), visit(33, 39), visit(30, 39, 5)], size, now)).toEqual([expect.objectContaining({ slot: at(0), here: false }), expect.objectContaining({ here: true }), expect.objectContaining({ reached: 5, here: false })]);
  });
  it("names who left for chosen admins only, and records it", async () => {
    const path = `/o/left?stop=4&from=2026-12-25T00:00:00Z&to=${new Date().toISOString()}`;
    h.user.now = { id: 2, role: "ADMIN" };
    expect((await request(app).get(path)).status).toBe(403);
    h.user.now = { id: 1, role: "ADMIN" };
    h.db.$queryRaw.mockResolvedValue([{ visit, userId: 7, ended: new Date(), device: "PHONE", lane: 1n, trouble: "REFUSED" }]); h.db.user.findMany.mockResolvedValue([{ id: 7, fullName: "Asha", name: null }]);
    expect((await request(app).get(path)).body.visits[0]).toMatchObject({ name: "Asha", lane: 1, trouble: "REFUSED" });
    expect(h.audit).toHaveBeenCalledTimes(1);
  });
});

it("keeps totals of a day before deleting its steps", async () => {
  const now = new Date("2027-03-01T09:00:00Z"), old = new Date("2027-01-10T22:30:00Z");
  h.db.visitStep.findFirst.mockResolvedValueOnce({ createdAt: old }).mockResolvedValueOnce(null);
  h.db.$queryRaw.mockResolvedValue([{ lane: 1, reached: 4, trouble: "NO_ANSWER", visits: 2 }]);
  h.db.visitStep.findMany.mockResolvedValueOnce([{ id: 1 }, { id: 2 }]).mockResolvedValueOnce([]);
  h.db.visitStep.deleteMany.mockResolvedValue({ count: 2 });
  expect(await runVisitSteps(now)).toBe(2);
  // 22:30 UTC is already the 11th in East Africa.
  expect(h.db.visitDayTotal.createMany.mock.calls[0][0].data[0]).toEqual({ day: new Date("2027-01-11T00:00:00Z"), reached: 1401, visits: 2 });
  expect(h.db.visitDayTotal.createMany.mock.invocationCallOrder[0]).toBeLessThan(h.db.visitStep.deleteMany.mock.invocationCallOrder[0]);
  expect(eatDay(0, old).toISOString()).toBe("2027-01-10T21:00:00.000Z");
});

it("forgets the steps of someone who deleted their account", async () => {
  h.db.visitStep.findMany.mockResolvedValue([{ userId: 7 }, { userId: 8 }]); h.db.user.findMany.mockResolvedValue([{ id: 8 }]); h.db.visitStep.deleteMany.mockResolvedValue({ count: 5 });
  expect(await forgetDeleted()).toBe(5);
  expect(h.db.visitStep.deleteMany).toHaveBeenCalledWith({ where: { userId: { in: [8] } } });
});
