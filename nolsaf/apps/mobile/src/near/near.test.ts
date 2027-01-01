import { beforeEach, describe, expect, it, vi } from "vitest";

const kept = vi.hoisted(() => new Map<string, string>());
const ask = vi.hoisted(() => vi.fn());
vi.mock("@react-native-async-storage/async-storage", () => ({ default: { getItem: async (key: string) => kept.get(key) ?? null, setItem: async (key: string, value: string) => { kept.set(key, value); }, removeItem: async (key: string) => { kept.delete(key); } } }));
vi.mock("../lib/apiClient", () => ({ apiRequest: ask }));

import { homeWay, homeWords, holdHome, needBody, needFrom, plainWords, readHome, sendHeldHome } from "./homeRequest";
import { between, bunch, COUNTRY, placeOn, pointAt, viewOf, wayTo, zoomAround } from "./mapView";
import { lastAsk, type NearAsk, nearPath, pinPrice, townsOf } from "./nearPlace";

const udsm: NearAsk = { place: { name: "University of Dar es Salaam", area: "Ubungo, Dar es Salaam", kind: "university", at: [39.2083, -6.7806], short: "UDSM" }, per: "month", size: "2" };
const size = { width: 360, height: 340 }, whole = viewOf(COUNTRY, size, 10, 7);

describe("the map", () => {
  it("keeps the whole country on the picture", () => COUNTRY.forEach((at) => { const { x, y } = placeOn(at, whole, size); expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(360); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(340); }));
  it("stretches the wide look exactly onto a closer one", () => {
    const close = { at: udsm.place.at, zoom: 12 }, { s, x, y } = wayTo(close, whole, size), wide = placeOn([39.25, -6.8], whole, size), real = placeOn([39.25, -6.8], close, size);
    expect((wide.x - 180) * s + x + 180).toBeCloseTo(real.x, 4);
    expect((wide.y - 170) * s + y + 170).toBeCloseTo(real.y, 4);
  });
  it("zooms around the finger and arrives where it flies to", () => {
    const spot = { x: 80, y: 200 }, near = zoomAround({ at: [36, -6], zoom: 9 }, spot, 1.5, size, whole.zoom), was = pointAt(spot, { at: [36, -6], zoom: 9 }, size), now = pointAt(spot, near, size);
    expect(now[0]).toBeCloseTo(was[0], 5); expect(now[1]).toBeCloseTo(was[1], 5);
    expect(between(whole, near, 1)).toBe(near);
  });
  it("puts marks that would lie on each other together", () => expect(bunch([{ at: [39.2, -6.8] as [number, number] }, { at: [39.21, -6.8] as [number, number] }, { at: [33, -8] as [number, number] }], whole, size, 25).map(({ all }) => all.length)).toEqual([2, 1]));
});

describe("the place", () => {
  it("asks for free dates only by the night", () => {
    const dates = { checkIn: "2027-01-03", checkOut: "2027-01-05" };
    expect(nearPath(udsm, dates)).toBe("/api/public/near/stays?lat=-6.7806&lng=39.2083&stay=month&bedrooms=2");
    expect(nearPath({ ...udsm, per: "night", size: "" }, dates)).toMatch(/stay=night&checkIn=2027-01-03&checkOut=2027-01-05$/);
  });
  it("stands places with their region", () => expect(townsOf([udsm.place, { ...udsm.place, name: "KCMC", area: "Moshi, Kilimanjaro" }, { ...udsm.place, name: "Muhimbili", area: "Dar es Salaam" }]).map(({ name, places }) => [name, places.length])).toEqual([["Dar es Salaam", 2], ["Kilimanjaro", 1]]));
  it("says a price in the room of a pin", () => expect([[85000, "TZS"], [1_250_000, "TZS"], [40, "USD"], [9500, "TZS"]].map(([n, c]) => pinPrice(n as number, c as string))).toEqual(["85k", "1.3M", "$40", "9,500"]));
  it("ignores a last place that cannot be read", async () => { kept.set("nolsaf.near.last", '{"place":{"name":"x","at":["a",1]}}'); expect(await lastAsk()).toBeNull(); });
});

describe("the request", () => {
  beforeEach(() => { kept.clear(); ask.mockReset(); });
  const need = { ...needFrom(udsm, null), kind: "HOUSE" as const, furnishing: "UNFURNISHED" as const };
  it("says back what is asked", () => { expect(homeWords(need)).toBe("An unfurnished house with 2 bedrooms"); expect(needBody(udsm, { ...need, per: "night" }).furnishing).toBeNull(); });
  it("keeps a request until there is an account, then sends it once", async () => {
    await holdHome(needBody(udsm, { ...need, from: "2026-12-01" }));
    ask.mockRejectedValueOnce(Object.assign(new Error("off"), { status: 0 })).mockResolvedValue({ success: true });
    expect(await sendHeldHome("t", "2026-12-31")).toBe(false);
    expect(await sendHeldHome("t", "2026-12-31")).toBe(true);
    expect(ask.mock.calls[1][1].body).toMatchObject({ place: "University of Dar es Salaam", from: null });
    expect(await sendHeldHome("t", "2026-12-31")).toBe(false);
  });
  const TEXT = "Find a home for me\nNear: UDSM, Dar es Salaam\nKind: House\nBedrooms: 3 or more\nStay: 6 months from 3 January 2027\nFurniture: Semi-furnished\nPoint: -6.78060, 39.20830\nNote: Parking";
  const say = (id: number, role: string, content: string) => ({ id, role, content, timestamp: "2026-12-31T08:00:00Z" });
  it("reads the request, without its point", () => { expect(readHome(TEXT)).toMatchObject({ near: "UDSM, Dar es Salaam", need: { per: "month", kind: "HOUSE", bedrooms: "3", furnishing: "SEMI", length: 6 } }); expect(readHome(TEXT)?.facts.map(({ name }) => name)).not.toContain("Point"); expect(readHome("Hello")).toBeNull(); });
  it("follows it from looking to found", () => {
    const start = [say(1, "user", "Hi"), say(2, "assistant", "Karibu"), say(3, "user", TEXT), say(4, "assistant", "Our team has it")];
    expect(homeWay({ status: "AWAITING_AGENT", messages: start })).toMatchObject({ stage: "LOOKING", talk: [] });
    expect(homeWay({ status: "BOT", messages: start })?.stage).toBe("ENDED");
    expect(homeWay({ status: "BOT", messages: [...start, say(5, "agent", "What is your budget?")] })?.stage).toBe("ANSWERED");
    const found = homeWay({ status: "AGENT_ACTIVE", messages: [...start, say(5, "agent", "See @[Majaliwa Home](property:majaliwa-home-ck3) today")] });
    expect(found).toMatchObject({ stage: "FOUND", places: [{ slug: "majaliwa-home-ck3", title: "Majaliwa Home" }] });
    expect(plainWords(found!.talk[0].content)).toBe("See Majaliwa Home today");
    expect(homeWay({ status: "BOT", messages: [say(1, "user", "Hi")] })).toBeNull();
  });
});
