import { describe, expect, it, vi } from "vitest";
import { lineOf, readEventInsights, splitBy, stepsOf, type Booked, type Open } from "../lib/salesEventInsights.js";

const NOW = new Date("2026-12-24T09:00:00Z");
const open = (visitId: number, extra: Partial<Open> = {}): Open => ({ eventId: 7, visitId, partnerId: 0, propertyId: null, placeId: null, source: null, openedAt: new Date("2026-12-24T06:00:00Z"), ...extra });
const book = (visitId: number, status: string | null, extra: Partial<Booked> = {}): Booked => ({ bookingId: visitId, eventId: 7, visitId, partnerId: 0, propertyId: 1, placeId: 70, createdAt: new Date("2026-12-24T07:00:00Z"), status, ...extra });

describe("steps", () => {
  it("counts people, not clicks, and never more at a later step", () => {
    const s = stepsOf([open(1), open(1), open(2), open(2, { propertyId: 1 }), open(2, { propertyId: 3 }), open(3)], [book(2, "CONFIRMED"), book(9, "NEW")]);
    expect(s).toEqual({ visited: 4, viewed: 2, booked: 2, paid: 1, waiting: 1, cancelled: 0 });
  });
  it("takes the best of several bookings, and leaves out one that is gone", () => {
    expect(stepsOf([], [book(1, "CANCELED"), book(1, "CHECKED_OUT", { bookingId: 5 }), book(2, "EXPIRED"), book(3, null)])).toMatchObject({ visited: 2, booked: 2, paid: 1, cancelled: 1 });
  });
});

describe("the line", () => {
  it("puts a visit after midnight in Tanzania on the new day", () => {
    const { step, line } = lineOf([open(1, { openedAt: new Date("2026-12-23T21:30:00Z") }), open(2, { partnerId: 3 }), open(2, { partnerId: 3 })], [book(2, "CONFIRMED"), book(3, "NEW")], "2026-12-20", "2026-12-24");
    expect(step).toBe(1); expect(line).toHaveLength(5);
    expect(line.at(-1)).toEqual({ on: "2026-12-24", own: 1, partners: 1, paid: 1 });
  });
  it("groups a long period and loses nobody", () => {
    const opens = Array.from({ length: 90 }, (_, i) => open(i, { openedAt: new Date(NOW.getTime() - i * 86_400_000) }));
    const { step, line } = lineOf(opens, [], "2026-09-26", "2026-12-24");
    expect(step).toBe(7); expect(line.reduce((sum, p) => sum + p.own, 0)).toBe(90);
  });
});

it("splits people by where they came from, most first", () => {
  expect(splitBy([open(1), open(2), open(3, { partnerId: 4 })], [book(3, "CONFIRMED", { partnerId: 4 })], (r) => String(r.partnerId))).toEqual([{ key: "0", people: 2, paid: 0 }, { key: "4", people: 1, paid: 1 }]);
});

