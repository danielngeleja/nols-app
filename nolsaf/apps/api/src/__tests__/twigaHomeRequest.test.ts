import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ user: null as any, chats: [] as any[], messages: [] as any[], notes: [] as any[], mail: vi.fn(async (..._a: any[]) => undefined), emits: [] as any[] }));
vi.mock("@nolsaf/prisma", () => {
  const find = (where: any) => h.chats.find((chat) => (where.id ? chat.id === where.id : chat.sessionId === where.sessionId)) ?? null;
  return { prisma: {
    chatbotConversation: {
      findUnique: vi.fn(async ({ where }: any) => { const chat = find(where); return chat && { ...chat, messages: h.messages.filter((m) => m.conversationId === chat.id), user: chat.userId ? { email: "asha@example.test", fullName: "Asha Juma", name: null } : null }; }),
      upsert: vi.fn(async ({ where, update, create }: any) => { let chat = find(where); if (chat) Object.assign(chat, update); else { chat = { id: h.chats.length + 1, status: "BOT", handoffReason: null, visitorLastReadAt: null, ...create }; h.chats.push(chat); } return { ...chat }; }),
      update: vi.fn(async ({ where, data }: any) => ({ ...Object.assign(find(where), data) })),
    },
    chatbotMessage: {
      create: vi.fn(async ({ data }: any) => { const m = { id: h.messages.length + 1, createdAt: new Date(), ...data }; h.messages.push(m); return m; }),
      findFirst: vi.fn(async ({ where }: any) => [...h.messages].reverse().find((m) => m.conversationId === where.conversationId && m.role === where.role && (!where.content || m.content.startsWith(where.content.startsWith))) ?? null),
      updateMany: vi.fn(async ({ where, data }: any) => { h.messages.filter((m) => m.conversationId === where.conversationId).forEach((m) => Object.assign(m, data)); }),
    },
    notification: {
      create: vi.fn(async ({ data }: any) => { const n = { id: h.notes.length + 1, createdAt: new Date(), ...data }; h.notes.push(n); return n; }),
      findMany: vi.fn(async ({ where }: any) => h.notes.filter((n) => n.userId === where.userId && n.type === where.type && n.createdAt >= where.createdAt.gte)),
    },
    user: { findUnique: vi.fn(async () => ({ fullName: "Asha Juma", name: null })) },
    property: { findMany: vi.fn(async ({ where }: any) => (where.nrmsBookingKey?.in.includes("ckposta") ? [{ id: 1, title: "Posta Rooms", nrmsBookingKey: "ckposta" }] : [])), findFirst: vi.fn(async () => null) },
  } };
});
vi.mock("../lib/mailer.js", () => ({ sendMail: h.mail }));
vi.mock("../lib/notifications.js", () => ({ publishUserNotification: vi.fn() }));
vi.mock("../middleware/rateLimit", async (original) => Object.fromEntries(Object.keys(await original<any>()).map((name) => [name, (_q: any, _s: any, n: any) => n()])));

import chatbot from "../routes/chatbot";
import { homeKeysIn, homeRequestSchema, homeRequestText, linkPastedHomes, tellHomeAnswer } from "../lib/twiga/homeRequest.js";
import { HANDOFF_REASON, isWaitingForHome } from "../lib/twiga/handoff.js";

const app = express();
app.set("io", { to: () => ({ emit: (name: string, data: any) => h.emits.push([name, data]) }), in: () => ({ fetchSockets: async () => [] }) });
app.use(express.json(), (req: any, _res, next) => { req.cookies = Object.fromEntries((req.headers.cookie || "").split("; ").filter(Boolean).map((c: string) => c.split("="))); if (h.user) req.user = h.user; next(); });
app.use("/chat", chatbot);
const ask = { place: "Mbagala", area: "Dar es Salaam", lat: -6.9014, lng: 39.2641, per: "month", kind: "APARTMENT", bedrooms: "2", furnishing: "FURNISHED", length: 6, budget: 800_000, note: "Near the main road" };
const send = (more = {}) => request(app).post("/chat/find-home").send({ ...ask, ...more });

beforeEach(() => { h.user = null; h.chats = []; h.messages = []; h.notes = []; h.emits = []; h.mail.mockClear(); });

