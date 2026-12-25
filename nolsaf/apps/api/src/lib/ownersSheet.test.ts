import { describe, expect, it, vi } from "vitest";
import { HERE, isDeleted, lastMonths, ownerFacts, ownersOrder, ownersWhere } from "./ownersSheet.js";

const parts = (query: Record<string, unknown>) => ownersWhere(query).AND.slice(1);
describe("which owners a filter means", () => {
  it("does not call a deleted account active", () => {
    expect(parts({ status: "ACTIVE" })).toEqual([{ suspendedAt: null }, HERE]);
    expect(HERE.OR).toContainEqual({ email: null });
    expect([isDeleted({ email: "x@nolsaf.invalid" }), isDeleted({ deletedAt: new Date() }), isDeleted({ email: null })]).toEqual([true, true, false]);
  });
  it("uses account and identity check together, and still reads the old single filter", () => {
    expect(parts({ account: "SUSPENDED", kyc: "NONE" })).toEqual([{ suspendedAt: { not: null } }, HERE, { kycStatus: null }]);
    expect(parts({ status: "PENDING_KYC" })).toEqual([{ kycStatus: "PENDING_KYC" }]);
    expect(parts({ status: "nonsense" })).toEqual([]);
  });
  it("keeps NRMS and payment as two separate conditions", () => {
    expect(parts({ nrms: "yes", payments: "no" })).toHaveLength(2);
    expect(parts({ properties: "no" })).toEqual([{ properties: { none: {} } }]);
  });
  it("counts the last chosen day in full, in Tanzania", () => {
    expect(parts({ from: "2026-12-01", to: "2026-12-25" })).toEqual([{ createdAt: { gte: new Date("2026-11-30T21:00:00Z") } }, { createdAt: { lt: new Date("2026-12-25T21:00:00Z") } }]);
    expect(parts({ from: "soon" })).toEqual([]);
  });
});
it("splits the last twelve months by the day in Tanzania", () => {
  const months = lastMonths(new Date("2026-12-31T21:30:00Z"));
  expect([months.length, months[0], months[11]]).toEqual([12, { from: "2026-02-01", to: "2026-02-28" }, { from: "2027-01-01", to: "2027-01-31" }]);
});
it("sorts every owner in the database, not only one page", () => {
  expect(ownersOrder({ sortBy: "properties", sortDir: "desc" })).toEqual([{ properties: { _count: "desc" } }, { id: "desc" }]);
  expect(ownersOrder({ sortBy: "email; drop" })).toEqual([{ id: "desc" }]);
});
it("asks nothing when the page is empty", async () => {
  const db = { property: { groupBy: vi.fn(), findMany: vi.fn() } };
  expect((await ownerFacts(db, [])).places.size).toBe(0);
  expect(db.property.findMany).not.toHaveBeenCalled();
});
