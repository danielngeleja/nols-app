import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, none, PLACES } = vi.hoisted(() => {
  const place = (destinationCode: string, destinationName: string, destinationType: string) => ({ destinationCode, destinationName, destinationType, region: destinationName, nearestCity: null, mainAirport: null, accommodationMultiplier: 1 });
  return { db: { create: vi.fn() }, none: { findMany: async () => [] }, PLACES: [place("ZANZIBAR", "Zanzibar", "island"), place("SERENGETI", "Serengeti", "park")] };
});
vi.mock("@nolsaf/prisma", () => ({ prisma: {
  tripDestination: { findMany: async ({ where }: any) => PLACES.filter((one) => where.destinationCode.in.includes(one.destinationCode)) },
  visaFee: { findMany: async () => [{ nationality: "XX", amount: 50 }] }, parkFee: none, activityCost: none, tripEstimate: { create: db.create },
  transportCostAverage: { findMany: async () => [{ fromLocation: "Dar es Salaam", toLocation: "Serengeti", transportType: "bus", minCost: 50, averageCost: 100, maxCost: 200, peakMultiplier: 2, offPeakMultiplier: 0.5, confidence: 0.8 }] },
  pricingRule: { findMany: async () => [
    { ruleName: "island", destination: "Zanzibar", seasonName: "peak", startMonth: 12, endMonth: 2, priceMultiplier: 1.3, priority: 200 },
    { ruleName: "rains", seasonName: "off-peak", startMonth: 4, endMonth: 5, priceMultiplier: 0.75, priority: 150 },
    { ruleName: "group", minTravelers: 6, priceMultiplier: 0.9, priority: 120 },
  ] },
} }));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_req: any, _res: any, next: any) => next() }));
import router from "./public.nolscope.js";

process.env.JWT_SECRET ??= "test-secret-of-a-good-length-000000";
const app = express().use(express.json()).use(router);
const year = new Date().getUTCFullYear() + 1;
const ask = (code: string, month: string, adults = 1, more = {}) => ({ nationality: "EG", destinations: [{ code, days: 2 }], startDate: `${year}-${month}-20`, travelers: { adults }, ...more });

beforeEach(() => db.create.mockReset().mockResolvedValue({ id: 5 }));

describe("public NoLScope estimate", () => {
  it("prices Zanzibar's own peak there and nowhere else", async () => {
    const island = await request(app).post("/estimate").send(ask("ZANZIBAR", "01")), park = await request(app).post("/estimate").send(ask("SERENGETI", "01"));
    expect(island.body.breakdown.accommodation.total).toBe(286);
    expect(park.body.breakdown.accommodation.total).toBe(220);
    expect(park.body.appliedRules).toEqual([]);
  });
  it("uses quiet prices in the rains, a group price for six, and counts safari tips", async () => {
    const { body } = await request(app).post("/estimate").send(ask("SERENGETI", "04", 6));
    expect(body.breakdown.transport.detail[0].unitCostAvg).toBe(50);
    expect(body.breakdown.accommodation.total).toBe(891);
    expect(body.breakdown.tips.detail.safariGuidesDrivers).toBe(34);
  });
  it("saves an estimate with no activities, where it came from, and no address", async () => {
    await request(app).post("/estimate").set("x-vercel-ip-country", "AE").send(ask("ZANZIBAR", "03"));
    const { data } = db.create.mock.calls[0][0];
    expect(data.breakdown.report.visit).toEqual({ from: "web", country: "AE" });
    expect(data.sessionId).toMatch(/^[0-9a-f]{24}$/);
    expect(data).not.toHaveProperty("ipAddress");
    expect(data.requestedActivities).toBeUndefined();
    const phone = await request(app).post("/estimate").set("x-nolsaf-client", "TRAVELLER_APP").send(ask("ZANZIBAR", "03"));
    expect(phone.headers["set-cookie"]).toBeUndefined();
    expect(db.create.mock.calls[1][0].data.breakdown.report.visit.from).toBe("app");
  });
  it("refuses a day that has passed or does not exist, and saves no preview", async () => {
    for (const startDate of ["2020-01-01", `${year}-13-45`]) expect((await request(app).post("/estimate").send({ ...ask("ZANZIBAR", "01"), startDate })).body.error).toBe("Choose a start date from today.");
    expect((await request(app).post("/preview").send(ask("ZANZIBAR", "01"))).status).toBe(200);
    expect(db.create).not.toHaveBeenCalled();
  });
  it("adds no fee of its own, and one insurance only", async () => {
    const { breakdown: b, totalAvg } = (await request(app).post("/estimate").send(ask("ZANZIBAR", "03", 2))).body, kenyan = (await request(app).post("/estimate").send({ ...ask("SERENGETI", "03"), nationality: "KE" })).body.breakdown;
    expect([b.serviceCharge.total, b.governmentCharges.total, b.travelInsurance.total]).toEqual([0, 88, 0]);
    expect(b.governmentCharges.note).toContain("not in this total");
    expect(totalAvg).toBeCloseTo(Object.values(b).reduce((sum: number, one: any) => sum + (one.total ?? 0), 0), 1);
    expect(kenyan.governmentCharges.total).toBe(0);
    expect(kenyan.travelInsurance.total).toBeGreaterThan(0);
  });
});
