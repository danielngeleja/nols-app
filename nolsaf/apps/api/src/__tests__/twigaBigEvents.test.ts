import { beforeEach, describe, expect, it, vi } from "vitest";

/** Marathons and festivals: only what the live event pages say, and the plain truth about the rest. */
const db = vi.hoisted(() => ({ said: [] as string[], events: [] as any[], places: [] as any[] }));
vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    property: { findMany: vi.fn(async () => []) }, agent: { findMany: vi.fn(async () => []) }, propertyEventHire: { findMany: vi.fn(async () => []) }, systemSetting: { findUnique: vi.fn(async () => null) },
    chatbotMessage: { findMany: vi.fn(async () => db.said.map((content) => ({ content }))) }, transportPickupPoint: { findMany: vi.fn(async () => []) },
    transportAvailability: { findFirst: vi.fn(async () => null), findUnique: vi.fn(async () => null) },
    salesEvent: { findMany: vi.fn(async () => db.events) }, salesEventPlace: { findMany: vi.fn(async () => db.places) }, salesEventStay: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("../lib/performance", () => ({ publicCacheKey: (key: string) => key, withCache: (_key: string, read: () => unknown) => read() }));

import { ask } from "../lib/twiga";
import { answerForBigEvents } from "../lib/twiga/bigEventAnswers";
import { answerForGroups } from "../lib/twiga/groupAnswers";
import { nextQuestions } from "../lib/twiga/nextQuestions";
import { answerForTransport } from "../lib/twiga/rideAnswers";
import { answerForTours } from "../lib/twiga/tourSearch";
import { answerForVenues } from "../lib/twiga/venueAnswers";

const NOW = new Date("2026-12-24T09:00:00.000Z");
const say = async (message: string, { language = "en", page = null as string | null } = {}) => {
  const input = { conversationId: 1, messageId: 9, message, language, page, found: ask(message, { language: language as any, audience: "customer" }) };
  for (const [subject, answer] of [["bigEvents", answerForBigEvents], ["tours", answerForTours], ["transport", answerForTransport], ["events", answerForVenues], ["group", answerForGroups]] as const) {
    const hit = await answer(input, NOW);
    if (hit) return { subject, ...hit, hrefs: hit.links.map((link) => link.href) };
  }
  return null;
};
const d = (on: string) => new Date(`${on}T00:00:00Z`);
const event = (id: number, slug: string, name: string, from: string | null, to = from, extra = {}) => ({ id, slug, name, story: null, officialUrl: null, startsOn: from && d(from), endsOn: to && d(to), expected: null, ...extra });
const at = (eventId: number, slug: string, region: string, venue: string | null = null, country = "TZ") => ({ id: eventId * 10 + slug.length, eventId, slug, country, region, venue, latitude: null, longitude: null, radiusKm: 15, days: null, sortOrder: 0 });

beforeEach(() => {
  db.said = [];
  db.events = [
    event(1, "kili-2026", "Kilimanjaro Marathon 2026", "2026-02-22"), event(2, "kili-2027", "Kilimanjaro Marathon 2027", "2027-02-07", "2027-02-07", { officialUrl: "https://organiser.example" }),
    event(3, "busara-2027", "Sauti za Busara", "2027-02-11", "2027-02-14"), event(4, "afcon-2027", "Africa Cup of Nations (AFCON)", "2027-06-19", "2027-07-17"),
    event(5, "athletics-2029", "World Athletics Championships", "2029-09-08", "2029-09-16"), event(6, "lake-run-2026", "Mwanza Lake Run", "2026-10-03"), event(7, "coast-fair", "Tanga Trade Fair", null, null, { expected: "June 2028" }),
  ];
  db.places = [at(1, "moshi", "Kilimanjaro", "Moshi Stadium"), at(2, "moshi", "Kilimanjaro", "Moshi Stadium"), at(3, "zanzibar", "Zanzibar", "Old Fort"), at(4, "arusha", "Arusha"), at(4, "zanzibar", "Zanzibar"), at(4, "nairobi", "Nairobi", null, "KE"), at(5, "nairobi", "Nairobi", null, "KE"), at(6, "mwanza", "Mwanza"), at(7, "tanga", "Tanga")];
});

