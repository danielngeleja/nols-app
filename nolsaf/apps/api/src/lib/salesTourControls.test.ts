// Admin controls for collection tours and per-line earning switches.
import { describe, expect, it, vi } from "vitest";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));

import { lineEarns, referralSettings } from "./salesDistributionReferral.js";
import { isTourBlocked, liveCollectionTours, tourBlocks } from "./salesDistributionTours.js";

const settingsDb = (row: Record<string, unknown> | null, lines: Record<string, unknown> | Error | null) => ({
  systemSetting: {
    findUnique: vi.fn(async ({ select }: any) => {
      if ("salesReferralToursOn" in select) {
        if (lines instanceof Error) throw lines;
        return lines;
      }
      return row;
    }),
  },
});

describe("per-line referral switches", () => {
  it("a line earns only when the main switch and its own switch are on", async () => {
    const s = await referralSettings(settingsDb({ salesReferralsEnabled: true }, { salesReferralStaysOn: true, salesReferralLongStayOn: true, salesReferralToursOn: false }));
    expect(lineEarns(s, "STAYS")).toBe(true);
    expect(lineEarns(s, "LONG_STAY")).toBe(true);
    expect(lineEarns(s, "TOURS")).toBe(false);
  });

  it("the main switch off stops every line", async () => {
    const s = await referralSettings(settingsDb({ salesReferralsEnabled: false }, { salesReferralStaysOn: true, salesReferralLongStayOn: true, salesReferralToursOn: true }));
    expect(["STAYS", "LONG_STAY", "TOURS"].map((l) => lineEarns(s, l as any))).toEqual([false, false, false]);
  });

  it("before the line columns exist, every line follows the main switch", async () => {
    const s = await referralSettings(settingsDb({ salesReferralsEnabled: true }, new Error("Unknown column")));
    expect(s.lines).toEqual({ STAYS: true, LONG_STAY: true, TOURS: true });
    expect(s.enabled).toBe(true);
  });
});

describe("tour blocks", () => {
  it("an operator block covers all its packages; a package block covers one", async () => {
    const db = { salesTourBlock: { findMany: vi.fn(async () => [{ operatorAgentId: 7, packageId: "" }, { operatorAgentId: 9, packageId: "p1" }]) } };
    const blocks = await tourBlocks(db);
    expect(isTourBlocked(blocks, 7, "anything")).toBe(true);
    expect(isTourBlocked(blocks, 9, "p1")).toBe(true);
    expect(isTourBlocked(blocks, 9, "p2")).toBe(false);
  });

  it("no table yet means nothing is blocked", async () => {
    const blocks = await tourBlocks({});
    expect(isTourBlocked(blocks, 7, "p1")).toBe(false);
  });

  it("a blocked tour leaves the live collection", async () => {
    const profile = { reviewStatus: "APPROVED", companyName: "Op", packageItems: [{ id: "p1", name: "A", pricePerPerson: 100 }, { id: "p2", name: "B", pricePerPerson: 100 }] };
    const db = {
      salesPortfolioTour: { findMany: vi.fn(async () => [{ operatorAgentId: 9, packageId: "p1" }, { operatorAgentId: 9, packageId: "p2" }]) },
      salesTourBlock: { findMany: vi.fn(async () => [{ operatorAgentId: 9, packageId: "p1" }]) },
      agent: { findMany: vi.fn(async () => [{ id: 9, publicKey: "a".repeat(24), operatorProfile: profile }]) },
    };
    const live = await liveCollectionTours(db, 1);
    expect(live.map((t) => t.packageId)).toEqual(["p2"]);
  });
});
