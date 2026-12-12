export type OperatorLevel = { level: string; requirements: { tours: number; revenue: number; rating: number; reviews: number }; benefits: { badge: string | null; visibility: string; payout: string } };
export type OperatorLevelGuide = { revenueCurrency: string; tiers: OperatorLevel[] };
export function parseOperatorLevelGuide(value: unknown): OperatorLevelGuide | null {
  const guide = value as OperatorLevelGuide;
  if (!guide || typeof guide.revenueCurrency !== "string" || !/^[A-Z]{3}$/.test(guide.revenueCurrency) || !Array.isArray(guide.tiers) || !guide.tiers.length || guide.tiers.some(tier => !tier || typeof tier.level !== "string" || !tier.level.trim() || !tier.requirements || ![tier.requirements.tours,tier.requirements.revenue,tier.requirements.rating,tier.requirements.reviews].every(n => typeof n === "number" && Number.isFinite(n) && n >= 0) || !Number.isSafeInteger(tier.requirements.tours) || !Number.isSafeInteger(tier.requirements.reviews) || !tier.benefits || !(tier.benefits.badge === null || typeof tier.benefits.badge === "string") || typeof tier.benefits.visibility !== "string" || !tier.benefits.visibility.trim() || typeof tier.benefits.payout !== "string" || !tier.benefits.payout.trim()) || new Set(guide.tiers.map(tier => tier.level)).size !== guide.tiers.length) return null;
  return guide;
}

const levelPalette: Record<string, { ink: string; tint: string; wash: string; border: string }> = {
  BRONZE: { ink: "#965A32", tint: "#EAD3BD", wash: "#FAF1E8", border: "#C49A77" },
  SILVER: { ink: "#596875", tint: "#D8E0E6", wash: "#F0F3F6", border: "#A8B6C1" },
  GOLD: { ink: "#926A10", tint: "#F2DFA0", wash: "#FBF5E4", border: "#C5A74E" },
  PLATINUM: { ink: "#4C6393", tint: "#D3DEF1", wash: "#EFF3FC", border: "#93A8CB" },
};
export function operatorLevelColors(level: string) { return levelPalette[level.toUpperCase()] ?? { ink: "#64756A", tint: "#DFE6DE", wash: "#F2F5F0", border: "#B5C1B3" }; }
