import { expect, it } from "vitest";
import { buildAgentLevelGuide, computeAgentLevel, resolveTierLadder } from "./agentLevel";
it("uses the admin-configured thresholds from the exact ladder used to calculate the next level", () => {
  const tiers = resolveTierLadder({ SILVER: { minReviews: 10, minTours: 27 } });
  const current = computeAgentLevel({ completedTours: 2, noLSAFRevenue: 0, totalReviews: 0, overallRating: null }, tiers);
  const guide = buildAgentLevelGuide(tiers);
  expect(guide.tiers.find(tier => tier.level === current.next?.level)?.requirements).toEqual(current.next?.requirements);
  expect(guide.tiers.find(tier => tier.level === "SILVER")?.requirements).toMatchObject({ tours: 27, reviews: 10 });
});
it("lists progression and real benefits without mutating or substituting the policy ladder", () => {
  const tiers = resolveTierLadder(null), order = tiers.map(tier => tier.level);
  const guide = buildAgentLevelGuide(tiers);
  expect(guide.tiers.map(tier => tier.level)).toEqual([...order].reverse());
  expect(tiers.map(tier => tier.level)).toEqual(order);
  expect(guide.revenueCurrency).toBe("USD");
  for (const tier of guide.tiers) { const canonical = tiers.find(row => row.level === tier.level)!; expect(tier.benefits).toEqual({ badge: canonical.benefits.badge, visibility: canonical.benefits.visibility, payout: canonical.benefits.payout }); }
});
