import { describe, expect, it, vi } from "vitest";
import { bookingOutcome, checkCollectionNote, eatDayKeys, eatPeriodStart, isLikelyBot, publicNote, publicPartnerName, recordPortfolioBooking, recordPortfolioTenancy } from "./salesDistribution.js";

describe("distribution helpers", () => {
  it("starts periods at EAT midnight", () => {
    // 22:30 UTC on 16 Dec is 01:30 EAT on 17 Dec, so a 1-day period is 17 Dec EAT.
    const now = new Date("2026-12-16T22:30:00Z");
    expect(eatPeriodStart(1, now).toISOString()).toBe("2026-12-16T21:00:00.000Z");
    expect(eatDayKeys(2, now)).toEqual(["2026-12-16", "2026-12-17"]);
  });

  it("keeps contact details out of the public note", () => {
    expect(checkCollectionNote("WhatsApp +255 712 345 678").ok).toBe(false);
    expect(checkCollectionNote("email me at asha@example.com").ok).toBe(false);
    expect(checkCollectionNote("see www.example.com").ok).toBe(false);
    expect(checkCollectionNote("  Places I checked   in person. ")).toEqual({ ok: true, note: "Places I checked in person." });
    expect(checkCollectionNote("")).toEqual({ ok: true, note: null });
  });

  it("blocks phone numbers written in words, in English and Swahili", () => {
  for (const bad of ["Call zero seven one two three four five six seven eight", "Zero-seven-one-two, three four five", "piga sifuri saba moja mbili tatu nne tano sita saba nane", "07 one two 345 six78", "zeroseventwotwothreefour five six", "oh seven double five triple two one", "seven hundred and twelve, three four five six seven"]) expect(checkCollectionNote(bad).ok, bad).toBe(false);
  for (const fine of ["Two homes, one near the beach, open since 2019", "From one hundred and fifty thousand to two hundred thousand shillings", "One, two or three bedrooms from TSh 150,000 since 2024 and 2025, two hosts", "Vyumba viwili, dakika kumi na tano kutoka mjini", "Karibu sana, moja kwa moja kutoka 2024"]) expect(checkCollectionNote(fine).ok, fine).toBe(true);
    expect(publicNote("Call zero seven one two three four five six")).toBeNull();
    expect(publicNote("Places I checked in person.")).toBe("Places I checked in person.");
  });

  it("blocks emails and links written in words", () => {
  for (const bad of [...["asha at gmail dot com", "Write to asha (at) example", "asha at example dot co dot tz", "asha kwenye example nukta com", "ashaatgmail", "ashaatgmaildotcom", "asha g mail", "My gmail is asha m", "asha at outlook dotcom"], "See my homes on example dot com"]) expect(checkCollectionNote(bad).ok, bad).toBe(false);
  for (const fine of ["Meet me at the beach, near the dot on the map", "The outlook over the bay is lovely", "All checked in person. Come and see", "Homes at Mikocheni. Me and my team visit them", "Karibu kwenye nyumba zetu nzuri"]) expect(checkCollectionNote(fine).ok, fine).toBe(true);
  });

  it("recognises previews but not phone browsers", () => {
    expect(isLikelyBot("facebookexternalhit/1.1")).toBe(true);
    expect(isLikelyBot("WhatsApp/2.23.20.0 A")).toBe(true);
    expect(isLikelyBot("")).toBe(true);
    expect(isLikelyBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Instagram 300.0")).toBe(false);
  });

  it("shows only the first name when asked", () => {
    expect(publicPartnerName({ fullName: "Asha Mollel" }, "FIRST")).toBe("Asha");
    expect(publicPartnerName({ fullName: "Asha Mollel" }, "FULL")).toBe("Asha Mollel");
  });
});

describe("Sales Partner distribution reporting", () => {
  it("keeps completed, confirmed, unfinished and cancelled bookings distinct", () => {
    expect(bookingOutcome("CHECKED_OUT")).toBe("completed");
    expect(bookingOutcome("CHECKED_IN")).toBe("confirmed");
    expect(bookingOutcome("CONFIRMED")).toBe("confirmed");
    expect(bookingOutcome("NEW")).toBe("unfinished");
    expect(bookingOutcome("CANCELED")).toBe("cancelled");
  });

  it("records a booking only for a currently attributed property", async () => {
    const create = vi.fn().mockResolvedValue({ id: 1 });
    const db = {
      salesPortfolioVisit: { findUnique: vi.fn().mockResolvedValue({ id: 7, partnerId: 3, firstOpenedAt: new Date() }) },
      booking: { findUnique: vi.fn().mockResolvedValue({ propertyId: 42 }) },
      propertySalesAttribution: { findFirst: vi.fn().mockResolvedValue({ id: 9 }) },
      salesPortfolioPropertyOpen: { findFirst: vi.fn().mockResolvedValue({ id: 8 }) },
      salesPortfolioBooking: { create },
    };
    expect(await recordPortfolioBooking(db, "a".repeat(32), 19)).toBe(true);
    expect(db.propertySalesAttribution.findFirst).toHaveBeenCalledWith({ where: { propertyId: 42, salesPartnerId: 3, status: { in: ["VERIFIED", "ACTIVE"] } }, select: { id: true } });
    expect(db.salesPortfolioPropertyOpen.findFirst).toHaveBeenCalledWith({ where: { visitId: 7, partnerId: 3, propertyId: 42 }, select: { id: true } });
    expect(create).toHaveBeenCalledWith({ data: { bookingId: 19, visitId: 7, partnerId: 3, propertyId: 42 } });
    db.propertySalesAttribution.findFirst.mockResolvedValue(null);
    expect(await recordPortfolioBooking(db, "a".repeat(32), 20)).toBe(false);
    expect(create).toHaveBeenCalledTimes(1);
    db.propertySalesAttribution.findFirst.mockResolvedValue({ id: 9 });
    db.salesPortfolioPropertyOpen.findFirst.mockResolvedValue(null);
    expect(await recordPortfolioBooking(db, "a".repeat(32), 21)).toBe(false);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("ignores malformed and expired visit tokens", async () => {
    const findUnique = vi.fn().mockResolvedValue({ id: 7, partnerId: 3, firstOpenedAt: new Date(Date.now() - 31 * 86_400_000) });
    const db = { salesPortfolioVisit: { findUnique }, booking: { findUnique: vi.fn() } };
    expect(await recordPortfolioBooking(db, "invalid", 19)).toBe(false);
    expect(findUnique).not.toHaveBeenCalled();
    expect(await recordPortfolioBooking(db, "a".repeat(32), 19)).toBe(false);
    expect(db.booking.findUnique).not.toHaveBeenCalled();
  });

  it("does not count a partner's own booking", async () => {
    const create = vi.fn();
    const db = {
      salesPortfolioVisit: { findUnique: vi.fn().mockResolvedValue({ id: 7, partnerId: 3, firstOpenedAt: new Date() }) },
      booking: { findUnique: vi.fn().mockResolvedValue({ propertyId: 42, userId: 11 }) },
      salesPartnerProfile: { findUnique: vi.fn().mockResolvedValue({ userId: 11 }) },
      salesPortfolioBooking: { create },
    };
    expect(await recordPortfolioBooking(db, "a".repeat(32), 19)).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  it("records a long stay reservation only after the property was opened from the partner link", async () => {
    const create = vi.fn().mockResolvedValue({ id: 1 });
    const db = {
      salesPortfolioVisit: { findUnique: vi.fn().mockResolvedValue({ id: 7, partnerId: 3, firstOpenedAt: new Date() }) },
      tenancy: { findUnique: vi.fn().mockResolvedValue({ propertyId: 42, tenantId: 15 }) },
      salesPartnerProfile: { findUnique: vi.fn().mockResolvedValue({ userId: 11 }) },
      propertySalesAttribution: { findFirst: vi.fn().mockResolvedValue({ id: 9 }) },
      salesPortfolioPropertyOpen: { findFirst: vi.fn().mockResolvedValue({ id: 8 }) },
      salesPortfolioTenancy: { create },
    };
    expect(await recordPortfolioTenancy(db, "a".repeat(32), 19)).toBe(true);
    expect(create).toHaveBeenCalledWith({ data: { tenancyId: 19, visitId: 7, partnerId: 3, propertyId: 42 } });
    db.salesPortfolioPropertyOpen.findFirst.mockResolvedValue(null);
    expect(await recordPortfolioTenancy(db, "a".repeat(32), 20)).toBe(false);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