describe("an event people name", () => {
  it.each(["I am going to Kilimanjaro Marathon, where can I sleep?", "kili marathon", "hotels for kilimanjaro marathon", "KILIMANJARO MARATHONS 2027", "when is the kilimanjro marathon", "nataka malazi ya kilimanjaro marathon"])("knows %s", async (message) => {
    const answer = await say(message);
    expect(answer?.subject).toBe("bigEvents"); expect(answer?.text).toContain("7 February 2027, at Moshi Stadium, Kilimanjaro"); expect(answer?.hrefs).toEqual(["/public/events/kili-2027"]);
  });
  it("answers in Kiswahili", async () => {
    expect((await say("Kilimanjaro marathon ni lini?", { language: "sw" }))?.text).toMatch(/^Kilimanjaro Marathon 2027 ni 7 Februari 2027, Moshi Stadium/);
  });
  it("knows an event with no word such as marathon in its name", async () => {
    expect((await say("stays for sauti za busara"))?.text).toContain("from 11 to 14 February 2027, at Old Fort");
  });
  it("leaves the mountain, a town and a continent alone", async () => {
    for (const message of ["Kilimanjaro", "hotels in Kilimanjaro", "Stays in Zanzibar", "how do I climb Kilimanjaro", "is africa safe", "I run a hotel in Mwanza", "do you have a match for my budget", "Dar es Salaam", "What is the next step?", "Hotels in Arusha for 2 nights"]) expect((await say(message))?.subject, message).not.toBe("bigEvents");
  });
  it("gives way to a tour, a ride and a hall", async () => {
    expect((await say("a tour in Arusha after Kilimanjaro Marathon"))?.subject).not.toBe("bigEvents");
    expect((await say("airport pickup for Kilimanjaro Marathon"))?.subject).not.toBe("bigEvents");
    expect((await say("wedding venues in Arusha"))?.subject).toBe("events");
  });
  it("opens the city asked for, and says where NoLSAF does not book", async () => {
    const zanzibar = await say("afcon in zanzibar");
    expect(zanzibar?.hrefs).toEqual(["/public/events/afcon-2027?city=zanzibar"]);
    expect((await say("afcon"))?.text).toContain("not yet in Nairobi");
    expect((await say("world athletics championships"))?.text).toContain("NoLSAF does not book stays in Nairobi yet.");
  });
  it("says a finished one is over, and never invents the next", async () => {
    const answer = await say("Mwanza Lake Run");
    expect(answer?.text).toMatch(/was held on 3 October 2026 in Mwanza\. NoLSAF does not have its next dates yet/); expect(answer?.hrefs).toEqual(["/public/events"]);
  });
  it("says when another year is asked for, and when dates are not announced", async () => {
    expect((await say("kilimanjaro marathon 2028"))?.text).toMatch(/^NoLSAF has no 2028 dates for it\./);
    expect((await say("tanga trade fair"))?.text).toContain("no announced dates yet. It is expected: June 2028");
  });
  it("offers a group the group way", async () => {
    expect((await say("we are 20 people coming for kilimanjaro marathon"))?.hrefs).toContain("/public/group-stays");
  });
});

describe("questions about it", () => {
  it("sends entry to the organiser, also as the next question", async () => {
    db.said = ["kili marathon"];
    const answer = await say("where do I get tickets?");
    expect(answer?.text).toContain("not from NoLSAF"); expect(answer?.hrefs[0]).toBe("https://organiser.example");
  });
  it("gives the nights, from the talk or from the page", async () => {
    db.said = ["kili marathon"];
    expect((await say("Which nights should I book for the event?"))?.text).toContain("arrive 6 February 2027 and leave 8 February 2027");
    db.said = [];
    expect((await say("Which nights should I book for the event?", { page: "/public/events/busara-2027" }))?.text).toContain("Sauti za Busara");
    expect((await say("when is it?", { page: "/public/events/busara-2027" }))?.text).toContain("Old Fort");
  });
  it("shows an owner how near their place is", async () => {
    expect((await say("I have a house near Kilimanjaro Marathon"))?.hrefs).toEqual(["/public/events/kili-2027/owners?city=moshi"]);
  });
  it("takes no ticket question when no event was talked of", async () => {
    expect((await say("do I get a ticket for my booking?"))?.subject).not.toBe("bigEvents");
  });
});

describe("events in general", () => {
  it("leaves paying and cancelling to the rules every stay has", async () => {
    for (const message of ["cancel my booking for kilimanjaro marathon", "how do i pay for kilimanjaro marathon stay"]) expect(await say(message), message).toBeNull();
    expect(ask("how do i pay for kilimanjaro marathon stay").entryId).not.toBe("event-stays");
  });
  it("never claims to run the event, or to know its fee", async () => {
    expect((await say("is nolsaf the organiser of kilimanjaro marathon?"))?.text).toContain("We are not the organiser");
    expect((await say("how much is kilimanjaro marathon"))?.text).toContain("the organiser sets it");
  });
  it("knows a festival by its story when its name does not say so", async () => {
    db.events.find((e) => e.id === 3).story = "A music festival by the sea.";
    expect((await say("music festival in zanzibar"))?.text).toMatch(/^Coming up in Zanzibar:\n- Sauti za Busara/);
  });
  it("lists what is coming, soonest first, without the finished ones", async () => {
    const answer = await say("Which events are coming?");
    expect(answer?.text).toMatch(/^Coming up:\n- Kilimanjaro Marathon 2027 · 7 February 2027 · Kilimanjaro\n- Sauti za Busara/); expect(answer?.text).not.toContain("Lake Run"); expect(answer?.hrefs.at(-1)).toBe("/public/events");
  });
  it("is honest when there is none of that kind there", async () => {
    const answer = await say("is there a marathon in Dodoma?");
    expect(answer?.text).toMatch(/^NoLSAF has no marathon or run in Dodoma listed yet\.\n\nListed now:\n- Kilimanjaro Marathon 2027/); expect(answer?.hrefs[0]).toBe("/public/properties?q=Dodoma");
  });
  it("still answers when no event is live", async () => {
    db.events = [];
    expect((await say("nbc marathon"))?.text).toMatch(/^NoLSAF has no marathon or run listed yet\./);
  });
  it("suggests the next useful question, not the one just asked", async () => {
    const next = await nextQuestions({ conversationId: 1, messageId: 9, message: "Which events are coming?", language: "en", audience: "customer", page: null, subject: "bigEvents", entryId: "place-answer", own: [], shown: [], unsure: false }, NOW);
    expect(next.slice(0, 2)).toEqual(["Which nights should I book for the event?", "Where do I get event tickets?"]);
  });
});
