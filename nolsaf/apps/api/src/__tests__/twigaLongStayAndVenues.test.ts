import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Homes by the month and event venues: real ones, real prices, and no selling while they are closed. */
const db = vi.hoisted(() => ({ said: [] as string[], homes: [] as any[], venues: [] as any[] }));

vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    property: { findMany: vi.fn(async (args: any) => (args?.where?.OR?.some((rule: any) => rule.rentalMode) ? db.homes : [])) },
    propertyEventHire: { findMany: vi.fn(async () => db.venues) },
    agent: { findMany: vi.fn(async () => []) },
    systemSetting: { findUnique: vi.fn(async () => null) },
    chatbotMessage: { findMany: vi.fn(async () => db.said.map((content) => ({ content }))) },
    transportPickupPoint: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("../lib/performance", () => ({ publicCacheKey: (key: string) => key, withCache: (_key: string, read: () => unknown) => read() }));

import { ask } from "../lib/twiga";
import { answerForGroups } from "../lib/twiga/groupAnswers";
import { answerForLongStay } from "../lib/twiga/longStayAnswers";
import { answerForTransport } from "../lib/twiga/rideAnswers";
import { answerForTours } from "../lib/twiga/tourSearch";
import { answerForVenues } from "../lib/twiga/venueAnswers";

const NOW = new Date("2026-12-22T09:00:00.000Z");
/** The same order as the chat route. */
const say = async (message: string, { language = "en", page = null as string | null } = {}) => {
  const input = { conversationId: 1, messageId: 9, message, language, page, found: ask(message, { language: language as any, audience: "customer" }) };
  for (const [subject, answer] of [["tours", answerForTours], ["transport", answerForTransport], ["events", answerForVenues], ["monthly", answerForLongStay], ["group", answerForGroups]] as const) {
    const hit = await answer(input, NOW);
    if (hit) return { subject, ...hit };
  }
  return null;
};
const MONTHLY = { page: "/public/properties?rental=long-stay" }, EVENTS = { page: "/public/properties?rental=events" };

const home = (n: number, title: string, regionName: string, district: string, monthlyRent: number, totalBedrooms: number, extra = {}) => ({
  title, nrmsBookingKey: `ckabcdefghijklmnopqrst${n}`, type: "HOUSE", regionName, district, ward: null, city: null, totalBedrooms, roomsSpec: null,
  longStayListing: { monthlyRent, currency: "TZS", minTermMonths: 6, maxTermMonths: null, upfrontMonths: 3, furnished: "SEMI", utilities: {}, securityDepositMonths: 1, noticePeriodDays: 30, balanceMethods: ["BANK"], availableFrom: new Date("2026-12-01"), kind: "HOME", ...extra },
});
const venue = (n: number, title: string, regionName: string, terms: Record<string, unknown>, extra = {}) => ({
  status: "APPROVED", termsFingerprint: "f", approvedFingerprint: "f", ...extra,
  terms: { spaceType: "GARDEN", eventTypes: ["WEDDING", "BIRTHDAY"], currency: "TZS", ...terms },
  property: { title, nrmsBookingKey: `ckabcdefghijklmnopqrsv${n}`, regionName, district: null, ward: null, city: null },
});

beforeEach(() => {
  vi.stubEnv("LONG_STAY_OPEN", "1");
  vi.stubEnv("EVENT_HIRE_REQUESTS_ENABLED", "true");
  db.said = [];
  db.homes = [
    home(1, "Mbezi House", "Dar es Salaam", "Ubungo", 600_000, 3), home(2, "Sinza Flat", "Dar es Salaam", "Kinondoni", 350_000, 2, { minTermMonths: 3 }),
    home(3, "Njiro House", "Arusha", "Arusha", 500_000, 3),
  ];
  db.venues = [
    venue(1, "Palm Garden", "Dar es Salaam", { capacitySeated: 300, capacityStanding: 500, fullDayPrice: 1_000_000 }),
    venue(2, "Small Terrace", "Dar es Salaam", { spaceType: "ROOFTOP", capacitySeated: 60, capacityStanding: 90, halfDayPrice: 300_000 }),
    venue(3, "Changed Terms", "Dar es Salaam", { capacitySeated: 900, fullDayPrice: 1_000 }, { approvedFingerprint: "old" }),
    venue(4, "Lake Hall", "Mwanza", { spaceType: "HALL", eventTypes: ["MEETING"], capacitySeated: 120, fullDayPrice: 500_000 }),
  ];
});
afterEach(() => vi.unstubAllEnvs());

