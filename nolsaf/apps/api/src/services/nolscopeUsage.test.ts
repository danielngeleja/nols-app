import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: vi.fn(), raw: vi.fn(), bookings: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: {
  tripEstimate: { findMany: db.rows }, $queryRaw: db.raw,
  tripDestination: { findMany: async () => [{ destinationCode: "SERENGETI", destinationName: "Serengeti" }, { destinationCode: "ZANZIBAR", destinationName: "Zanzibar" }], count: async () => 2 },
  activityCost: { findMany: async () => [{ activityCode: "DIVE", activityName: "Diving" }], count: async () => 0 },
  visaFee: { findMany: async () => [{ nationality: "KE" }, { nationality: "XX" }], count: async () => 1 }, parkFee: { count: async () => 0 }, transportCostAverage: { count: async () => 0 },
} }));
vi.mock("./bookingHealth.js", () => ({ checkBookings: db.bookings }));
vi.mock("../lib/nolscopeEstimateReference.js", () => ({ nolscopeEstimateReference: (id: number) => `es_${"x".repeat(id)}` }));
import { readUsage, usagePage } from "./nolscopeUsage.js";

const now = new Date("2026-12-24T09:00:00Z"), back = (days: number) => new Date(now.getTime() - days * 86_400_000);
const row = (id: number, more = {}) => ({
  id, createdAt: back(id), userId: null, sessionId: null, ipAddress: null, nationality: "KE", destination: "SERENGETI", startDate: new Date("2027-07-10"), travelers: 2, accommodationLevel: "standard",
  transportPreference: null, requestedActivities: null, totalCost: "1000.00", viewCount: 1, ...more,
});

beforeEach(() => { db.rows.mockReset().mockResolvedValue([]); db.raw.mockReset().mockResolvedValue([]); db.bookings.mockReset().mockResolvedValue({ bookings: [] }); });

describe("NoLScope usage", () => {
  it("counts estimates, people and countries, and compares with the days before", async () => {
    db.rows.mockResolvedValue([row(1, { sessionId: "a" }), row(2, { sessionId: "a", nationality: "FR", totalCost: "3000" }), row(3, { userId: 9, nationality: "XX", totalCost: "9000" }), row(40)]);
    const page = usagePage(await readUsage(true), { days: 30, page: 1 }, now);
    expect(page.steps).toMatchObject({ estimates: 3, earlier: 1, people: 2, countries: 2, account: 1, trip: 3000 });
    expect(page.line.reduce((sum, step) => sum + step.count, 0)).toBe(3);
    expect(page.line.at(-1)).toEqual({ day: "2026-12-24", days: 1, count: 0 });
  });

  it("gives a paid booking to the last estimate before it, once", async () => {
    db.rows.mockResolvedValue([row(5, { userId: 9 }), row(10, { userId: 9 }), row(200, { userId: 9 }), row(6, { userId: 8 })]);
    const booking = (userId: number | null, days: number, state: string) => ({ userId, createdAt: back(days), steps: { paid: { state } } });
    db.bookings.mockResolvedValue({ bookings: [booking(9, 7, "done"), booking(8, 1, "next"), booking(null, 1, "done")] });
    const { estimates } = await readUsage(true);
    expect(estimates.filter((one) => one.booked).map((one) => one.id)).toEqual([10]);
  });

  it("reads the saved report whether the database gives text or an object", async () => {
    db.rows.mockResolvedValue([row(1, { destination: "SERENGETI, ZANZIBAR", requestedActivities: '["DIVE"]', nationality: "EG" }), row(2)]);
    db.raw.mockResolvedValue([
      { id: 1n, route: '[{"code":"SERENGETI","days":3},{"code":"ZANZIBAR","days":4}]', travelers: '{"children":2}', visit: '{"from":"app","country":"AE"}', legs: '[{"from":"SERENGETI","to":"ZANZIBAR","status":"no-data"}]' },
      { id: 2, route: [{ code: "SERENGETI", days: 5 }], travelers: { children: 0 }, visit: { from: "web", country: null }, legs: null },
    ]);
    const page = usagePage(await readUsage(true), { days: 0, page: 1 }, now);
    expect(page.places).toEqual([{ code: "SERENGETI", name: "Serengeti", count: 2, nights: 4 }, { code: "ZANZIBAR", name: "Zanzibar", count: 1, nights: 4 }]);
    expect(page.from).toEqual({ web: 1, app: 1 });
    expect(page.seenFrom).toEqual([{ key: "AE", count: 1 }]);
    expect(page.activities).toEqual([{ name: "Diving", count: 1 }]);
    expect(page.parties.find((one) => one.key === "family")?.count).toBe(1);
    expect(page.needs.fares).toEqual([{ from: "Serengeti", to: "Zanzibar", count: 1 }]);
    expect(page.needs.visas).toEqual([{ code: "EG", count: 1 }]);
  });

  it("narrows everything to one country but keeps every country to choose from, and sends no ids", async () => {
    db.rows.mockResolvedValue([...Array.from({ length: 12 }, (_, i) => row(i + 1)), row(13, { nationality: "FR", userId: 77 })]);
    const page = usagePage(await readUsage(true), { days: 90, country: "KE", page: 2 }, now);
    expect([page.found, page.page, page.recent.length]).toEqual([12, 2, 2]);
    expect(page.countries.map((one) => one.code)).toEqual(["KE", "FR"]);
    expect(page.months[6]).toBe(12);
    expect(JSON.stringify(page)).not.toMatch(/"id"|userId|"who"/);
  });

  it("stays calm with nothing at all", async () => {
    const page = usagePage(await readUsage(true), { days: 30, page: 9 }, now);
    expect(page).toMatchObject({ found: 0, page: 1, countries: [], steps: { trip: null, people: 0 } });
  });
});
