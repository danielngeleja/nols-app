import { beforeEach, describe, expect, it, vi } from "vitest";

/** Rides and group stays keep their subject, as tours do, and only say what is true. */
const db = vi.hoisted(() => ({ said: [] as string[], open: [] as string[], stays: [] as any[] }));

vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    property: { findMany: vi.fn(async () => db.stays) },
    agent: { findMany: vi.fn(async () => []) },
    systemSetting: { findUnique: vi.fn(async () => ({ agentCommissionPercent: 10 })) },
    chatbotMessage: { findMany: vi.fn(async () => db.said.map((content) => ({ content }))) },
    transportAvailability: {
      findFirst: vi.fn(async () => null),
      findUnique: vi.fn(async ({ where: { regionName_district_ward: at } }: any) => (db.open.includes(at.regionName) && !at.district ? { isEnabled: true } : null)),
    },
    transportPickupPoint: {
      findMany: vi.fn(async () => [
        { name: "Karume Airport", shortLabel: "ZNZ", city: "Zanzibar", category: "airport", latitude: -6.222, longitude: 39.2249 },
        { name: "Zanzibar Ferry Port", shortLabel: "Port", city: "Zanzibar", category: "ferry_port", latitude: -6.158, longitude: 39.189 },
        { name: "Nyerere Airport", shortLabel: "DAR", city: "Dar es Salaam", category: "airport", latitude: -6.8781, longitude: 39.2026 },
        { name: "Kilimanjaro Airport", shortLabel: "JRO", city: "Kilimanjaro", category: "airport", latitude: -3.4294, longitude: 37.0745 },
      ]),
    },
  },
}));
vi.mock("../lib/performance", () => ({ publicCacheKey: (key: string) => key, withCache: (_key: string, read: () => unknown) => read() }));

import { ask } from "../lib/twiga";
import { answerForGroups } from "../lib/twiga/groupAnswers";
import { answerForTransport } from "../lib/twiga/rideAnswers";
import { answerForTours } from "../lib/twiga/tourSearch";
import { calculateDistance, usualFare } from "../lib/rideFare";

const NOW = new Date("2026-12-22T09:00:00.000Z");
/** The same order as the chat route. */
const say = async (message: string, { language = "en", page = null as string | null } = {}) => {
  const input = { conversationId: 1, messageId: 9, message, language, page, found: ask(message, { language: language as any, audience: "customer" }) };
  for (const [subject, answer] of [["tours", answerForTours], ["transport", answerForTransport], ["group", answerForGroups]] as const) {
    const hit = await answer(input, NOW);
    if (hit) return { subject, ...hit, all: `${hit.text}\n${hit.links.map((link) => `${link.label} ${link.href}`).join("\n")}` };
  }
  return null;
};
const RIDES = { page: "/account/rides" }, GROUPS = { page: "/public/group-stays" };

beforeEach(() => {
  db.said = [];
  db.open = ["Zanzibar", "Dar es Salaam"];
  db.stays = [
    { regionName: "Zanzibar", district: "Mjini", ward: "Stone Town", city: null, latitude: -6.162, longitude: 39.19 },
    { regionName: "Dar es Salaam", district: "Kinondoni", ward: "Masaki", city: null, latitude: -6.75, longitude: 39.28 },
    { regionName: "Arusha", district: "Arusha", ward: null, city: null, latitude: -3.37, longitude: 36.69 },
  ];
});

