import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  trustPartner: { findMany: vi.fn(async () => []) },
  property: { count: vi.fn(async () => 0), findMany: vi.fn(), groupBy: vi.fn() },
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../lib/performance.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/performance.js")>(),
  withCache: (_key: string, load: () => unknown) => load(),
}));
import router from "../routes/public.properties.js";

const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/a.jpg";

describe("home summary places", () => {
  it("gives each region its approved stays, lowest nightly price and named photos", async () => {
    db.property.groupBy.mockImplementation(async (query: any) => {
      expect(query.where.status).toBe("APPROVED");
      if (query.by[0] !== "regionName") return [];
      if (!query._min) return [{ regionName: "ARUSHA", _count: { _all: 2 } }];
      expect(query.where).toMatchObject({ rentalMode: "NIGHTLY", currency: "TZS", basePrice: { gt: 0 } });
      return [{ regionName: "ARUSHA", _min: { basePrice: "80000" } }];
    });
    db.property.findMany.mockResolvedValue([
      { id: 9, title: "Lumora", nrmsBookingKey: "cmaaaaaaa0000000000000001" },
      { id: 8, title: "No photo yet", nrmsBookingKey: "cmaaaaaaa0000000000000002" },
    ]);
    db.$queryRaw.mockImplementation(async (query: any) => (String(query?.sql ?? query?.strings?.join("")).includes("AS primaryImage\n        FROM `property` p\n        WHERE p.id IN") ? [{ id: 9, primaryImage: PHOTO }, { id: 8, primaryImage: null }] : []));

    const response = await request(express().use(router)).get("/home-summary");

    expect(response.status).toBe(200);
    expect(response.body.places).toEqual([
      { name: "Arusha", region: "arusha", stays: 2, from: 80000, picks: [{ title: "Lumora", slug: expect.stringContaining("lumora"), image: expect.stringMatching(/cloudinary.*a\.jpg$/) }] },
    ]);
    expect(db.property.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: "APPROVED", regionName: { in: ["ARUSHA"] } } }));
  });
});
