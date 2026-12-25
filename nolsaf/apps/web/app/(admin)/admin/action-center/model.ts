import { BedDouble, CalendarX2, CreditCard, HeartPulse, House, KeyRound, Network, Truck, type LucideIcon } from "lucide-react";

export type Work = {
  id: number | null; title: string; category: string; subject: string; says: string; money: { amount: number; currency: string } | null; since: string; dueAt: string | null; late: boolean;
  href: string; action: string; byNote: boolean; mine: boolean; owner: string | null; closedAt: string | null; note: string | null;
};
export type WorkKind = { title: string; category: string; count: number; late: number };
export type WorkPage = { checkedAt: string; open: number; late: number; mine: number; money: Record<string, number>; kinds: WorkKind[]; found: number; page: number; items: Work[] };
export type View = "open" | "mine" | "closed";

const ICONS: Record<string, LucideIcon> = { PAYMENTS: CreditCard, TRANSPORT: Truck, CANCELLATIONS: CalendarX2, APPROVALS: House, LIFECYCLE: HeartPulse, NRMS: Network, BOOKINGS: KeyRound };
export const iconOf = (category: string): LucideIcon => ICONS[category] ?? BedDouble;

export const cash = (amount: number, currency = "TZS") => `${currency === "TZS" ? "TSh" : currency} ${Math.round(amount).toLocaleString("en-GB")}`;
export const sums = (money: Record<string, number>) => Object.entries(money).map(([currency, amount]) => cash(amount, currency)).join(" + ");

/** How far from its day: "302 days late", "3 h left". */
export function clock(dueAt: string | null, now = Date.now()): { number: string; word: string } | null {
  if (!dueAt) return null;
  const gap = new Date(dueAt).getTime() - now, minutes = Math.max(1, Math.floor(Math.abs(gap) / 60_000));
  const [size, unit] = minutes < 60 ? [minutes, "min"] : minutes < 1440 ? [Math.floor(minutes / 60), "h"] : [Math.floor(minutes / 1440), minutes < 2880 ? "day" : "days"];
  return { number: `${size} ${unit}`, word: gap < 0 ? "late" : "left" };
}
export const on = (value: string) => new Date(value).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
