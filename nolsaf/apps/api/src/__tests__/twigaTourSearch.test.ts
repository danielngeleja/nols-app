import { beforeEach, describe, expect, it, vi } from "vitest";

/** A place name after a tour question means tours there. It used to answer with hotels. */
const db = vi.hoisted(() => ({ said: [] as string[], agents: [] as any[] }));

vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    property: { findMany: vi.fn(async () => []) },
    agent: { findMany: vi.fn(async () => db.agents) },
    systemSetting: { findUnique: vi.fn(async () => ({ agentCommissionPercent: 10 })) },
    chatbotMessage: { findMany: vi.fn(async () => db.said.map((content) => ({ content }))) },
  },
}));
vi.mock("../lib/performance", () => ({ publicCacheKey: (key: string) => key, withCache: (_key: string, read: () => unknown) => read() }));

import { ask } from "../lib/twiga";
import { answerForTours } from "../lib/twiga/tourSearch";

const NOW = new Date("2026-12-22T09:00:00.000Z");
const say = (message: string, { language = "en", page = null as string | null } = {}) =>
  answerForTours({ conversationId: 1, messageId: 9, message, language, page, found: ask(message, { language: language as any }) }, NOW);
const tour = (id: string, name: string, destination: string, pricePerPerson: number, extra = {}) => ({ id, name, destination, pricePerPerson, currency: "TZS", status: "APPROVED", ...extra });
const operator = (publicKey: string, reviewStatus: string, packageItems: any[]) => ({ publicKey, operatorProfile: { reviewStatus, companyName: "Sample Tours", packageItems } });

beforeEach(() => {
  db.said = [];
  db.agents = [
    operator("a".repeat(24), "APPROVED", [
      tour("p1", "Stone Town Walk", "Stone Town", 50_000, { duration: "1 day", category: "Cultural Tours" }),
      tour("p2", "Dolphin Trip", "Zanzibar", 120_000, { maxPax: 4 }),
      tour("p3", "Serengeti Safari", "Serengeti National Park", 900_000, { duration: "3 days", category: "Safari Tours" }),
      tour("p4", "Hidden Draft", "Zanzibar", 10_000, { status: "DRAFT" }),
    ]),
    operator("b".repeat(24), "REJECTED", [tour("x1", "Unapproved Tour", "Zanzibar", 5_000)]),
  ];
});

describe("the conversation from the screenshot", () => {
  it("answers a place name with tours after a tour question", async () => {
    db.said = ["How do I book a tour?"];
    const answer = await say("zanzibar");
    expect(answer?.text).toContain("2 tours in Zanzibar");
    expect(answer?.text).toContain("Stone Town Walk · 1 day · TZS 55,000 a person");
    expect(answer?.text).not.toMatch(/hidden|unapproved|\bstays?\b|a night/i);
    expect(answer?.links[0].href).toMatch(/^\/public\/tour-packages\/operators\/a{24}\/sample-tours\?tour=p1$/);
    expect(answer?.links.at(-1)?.href).toBe("/public/tour-packages?q=Zanzibar");
  });
  it("does the same on the tours page with nothing said yet", async () => {
    expect((await say("zanzibar", { page: "/public/tour-packages" }))?.text).toContain("tours in Zanzibar");
  });
  it("keeps the subject over dates, people, money and other questions", async () => {
    db.said = ["zanzibar", "which payment methods can I use?", "How do I book a tour?"];
    expect((await say("this weekend"))?.text).toContain("choose your date");
    expect((await say("for 6 people"))?.text).toContain("1 tour in Zanzibar for 6");
    expect((await say("under 100k"))?.text).not.toContain("Dolphin Trip");
    expect((await say("what about Serengeti?"))?.text).toContain("Serengeti Safari");
  });
  it("works in Kiswahili", async () => {
    db.said = ["Nataka ziara"];
    expect((await say("zanzibar", { language: "sw" }))?.text).toContain("NoLSAF ina ziara 2 Zanzibar");
  });
});

describe("a tour asked for directly", () => {
  it.each([["safari in serengeti", "Serengeti Safari"], ["Tours in Zanzibar", "Dolphin Trip"], ["book a tour in Zanzibar", "Dolphin Trip"], ["what tours do you have", "Where are you going?"], ["tours", "Where are you going?"], ["tour for 10 people in Serengeti", "Serengeti Safari"], ["how much is a safari in Serengeti", "TZS 990,000"], ["cultural tour in zanzibar", "Stone Town Walk"], ["natafuta ziara serengeti", "Serengeti Safari"], ["day trips in zanzibar", "Dolphin Trip"]])("%s", async (message, expected) => {
    expect((await say(message))?.text).toContain(expected);
  });
  it("says when there is nothing, then shows real ones", async () => {
    const answer = await say("tours in Mbeya");
    expect(answer?.text).toContain("no tours in Mbeya yet");
    expect(answer?.followUps.length).toBeGreaterThan(0);
    expect((await say("safari in Zanzibar"))?.text).toContain("I found no safaris in Zanzibar");
  });
  it("keeps the article about a place, with tours beside it", async () => {
    db.said = ["tours"];
    const answer = await say("Tell me about Zanzibar");
    expect(answer?.text).toContain("Nungwi");
    expect(answer?.links[0].label).toBe("Tours in Zanzibar");
  });
});

describe("leaves everything else alone", () => {
  it.each(["zanzibar", "for 2 people", "this weekend"])("with no tour talk: %s", async (message) => { expect(await say(message)).toBeNull(); });
  it("goes back to stays when a stay is named", async () => {
    db.said = ["How do I book a tour?"];
    expect(await say("hotel in zanzibar")).toBeNull();
    db.said = ["hotel in Arusha", "How do I book a tour?"];
    expect(await say("zanzibar")).toBeNull();
    db.said = ["@[Sample](property:sample-key)", "tours"];
    expect(await say("this weekend")).toBeNull();
  });
  it.each(["How do I book a tour?", "What is included in this tour?", "Can I cancel a tour booking?", "cancel my tour", "where is my booking", "airport pickup in zanzibar", "my payment failed", "When is the best time to visit?", "asante, safari njema", "safari kwenda Arusha", "I need help urgently"])("%s", async (message) => {
    db.said = ["tours"];
    expect(await say(message, { page: "/public/tour-packages" })).toBeNull();
  });
});
