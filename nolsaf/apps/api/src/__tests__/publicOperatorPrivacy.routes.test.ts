import express from "express";
import request from "supertest";
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ findFirst: vi.fn(), findMany: vi.fn(), docs: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    agent: { findFirst: h.findFirst, findMany: h.findMany, count: vi.fn(async () => 1) },
    userDocument: { findMany: h.docs },
    tourBooking: { findMany: vi.fn(async () => []) },
    tourTimelineFeedback: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("../lib/performance.js", async (original) => ({ ...(await original() as object), withCache: (_key: unknown, load: () => unknown) => load() }));
import router from "../routes/public.agents.js";

const KEY = "abcdefghij0123456789abcd";
const DOC = "https://res.cloudinary.com/demo/image/upload/v1/agent-documents/national_id_or_passport/a.pdf";
const row = {
  id: 4, userId: 9, publicKey: KEY, level: "BRONZE", totalCompletedTrips: 0,
  operatorProfile: {
    reviewStatus: "APPROVED", approvedAt: "2026-12-01T08:00:00.000Z",
    approvedSnapshot: { companyName: "Test Safaris", tinNumber: "SECRET", contactPhone: "SECRET", classifiedPhotos: { proof: [DOC] }, packageItems: [{ id: "p1", name: "Serengeti", pricePerPerson: "500" }] },
  },
};
const app = express().use("/a", router);

beforeEach(() => {
  h.findFirst.mockResolvedValue(row);
  h.findMany.mockResolvedValue([row]);
  h.docs.mockResolvedValue([{ type: "NATIONAL_ID_OR_PASSPORT" }, { type: "TIN_NUMBER" }]);
});

it.each(["/a", `/a/${KEY}`])("sends no document, number or contact from %s", async (path) => {
  const res = await request(app).get(path).expect(200);
  const text = JSON.stringify(res.body);
  expect(text).toContain("Serengeti");
  expect(text).not.toMatch(/SECRET|agent-documents|\.pdf|approvedSnapshot/);
});

it("says what was checked by kind, from approved documents only", async () => {
  const res = await request(app).get(`/a/${KEY}`).expect(200);
  expect(res.body.verification.checks).toEqual(["Company profile reviewed by NoLSAF", "Tax registration (TIN)", "Director identity"]);
  expect(h.docs).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 9, status: "APPROVED" }, select: { type: true } }));
});
