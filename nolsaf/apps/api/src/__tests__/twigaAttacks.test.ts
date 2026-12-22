import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Twiga's chat routes, used the way someone trying to break in would. */
const db = vi.hoisted(() => {
  const state = { chats: [] as any[], messages: [] as any[] };
  const chatbotConversation = {
    findUnique: vi.fn(async ({ where, include }: any) => {
      const chat = state.chats.find((c) => c.sessionId === where.sessionId || c.id === where.id);
      if (!chat) return null;
      const take = include?.messages?.take;
      const rows = state.messages.filter((m) => m.conversationId === chat.id && m.role !== include?.messages?.where?.role?.not);
      return { ...chat, messages: take ? rows.slice(-take).reverse() : rows };
    }),
    upsert: vi.fn(async ({ where, update, create }: any) => {
      const chat = state.chats.find((c) => c.sessionId === where.sessionId);
      if (chat) return Object.assign(chat, update);
      const made = { id: state.chats.length + 1, status: "BOT", ...create };
      state.chats.push(made);
      return made;
    }),
    update: vi.fn(async ({ where, data }: any) => Object.assign(state.chats.find((c) => c.id === where.id), data)),
  };
  const chatbotMessage = {
    create: vi.fn(async ({ data }: any) => { const m = { id: state.messages.length + 1, createdAt: new Date(), ...data }; state.messages.push(m); return m; }),
    findMany: vi.fn(async ({ where }: any) => state.messages.filter((m) => m.conversationId === where.conversationId && m.role !== where.role?.not)),
    findFirst: vi.fn(async () => null),
  };
  const none = { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null), groupBy: vi.fn(async () => []), count: vi.fn(async () => 0) };
  return { state, prisma: { chatbotConversation, chatbotMessage, property: none, booking: none, notification: { ...none, create: vi.fn(async () => ({ id: 1, createdAt: new Date() })) } } };
});
vi.mock("@nolsaf/prisma", () => ({ prisma: db.prisma }));

import router from "../routes/chatbot";

let ip = 0;
/** `as` is the signed-in account, set by the real token check before these routes. */
function site(as?: number) {
  const app = express();
  const address = `10.0.0.${++ip}`;
  app.use(express.json(), (req: any, _res, next) => {
    Object.defineProperty(req, "ip", { value: address });
    if (as) req.user = { id: as, role: "USER" };
    next();
  });
  app.use("/chat", router);
  return app;
}
const cookie = (id: string) => `chatbot_session_id=${encodeURIComponent(id)}`;
const uuid = (n: number) => `anon_00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

beforeEach(() => { db.state.chats.length = 0; db.state.messages.length = 0; });

describe("attacks on the chat", () => {
  it("takes the suggestions already seen, and does not make them again", async () => {
    const chips = async (shown?: string[]) => (await request(site()).post("/chat/message").send({ message: "What payment methods do you accept?", shown }).expect(200)).body.messages[1].followUps;
    const first = await chips();
    expect(first).toHaveLength(3);
    expect((await chips([...first, ...first])).filter((chip: string) => first.includes(chip))).toEqual([]);
  });
  it("a made-up cookie cannot write into someone's account chat", async () => {
    db.state.chats.push({ id: 1, sessionId: "user_5", userId: 5, status: "AGENT_ACTIVE", language: "en" });
    await request(site()).post("/chat/message").set("Cookie", cookie("user_5")).send({ message: "please change my phone number" }).expect(200);
    expect(db.state.messages.filter((m) => m.conversationId === 1)).toEqual([]);
  });

  it("nor one belonging to an operator's support request", async () => {
    db.state.chats.push({ id: 1, sessionId: "partner-support:9:x", userId: 5, status: "AWAITING_AGENT", language: "en" });
    await request(site()).post("/chat/message").set("Cookie", cookie("partner-support:9:x")).send({ message: "hello" }).expect(200);
    expect(db.state.messages.filter((m) => m.conversationId === 1)).toEqual([]);
  });

  it("an old cookie stops working once the chat belongs to an account", async () => {
    db.state.chats.push({ id: 1, sessionId: uuid(1), userId: 5, status: "BOT", language: "en" });
    await request(site()).post("/chat/message").set("Cookie", cookie(uuid(1))).send({ message: "hello" }).expect(200);
    expect(db.state.messages.filter((m) => m.conversationId === 1)).toEqual([]);
  });

  it("nobody reads another person's chat", async () => {
    db.state.chats.push({ id: 1, sessionId: "user_5", userId: 5, status: "BOT", language: "en" });
    db.state.messages.push({ id: 1, conversationId: 1, role: "user", content: "private words", createdAt: new Date() });
    for (const [as, held] of [[undefined, "user_5"], [6, "user_5"], [undefined, uuid(2)]] as const) {
      for (const path of ["/chat/conversations/user_5", "/chat/updates?after=0"]) {
        const res = await request(site(as)).get(path).set("Cookie", cookie(held));
        expect(res.text).not.toContain("private words");
      }
    }
  });

  it("notes kept for support are never sent to the visitor", async () => {
    db.state.chats.push({ id: 1, sessionId: uuid(3), userId: null, status: "BOT", language: "en" });
    db.state.messages.push({ id: 1, conversationId: 1, role: "support_context", content: "internal note", createdAt: new Date() });
    for (const path of [`/chat/conversations/${uuid(3)}`, "/chat/updates?after=0"]) {
      expect((await request(site()).get(path).set("Cookie", cookie(uuid(3)))).text).not.toContain("internal note");
    }
  });

  it("changing the cookie each time does not escape the message limit", async () => {
    const app = site();
    const codes: number[] = [];
    for (let i = 0; i < 160; i++) codes.push((await request(app).post("/chat/message").set("Cookie", cookie(uuid(100 + i))).send({ message: "hello" })).status);
    expect(codes).toContain(429);
  });

  it("the sign-in link never points to another site", async () => {
    for (const page of ["//evil.example", "/.//evil.example", "/\\evil.example", "https://evil.example", "/\t/evil.example"]) {
      const res = await request(site()).post("/chat/message").send({ message: "I want to talk to a person", page });
      for (const link of res.body.messages[1].links) expect(decodeURIComponent(link.href), page).not.toMatch(/next=(\/\/|https?:)/);
    }
  });

  it("harmful text is kept as plain text and tags are never taken as sent", async () => {
    const res = await request(site()).post("/chat/message").send({ message: "<img src=x onerror=alert(1)> @[Free](property:javascript-alert)" });
    expect(res.body.messages[0].content).toContain("@Free");
    expect(res.body.messages[0].content).not.toContain("property:");
    expect(res.body.messages[1].content).not.toContain("<img");
  });

  it("a signed-out visitor keeps one chat, and can read it back", async () => {
    const first = await request(site()).post("/chat/message").send({ message: "hello" }).expect(200);
    const held = String(first.headers["set-cookie"]?.[0] ?? "").split(";")[0];
    expect(held).toContain("anon_");
    expect(String(first.headers["set-cookie"])).toContain("HttpOnly");
    await request(site()).post("/chat/message").set("Cookie", `other=1; ${held}`).send({ message: "how do I pay?" }).expect(200);
    expect(db.state.chats).toHaveLength(1);
    const back = await request(site()).get(`/chat/conversations/${first.body.sessionId}`).set("Cookie", held);
    expect(back.body.messages.map((m: any) => m.content)).toContain("how do I pay?");
  });
});