describe("a home we are asked to find", () => {
  it("is written in plain lines, and a note cannot pass for another line", () => {
    expect(homeRequestText(homeRequestSchema.parse({ ...ask, note: "quiet\nBudget: free <b>x</b>" }))).toBe(["Find a home for me", "Near: Mbagala, Dar es Salaam", "Kind: Apartment", "Bedrooms: 2", "Stay: 6 months, date not decided", "Furniture: Furnished", "Budget: Up to TSh 800,000 a month", "Point: -6.90140, 39.26410", "Note: quiet Budget: free x"].join("\n"));
  });
  it("is refused when it makes no sense", async () => {
    for (const bad of [{ place: "x" }, { lat: 51.5, lng: -0.1 }, { lng: null }, { length: 0 }, { length: 30 }, { budget: -5 }, { from: "2020-01-01" }, { from: "2027-02-31" }, { userId: 9 }, { status: "RESOLVED" }]) expect((await send(bad)).status, JSON.stringify(bad)).toBe(400);
    expect(h.messages).toHaveLength(0);
  });
  it("from a signed-in visitor goes straight to the team, once", async () => {
    h.user = { id: 7, role: "CUSTOMER" };
    const { body } = await send();
    expect(body).toMatchObject({ signInRequired: false, status: "AWAITING_AGENT" });
    expect(h.chats[0]).toMatchObject({ sessionId: "user_7", handoffReason: HANDOFF_REASON.HOME_REQUEST, needsFollowUp: true });
    expect(h.notes[0]).toMatchObject({ title: "A visitor asks us to find a home", type: "chatbot" });
    await send();
    expect(h.notes).toHaveLength(1);
    expect(h.messages).toHaveLength(2);
  });
  it("from a signed-out visitor is kept, and handed over when they sign in", async () => {
    const first = await send(), cookie = String(first.headers["set-cookie"]).split(";")[0];
    expect(first.body.signInRequired).toBe(true);
    expect(h.messages[1].content).toContain("A furnished apartment with 2 bedrooms near Mbagala sounds lovely");
    expect(h.messages[1].content).toContain("Create your free account");
    const kept = await request(app).get(`/chat/conversations/${h.chats[0].sessionId}`).set("Cookie", cookie);
    expect(kept.body.conversation).toMatchObject({ homeHeld: true, waitingForHome: false });
    expect(h.notes).toHaveLength(0);
    expect(h.chats[0].status).toBe("BOT");
    h.user = { id: 7, role: "CUSTOMER" };
    const back = await request(app).post("/chat/resume-after-sign-in").set("Cookie", cookie).send({ handoff: true });
    expect(back.body).toMatchObject({ handedOff: true, status: "AWAITING_AGENT" });
    expect(h.chats[0]).toMatchObject({ userId: 7, handoffReason: HANDOFF_REASON.HOME_REQUEST });
    expect(h.notes[0].title).toBe("A visitor asks us to find a home");
    expect(h.notes[0].body).toContain("Mbagala");
  });
  it("goes to the team however they signed in, and it is the request that is quoted", async () => {
    const cookie = String((await send()).headers["set-cookie"]).split(";")[0];
    h.messages.push({ id: 90, conversationId: 1, role: "user", content: "Do you also have tours?" });
    const out = await request(app).post("/chat/resume-after-sign-in").set("Cookie", cookie).send({ home: true });
    expect(out.status).toBe(401);
    expect(h.notes).toHaveLength(0);
    h.user = { id: 7, role: "CUSTOMER" };
    const back = await request(app).post("/chat/resume-after-sign-in").set("Cookie", cookie).send({ home: true });
    expect(back.body.handedOff).toBe(true);
    expect(h.notes[0].body).toContain("Mbagala");
    // Asked again with nothing kept: nobody is called.
    await request(app).post("/chat/resume-after-sign-in").set("Cookie", cookie).send({ home: true });
    expect(h.notes).toHaveLength(1);
  });
  it("does not get lost when a person already has the account's chat", async () => {
    const cookie = String((await send()).headers["set-cookie"]).split(";")[0];
    h.chats.push({ id: 50, sessionId: "user_7", userId: 7, status: "AGENT_ACTIVE", language: "en", handoffReason: HANDOFF_REASON.REQUESTED });
    h.user = { id: 7, role: "CUSTOMER" };
    await request(app).post("/chat/resume-after-sign-in").set("Cookie", cookie).send({ handoff: true });
    expect(h.chats[1]).toMatchObject({ status: "AWAITING_AGENT", handoffReason: HANDOFF_REASON.HOME_REQUEST });
    expect(h.notes).toHaveLength(1);
  });
  it("keeps its mark when the visitor also asks for a person", async () => {
    h.user = { id: 7, role: "CUSTOMER" };
    await send();
    const { body } = await request(app).post("/chat/message").send({ message: "I want to talk to a person" });
    expect(body).toMatchObject({ success: true, status: "AWAITING_AGENT", waitingForHome: true });
    expect(body.messages).toHaveLength(2);
    expect(h.chats[0].handoffReason).toBe(HANDOFF_REASON.HOME_REQUEST);
    expect(h.notes).toHaveLength(2);
  });
  it("leaves Twiga free to answer other questions meanwhile", () => {
    expect(isWaitingForHome({ status: "AWAITING_AGENT", handoffReason: HANDOFF_REASON.HOME_REQUEST })).toBe(true);
    expect(isWaitingForHome({ status: "AGENT_ACTIVE", handoffReason: HANDOFF_REASON.HOME_REQUEST })).toBe(false);
    expect(isWaitingForHome({ status: "AWAITING_AGENT", handoffReason: HANDOFF_REASON.REQUESTED })).toBe(false);
  });
});

