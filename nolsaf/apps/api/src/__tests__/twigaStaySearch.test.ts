import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Plain words to real stays. The messages are the kind people really send, and
 * the first group is what visitors sent in December 2026 and got wrong answers to.
 */
const db = vi.hoisted(() => ({ stays: [] as any[], taken: new Set<number>(), said: [] as string[], commission: 10 }));

vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    property: {
      findMany: vi.fn(async (args: any) => {
        const or = args?.where?.OR as Array<Record<string, { contains?: string }>> | undefined;
        return db.stays.filter((s) => (!args?.where?.rentalMode || s.rentalMode === args.where.rentalMode)
          && (!or || !or[0] || or.some((c) => Object.entries(c).some(([f, v]) => String(s[f] ?? "").toLowerCase().includes(String(v?.contains ?? "§"))))));
      }),
    },
    systemSetting: { findUnique: vi.fn(async () => ({ commissionPercent: db.commission })) },
    chatbotMessage: { findMany: vi.fn(async () => db.said.map((content) => ({ content }))) },
  },
}));
vi.mock("../lib/stayAvailability", async (original) => ({
  ...(await original<any>()),
  freeStays: vi.fn(async (stays: any[]) => new Map(stays.filter((s) => !db.taken.has(s.id)).map((s) => [s.id, { available: true, byRoomType: {} }]))),
}));

import { ask } from "../lib/twiga";
import { answerForWords, isAboutThisStay } from "../lib/twiga/staySearch";
import { parseStay } from "../lib/twiga/stayDates";
import { dateChoices, easterSunday } from "../lib/twiga/stayCalendar";
import { PLACES, readStayWords } from "../lib/twiga/stayWords";

const NOW = new Date("2026-12-22T09:00:00.000Z");
const base = { rentalMode: "NIGHTLY", currency: "TZS", maxGuests: 4, totalBedrooms: 1, city: null, ward: null, services: null, roomsSpec: null };
const flat = (id: number, title: string, bedrooms: number, price: number, region = "DAR-ES-SALAAM", district = "KINONDONI") => ({
  ...base, id, title, type: "APARTMENT", regionName: region, district, basePrice: price, totalBedrooms: bedrooms, nrmsBookingKey: `ckabcdefghijklmnopqrst${id}`,
  roomsSpec: [{ code: "Unit", bookingMode: "ENTIRE_UNIT", bedrooms, pricePerNight: price }],
});
const hotel = (id: number, title: string, price: number, region: string, district = "") => ({ ...base, id, title, type: "HOTEL", regionName: region, district, basePrice: price, nrmsBookingKey: `ckabcdefghijklmnopqrst${id}` });

const say = (message: string, language = "en") =>
  answerForWords({ conversationId: 1, messageId: 9, message, language, found: ask(message, { language: language as any }) }, NOW);

beforeEach(() => {
  db.stays = [flat(11, "Masaki Flat", 2, 100_000), flat(12, "Sinza Studio", 1, 50_000), hotel(13, "Dodoma Inn", 40_000, "DODOMA"), hotel(14, "Coral Hotel", 150_000, "Zanzibar", "Nungwi")];
  db.taken = new Set();
  db.said = [];
});

describe("what visitors really asked", () => {
  it("finds a 2 bedroom apartment in Dar at the price a guest pays", async () => {
    const answer = await say("2 bedroom apartment in dar es salaam");
    expect(answer?.text).toContain("Dar es Salaam has 1 apartment with 2 bedrooms");
    expect(answer?.text).toContain("Masaki Flat");
    expect(answer?.text).not.toContain("Sinza Studio");
    // 100,000 to the owner plus 10 percent.
    expect(answer?.text).toContain("TZS 110,000");
    const href = answer!.links[0].href;
    for (const part of ["region=Dar+es+Salaam", "types=APARTMENT", "bedrooms=2"]) expect(href).toContain(part);
  });

  it("reads dar, and offers dates that are still to come", async () => {
    const answer = await say("Apartment in dar");
    expect(answer?.text).toContain("2 apartments");
    expect(answer?.text).not.toMatch(/October/);
    expect(answer?.followUps.slice(0, 2)).toEqual(["Christmas, 24 to 27 December", "New Year, 30 December to 2 January"]);
  });

  it("answers a town name with its stays, not a list of destinations", async () => {
    expect((await say("Dodoma"))?.text).toContain("Dodoma has 1 stay");
    expect((await say("Hotels in Dodoma"))?.text).toContain("Dodoma Inn");
  });

  it("checks tonight and asks where", async () => {
    const answer = await say("room for tonight");
    expect(answer?.text).toMatch(/4 stays free Tue,? 22 Dec to Wed,? 23 Dec/);
    expect(answer?.text).toContain("Where are you going?");
    expect(answer?.followUps[0]).toBe("Dar es Salaam");
  });

  it("knows Christmas", async () => {
    const answer = await say("Christmas in Zanzibar");
    expect(answer?.text).toContain("Coral Hotel");
    expect(answer?.trip).toBe("checkIn=2026-12-24&checkOut=2026-12-27");
  });
});

