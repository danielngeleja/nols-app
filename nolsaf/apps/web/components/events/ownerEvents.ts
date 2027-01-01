/** Where a hired event stands for the owner, read from one booking. Shared by every Hired events tab. */
import { CalendarCheck2, CircleSlash2, Hourglass, ShieldCheck, Wallet } from "lucide-react";
import type { Booking } from "./EventHireWorkspace";

export type BookingStop = "coming" | "confirm" | "checks" | "paid" | "closed";
export const BOOKING_STOPS: { key: BookingStop; label: string; title: string; Icon: typeof Wallet }[] = [
  { key: "coming", label: "Coming up", title: "Coming up", Icon: CalendarCheck2 },
  { key: "confirm", label: "For you to confirm", title: "Did these take place?", Icon: Hourglass },
  { key: "checks", label: "Being checked", title: "Money being checked", Icon: ShieldCheck },
  { key: "paid", label: "Paid to you", title: "Paid to you", Icon: Wallet },
  { key: "closed", label: "Closed", title: "Closed bookings", Icon: CircleSlash2 },
];

export const EAT = "Africa/Dar_es_Salaam";
const HOUR = 3_600_000;
/** The day in East Africa as YYYY-MM-DD, whatever the device is set to. */
export const dayKey = (value: string | number | Date) => new Date(value).toLocaleDateString("en-CA", { timeZone: EAT });
export const stamp = (iso: string) => `${new Date(iso).toLocaleString("en-GB", { timeZone: EAT, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} EAT`;

type Facts = Pick<Booking, "status" | "startsAt" | "endsAt" | "paidAt" | "checkoutExpiresAt" | "ownerCompletedAt" | "clientCompletedAt" | "cancellationRequestedAt" | "claimDeadline" | "claims" | "transfers">;
const OWN = ["OWNER_PAYOUT", "DAMAGE_AWARD"];
/** Money that comes to the owner; the rest of the transfers go back to the client. */
export const ownTransfers = (b: Pick<Booking, "transfers">) => b.transfers.filter((t) => OWN.includes(t.kind));
/** Settlement has started: photos, claims and cancellations are closed. */
export const settling = (b: Pick<Booking, "transfers">) => b.transfers.some((t) => !t.kind.startsWith("EXTRA_REFUND_"));
export const isActive = (b: Pick<Booking, "status">) => b.status === "CONFIRMED" || b.status === "COMPLETED";
export const hasEnded = (b: Pick<Booking, "endsAt">, now: number) => new Date(b.endsAt).getTime() <= now;

export function bookingStop(b: Facts, now: number): BookingStop {
  if (b.status === "CANCELLED" || b.status === "EXPIRED") return "closed";
  if (b.status === "PAYMENT_PENDING") return new Date(b.checkoutExpiresAt).getTime() > now ? "coming" : "closed";
  const own = ownTransfers(b);
  if (own.length && own.every((t) => t.status === "PAID")) return "paid";
  if (b.status === "PAYMENT_REVIEW" || b.cancellationRequestedAt) return "checks";
  if (!hasEnded(b, now)) return "coming";
  return b.status === "CONFIRMED" && !b.ownerCompletedAt ? "confirm" : "checks";
}

function daysUntil(b: Facts, now: number) {
  const days = Math.round((Date.parse(`${dayKey(b.startsAt)}T00:00:00Z`) - Date.parse(`${dayKey(now)}T00:00:00Z`)) / (24 * HOUR));
  return days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`;
}

/** One sentence for where it stands. */
export function bookingStanding(b: Facts, now: number): string {
  const stop = bookingStop(b, now), claim = b.claims.find((c) => c.status !== "RESOLVED");
  if (stop === "closed") return b.status === "CANCELLED" ? "Cancelled" : "The client did not pay in time";
  if (b.status === "PAYMENT_PENDING") return "The client is paying";
  if (stop === "paid") return "Paid to you";
  if (b.status === "PAYMENT_REVIEW") return "NoLSAF is checking the payment";
  if (b.cancellationRequestedAt) return "NoLSAF is reviewing this booking";
  if (stop === "coming") return new Date(b.startsAt).getTime() <= now ? "Happening now" : daysUntil(b, now);
  if (stop === "confirm") return "Tell us it took place";
  if (claim) return claim.clientResponse ? "NoLSAF is deciding the damage claim" : "The client can answer your damage claim";
  const own = ownTransfers(b);
  if (own.length) return own.some((t) => t.status === "REVIEW") ? "NoLSAF is checking your payout" : "Your money is being sent";
  if (b.status !== "COMPLETED") return "Waiting for the client to confirm";
  return new Date(b.claimDeadline).getTime() > now ? `Payout is prepared after ${stamp(b.claimDeadline)}` : "Your payout is being prepared";
}

export type MoneyStop = "held" | "checking" | "paid";
/** Where the owner's share is. Null when the booking never paid, or was refunded. */
export function moneyStop(b: Facts & Pick<Booking, "payoutStatus">): MoneyStop | null {
  const own = ownTransfers(b);
  if (own.length) return own.every((t) => t.status === "PAID") ? "paid" : "checking";
  return b.paidAt && isActive(b) ? "held" : null;
}

/** What happened to the client's deposit, in the owner's words. */
export function depositSays(b: Pick<Booking, "deposit" | "depositStatus" | "claims">): string {
  if (!b.deposit) return "No deposit";
  const award = b.claims.reduce((sum, c) => sum + (c.award ?? 0), 0);
  return ({
    UNPAID: "Deposit not paid", HELD: "Deposit held by NoLSAF", DISPUTED: "Deposit held for your damage claim",
    REVIEW: "Deposit being returned", REFUND_REVIEW: "Deposit going back to the client",
    SETTLED: award ? "Deposit shared after the claim" : "Deposit returned to the client",
  } as Record<string, string>)[b.depositStatus] ?? "Deposit with NoLSAF";
}
