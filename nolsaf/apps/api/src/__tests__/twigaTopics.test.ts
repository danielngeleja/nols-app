import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { ask, HANDOFF_CONFIDENCE_FLOOR } from "../lib/twiga";
import { isAboutThisStay, isStaySearch } from "../lib/twiga/staySearch";
import { PLACES, readStayWords } from "../lib/twiga/stayWords";

type Pick = { where: string | null; when: string | null; who: number | null };
type Topic = { id: string; label: string; questions: string[] };

/** The chat's opening questions live in the web app; the answers live here. */
const load = async () =>
  (await import(pathToFileURL(path.resolve(__dirname, "../../../web/lib/twigaTopics.ts")).href)) as {
    twigaTopicsFor: (pathname: string | null) => { topics: Topic[]; start: string };
  };

const PAGES: Array<[string, string]> = [
  ["/", "Stays"],
  ["/public/properties", "Stays"],
  ["/public/properties/sea-breeze", "This stay"],
  ["/public/booking/payment", "Payment"],
  ["/public/tour-packages", "Tours"],
  ["/public/tour-packages/operators/key/name", "This tour"],
  ["/public/group-stays", "Groups"],
  ["/account/login", "Account"],
  ["/account/bookings", "Booking"],
  ["/account/rides", "Transport"],
  ["/public/nrms", "Hosting"],
  ["/about/who", "NoLSAF"],
  ["/public/events", "Events"],
  ["/public/events/hill-run-2027", "This event"],
  ["/public/event-venues/garden-hall", "Venue"],
  ["/public/properties?rental=events", "Events"],
  ["/public/properties?rental=long-stay", "Monthly"],
  ["/account/bookings/long-stays", "Monthly"],
];

describe("Twiga's opening questions", () => {
  it.each(PAGES)("%s opens on %s and every question has a sure answer", async (page, label) => {
    const { topics, start } = (await load()).twigaTopicsFor(page);
    expect(topics.find((topic) => topic.id === start)?.label).toBe(label);
    for (const question of topics.flatMap((topic) => topic.questions)) {
      const reply = ask(question, { language: "en", audience: "customer" });
      expect(reply.entryId, `no answer for "${question}"`).toBeTruthy();
      expect(reply.confidence, `unsure answer for "${question}"`).toBeGreaterThanOrEqual(HANDOFF_CONFIDENCE_FLOOR);
    }
  });
});

describe("Twiga's trip finder", () => {
  const finder = async () =>
    (await import(pathToFileURL(path.resolve(__dirname, "../../../web/lib/twigaFinder.ts")).href)) as { finderMessage: (pick: Pick, thisStay?: boolean) => string; datesDraft: (pick: Pick, thisStay?: boolean) => string; whenChoices: (now?: Date) => string[]; USUAL_PLACES: string[] };
  const NOW = new Date("2026-12-22T09:00:00Z");

  it("writes messages Twiga reads back exactly", async () => {
    const { finderMessage, whenChoices, USUAL_PLACES } = await finder();
    expect(whenChoices(NOW)).toEqual(["Tonight", "Tomorrow", "This weekend", "Christmas", "New Year"]);
    expect(whenChoices(new Date("2027-05-10T09:00:00Z"))).toHaveLength(3);
    for (const where of [null, ...USUAL_PLACES]) for (const when of [null, ...whenChoices(NOW)]) for (const who of [null, 1, 6]) {
      const text = finderMessage({ where, when, who });
      const words = readStayWords(text, PLACES, NOW);
      expect(words, text).toMatchObject({ noun: true, guests: who });
      expect(words.place?.name ?? null, text).toBe(where);
      expect(Boolean(words.stay.checkIn), text).toBe(Boolean(when));
      expect(isStaySearch(text, words, ask(text), null), text).toBe(true);
      const mine = finderMessage({ where: null, when, who }, true);
      expect(isAboutThisStay(mine, ask(mine), Boolean(when)), mine).toBe(true);
      expect(isStaySearch(mine, readStayWords(mine, PLACES, NOW), ask(mine), null), mine).toBe(false);
    }
  });

  it("starts a message for other dates", async () => {
    const { datesDraft } = await finder();
    const draft = datesDraft({ where: "Zanzibar", when: null, who: 2 });
    expect(draft).toBe("Stays in Zanzibar for 2 people, from ");
    expect(readStayWords(`${draft}12 to 15 January`, PLACES, NOW)).toMatchObject({ guests: 2, stay: { checkIn: "2027-01-12", checkOut: "2027-01-15" } });
  });
});

describe("Twiga's hello", () => {
  it("only offers questions that get a sure answer", async () => {
    const { twigaHelloFor } = (await import(pathToFileURL(path.resolve(__dirname, "../../../web/lib/twigaTopics.ts")).href)) as { twigaHelloFor: (pathname: string | null) => { picks: Array<[string, string]> } };
    for (const [page] of PAGES) for (const [, message] of twigaHelloFor(page).picks) {
      const reply = ask(message, { language: "en", audience: "customer" });
      const now = new Date("2026-12-22T09:00:00Z");
      const live = isStaySearch(message, readStayWords(message, PLACES, now), reply, null) || (page.startsWith("/public/properties/") && isAboutThisStay(message, reply, false));
      expect(live || (reply.entryId && reply.confidence >= HANDOFF_CONFIDENCE_FLOOR), `${page}: ${message}`).toBeTruthy();
    }
  });
});
