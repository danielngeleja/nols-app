import { describe, expect, it } from "vitest";
import { twigaHellos } from "./twigaHello";

const at = (iso: string) => new Date(iso);
const base = { pathname: "/public", personal: null, places: ["Dodoma", "Arusha", "Zanzibar"], recent: null };
const mine = { ask: "Coral Hotel is tomorrow", picks: [["My booking", "/account/bookings/bk_x"]] as Array<[string, string]> };
const seen = { slug: "paje-house", title: "Paje House", place: "Paje, Zanzibar", photos: [], price: null, commission: null, currency: "TZS", per: "night" as const, at: at("2026-12-21T09:00:00Z").getTime() };

describe("Twiga's hello", () => {
  it("follows the calendar and the real places", () => {
    const [first] = twigaHellos({ ...base, now: at("2026-12-22T09:00:00Z") });
    expect(first).toEqual({ ask: "Where to for Christmas?", picks: [["Dodoma", "Stays in Dodoma for Christmas"], ["Arusha", "Stays in Arusha for Christmas"], ["Zanzibar", "Stays in Zanzibar for Christmas"]] });
    expect(twigaHellos({ ...base, now: at("2026-12-27T09:00:00Z") })[0].ask).toBe("Where to for New Year?");
    expect(twigaHellos({ ...base, now: at("2026-03-02T16:00:00Z") })[0].ask).toBe("Need a room tonight?");
    expect(twigaHellos({ ...base, now: at("2026-03-05T08:00:00Z") })[0].ask).toBe("Away this weekend?");
    expect(twigaHellos({ ...base, now: at("2026-03-02T08:00:00Z") }).map((h) => h.ask)).toEqual(["Where are you going?"]);
  });
  it("puts the visitor's own trip first, then what they looked at", () => {
    const asks = twigaHellos({ ...base, personal: mine, recent: seen, now: at("2026-12-22T09:00:00Z") }).map((h) => h.ask);
    expect(asks).toEqual(["Coral Hotel is tomorrow", "Still thinking about Paje House?", "Where to for Christmas?"]);
    expect(twigaHellos({ ...base, recent: seen, now: at("2027-02-22T09:00:00Z") })[0].ask).not.toContain("Paje");
  });
  it("never pulls anyone away from paying or signing in", () => {
    for (const pathname of ["/public/booking/payment", "/account/login"]) expect(twigaHellos({ ...base, pathname, personal: mine, recent: seen })).toHaveLength(1);
  });
});
