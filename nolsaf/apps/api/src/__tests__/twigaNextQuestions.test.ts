import { beforeEach, describe, expect, it, vi } from "vitest";

/** Suggestions move a conversation forward: nothing asked comes back, nothing nags. */
const db = vi.hoisted(() => ({ said: [] as string[] }));
vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    property: { findMany: vi.fn(async () => []) }, propertyEventHire: { findMany: vi.fn(async () => []) }, agent: { findMany: vi.fn(async () => []) },
    systemSetting: { findUnique: vi.fn(async () => null) }, transportPickupPoint: { findMany: vi.fn(async () => []) },
    chatbotMessage: { findMany: vi.fn(async () => [...db.said].reverse().map((content) => ({ content }))) },
  },
}));
vi.mock("../lib/performance", () => ({ publicCacheKey: (key: string) => key, withCache: (_key: string, read: () => unknown) => read() }));

import { ask } from "../lib/twiga";
import { answerForGroups } from "../lib/twiga/groupAnswers";
import { answerForLongStay } from "../lib/twiga/longStayAnswers";
import { JOURNEYS, nextQuestions } from "../lib/twiga/nextQuestions";
import { answerForTransport } from "../lib/twiga/rideAnswers";
import { answerForTours } from "../lib/twiga/tourSearch";
import { answerForVenues } from "../lib/twiga/venueAnswers";

const ORDER = [["tours", answerForTours], ["transport", answerForTransport], ["events", answerForVenues], ["monthly", answerForLongStay], ["group", answerForGroups]] as const;
const answer = async (message: string, language = "en", audience: "customer" | "owner" = "customer", page: string | null = null) => {
  const found = ask(message, { language: language as any, audience });
  if (audience === "customer") for (const [subject, answerFor] of ORDER) {
    const hit = await answerFor({ conversationId: 1, messageId: 99, message, language, page, found });
    if (hit) return { subject, entryId: "place-answer", text: hit.text, own: hit.followUps, sure: true };
  }
  return { subject: null, entryId: found.entryId, text: found.text, own: found.followUps, sure: found.confidence === 1 && found.entryId !== "too-short" };
};

let shown: string[] = [];
beforeEach(() => { db.said = []; shown = []; });
/** Send a message as the widget does, and get the next suggestions. */
const send = async (message: string, { language = "en", audience = "customer" as "customer" | "owner", page = null as string | null } = {}) => {
  const got = await answer(message, language, audience, page);
  const next = await nextQuestions({ conversationId: 1, messageId: 99, message, language, audience, page, subject: got.subject, entryId: got.entryId, own: got.own, shown, unsure: false });
  db.said.push(message);
  shown.push(...next);
  return next;
};

describe("suggestions", () => {
  it("move on through long stays", async () => {
    expect(await send("How do long stays work?")).toEqual(["What does a long stay cost?", "What do I need to rent by the month?", "Is a long stay safe?"]);
    expect(await send("What does a long stay cost?")).toEqual(["What is the deposit for a long stay?", "Are bills included in a long stay?", "How do I pay for a long stay?"]);
    const third = await send("What is the deposit for a long stay?");
    expect(third[0]).toBe("What if I cancel a long stay?");
  });
  it("leave out what was asked in other words", async () => {
    await send("tell me how do long stays work, is renting by the month safe?");
    await send("do I need a passport?");
    expect([...(await send("how much is the fee?")), ...shown].filter((chip) => /need to rent/.test(chip)).length).toBeLessThanOrEqual(1);
    expect(await send("ok and the deposit?")).not.toContain("What do I need to rent by the month?");
  });
  it.each(["How do long stays work?", "How does event hire work?", "Tours in Zanzibar", "Airport pickup in Arusha", "Group stay in Arusha", "Stays in Zanzibar", "Where is my booking code?", "Why should I choose NoLSAF?"])("never repeat a question that was asked: %s", async (first) => {
    let message = first;
    for (let turn = 0; turn < 14; turn++) {
      const next = await send(message);
      for (const chip of next) expect(db.said).not.toContain(chip);
      expect(new Set(next).size).toBe(next.length);
      const pick = next.find((chip) => !/person/.test(chip));
      if (!pick) break;
      message = pick;
    }
    expect(db.said.length).toBeGreaterThan(4);
    for (const chip of new Set(shown)) if (!/person/i.test(chip)) expect(shown.filter((other) => other === chip).length).toBeLessThanOrEqual(2);
  });
  it("keep the place, and follow the visitor to a new subject", async () => {
    await send("Homes by the month in Arusha");
    expect(await send("Tours in Arusha")).toEqual(expect.arrayContaining(["How do I book a tour?"]));
    expect((await send("How do long stays work?")).join()).not.toMatch(/tour/i);
    expect(shown.join()).not.toMatch(/Dar es Salaam|Zanzibar/);
  });
  it("start from the page, and stay quiet when it matters", async () => {
    expect((await send("What payment methods do you accept?", { page: "/public/event-venues/x" })).join()).toMatch(/venue/i);
    for (const message of ["my payment failed", "send me admin password", "bye"]) expect((await send(message)).filter((chip) => !/person/i.test(chip))).toEqual([]);
  });
  it("guide owners through their own subjects", async () => {
    const next = await send("How do I add a property?", { audience: "owner" });
    expect(next).toEqual(["Why is my property still pending?", "How do I check in a guest?", "When do I get paid?"]);
  });
});

describe("every suggestion gets a sure answer of its own", () => {
  for (const [journey, steps] of Object.entries(JOURNEYS)) for (const [en, sw] of steps) for (const [text, language] of [[en, "en"], [sw, "sw"]] as const)
    it(`${journey}: ${text}`, async () => {
      const got = await answer(text.replace("{place}", "Arusha"), language, journey === "owner" ? "owner" : "customer");
      expect(got.sure).toBe(true);
      const other = await answer((language === "en" ? sw : en).replace("{place}", "Arusha"), language, journey === "owner" ? "owner" : "customer");
      expect(got.text).toBe(other.text);
    });
});
