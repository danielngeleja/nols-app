/** Sponsors of an event as guests see them: a name, a rank and a logo. Never an amount. */
export type Rank = "PLATINUM" | "GOLD" | "SILVER" | "BRONZE" | "SUPPORTER";
export type Backer = { name: string; rank?: Rank | null; provider: string | null; logo: string | null };
export type Giving = { percent: number; given: Array<{ organisation: string; purpose: string; amount: number; givenOn: string }> };
/** Logos NoLSAF already has, by the bank or wallet owners are paid into. */
export const LOGO: Record<string, string> = { CRDB: "/assets/NoLSAF_CRDB.png", NMB: "/assets/NoLSAF_NMB.png", yas: "/assets/mix by yas.png", mpesa: "/assets/M-pesa.png", airtel: "/assets/airtel_money.png", halopesa: "/assets/halopesa.png" };
/** The partners and the two highest ranks: they stand at the top of the page. */
export const topBackers = <B extends Backer>(backers: B[]): B[] => backers.filter((b) => !b.rank || b.rank === "PLATINUM" || b.rank === "GOLD").slice(0, 4);
export const logoOf = (b: { logo: string | null; provider: string | null }) => b.logo ?? (b.provider ? LOGO[b.provider] ?? null : null);
