import { createElement as el, Fragment } from "react";
import { describe, expect, it, vi } from "vitest";
import { eventAnswers, eventFacts, eventHead } from "./eventSeo";
import type { EventPage } from "./eventStays";
import { svgText } from "./svgText";

vi.mock("./seo", () => ({ SITE_URL: "https://www.example.test" }));

const place = (slug: string, region: string, venue: string | null = null, extra = {}) => ({ slug, region, venue, country: "TZ", countryName: "Tanzania", open: true, days: [], radiusKm: 15, ...extra });
const page = (event = {}, extra = {}): EventPage => ({
  event: { slug: "hill-run-2027", name: "Hill Run", story: "A run around the town.", officialUrl: null, startsOn: "2027-02-07", endsOn: "2027-02-07", expected: null, ended: false, places: [place("moshi", "Kilimanjaro", "Moshi Stadium")], ...event },
  city: "moshi", today: "2026-12-24", roomsOpenOn: null, dates: { checkIn: "2027-02-06", checkOut: "2027-02-08" }, partner: null, tours: [], staysNear: 12, next: null, ...extra,
} as EventPage);
const programme = (more = {}) => ({ key: "p", title: "TEMBEA", stage: "SELLING", places: 12, fee: 35000, soldOut: false, left: null, organiser: "Sample Runners", sponsors: ["Sample Bank"], gives: "CAUSE", firstNight: "", lastNight: "", refundWords: "20 January 2027", nameWords: "31 January 2027", ...more });
const two = [place("moshi", "Kilimanjaro"), place("arusha", "Arusha")];

describe("what Google is told", () => {
  it("names the event with its year, the venue and one address", () => {
    const head = eventHead(page());
    expect(head).toMatchObject({ title: "Stays and hotels for Hill Run 2027", keep: true });
    expect(head.canonical).toMatch(/\/public\/events\/hill-run-2027$/);
    expect(head.description).toContain("near Moshi Stadium, Kilimanjaro for Hill Run, Sunday 7 February 2027");
    expect(eventHead(page({ name: "Hill Run 2027" })).title).toBe("Stays and hotels for Hill Run 2027");
  });
  it("names a shared city, on the same address, with a picture of its own", () => {
    const whole = eventHead(page({ places: two })), city = eventHead(page({ places: two }, { city: "arusha" }), true);
    expect(city.title).toBe("Stays and hotels for Hill Run 2027 in Arusha");
    expect(city.canonical).toBe(whole.canonical); expect(city.picture.url).toContain("?city=arusha&v="); expect(whole.picture.url).not.toContain("city=");
  });
  it("changes the picture's address when the dates change", () => {
    expect(eventHead(page()).picture.url).not.toBe(eventHead(page({ startsOn: "2027-02-14", endsOn: "2027-02-14" })).picture.url);
  });
  it("keeps a finished event while it still says something", () => {
    expect(eventHead(page({ ended: true }))).toMatchObject({ title: "Hill Run 2027, Kilimanjaro", keep: true });
    expect(eventHead(page({ ended: true })).description).toMatch(/^Hill Run 2027 was held on Sunday 7 February 2027\. A run/);
    expect(eventHead(page({ ended: true, story: null })).keep).toBe(false);
  });
  it("gives the event's facts without calling NoLSAF the organiser, and none without dates", () => {
    const [, event] = eventFacts(page())["@graph"];
    expect(event).toMatchObject({ "@type": "Event", startDate: "2027-02-07", location: [{ name: "Moshi Stadium", address: { addressCountry: "TZ" } }] });
    expect(event).not.toHaveProperty("organizer"); expect(event).not.toHaveProperty("offers");
    expect(eventFacts(page({ startsOn: null, endsOn: null }))["@graph"]).toHaveLength(1);
  });
});

describe("an event of a programme", () => {
  const selling = page({}, { programme: programme() }), coming = page({}, { programme: programme({ stage: "COMING", fee: 0 }) }), done = page({}, { programme: programme({ stage: "DONE", fee: 0 }) });
  it("is not shared as an ordinary event", () => {
    expect(eventHead(selling).title).toBe("Entry and stay for Hill Run 2027"); expect(eventHead(selling).description).toContain("race number and a place to sleep in one payment");
    expect(eventHead(coming).title).toBe("Stays and entries for Hill Run 2027"); expect(eventHead(coming).description).toMatch(/^Entries open soon/);
    expect(new Set([page(), selling, coming, done].map((p) => eventHead(p).picture.url)).size).toBe(4);
  });
  it("offers an entry only while one can be bought, and says who organises it", () => {
    const event = (p: EventPage) => eventFacts(p)["@graph"][1];
    expect(event(selling)).toMatchObject({ offers: { price: 35000 }, organizer: { name: "Sample Runners" } });
    for (const p of [coming, done]) { expect(event(p)).toHaveProperty("organizer"); expect(event(p)).not.toHaveProperty("offers"); }
    const say = (p: EventPage) => eventAnswers(p).map((a) => a.say).join(" ");
    expect(say(coming)).toContain("A stay booked before that day comes without an entry."); expect(say(coming)).toContain("Organised by Sample Runners, sponsored by Sample Bank.");
    expect(say(coming)).toContain("12 places are in the event so far"); expect(say(coming)).not.toContain("NoLSAF has 12 stays");
    expect(say(page({}, { programme: programme({ organiser: "Sample Bank" }) }))).toContain("Organised and sponsored by Sample Bank.");
    expect(say(coming) + say(done)).not.toMatch(/TSh|From the organiser/);
  });
});

describe("the short answers", () => {
  const say = (p: EventPage) => eventAnswers(p).map((a) => a.say).join(" ");
  it("says only what the page knows", () => {
    expect(say(page())).toContain("NoLSAF has 12 stays within 15 km of Moshi Stadium.");
    expect(say(page())).toContain("Arrive 6 Feb 2027 and leave 8 Feb 2027");
    expect(say(page({}, { staysNear: 0 }))).not.toContain("NoLSAF has");
    expect(say(page({ startsOn: null, endsOn: null }, { dates: null }))).toContain("not announced yet");
    expect(say(page({ places: two }))).toContain("In Kilimanjaro and Arusha.");
  });
});

it("turns a drawing into safe SVG text", () => {
  const Part = ({ w }: { w: number }) => el(Fragment, null, el("path", { d: "M0 0", strokeWidth: w, className: "x" }));
  expect(svgText(el("svg", { viewBox: "0 0 1 1" }, el(Part, { w: 2 }), "a<b"))).toBe('<svg viewBox="0 0 1 1"><path d="M0 0" stroke-width="2"></path>a&lt;b</svg>');
});
