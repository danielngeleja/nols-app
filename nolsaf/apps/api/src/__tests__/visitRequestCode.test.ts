import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { sms, save, pause } = vi.hoisted(() => ({ sms: vi.fn(), save: vi.fn(), pause: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { auditLog: { create: vi.fn(async () => ({})) }, salesPartnerProfile: { findUnique: vi.fn() } } }));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: vi.fn(async () => undefined), notifyUser: vi.fn(async () => undefined) }));
vi.mock("../lib/audit.js", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("../lib/sms.js", () => ({ sendSms: sms }));
vi.mock("../lib/security/inline.js", () => ({ beforeSmsCode: pause }));
vi.mock("../lib/redis.js", () => ({ getRedis: () => null }));
vi.mock("../lib/salesVisitRequests.js", async (real) => ({ ...(await real<object>()), createVisitRequest: save }));
import { prisma } from "@nolsaf/prisma";
import router from "../routes/public.visitRequests.js";
import { audit } from "../lib/audit.js";
import { notifyUser } from "../lib/notifications.js";

const app = express().set("trust proxy", 1).use(express.json()).use(router);
let n = 100, ip = 1;
const visit = () => ({ contactName: "Asha Mollel", contactPhone: `0754 210 ${++n}`, propertyName: "Meru View", propertyType: "Lodge", estimatedRooms: 12, regionCode: "OTHER", location: "Usa River", interest: "NOT_SURE", owns: true, consent: true });
const post = (body: object, from = `10.0.0.${++ip}`) => request(app).post("/").set("X-Forwarded-For", from).send(body);
const lastCode = () => sms.mock.calls.at(-1)![1].match(/\d{6}/)[0] as string;
const other = (code: string) => (code === "111111" ? "222222" : "111111");

beforeEach(() => {
  vi.clearAllMocks();
  pause.mockReturnValue(null);
  sms.mockResolvedValue({ success: true, provider: "test" });
  save.mockResolvedValue({ created: true, request: { publicRef: "VR-ABCDEFGH" }, region: null });
});

describe("the code before a visit request", () => {
  it("sends a code first and saves nothing", async () => {
    const body = visit(), res = await post(body);
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ codeSent: true, phone: `•••• 0${n}` });
    expect(sms.mock.calls[0][0]).toBe(`+255754210${n}`);
    expect(JSON.stringify(res.body)).not.toContain(lastCode());
    expect(JSON.stringify(vi.mocked(audit).mock.calls.map((c) => c.slice(1)))).not.toContain(lastCode());
    expect(save).not.toHaveBeenCalled();
  });
  it("saves with the right code, once", async () => {
    const body = visit(); await post(body); const code = lastCode();
    expect((await post({ ...body, code })).body).toMatchObject({ ref: "VR-ABCDEFGH" });
    expect((await post({ ...body, code })).body.code).toBe("CODE_GONE");
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][1]).not.toHaveProperty("code");
  });
  it("remembers which event sent the owner, and never lets that stop the request", async () => {
    const find = vi.fn(async ({ where }: any) => (where.slug === "kili-run" ? { id: 7 } : null));
    (prisma as any).salesEvent = { findFirst: find };
    save.mockResolvedValue({ created: true, request: { id: 44, publicRef: "VR-ABCDEFGH" }, region: null });
    const notes = () => vi.mocked(audit).mock.calls.filter((c) => c[1] === "SALES_EVENT_OWNER").map((c) => c.slice(2));
    const ask = async (extra: object) => { const body = { ...visit(), ...extra }; await post(body); return post({ ...body, code: lastCode() }); };
    expect((await ask({ event: "kili-run", city: "moshi" })).status).toBe(201);
    expect(notes()).toEqual([["SALES_EVENT", null, { visitRequestId: 44, place: "moshi" }, 7]]);
    expect(save.mock.calls[0][1]).not.toHaveProperty("event");
    find.mockRejectedValueOnce(new Error("down"));
    expect((await ask({ event: "kili-run" })).status).toBe(201);
    expect((await ask({ event: "<b>", city: 5 })).status).toBe(201);
    expect(notes()).toHaveLength(1);
  });
  it("notes the partner whose link brought the owner, and tells them without a name or number", async () => {
    (prisma as any).salesEvent = { findFirst: vi.fn(async () => ({ id: 7, name: "Kili run" })) };
    (prisma as any).salesPartnerProfile.findFirst = vi.fn(async () => ({ id: 3, userId: 50 }));
    save.mockResolvedValue({ created: true, request: { id: 45, publicRef: "VR-ABCDEFGH" }, region: null });
    const body = { ...visit(), event: "kili-run", by: "a".repeat(20) }; await post(body); await post({ ...body, code: lastCode() });
    expect(vi.mocked(audit).mock.calls.find((c) => c[1] === "SALES_EVENT_OWNER")?.[4]).toEqual({ visitRequestId: 45, place: null, partnerId: 3 });
    const told = vi.mocked(notifyUser).mock.calls.find((c) => c[1] === "sales_event_owner_asked")!;
    expect(told[0]).toBe(50); expect(JSON.stringify(told)).not.toMatch(/Asha|0754|Meru/);
  });
  it("does not take a code sent to another phone", async () => {
    const body = visit(); await post(body);
    expect((await post({ ...visit(), code: lastCode() })).body.code).toBe("CODE_GONE");
    expect(save).not.toHaveBeenCalled();
  });
  it("stops guessing after five tries, even with the right code", async () => {
    const body = visit(); await post(body); const code = lastCode();
    for (let i = 0; i < 5; i++) expect((await post({ ...body, code: other(code) })).body.code).toBe("WRONG_CODE");
    expect((await post({ ...body, code })).body.code).toBe("CODE_GONE");
    expect(save).not.toHaveBeenCalled();
  });
  it("sends one phone three codes an hour, however it is written and wherever from", async () => {
    const body = visit(), tail = body.contactPhone.slice(1).replace(/ /g, "");
    for (const contactPhone of [body.contactPhone, `+255${tail}`, `255${tail}`]) expect((await post({ ...body, contactPhone })).status).toBe(202);
    expect((await post(body)).status).toBe(429);
    expect(sms).toHaveBeenCalledTimes(3);
  });
  it("sends one connection five codes in 15 minutes", async () => {
    for (let i = 0; i < 5; i++) expect((await post(visit(), "10.9.9.9")).status).toBe(202);
    expect((await post(visit(), "10.9.9.9")).status).toBe(429);
  });
  it("spends no SMS on a bot, a gap, a foreign number or a paused one", async () => {
    await post({ ...visit(), website: "x" }); await post({ ...visit(), estimatedRooms: 0 }); await post({ ...visit(), contactPhone: "+254722000111" });
    pause.mockReturnValue({}); expect((await post(visit())).status).toBe(429);
    expect(sms).not.toHaveBeenCalled();
  });
  it("still works on a live server without Redis, and sends nothing when the store must be shared", async () => {
    const before = [process.env.NODE_ENV, process.env.SECURITY_STORE_MODE];
    try {
      process.env.NODE_ENV = "production"; delete process.env.SECURITY_STORE_MODE;
      const body = visit(); expect((await post(body)).status).toBe(202);
      const code = lastCode(); expect((await post({ ...body, code })).status).toBe(201);
      expect((await post({ ...body, code })).body.code).toBe("CODE_GONE");
      process.env.SECURITY_STORE_MODE = "strict"; sms.mockClear();
      const refused = await post(visit());
      expect([refused.status, refused.body.error]).toEqual([503, "We cannot check codes right now. Please try again in a few minutes."]);
      expect(sms).not.toHaveBeenCalled();
    } finally {
      process.env.NODE_ENV = before[0]; if (before[1] === undefined) delete process.env.SECURITY_STORE_MODE; else process.env.SECURITY_STORE_MODE = before[1];
    }
  });
  it("says so when the SMS did not go", async () => {
    sms.mockResolvedValue({ success: false, error: "down" });
    expect((await post(visit())).status).toBe(502);
  });
});
