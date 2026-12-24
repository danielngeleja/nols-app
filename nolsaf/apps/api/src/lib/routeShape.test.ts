import { describe, expect, it } from "vitest";
import { normalizeRoute, storablePath, visitorMark } from "./routeShape.js";
import { redactSensitiveUrl } from "./safeAccessLog.js";

const TOKEN = "tok3nValueAbC_xYz-1234567890ab";

describe("route shape", () => {
  it("counts every record of one route as one route", () => {
    for (const ref of ["12", "bk_Ab3dEfGh12JkLmNo", "bk_zz9dEfGh12JkLmNo", "NLS4K2P9", "bb336ba8d15e21babfcf", TOKEN]) {
      expect(normalizeRoute(`/api/admin/bookings/${ref}`)).toBe("/api/admin/bookings/:id");
    }
    expect(normalizeRoute("/api/public/x/:hash/:uuid")).toBe("/api/public/x/:id/:id");
  });

  it("uses the matched route for names no rule could recognise", () => {
    expect(normalizeRoute("/api/public/properties/mawe-lodge", "/:slug")).toBe("/api/public/properties/:id");
    expect(normalizeRoute("/api/public/properties/home-summary", "/home-summary")).toBe("/api/public/properties/home-summary");
    expect(normalizeRoute("/api/tenancies/abcde/photos", "/tenancies/:ref/photos")).toBe("/api/tenancies/:id/photos");
    expect(normalizeRoute("/api/runs/4/lines", "/runs/:id(\\d+)/lines")).toBe("/api/runs/:id/lines");
  });

  it("ignores a pattern that does not fit the address", () => {
    expect(normalizeRoute("/api/admin/nav-counts", "/other/:id")).toBe("/api/admin/nav-counts");
    expect(normalizeRoute("/api/admin/nav-counts", "*")).toBe("/api/admin/nav-counts");
    expect(normalizeRoute("/api/admin/nav-counts", /x/)).toBe("/api/admin/nav-counts");
  });

  it("keeps ordinary words and readable names", () => {
    for (const path of ["/api/public/tour-visa-itineraries", "/admin/management/audit-log", "/api/public/events/7-day-safari-serengeti-2026", "/api/v1/health"]) {
      expect(normalizeRoute(path)).toBe(path);
    }
    expect(normalizeRoute("/public/events/kilimanjaro-marathon")).toBe("/public/events/:id");
    expect(normalizeRoute("/public/booking/view/abc")).toBe("/public/booking/view/:id");
  });

  it("never stores a private link, but keeps row numbers for support", () => {
    expect(storablePath(`/api/public/nrms/payment-requests/${TOKEN}`, "/payment-requests/:token")).toBe("/api/public/nrms/payment-requests/:id");
    expect(storablePath(`/api/public/tour-visa-itineraries/${TOKEN}?token=x`)).toBe("/api/public/tour-visa-itineraries/:id");
    expect(storablePath("/api/admin/users/12", "/:id")).toBe("/api/admin/users/12");
  });

  it("hides the same private links in the access log", () => {
    expect(redactSensitiveUrl(`/api/customer/tour-bookings/timeline-invites/${TOKEN}/accept?a=1`)).toBe("/api/customer/tour-bookings/timeline-invites/[REDACTED]/accept?a=1");
    expect(redactSensitiveUrl(`https://www.nolsaf.com/verify/sales/${TOKEN}`)).toBe("https://www.nolsaf.com/verify/sales/[REDACTED]");
    expect(redactSensitiveUrl("/api/admin/users/12?page=2")).toBe("/api/admin/users/12?page=2");
  });

  it("tells visitors apart without keeping their address", () => {
    const before = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "test-secret";
    const a = visitorMark("41.59.10.20", "Chrome");
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).toBe(visitorMark("41.59.10.20", "Chrome"));
    expect(a).not.toBe(visitorMark("41.59.10.21", "Chrome"));
    process.env.JWT_SECRET = before;
  });
});