describe("honest when nothing fits", () => {
  it("says there is no such place, then shows the closest", async () => {
    const answer = await say("3 bedroom apartment in dar");
    expect(answer?.text).toMatch(/^There is no apartment with 3 bedrooms in Dar es Salaam/);
    expect(answer?.text).toContain("Other apartments in Dar es Salaam:");
  });
  it("tells taken apart from missing", async () => {
    db.taken = new Set([11, 12]);
    expect((await say("apartment in dar this weekend"))?.text).toContain("are all taken");
  });
  it("keeps to the budget, and says when it could not", async () => {
    expect((await say("apartment in dar under 60k"))?.text).toContain("Sinza Studio");
    const answer = await say("apartment in dar below 20,000");
    expect(answer?.text).toContain("These cost a little more:");
  });
  it("offers the region around an area with nothing", async () => {
    expect((await say("hotel in Paje"))?.text).toContain("Close by, in Zanzibar:");
  });
  it("shows smaller stays when none sleeps the whole party", async () => {
    const answer = await say("villa in Zanzibar for 6 people");
    expect(answer?.text).toContain("Coral Hotel");
    expect(answer?.text).toContain("sleep fewer");
  });
  it("does not pretend to work abroad, or by the month", async () => {
    expect((await say("hotel in Nairobi"))?.text).toContain("only has stays in Tanzania");
    expect((await say("apartment for rent monthly"))?.text).toContain("no homes to rent by the month");
  });
});

describe("a search over several messages", () => {
  it("adds the dates to the place asked for before", async () => {
    db.said = ["apartment in dar"];
    const answer = await say("Christmas, 24 to 27 December");
    expect(answer?.text).toContain("2 apartments in Dar es Salaam are free");
  });
  it("adds the place, then the people", async () => {
    db.said = ["Dar es Salaam", "2 bedroom apartment this weekend"];
    const answer = await say("For 2 people");
    expect(answer?.text).toContain("1 apartment with 2 bedrooms in Dar es Salaam is free");
    expect(answer?.trip).toContain("guests=2");
  });
  it("follows a change of place", async () => {
    db.said = ["hotel in Zanzibar"];
    expect((await say("what about Dodoma?"))?.text).toContain("Dodoma Inn");
  });
});

describe("on a stay's own page", () => {
  const about = (message: string) => isAboutThisStay(message, ask(message), parseStay(message, NOW).mentionsDates);
  it("knows which stay is meant", () => {
    expect(about("Is this property available on my dates?")).toBe(true);
    expect(about("this weekend")).toBe(true);
    expect(about("What is the cancellation policy?")).toBe(false);
    expect(about("What payment methods do you accept?")).toBe(false);
  });
});

describe("every tap it offers gets the right answer", () => {
  it.each(["Which payment methods can I use?", "Naweza kulipa kwa njia gani?"])("%s", (chip) => { expect(ask(chip).entryId).toBe("payment-methods"); });
  it("rooms are stays, not group requests", async () => { expect((await say("do you have rooms"))?.text).toContain("4 stays"); });
});

describe("leaves other questions alone", () => {
  it.each([
    "where is my booking", "I want to cancel my hotel booking", "my room is dirty", "how do I list my hotel?", "I have a hotel in Arusha",
    "book a tour in Zanzibar", "Tell me about Zanzibar", "airport pickup in dar", "hire a hall for wedding in dar", "how do I book a property?",
    "what is nolsaf", "my payment failed", "How can i get my id", "thank you", "group booking for 30 people in Arusha", "how much do you charge owners?",
    "what is the cancellation policy?", "early check in at the hotel", "Serengeti",
  ])("%s", async (message) => { expect(await say(message)).toBeNull(); });
});

describe("reading words", () => {
  const read = (text: string) => readStayWords(text, PLACES, NOW);
  it("reads size, people and money", () => {
    expect(read("2-bed flat masaki for 3 people max 150,000")).toMatchObject({ bedrooms: 2, guests: 3, maxPrice: 150_000, types: ["APARTMENT"], place: { name: "Masaki" } });
    expect(read("nyumba ya wageni dodoma chini ya elfu 50").types).toEqual(["GUEST_HOUSE"]);
    expect(read("hotel in arusha for 2 people").maxPrice).toBeNull();
  });
  it("forgives one slip in a place name, and picks the area over its region", () => {
    expect(read("hotel in zanzibr").place?.name).toBe("Zanzibar");
    expect(read("hotel nungwi zanzibar").place?.name).toBe("Nungwi");
    expect(read("hotel in tanzania").place).toBeNull();
  });
});

describe("the calendar", () => {
  it("rolls a holiday that has passed to the next one", () => {
    expect(parseStay("christmas", new Date("2026-12-28T09:00:00Z"))).toMatchObject({ checkIn: "2027-12-24" });
    expect(parseStay("new year", new Date("2027-01-01T09:00:00Z"))).toMatchObject({ checkIn: "2027-01-01", checkOut: "2027-01-02" });
    expect(parseStay("christmas for 5 nights", NOW)).toMatchObject({ checkIn: "2026-12-24", checkOut: "2026-12-29" });
    expect(easterSunday(2027).toISOString()).toContain("2027-03-28");
  });
  it("offers only dates it can read back", () => {
    for (const lang of ["en", "sw"] as const) for (const day of ["2026-12-22", "2026-12-26", "2027-03-01", "2026-07-01"])
      for (const choice of dateChoices(new Date(`${day}T00:00:00Z`), lang)) expect(parseStay(choice, new Date(`${day}T09:00:00Z`)).checkIn, `${day} ${choice}`).toBeTruthy();
  });
});