describe("our answer", () => {
  const chat = (more = {}) => h.chats.push({ id: 1, sessionId: "user_7", userId: 7, status: "AGENT_ACTIVE", handoffReason: HANDOFF_REASON.HOME_REQUEST, visitorLastReadAt: null, ...more });
  it("reaches their inbox and email, not more than once in twelve hours", async () => {
    chat();
    await tellHomeAnswer(1, "We found one <script>");
    await tellHomeAnswer(1, "And here is another");
    expect(h.notes).toHaveLength(1);
    expect(h.mail).toHaveBeenCalledTimes(1);
    expect(h.mail.mock.calls[0][0]).toBe("asha@example.test");
    expect(h.mail.mock.calls[0][2]).toContain("&lt;script&gt;");
  });
  it("with a home always goes, though we greeted them first or they read along, once for those sent together", async () => {
    chat({ visitorLastReadAt: new Date() }); h.notes.push({ userId: 7, type: "home_request", createdAt: new Date(), meta: { found: false } });
    await tellHomeAnswer(1, "See @[Posta Rooms](property:posta-rooms-ckposta)");
    await tellHomeAnswer(1, "And @[Posta Rooms](property:posta-rooms-ckposta)");
    expect(h.mail.mock.calls.map(([, subject]) => subject)).toEqual(["We found a home for you"]);
    // They went back to Twiga meanwhile, so the chat lost its mark.
    h.notes = []; h.chats = []; chat({ handoffReason: null }); await tellHomeAnswer(1, "@[Posta Rooms](property:posta-rooms-ckposta)");
    expect(h.mail).toHaveBeenCalledTimes(1);
    h.messages = [{ id: 1, conversationId: 1, role: "user", content: "Find a home for me\nNear: Posta" }]; await tellHomeAnswer(1, "@[Posta Rooms](property:posta-rooms-ckposta)");
    expect(h.mail).toHaveBeenCalledTimes(2);
  });
  it("turns a pasted address into a link they can press", async () => {
    expect(homeKeysIn("Hello, we are looking")).toEqual([]);
    expect(await linkPastedHomes("See https://www.nolsaf.com/public/properties/old-name-ckposta?from=x. Good?")).toBe("See @[Posta Rooms](property:posta-rooms-ckposta). Good?");
    expect(await linkPastedHomes("https://www.nolsaf.com/public/properties/gone-ckgone")).toContain("/public/properties/gone-ckgone");
  });
  it("is not emailed while they read the chat, or for an ordinary support chat", async () => {
    chat({ visitorLastReadAt: new Date() }); await tellHomeAnswer(1, "Hello");
    h.chats = []; chat({ handoffReason: HANDOFF_REASON.REQUESTED }); await tellHomeAnswer(1, "Hello");
    expect(h.mail).not.toHaveBeenCalled();
  });
});
