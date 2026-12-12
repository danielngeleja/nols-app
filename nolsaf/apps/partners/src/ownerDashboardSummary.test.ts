import { expect, it } from "vitest";
import { propertySummary } from "./ownerDashboardSummary";
it("does not pretend a partial property page is a complete breakdown", () => {
  expect(propertySummary({ total: 150, items: [{ status: "APPROVED" }] })).toEqual({ total: 150, caption: "View all listings" });
});
it("distinguishes all other saved statuses from approvals", () => {
  expect(propertySummary({ total: 3, items: [{ status: "APPROVED" }, { status: "DRAFT" }, { status: "REJECTED" }] })).toEqual({ total: 3, caption: "1 approved · 2 other" });
});
it("keeps a missing count different from a real zero", () => {
  expect(propertySummary({ items: [] })).toBeNull();
  expect(propertySummary({ total: 0, items: [] })?.total).toBe(0);
});