describe("rides", () => {
  it("keeps to rides after a ride question", async () => {
    db.said = ["How do I get an airport pickup?"];
    const answer = await say("zanzibar");
    expect(answer?.subject).toBe("transport");
    expect(answer?.text).toContain("From Karume Airport:");
    expect(answer?.text).not.toMatch(/a night|inter city|on its own/i);
    expect(answer?.links[0].href).toBe("/public/properties?rental=nightly&region=Zanzibar");
  });
  it("quotes what the booking page charges, to the nearest thousand", async () => {
    const km = calculateDistance({ latitude: -6.8781, longitude: 39.2026 }, { latitude: -6.75, longitude: 39.28 });
    const fare = Math.round(usualFare(km, "CAR") / 1000) * 1000;
    expect((await say("How much is transport in Dar es Salaam?"))?.text).toContain(`Car, up to 4 people · about TZS ${fare.toLocaleString("en-US")}`);
  });
  it("starts at the stop they name, with a car their size", async () => {
    expect((await say("taxi from the ferry in Zanzibar"))?.text).toContain("From Zanzibar Ferry Port:");
    db.said = ["airport pickup in zanzibar"];
    const six = await say("for 6 people");
    expect(six?.text).toContain("XL, up to 7");
    expect(six?.text).not.toContain("Car, up to 4");
    expect((await say("for 12 people"))?.links[0].href).toBe("/public/group-stays");
    expect((await say("how much is it?"))?.text).toContain("about TZS");
    expect((await say("26 to 28 December"))?.links[0].href).toContain("checkIn=2026-12-26");
  });
  it("says so when there are no drivers, no stays, or it is too far", async () => {
    expect((await say("airport pickup in Arusha"))?.text).toContain("no drivers in Arusha yet");
    expect((await say("taxi in Mbeya"))?.text).toContain("no stays in Mbeya yet");
    db.open.push("Arusha");
    expect((await say("transport from Dar to Arusha"))?.text).toContain("too far");
  });
  it("asks where when only the page says it is about rides", async () => {
    expect((await say("for 3 people", RIDES))?.text).toContain("Where will you stay?");
    expect((await say("zanzibar", RIDES))?.subject).toBe("transport");
  });
  it("works in Kiswahili", async () => {
    db.said = ["nataka usafiri"];
    expect((await say("zanzibar", { language: "sw" }))?.text).toContain("Kutoka Karume Airport:");
  });
  it.each(["How do I get an airport pickup?", "How do I become a driver?", "where is my ride", "cancel my ride", "my driver is late", "I need help urgently", "hotel in zanzibar", "are drivers verified", "What is the cancellation policy?"])("leaves alone: %s", async (message) => {
    expect(await say(message, RIDES)).toBeNull();
  });
});

describe("group stays", () => {
  it("stays on the group on its page, one step at a time", async () => {
    const where = await say("arusha", GROUPS);
    expect(where?.subject).toBe("group");
    expect(where?.text).toContain("How many people are you?");
    expect(where?.links[0].href).toBe("/public/group-stays?region=arusha#group-stay-builder");
    db.said = ["arusha"];
    expect((await say("30 people", GROUPS))?.text).toContain("Arusha · 30 people");
    db.said = ["30 people", "arusha"];
    const ready = await say("12 to 15 January", GROUPS);
    expect(ready?.text).toContain("already filled in");
    expect(ready?.links[0].href).toBe("/public/group-stays?region=arusha&checkIn=2027-01-12&checkOut=2027-01-15#group-stay-builder");
  });
  it("keeps a hotel for the group on its page, but not one for two", async () => {
    expect((await say("hotel in arusha", GROUPS))?.subject).toBe("group");
    expect(await say("hotel for 2 people in arusha", GROUPS)).toBeNull();
    expect((await say("for 3 people", GROUPS))?.text).toContain("quicker");
  });
  it("knows a group anywhere", async () => {
    expect((await say("Group stay in Zanzibar"))?.links[0].href).toBe("/public/group-stays#group-stay-builder");
    expect((await say("group stay in Nungwi"))?.links[0].href).toContain("region=unguja-kaskazini");
    expect((await say("we are 150 people going to Dodoma"))?.text).toContain("150 people");
    expect((await say("hotel for 40 people in Arusha"))?.subject).toBe("group");
    expect((await say("group transport in Arusha for 30 people"))?.text).toContain("pickup and transport");
    db.said = ["How do group stays work?"];
    expect((await say("how much is it?"))?.text).toContain("no fixed group price");
    expect((await say("malazi ya kikundi arusha", { language: "sw" }))?.text).toContain("Mko watu wangapi?");
  });
  it.each(["How do group stays work?", "What is the cancellation policy?", "What does a stay cost?", "cancel my group booking", "wedding venue in arusha", "I need help urgently", "What payment methods do you accept?", "Is it safe to pay on NoLSAF?"])("leaves alone: %s", async (message) => {
    expect(await say(message, GROUPS)).toBeNull();
  });
});

describe("the newest subject wins", () => {
  it.each([
    [["taxi in zanzibar", "tours"], "transport"], [["tours", "taxi in zanzibar"], "tours"],
    [["group stay in arusha", "airport pickup"], "group"], [["hotel in arusha", "airport pickup"], undefined],
    [["@[Sample](property:key)", "group stay"], undefined], [[], undefined],
  ] as Array<[string[], string | undefined]>)("%j then a place", async (said, subject) => {
    db.said = said;
    expect((await say("zanzibar"))?.subject).toBe(subject);
  });
  it("what is said beats the page", async () => {
    db.said = ["airport pickup"];
    expect((await say("zanzibar", GROUPS))?.subject).toBe("transport");
    db.said = ["villa in arusha"];
    expect(await say("for 12 people")).toBeNull();
    expect((await say("zanzibar", { page: "/public/properties" }))).toBeNull();
  });
});
