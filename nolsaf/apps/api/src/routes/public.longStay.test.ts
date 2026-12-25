import express from "express";
import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { systemSetting: { findUnique } } }));
import router from "./public.longStay.js";

const app = express().use("/api/public/long-stay", router);
afterEach(() => { delete process.env.LONG_STAY_OPEN; });

it("tells the page the rates set in admin, and that long stays are closed until switched on", async () => {
  findUnique.mockResolvedValue({ longStayLandlordPercent: 6, longStayTenantPercent: 3, longStayLandlordCapMonths: 0.5, longStayTenantCapMonths: 0.25 });
  const closed = await request(app).get("/api/public/long-stay");
  expect(closed.status).toBe(200);
  expect(closed.body).toEqual({ open: false, rates: { landlordPercent: 6, tenantPercent: 3, landlordCapMonths: 0.5, tenantCapMonths: 0.25 }, terms: [3, 6, 12], maxMonths: 24 });
  process.env.LONG_STAY_OPEN = "1";
  expect((await request(app).get("/api/public/long-stay")).body.open).toBe(true);
});
