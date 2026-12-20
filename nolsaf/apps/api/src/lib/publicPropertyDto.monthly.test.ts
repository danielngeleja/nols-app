import { describe, expect, it } from "vitest";
import { toBrowseCard } from "./publicPropertyDto.js";

describe("public rental views", () => {
  const property = { id: 10, title: "Lake", nrmsBookingKey: "LAKE", rentalMode: "NIGHTLY", basePrice: 50000 };
  const offer = { kind: "ADDON", addonStatus: "APPROVED", monthlyRent: 700000, currency: "TZS" };
  it("keeps the same property and distinct prices in both searches", () => {
    const night = toBrowseCard(property, offer, true, false)!;
    const month = toBrowseCard(property, offer, true, true)!;
    expect(night).toMatchObject({ stayView: "night", basePrice: 50000, longStay: null });
    expect(month).toMatchObject({ slug: night.slug, rentalMode: "NIGHTLY", stayView: "month",
      monthly: { monthlyRent: 700000, inspected: true } });
  });
  it.each(["PAUSED", "PENDING", "DRAFT", "REJECTED"])("keeps %s add-ons out of monthly results", addonStatus => {
    const terms = { ...offer, addonStatus };
    expect(toBrowseCard(property, terms, false, true)).toBeNull();
    expect(toBrowseCard(property, terms, false, false)?.monthly).toBeUndefined();
  });
  it("preserves monthly-only homes", () => {
    const card = toBrowseCard({ ...property, rentalMode: "LONG_STAY" }, { ...offer, kind: "HOME" }, false, true);
    expect(card?.longStay?.monthlyRent).toBe(700000);
    expect(card?.monthly).toBeUndefined();
  });
});
