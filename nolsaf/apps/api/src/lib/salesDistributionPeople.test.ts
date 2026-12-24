import { describe, expect, it, vi } from "vitest";
import { networkPeople, peopleCounts, peopleLine, peopleNetwork, type Seen, type Started } from "./salesDistributionPeople.js";

const seen = (visitId: number, over: Partial<Seen> = {}): Seen => ({ visitId, partnerId: 1, source: "whatsapp", day: "2026-12-20", firstDay: "2026-12-20", service: null, ...over });
const started = (visitId: number, rank: number, over: Partial<Started> = {}): Started => ({ visitId, partnerId: 1, source: "whatsapp", day: "2026-12-20", service: "STAYS", rank, ...over });

describe("the people behind Distribution", () => {
  it("counts each visitor once and every booking by what became of it", () => {
    const rows = [seen(1), seen(1, { day: "2026-12-21" }), seen(2), seen(3), seen(1, { day: null, service: "STAYS" }), seen(1, { day: null, service: "TOURS" })];
    // Visitor 1 cancelled and then finished another stay; visitor 4 came before this period and has not paid.
    expect(peopleCounts(rows, [started(1, 1), started(1, 4), started(4, 2)])).toEqual({ visited: 4, viewed: 2, booked: 3, paid: 1, finished: 1, waiting: 1, cancelled: 1 });
  });

  it("parts first visits from those who came back, and marks paid days", () => {
    const { step, line } = peopleLine([seen(1), seen(1, { day: "2026-12-21" }), seen(2, { day: "2026-12-21", firstDay: "2026-12-21" })], [started(1, 3, { day: "2026-12-21" }), started(2, 2)], ["2026-12-20", "2026-12-21"]);
    expect(step).toBe(1);
    expect(line).toEqual([{ on: "2026-12-20", fresh: 1, back: 0, paid: 0 }, { on: "2026-12-21", fresh: 1, back: 1, paid: 1 }]);
  });

  it("keeps every one of 90 days when it counts by week", () => {
    const keys = Array.from({ length: 90 }, (_, i) => new Date(Date.UTC(2026, 8, 26 + i)).toISOString().slice(0, 10));
    const { step, line } = peopleLine(keys.map((day, i) => seen(i, { day, firstDay: day })), [], keys);
    expect(step).toBe(7);
    expect(line).toHaveLength(13);
    expect(line[0].on).toBe(keys[0]);
    expect(line[12].on).toBe(keys[83]);
    expect(line.reduce((sum, p) => sum + p.fresh, 0)).toBe(90);
  });

  it("joins partners, channels and services by position, and never drops anyone", () => {
    const rows = [1, 2, 3, 4, 5, 6].flatMap((p) => Array.from({ length: 8 - p }, (_, i) => seen(p * 10 + i, { partnerId: p, source: p === 1 ? "qr" : "whatsapp" })));
    const net = peopleNetwork([...rows, seen(10, { source: "qr", day: null, service: "TOURS" })], [started(20, 3, { partnerId: 2 })], (id) => `P${id}`);
    expect(net.partners.map((p) => [p.label, p.people])).toEqual([["P1", 7], ["P2", 6], ["P3", 5], ["P4", 4], ["2 more", 5]]);
    expect(net.partners[1].paid).toBe(1);
    expect(net.channels.map((c) => [c.source, c.people])).toEqual([["whatsapp", 20], ["qr", 7]]);
    expect(net.shared.reduce((sum, line) => sum + line.people, 0)).toBe(27);
    expect(net.shared).toContainEqual({ from: 0, to: 1, people: 7 });
    expect(net.opened).toHaveLength(2);
  });

  it("puts stays, long stays and tours together", async () => {
    const at = new Date("2026-12-22T08:00:00Z"), many = (rows: any[]) => ({ findMany: vi.fn(async () => rows) });
    const db = {
      $queryRaw: vi.fn().mockResolvedValueOnce([{ visitId: 1, partnerId: 3, source: "whatsapp", day: "2026-12-22", firstDay: "2026-12-22" }]).mockResolvedValueOnce([{ visitId: 1n, partnerId: 3n, source: "whatsapp", service: "STAYS" }]),
      salesPortfolioBooking: many([{ bookingId: 5, visitId: 1, partnerId: 3, propertyId: 9, createdAt: at }]), salesPortfolioTenancy: many([{ tenancyId: 6, visitId: 2, partnerId: 3, propertyId: 10, createdAt: at }]), salesPortfolioTourBooking: many([{ tourBookingId: 7, visitId: 4, partnerId: 3, createdAt: at }]),
      booking: many([{ id: 5, status: "CHECKED_OUT" }]), tenancy: many([{ id: 6, status: "ACTIVE" }]), tourBooking: many([{ id: 7, status: "PENDING_PAYMENT" }]),
      salesPortfolioVisit: many([{ id: 1, source: "whatsapp" }, { id: 2, source: null }]), salesPartnerProfile: many([{ id: 3, region: null, regionId: 2, user: { name: "Asha Test" } }]),
    };
    const people = await networkPeople(db, 7, new Date("2026-12-24T08:00:00Z"));
    expect(people.counts).toEqual({ visited: 3, viewed: 3, booked: 3, paid: 2, finished: 1, waiting: 1, cancelled: 0 });
    expect(people.network.partners).toEqual([{ label: "Asha Test", people: 3, paid: 2 }]);
    expect(people.network.services.map((s) => s.service).sort()).toEqual(["LONG_STAY", "STAYS", "TOURS"]);
    expect(people.line).toHaveLength(7);
    expect(people.cut).toBe(false);
  });
});
