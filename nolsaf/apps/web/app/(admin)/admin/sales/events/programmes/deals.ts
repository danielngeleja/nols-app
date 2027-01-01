/** What sponsors pay an event, their ranks, and what goes to the community (docs/SPONSORED_EVENTS_STRATEGY.md, section 13). */
import type { Rank } from "@/lib/backers";
import type { Role, Settings } from "./model";

export type { Rank };
export const RANKS = ["PLATINUM", "GOLD", "SILVER", "BRONZE"] as const;
export const RANK: Record<Rank, { label: string; gets: string }> = {
  PLATINUM: { label: "Platinum", gets: "Largest logo, first everywhere, full report" }, GOLD: { label: "Gold", gets: "Logo on tickets and event page, full report" }, SILVER: { label: "Silver", gets: "Logo on event page, short report" },
  BRONZE: { label: "Bronze", gets: "Small logo on event page" }, SUPPORTER: { label: "Supporter", gets: "Name on event page" },
};
export type Step = { ref: string; label: string; amount: number; dueOn: string; receivedOn: string | null; reference: string | null; late: boolean };
export type Deal = {
  ref: string; role: Role | null; name: string; provider: string | null; cash: number; goods: number; goodsWhat: string | null; logo: string | null; rank: Rank; signedOn: string | null; contract: string | null; hasFile: boolean; ended: string | null;
  /** The bank or wallet of this event that this company works against. */
  rival: string | null; steps: Step[]; received: number; late: number;
};
export type DealMoney = { promised: number; received: number; late: number; goods: number; talking: number };
export type Deals = { ranks: Settings["ranks"]; money: DealMoney; deals: Deal[] };
export const rankOf = (cash: number, ranks: Settings["ranks"]): Rank => RANKS.find((rank) => cash >= ranks[rank]) ?? "SUPPORTER";

export type Pot = { due: number; given: number; left: number };
export type Gift = { ref: string; source: "SHARE" | "CAUSE"; organisation: string; purpose: string; amount: number; givenOn: string; reference: string; hasFile: boolean };
export type CommunityData = {
  percent: number; /** Guests have read the percent. */ told: boolean; income: { sponsors: number; commission: number; owners: number; entries: number; total: number };
  goesTo: { entries: "PARTNER" | "NOLSAF"; contribution: "EVENT" | "CAUSE" | "NOLSAF" }; share: Pot; cause: Pot | null; gifts: Gift[];
};
export type AllReports = {
  money: Omit<DealMoney, "talking">; income: number; community: { due: number; given: number }; ranks: Array<{ rank: Rank; sponsors: number; promised: number; received: number }>;
  late: Array<{ key: string; programme: string; sponsor: string; label: string; amount: number; dueOn: string }>;
  programmes: Array<DealMoney & { key: string; title: string; dates: string; status: string; sponsors: number; income: number; percent: number; due: number; given: number }>;
};