describe("homes by the month", () => {
  it("shows real homes, cheapest first, and links the same search", async () => {
    const answer = await say("house to rent monthly in Dar es Salaam under 700,000");
    expect(answer?.subject).toBe("monthly");
    expect(answer?.text).toContain("- Sinza Flat · Kinondoni · 2 bedrooms · TZS 350,000 a month · from 3 months\n- Mbezi House");
    expect(answer?.text).not.toContain("a night");
    expect(answer?.links.at(-1)?.href).toMatch(/rental=long-stay&region=Dar\+es\+Salaam&types=.*&maxPrice=700000$/);
  });
  it("keeps the subject: size, budget, months, then a price question", async () => {
    db.said = ["Homes by the month in Dar es Salaam"];
    expect((await say("3 bedrooms"))?.text).toMatch(/1 home .*3 bedrooms:\n- Mbezi House/);
    expect((await say("what about Arusha?"))?.text).toContain("Njiro House");
    expect((await say("for 3 months"))?.text).toContain("Sinza Flat");
    expect((await say("under 100,000"))?.text).toContain("At a higher rent:");
    expect((await say("What is the cancellation policy?"))?.text).toContain("14 days or less before: no refund");
    expect((await say("how do I pay?"))?.text).toContain("48 hours");
    expect((await say("is it safe?"))?.text).toContain("visits and photographs");
  });
  it.each([
    ["How do long stays work?", "24 hours"], ["What does a long stay cost?", "TZS 620,000"], ["What do I need to rent by the month?", "18 or older"],
    ["Is a long stay safe?", "until you have moved in"], ["How do I renew a long stay?", "60 days before"], ["What is the deposit for a long stay?", "does not hold it"],
    ["I want to rent out my house monthly", "commission is 5%"], ["what is the shortest long stay", "3 months"], ["are bills included in a long stay?", "electricity"],
  ])("%s", async (message, expected) => {
    expect((await say(message))?.text).toContain(expected);
  });
  it("sends one or two months to stays by the night", async () => {
    const answer = await say("apartment for 2 months in Arusha");
    expect(answer?.text).toContain("shortest lease on NoLSAF is 3 months");
    expect(answer?.links[0].href).toContain("rental=nightly");
  });
  it("does not sell while closed", async () => {
    vi.stubEnv("LONG_STAY_OPEN", "");
    expect((await say("Homes by the month in Dar es Salaam"))?.text).toMatch(/no homes to rent by the month in Dar es Salaam.*Monthly renting is not open yet/);
    const how = await say("How do long stays work?");
    expect(how?.text).toContain("not open for reservations yet");
    expect(how?.links).toEqual([]);
  });
  it("works in Kiswahili", async () => {
    expect((await say("nyumba ya kupanga arusha", { language: "sw" }))?.text).toContain("Njiro House");
    db.said = ["nyumba ya kupanga arusha"];
    expect((await say("dhamana ni ngapi", { language: "sw" }))?.text).toContain("haiishikilii");
  });
});

