// How much of a stay comes back, as one line of sums and one line of time.

import type { CSSProperties } from "react";
import { ArrowRight, BedDouble, CalendarCheck } from "lucide-react";
import css from "./refund.module.css";

export type RefundMoney = { paid: number; percent: number; refund: number; card: number; admin: number; bank?: number; back: number; transferFee: boolean };
export const tzs = (amount: number) => `TZS ${Math.round(amount).toLocaleString("en-US")}`;
const EAT = "Africa/Dar_es_Salaam";
export const moment = (at: string) => `${new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: EAT })} EAT`;
export const partOf = (percent: number) => (percent === 100 ? "All of it" : percent === 50 ? "Half" : `${percent}%`);

/** What was paid, what the policy gives back, what is taken off, and what arrives. */
export function RefundSum({ money, sent }: { money: RefundMoney; sent?: boolean }) {
  const off = money.refund - money.back;
  const charges = ([["handling", money.admin], ["card fee", money.card], ["transfer fee", money.bank ?? 0]] as Array<[string, number]>).filter(([, amount]) => amount > 0);
  // One charge needs only its name; the sum above it is the amount.
  const why = charges.length === 1 ? `For ${charges[0][0]}` : charges.map(([name, amount]) => `${tzs(amount)} ${name}`).join(", ");
  return (
    <ol className={css.sum} aria-label="How the refund is worked out">
      <li><span>You paid</span><b>{tzs(money.paid)}</b></li>
      <li><ArrowRight aria-hidden /><span>{money.percent === 100 ? "Full refund" : `${partOf(money.percent)} comes back`}</span><b>{tzs(money.refund)}</b></li>
      <li><ArrowRight aria-hidden /><span>Taken off</span><b>{off > 0 ? tzs(off) : "Nothing"}</b>{off > 0 ? <em>{why}</em> : null}</li>
      <li data-main><ArrowRight aria-hidden /><span>{sent ? "You received" : "You get"}</span><b>{tzs(money.back)}</b>{money.transferFee ? <em>Less your bank or wallet&apos;s transfer fee</em> : null}</li>
    </ol>
  );
}

const RULE = [
  { part: "full", percent: 100, name: "First 24 hours", text: "Check-in 3 or more days away" },
  { part: "half", percent: 50, name: "After that", text: "Up to 4 days before, less charges" },
  { part: "none", percent: 0, name: "Last 4 days", text: "No refund" },
];
/** The policy as one road from booking to check-in, for a guest with nothing to cancel yet. */
export function RefundRule() {
  return (
    <ol className={css.rule} aria-label="What comes back, from booking to check-in">
      <li data-end><i aria-hidden><CalendarCheck /></i><b>You book</b></li>
      {RULE.map(({ part, percent, name, text }) => <li key={part} data-part={part} style={{ "--share": `${percent}%` } as CSSProperties}><strong><span>{percent}%</span></strong><b>{name}</b><p>{text}</p></li>)}
      <li data-end><i aria-hidden><BedDouble /></i><b>Check-in</b></li>
    </ol>
  );
}

/** The refund shrinks as check-in comes closer. The part the guest stands in now is lit. */
export function RefundClock({ until, checkIn, now = Date.now() }: { until: { full: string | null; half: string | null }; checkIn: string; now?: number }) {
  const full = until.full ? Date.parse(until.full) : 0, half = until.half ? Date.parse(until.half) : 0;
  const parts = [
    ...(full ? [{ key: "full", big: "100%", end: full, says: until.full! }] : []),
    ...(half > full ? [{ key: "half", big: "50%", end: half, says: until.half! }] : []),
    { key: "none", big: "0%", end: Date.parse(checkIn), says: checkIn },
  ];
  const here = parts.findIndex((part) => now <= part.end);
  return (
    <ol className={css.clock} aria-label="How the refund changes with time">
      {parts.map(({ key, big, says }, i) => (
        <li key={key} data-part={key} data-now={i === here || undefined} data-past={(here < 0 || i < here) || undefined} aria-current={i === here ? "step" : undefined}>
          <i aria-hidden />
          <b>{big}{i === here ? <em>Now</em> : null}</b>
          <span>{here > i ? "Ended" : key === "none" ? "Until check-in" : "Until"} {moment(says)}</span>
        </li>
      ))}
    </ol>
  );
}
