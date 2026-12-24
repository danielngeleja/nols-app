import { describe, expect, it, vi } from "vitest";
import { leadTimes, lessonsOf, readEventReport, reportFigures } from "../lib/salesEventReport.js";

const steps = (over = {}) => ({ visited: 400, viewed: 100, booked: 20, paid: 18, waiting: 1, cancelled: 1, ...over });
const city = (over = {}) => ({ region: "Arusha", venue: null, wanted: 20, ready: 20, hosted: 10, stays: 12, fromPage: 8, ...over });
const calm = { steps: steps(), partners: [], cities: [city()], lead: leadTimes("2027-06-19", []), groups: { requests: 0, people: 0, answered: 0, confirmed: 0 } };
const kinds = (over: object) => lessonsOf({ ...calm, ...over } as any).map((l) => l.kind);

it("sorts paid stays by how early they were booked", () => {
  expect(leadTimes("2027-06-19", ["2027-04-20", "2027-04-21", "2027-05-20", "2027-06-05", "2027-06-12", "2027-06-18", "2027-06-19", "2027-07-01"])).toEqual({ d60: 1, d30: 2, d14: 1, d7: 1, last: 1, during: 2 });
});

describe("what to do next time", () => {
  it("says nothing when nothing stands out, and nothing from a handful of people", () => {
    expect(kinds({})).toEqual([]);
    expect(kinds({ lead: { ...calm.lead, last: 4 }, partners: [{ key: "0", label: "A", people: 9, paid: 4 }], steps: steps({ viewed: 19, booked: 0, waiting: 2 }) })).toEqual([]);
  });
  it("puts missing places first and stops at four", () => {
    expect(kinds({ cities: [city({ ready: 0, hosted: 0 }), city({ ready: 10, hosted: 8 }), city({ hosted: 2 })], steps: steps({ visited: 25, viewed: 25, booked: 1, waiting: 0 }), groups: { requests: 3, people: 90, answered: 1, confirmed: 0 } })).toEqual(["NO_PLACES", "MORE_PLACES", "FEW_VISITS", "NOT_BOOKED"]);
  });
  it("knows late bookings, early ones, unpaid ones and one strong partner", () => {
    expect(kinds({ lead: { ...calm.lead, last: 4, d60: 2 } })).toEqual(["LATE"]); expect(kinds({ lead: { ...calm.lead, d30: 4, last: 2 } })).toEqual(["EARLY"]);
    expect(kinds({ steps: steps({ waiting: 6 }) })).toEqual(["NOT_PAID"]);
    expect(kinds({ partners: [{ key: "0", label: "A", people: 9, paid: 6 }, { key: "1", label: "B", people: 2, paid: 1 }] })).toEqual(["ONE_PARTNER"]);
  });
});

describe("the whole result", () => {
  const day = (d: string) => new Date(`${d}T00:00:00Z`), none = () => ({ findMany: vi.fn(async (): Promise<any[]> => []) });
  const event = { id: 7, publicKey: "k", name: "Kili run 2027", status: "LIVE", startsOn: day("2027-02-28"), endsOn: day("2027-02-28"), liveAt: day("2026-12-01") };
  const last = { ...event, id: 3, name: "KILI RUN 2026", startsOn: day("2026-03-01"), endsOn: day("2026-03-01") };
  const states: Record<number, string> = { 1: "CHECKED_OUT", 2: "CANCELED", 3: "CHECKED_OUT" };
  const make = () => ({
    salesEvent: { findMany: vi.fn(async () => [{ ...last, id: 2, name: "Other run 2026" }, last]) },
    salesEventOpen: none(), auditLog: none(), salesCommission: none(), salesVisitRequest: none(), salesLead: none(), salesLeadVisit: none(),
    salesEventBooking: { findMany: vi.fn(async ({ where }: any) => ((where.eventId.in?.[0] ?? where.eventId) === 7 ? [1, 2] : [3]).map((id) => ({ bookingId: id, eventId: where.eventId.in?.[0] ?? where.eventId, visitId: id, partnerId: 0, propertyId: 10, placeId: 70, createdAt: day("2027-01-10") }))) },
    salesEventPlace: { findMany: vi.fn(async () => [{ id: 70, eventId: 7, slug: "moshi", country: "TZ", region: "Moshi", latitude: -3.33, longitude: 37.34, radiusKm: 15, sortOrder: 0 }]) },
    booking: { findMany: vi.fn(async ({ where }: any) => (where.propertyId
      ? [{ propertyId: 10, status: "CHECKED_OUT" }, { propertyId: 10, status: "CHECKED_OUT" }, { propertyId: 11, status: "CANCELED" }]
      : where.id.in.map((id: number) => ({ id, status: states[id], totalAmount: "100000", checkIn: day("2027-02-27"), checkOut: day("2027-03-01"), property: { currency: "TZS" } })))) },
    invoice: { findMany: vi.fn(async (_query: any) => [{ bookingId: 1, commissionAmount: "10000" }, { bookingId: 1, commissionAmount: "10000" }]) },
    property: { findMany: vi.fn(async ({ where }: any) => (where.id ? [{ id: 10, title: "Meru View" }] : [{ id: 10, ownerId: 1, latitude: -3.33, longitude: 37.35 }, { id: 11, ownerId: 2, latitude: -3.34, longitude: 37.34 }])) },
  });
  it("counts paid stays, one commission each, and the year before", async () => {
    const db = make(), r = await readEventReport(db, event, async () => new Map(), new Date("2027-05-01T09:00:00Z"));
    expect(r).toMatchObject({ settled: true, settlesOn: "2027-03-07", commission: 10_000, before: { name: "KILI RUN 2026", paid: 1 } });
    expect(r.insights).toMatchObject({ to: "2027-03-01", nights: 2, paidStays: 1, value: [{ currency: "TZS", amount: 100_000 }], steps: { paid: 1, cancelled: 1 } });
    // Two guests in one of the two places; the cancelled one does not count.
    expect(r.cities).toEqual([{ region: "Moshi", venue: null, wanted: 20, ready: 2, hosted: 1, stays: 2, fromPage: 1 }]);
    expect(r.lead).toMatchObject({ d30: 1 });
    expect(db.invoice.findMany.mock.calls[0][0].where.bookingId.in).toEqual([1]);
    expect(reportFigures(r)).toContainEqual({ label: "NoLSAF commission", value: "TSh 10,000" });
  });
  it("is not there before the event is over", async () => {
    await expect(readEventReport(make(), event, async () => new Map(), new Date("2027-02-28T09:00:00Z"))).rejects.toThrow("EVENT_NOT_OVER");
  });
});
