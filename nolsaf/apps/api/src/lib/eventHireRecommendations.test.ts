import { describe, expect, it, vi } from "vitest";
vi.mock("./notifications.js", () => ({ publishUserNotification: vi.fn() }));
import { eventVenueShortlist, searchEventAlternatives, sendEventAlternatives } from "./eventHireRecommendations.js";
import { publishUserNotification } from "./notifications.js";

const now = new Date("2026-11-28T06:00:00Z");
const actor = { kind: "PARTNER" as const, userId: 30, partnerId: 8 };
const ref = `er_${"a".repeat(32)}`;
const brief = {
  id: 1, propertyId: 7, clientUserId: 10, assisted: true, status: "WAITING_OWNER",
  expiresAt: new Date("2026-11-29T06:00:00Z"), startsAt: new Date("2026-12-02T10:00:00+03:00"), endsAt: new Date("2026-12-02T14:00:00+03:00"),
  eventType: "MEETING", people: 50, seating: "SEATED",
};
const venue = (id = 9, capacity = 60) => ({
  propertyId: id, status: "APPROVED", termsFingerprint: "approved", approvedFingerprint: "approved",
  terms: {
    spaceType: "HALL", eventTypes: ["MEETING"], capacitySeated: capacity, capacityStanding: 90,
    earliestStart: "08:00", latestEnd: "20:00", halfDayPrice: 100000, fullDayPrice: 200000,
    depositMode: "PERCENT", depositPercent: 25, cleaningFee: 10000,
  },
  property: { id, title: "Meeting hall", nrmsBookingKey: "a".repeat(24), ward: "Upanga", district: "Ilala", regionName: "Dar es Salaam",
    photos: ["https://example.com/bedroom.jpg", "https://example.com/hall.jpg"],
    photoAreas: { "https://example.com/bedroom.jpg": "BEDROOM", "https://example.com/hall.jpg": "EVENT_SPACE" },
  },
});

function fixture() {
  const db = {
    eventHireRequest: { findFirst: vi.fn(async (args: any) => args.where.reference && args.where.salesPartnerId === 8 ? brief : null) },
    eventHireBooking: { findFirst: vi.fn(async () => null) },
    eventHireBlock: { findFirst: vi.fn(async (args: any) => args.where.propertyId === 11 ? { id: 2 } : null) },
    propertyEventHire: {
      findMany: vi.fn(async () => [venue(), venue(10, 20), venue(11)]),
      findFirst: vi.fn(async (args: any) => venue(args.where.propertyId)),
    },
    eventHireRequestEvent: { create: vi.fn(async () => ({})) },
    notification: { create: vi.fn(async ({ data }: any) => ({ ...data, id: 2, createdAt: now })) },
    $queryRaw: vi.fn(async () => []),
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };
  return db;
}

describe("partner event venue recommendations", () => {
  it("uses the assigned brief and excludes blocked dates, inadequate capacity, and matches over budget", async () => {
    const db = fixture();
    const results = await searchEventAlternatives(db, actor, ref, { area: "Upanga", budget: 141000 }, now);
    expect(results).toEqual([expect.objectContaining({ propertyId: 9, package: "HALF_DAY", total: 141000, deposit: 25000 })]);
    expect(await searchEventAlternatives(db, actor, ref, { budget: 140999 }, now)).toEqual([]);
    expect(db.eventHireRequest.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { reference: ref, salesPartnerId: 8 } }));
  });

  it("rechecks suggestions when sending and only sends to the assigned client", async () => {
    const db = fixture();
    await expect(sendEventAlternatives(db, { ...actor, partnerId: 99 }, ref, { propertyIds: [9] }, now)).rejects.toMatchObject({ status: 404 });
    await expect(sendEventAlternatives(db, actor, ref, { propertyIds: [9, 11] }, now)).rejects.toMatchObject({ code: "OPTION_CHANGED" });
    expect(db.notification.create).not.toHaveBeenCalled();
    await sendEventAlternatives(db, actor, ref, { propertyIds: [9], note: "Near the client’s preferred area." }, now);
    expect(db.eventHireRequestEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      requestId: 1, actorUserId: 30, action: "VENUES_RECOMMENDED",
      details: { recommendationNote: "Near the client’s preferred area.", recommendations: [
        { slug: expect.any(String), title: "Meeting hall", location: "Upanga, Ilala, Dar es Salaam", photo: "https://example.com/hall.jpg", package: "HALF_DAY", total: 141000, deposit: 25000 },
      ] },
    }) });
    expect(publishUserNotification).toHaveBeenCalledWith(expect.objectContaining({ userId: 10 }), "event_hire_request");
  });

  it("limits shortlists to three distinct venues", () => {
    expect(eventVenueShortlist.safeParse({ propertyIds: [9, 9] }).success).toBe(false);
    expect(eventVenueShortlist.safeParse({ propertyIds: [8, 9, 10, 11] }).success).toBe(false);
  });
});
