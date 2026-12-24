import { afterEach, describe, expect, it, vi } from "vitest";
import { eventReturn, eventStayHref, goBackFromProperty } from "./propertyNavigation";

const site = "https://sample.test";
function back(at: string, before: string[] = [], options: { referrer?: string; noHistory?: boolean } = {}) {
  const went: string[] = [];
  const entries = [...before, at].map((path, index) => ({ key: String(index), index, url: site + path }));
  const done = Promise.resolve();
  vi.stubGlobal("window", {
    location: { href: site + at },
    navigation: options.noHistory ? undefined : {
      currentEntry: entries.at(-1), entries: () => entries,
      traverseTo: (key: string) => { went.push("history " + before[Number(key)]); return { committed: done, finished: done }; },
    },
  });
  vi.stubGlobal("document", { referrer: options.referrer ? site + options.referrer : "" });
  goBackFromProperty((href) => went.push(href));
  return went;
}
afterEach(() => vi.unstubAllGlobals());

describe("back from a stay", () => {
  const stay = "/public/properties/lake-hotel";
  it("skips the booking details page and returns to the guest's own list", () => {
    expect(back(stay, ["/public/properties?type=HOTEL", stay, "/public/booking/confirm?property=lake-hotel"])).toEqual(["history /public/properties?type=HOTEL"]);
  });
  it("opens the list when the guest never had one", () => {
    expect(back(stay, ["/account/bookings", "/public/booking/confirm"])).toEqual(["/public/properties"]);
    expect(back(stay, ["/public/properties/other-hotel"])).toEqual(["/public/properties"]);
    expect(back(stay, [], { noHistory: true, referrer: "/public/booking/confirm" })).toEqual(["/public/properties"]);
  });
  it("goes back to the event the stay was opened from, never to another site", () => {
    const event = "/public/events/kili-marathon?by=0123456789abcdef0123&city=moshi";
    const from = eventStayHref("lake-hotel", { checkIn: "2027-02-05", checkOut: "2027-02-08" }, event);
    expect(from).toMatch(/^\/public\/properties\/lake-hotel\?checkIn=2027-02-05&checkOut=2027-02-08&returnTo=/);
    expect(back(from, ["/public/properties", event])).toEqual(["history " + event]);
    expect(back(from)).toEqual([event]);
    expect(back(from, ["/public/properties"])).toEqual([event]);
    for (const bad of ["//bad.test/public/events/x", "https://bad.test/public/events/x", "/public/events/../../account", "/public/events/x?u=//bad.test", "/account"]) expect(eventReturn("?returnTo=" + encodeURIComponent(bad))).toBeNull();
  });
  it("keeps the search the guest came with, and only from the list", () => {
    expect(back(stay + "?returnTo=" + encodeURIComponent("/public/properties?city=Arusha"))).toEqual(["/public/properties?city=Arusha"]);
    expect(back(stay + "?returnTo=" + encodeURIComponent("https://bad.test/x"))).toEqual(["/public/properties"]);
    expect(back(stay, [], { noHistory: true, referrer: "/public/properties?city=Moshi" })).toEqual(["/public/properties?city=Moshi"]);
  });
});