describe("event venues", () => {
  it("shows the tightest venue that fits, at the price a client pays", async () => {
    const answer = await say("wedding venue in Dar es Salaam for 200 guests");
    expect(answer?.subject).toBe("events");
    expect(answer?.text).toContain("- Palm Garden · Dar es Salaam · garden · up to 300 seated · from TZS 1,060,000");
    expect(answer?.text).not.toMatch(/Small Terrace|Changed Terms/);
    expect(answer?.links.at(-1)?.href).toBe("/public/properties?rental=events&q=Dar+es+Salaam&eventOccasion=WEDDING&eventGuests=200");
  });
  it("asks for what is missing and remembers the rest", async () => {
    db.said = ["Wedding venues in Dar es Salaam"];
    expect((await say("50 guests"))?.text).toContain("- Small Terrace");
    expect((await say("wageni 250", { language: "sw" }))?.text).toContain("Palm Garden");
    expect((await say("under 400k"))?.text).toContain("Small Terrace");
    expect((await say("can I bring my own caterer?"))?.text).toContain("NoLSAF hires you the space");
    expect((await say("what if I cancel?"))?.text).toContain("Before you pay: cancel freely");
    expect((await say("5 days"))?.subject).toBe("events");
  });
  it.each([
    ["How does event hire work?", "within 24 hours"], ["What does hiring a venue cost?", "6% service fee"], ["Is the venue deposit refundable?", "48 hours"],
    ["how many hours is a venue half day", "up to 5 hours"], ["I have a garden, can I hire it out for events?", "10% of your price"],
  ])("%s", async (message, expected) => {
    expect((await say(message))?.text).toContain(expected);
  });
  it("is plain when nothing fits", async () => {
    expect((await say("wedding venue in Dar es Salaam for 800 guests"))?.text).toMatch(/no event venues in Dar es Salaam for a wedding of 800 guests yet[^]*The largest in Dar es Salaam:\n- Palm Garden/);
    expect((await say("meeting room in Arusha"))?.text).toMatch(/In other places:\n- Lake Hall/);
    db.venues = [];
    expect((await say("birthday party in Arusha"))?.followUps[0]).toBe("Talk to a person");
  });
  it("does not promise online dates while closed", async () => {
    vi.stubEnv("EVENT_HIRE_REQUESTS_ENABLED", "");
    expect((await say("Wedding venues in Dar es Salaam"))?.text).toContain("cannot request a date online yet");
  });
});

describe("each subject keeps to itself", () => {
  it.each([
    ["wedding accommodation for 40 people in Arusha", "group"], ["hotel for a party of 4 in arusha", undefined], ["hotel in arusha", undefined], ["tours in arusha", "tours"],
    ["my payment failed", undefined], ["cancel my booking", undefined], ["Where is my booking code?", undefined], ["I need help urgently", undefined], ["when is the best month to visit", undefined], ["thanks", undefined],
  ] as Array<[string, string | undefined]>)("%s", async (message, subject) => {
    expect((await say(message))?.subject).toBe(subject);
    if (!subject) for (const page of [MONTHLY, EVENTS]) if (!/hotel in/.test(message) || page === EVENTS) expect((await say(message, page))?.subject).toBe(undefined);
  });
  it("goes by the page before anything is said", async () => {
    expect((await say("arusha", MONTHLY))?.subject).toBe("monthly");
    expect((await say("mwanza", EVENTS))?.subject).toBe("events");
    expect(await say("arusha")).toBeNull();
    db.said = ["Homes by the month in Arusha", "tours"];
    expect((await say("mwanza"))?.subject).toBe("monthly");
  });
});

describe("owners", () => {
  it.each([
    ["how do I rent my house monthly?", "owner-long-stay"], ["when am I paid for a long stay?", "owner-long-stay-money"], ["What if a long stay is cancelled?", "owner-long-stay-cancel"],
    ["how do I add event hire?", "owner-event-hire"], ["When am I paid for an event?", "owner-event-money"], ["What if guests damage my venue?", "owner-event-damage"],
  ])("%s", (message, id) => { expect(ask(message, { audience: "owner" }).entryId).toBe(id); });
  it.each(["monthly report", "when do I get paid?", "What is NRMS?"])("leaves alone: %s", (message) => {
    expect(ask(message, { audience: "owner" }).entryId).not.toMatch(/long-stay|event/);
  });
});
