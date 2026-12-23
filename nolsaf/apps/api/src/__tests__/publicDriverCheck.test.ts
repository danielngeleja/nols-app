import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ driver: null as any, licence: null as any, approval: null as any }));
vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    user: { findFirst: async () => h.driver },
    userDocument: { findMany: async () => (h.licence ? [h.licence] : []) },
    kycAuditLog: { findFirst: async () => h.approval },
  },
}));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_q: any, _s: any, next: any) => next() }));

import router from "../routes/public.driverVerification.js";
import { buildDriverVerificationCode } from "../lib/driverVerificationCode.js";

const app = express().use("/d", router);
const check = async () => (await request(app).get(`/d/${buildDriverVerificationCode(42)}`)).body.driver;
const licence = (over: object = {}) => ({ type: "DRIVER_LICENSE", url: "x", status: "APPROVED", updatedAt: new Date("2026-06-01"), metadata: { expiresOn: "2099-01-01" }, ...over });

beforeEach(() => {
  process.env.PUBLIC_LINK_TOKEN_SECRET = "driver-check-secret";
  h.driver = { id: 42, kycStatus: "APPROVED_KYC" };
  h.licence = licence();
  h.approval = { createdAt: new Date("2026-06-02") };
});

describe("public driver check", () => {
  it("clears an approved driver with an approved, current licence", async () => {
    expect(await check()).toMatchObject({ status: "ACTIVE", reason: null });
  });

  it.each([null, "PENDING_KYC", "REJECTED_KYC"])("never clears a driver whose application is %s", async (kycStatus) => {
    h.driver = { id: 42, kycStatus };
    expect((await check()).status).toBe("NOT_ACTIVE");
  });

  it("refuses a suspended driver, and an expired, rejected or missing licence", async () => {
    h.driver = { id: 42, kycStatus: "APPROVED_KYC", suspendedAt: new Date() };
    expect((await check()).status).toBe("NOT_ACTIVE");
    h.driver = { id: 42, kycStatus: "APPROVED_KYC" };
    for (const bad of [licence({ metadata: { expiresOn: "2020-01-01" } }), licence({ metadata: {} }), licence({ status: "REJECTED" }), null]) {
      h.licence = bad;
      expect((await check()).status).toBe("NOT_ACTIVE");
    }
  });

  it("accepts a waiting licence only when it is the one the approval covered", async () => {
    h.licence = licence({ status: "PENDING" });
    expect((await check()).status).toBe("ACTIVE");
    h.licence = licence({ status: "PENDING", updatedAt: new Date("2026-12-20") });
    expect(await check()).toMatchObject({ status: "NOT_ACTIVE", reason: "LICENCE_REVIEW" });
    h.approval = null;
    expect((await check()).status).toBe("NOT_ACTIVE");
  });
});
