import { describe, expect, it } from "vitest";

import { EVENT_LINKS, websiteOnly } from "./links";

describe("links that open the app", () => {
  it("leaves the pages for owners to the website", () => {
    expect(websiteOnly("https://nolsaf.com/public/events/kili-2027/owners?city=moshi&by=1")).toBe("https://www.nolsaf.com/public/events/kili-2027/owners?city=moshi&by=1");
    expect(websiteOnly("nolsaf://public/events/kili-2027/owners")).toBe("https://www.nolsaf.com/public/events/kili-2027/owners");
    for (const url of ["https://nolsaf.com/public/events/kili-2027?by=a/b", "https://nolsaf.com/public/events", "https://elsewhere.example/public/events/a/owners", "https://nolsaf.com/register?ref=1", null]) expect(websiteOnly(url)).toBeNull();
  });
  it("lets in only a real partner code and city", () => {
    const { by, city, channel } = EVENT_LINKS.Event.parse;
    expect(by("0123456789abcdef0123")).toBe("0123456789abcdef0123");
    expect(by("somebody")).toBeUndefined();
    expect(city("dar-es-salaam")).toBe("dar-es-salaam");
    expect(city("<b>")).toBeUndefined();
    expect(channel("WhatsApp")).toBe("whatsapp");
  });
});
