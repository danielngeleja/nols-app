import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetAllStays, forgetStay, readRecentStays, rememberStay, sinceText, tidyPlace, toRecentStay } from "./recentStays";

const box = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v), removeItem: (k: string) => void box.delete(k) });
const card = (n: number, extra = {}) => ({ slug: `stay-${n}`, title: `Stay ${n}`, location: "MAKUTOPORA, DODOMA, DODOMA, Tanzania", primaryImage: null, basePrice: 140000, currency: "TZS", services: { commissionPercent: 10, discountRules: [] }, rentalMode: "NIGHTLY", ...extra });

describe("recent stays", () => {
  beforeEach(() => box.clear());
  it("keeps the newest first, once each, and no more than four", () => {
    for (let n = 1; n <= 8; n += 1) rememberStay(toRecentStay(card(n), false, n)!);
    rememberStay(toRecentStay(card(5), false, 9)!);
    expect(readRecentStays().map((stay) => stay.slug)).toEqual(["stay-5", "stay-8", "stay-7", "stay-6"]);
  });
  it("still reads visits saved as whole cards, without inventing a time", () => {
    box.set("nolsaf_recent_properties", JSON.stringify([card(1)]));
    expect(readRecentStays()[0]).toMatchObject({ slug: "stay-1", place: "Makutopora, Dodoma", price: 140000, commission: 10, per: "night", at: null });
  });
  it("keeps the first two photos, never pasted-in image data", () => {
    const images = ["data:image/png;base64,xx", "a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg"];
    expect(toRecentStay(card(1, { images }))).toMatchObject({ photos: ["a.jpg", "b.jpg"] });
    expect(toRecentStay(card(1, { primaryImage: "a.jpg" }))).toMatchObject({ photos: ["a.jpg"] });
  });
  it("survives broken storage", () => {
    box.set("nolsaf_recent_properties", "{oops");
    expect(readRecentStays()).toEqual([]);
    box.set("nolsaf_recent_properties", JSON.stringify([null, { title: "No slug" }]));
    expect(readRecentStays()).toEqual([]);
  });
  it("removes one or all", () => {
    [1, 2].forEach((n) => rememberStay(toRecentStay(card(n))!));
    expect(forgetStay("stay-1").map((stay) => stay.slug)).toEqual(["stay-2"]);
    forgetAllStays();
    expect(readRecentStays()).toEqual([]);
  });
  it("uses the rent for monthly homes, and for a nightly stay only when viewed by the month", () => {
    expect(toRecentStay(card(1, { rentalMode: "LONG_STAY", basePrice: null, longStay: { monthlyRent: 900000, currency: "TZS" } }))).toMatchObject({ price: 900000, per: "month" });
    const both = card(2, { monthly: { monthlyRent: 700000, currency: "TZS" } });
    expect(toRecentStay(both, true)).toMatchObject({ price: 700000, per: "month" });
    expect(toRecentStay(both)).toMatchObject({ price: 140000, per: "night" });
  });
});

describe("wording", () => {
  it("tidies places", () => {
    expect(tidyPlace(["Dar es Salaam", "Kinondoni", "Dar es Salaam"])).toBe("Dar es Salaam, Kinondoni");
    expect(tidyPlace([null, "Tanzania"])).toBe("");
  });
  it("says how long ago", () => {
    const now = 1e12, hour = 3_600_000;
    expect([0, 5 / 60, 1, 5, 26, 72, 2000].map((h) => sinceText(now - h * hour, now))).toEqual(["just now", "5 minutes ago", "1 hour ago", "5 hours ago", "yesterday", "3 days ago", "over a month ago"]);
    expect(sinceText(null, now)).toBe("");
  });
});