describe("the whole report", () => {
  const event = { id: 7, publicKey: "k", name: "Kili run", status: "LIVE", liveAt: new Date("2026-12-01T00:00:00Z") };
  const make = (over: object = {}) => ({
    salesEventOpen: { findMany: vi.fn(async () => [open(1, { source: "whatsapp" }), open(1, { propertyId: 1, placeId: 70 }), open(2, { partnerId: 3 }), open(50, { partnerId: -1 }), open(51, { partnerId: -1 })]) },
    salesEventBooking: { findMany: vi.fn(async () => [{ ...book(1, null), status: undefined }]) },
    salesEventPlace: { findMany: vi.fn(async () => [{ id: 70, eventId: 7, slug: "moshi", country: "TZ", region: "Moshi", latitude: -3.33, longitude: 37.34, radiusKm: 15, sortOrder: 0 }]) },
    booking: { findMany: vi.fn(async () => [{ id: 1, status: "CONFIRMED", totalAmount: "240000", checkIn: new Date("2027-02-27T00:00:00Z"), checkOut: new Date("2027-03-01T00:00:00Z"), property: { currency: "TZS" } }]) },
    salesCommission: { findMany: vi.fn(async () => [{ sourceBookingId: 1, salesPartnerId: 9, currency: "TZS", commissionAmount: 500 }]) },
    auditLog: { findMany: vi.fn(async ({ where }: any) => (where.action === "SALES_EVENT_OWNER" ? [{ afterJson: { visitRequestId: 4 } }, { afterJson: { visitRequestId: 5 } }] : [{ afterJson: { ownerIds: [1, 2] } }, { afterJson: { ownerIds: [2] } }])) },
    salesVisitRequest: { findMany: vi.fn(async () => [{ leadId: 8, assignedAt: NOW }, { leadId: null, assignedAt: null }]) },
    salesLead: { findMany: vi.fn(async () => [{ id: 8, status: "CONVERTED", lostReason: null }]) }, salesLeadVisit: { findMany: vi.fn(async () => []) }, salesLeadActivity: { findMany: vi.fn(async () => []) },
    property: { findMany: vi.fn(async ({ where }: any) => (where.id ? [{ id: 1, title: "Meru View" }] : [{ id: 1, ownerId: 6, latitude: -3.33, longitude: 37.35 }, { id: 2, ownerId: 6, latitude: -3.34, longitude: 37.34 }, { id: 3, ownerId: 7, latitude: -4.33, longitude: 37.34 }])) },
    ...over,
  });
  const read = (db: any, days = 30) => readEventInsights(db, [event], days, async () => new Map([[3, { name: "Asha" }]]), NOW);

  it("keeps owners apart from guests and follows them until they join", async () => {
    const r = await read(make());
    expect(r.steps).toMatchObject({ visited: 2, viewed: 1, booked: 1, paid: 1 });
    expect(r.owners).toEqual({ opened: 2, started: 2, asked: 2, given: 1, checked: 1, joined: 1, newPlaces: 2, newOwners: 1, invited: 2 });
  });
  it("counts an owner who listed alone, once, at the furthest step", async () => {
    const notes = [{ visitRequestId: 4, partnerId: 3 }, { propertyId: 21, partnerId: 3 }, { propertyId: 22, partnerId: 3 }, { propertyId: 23, partnerId: 3 }, { propertyId: 24 }];
    const homes: any = { 21: { ownerId: 6, status: "PENDING", owner: { phone: "+255700000001" } }, 22: { ownerId: 6, status: "DRAFT", owner: { phone: "+255700000001" } }, 23: { ownerId: 7, status: "APPROVED", owner: { phone: null } }, 24: { ownerId: 8, status: "DRAFT", owner: { phone: "+255700000003" } } };
    const db = make({
      auditLog: { findMany: vi.fn(async ({ where }: any) => (where.action === "SALES_EVENT_OWNER" ? notes.map((afterJson) => ({ afterJson })) : [])) },
      salesVisitRequest: { findMany: vi.fn(async () => [{ leadId: null, assignedAt: null, contactPhone: "255700000001" }]) },
      property: { findMany: vi.fn(async ({ where, select }: any) => (select?.owner ? where.id.in.map((id: number) => homes[id]) : [])) },
    });
    const all = await read(db), partner = await readEventInsights(db as any, [event], 30, async () => new Map(), NOW, 3);
    // The one who asked and then sent a place is one owner.
    expect(all.owners).toMatchObject({ started: 3, asked: 1, given: 0, checked: 2, joined: 1 });
    expect(partner.owners).toMatchObject({ started: 2, asked: 1, checked: 2, joined: 1 });
  });
  it("adds up paid money and nights, and not another partner's commission", async () => {
    const r = await read(make());
    expect(r).toMatchObject({ value: [{ currency: "TZS", amount: 240_000 }], earned: [], nights: 2, from: "2026-11-25", to: "2026-12-24" });
  });
  it("names cities, stays, links and partners without sending row numbers", async () => {
    const r = await read(make());
    expect(r.cities).toEqual([{ key: "0", label: "Moshi", people: 1, paid: 1 }]);
    expect(r.stays[0].label).toBe("Meru View"); expect(r.partners).toEqual([{ key: "0", label: "Asha", people: 1, paid: 0 }]);
    expect(r.sources.map((s) => s.label)).toEqual(["whatsapp", "direct"]);
  });
  it("shows thirty empty days for an event nobody has opened", async () => {
    const none = { findMany: vi.fn(async () => []) };
    const r = await read(make({ salesEventOpen: none, salesEventBooking: none, auditLog: none, property: none }), 0);
    expect(r.line).toHaveLength(30); expect(r.steps.visited).toBe(0); expect(r.owners.asked).toBe(0);
  });
});
