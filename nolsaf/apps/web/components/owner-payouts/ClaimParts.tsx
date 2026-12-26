import Link from "next/link";
import { ArrowRight, BadgeCheck, Check, FileText, Home, Send, ShieldCheck, Wallet, X } from "lucide-react";
import { daysAway, initialsOf, shortDay } from "@/components/owner/bookingRow";
import { easyName, plural } from "@/components/owner/lineDays";
import { formatEat, formatTzs } from "./shared";
import stay from "@/components/owner/owner-stay.module.css";
import css from "./claim.module.css";

/** What owners are told. The API alerts NoLSAF past the same hours (OWNER_CLAIM_TARGET_HOURS). */
export const CLAIM_TIME = "Usually paid within 5 minutes to 5 hours.";
const CLAIM_HOURS = 5;
/** "27 Dec, 17:20 EAT", the latest an owner should wait. */
export const claimDue = (sentAt: string) => formatEat(new Date(new Date(sentAt).getTime() + CLAIM_HOURS * 3_600_000));

/** Shown once, right after sending: the invoice reaches NoLSAF. */
export function ClaimSent({ amount, sentAt }: { amount: number | string; sentAt?: string | null }) {
  return (
    <div className={css.sent}>
      <div className={css.trip} aria-hidden><i><Home /></i><em><FileText /></em><i><Check /></i></div>
      <div className={css.trail} aria-hidden><span>You</span><span>NoLSAF</span></div>
      <div className={css.told} role="status">
        <h1>Your claim is with NoLSAF</h1>
        <b>{formatTzs(amount)}</b>
        <p>{CLAIM_TIME}{sentAt && <> Expected by {claimDue(sentAt)}.</>}</p>
        <p>We email you when it is paid.</p>
      </div>
      <div className={css.next}>
        <Link href="/owner/payouts/older-claims" className={stay.ghost}>See my claims</Link>
        <Link href="/owner/bookings/validate" className={stay.go}>Next guest <ArrowRight aria-hidden /></Link>
      </div>
    </div>
  );
}

const STEPS = [
  { label: "Create", past: "Created", Icon: FileText },
  { label: "Send", past: "Sent", Icon: Send },
  { label: "Checked", past: "Checked", Icon: ShieldCheck },
  { label: "Approved", past: "Approved", Icon: BadgeCheck },
  { label: "Paid", past: "Paid", Icon: Wallet },
];

/** The step an invoice is waiting on. Past the last one, everything is done. */
export function claimStepOf(status: string): number {
  return { DRAFT: 1, REQUESTED: 2, REJECTED: 2, VERIFIED: 3, APPROVED: 4, PROCESSING: 4, PAID: 5 }[status] ?? 2;
}

/** An invoice on its way to money: one line, five stops. */
export function ClaimLine({ at, stopped, dates = [], now }: { at: number; stopped?: boolean; dates?: Array<string | null | undefined>; now: number }) {
  return (
    <ol className={css.line} style={{ "--part": Math.min(at, STEPS.length - 1) / (STEPS.length - 1) } as React.CSSProperties} aria-label="How far this invoice has come">
      {STEPS.map(({ label, past, Icon }, i) => {
        const state = i < at ? "done" : i > at ? "next" : stopped ? "stopped" : "now";
        return (
          <li key={label} data-state={state} aria-current={i === at ? "step" : undefined}>
            <i>{state === "done" ? <Check aria-hidden /> : state === "stopped" ? <X aria-hidden /> : <Icon aria-hidden />}</i>
            <b>{state === "stopped" ? "Not approved" : state === "done" ? past : label}</b>
            {state === "done" && dates[i] && <span>{shortDay(dates[i]!, now)}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** The stay being claimed, beside who asks and who pays. */
export function ClaimStay({ guest, home, checkIn, checkOut, from, to, now }: {
  guest?: string | null; home?: string | null; checkIn?: string | null; checkOut?: string | null;
  from: { name: string; note?: string | null }; to: { name: string; note?: string | null }; now: number;
}) {
  const name = easyName(guest);
  return (
    <div className={css.pair}>
      <section aria-label="The stay">
        <div className={css.guest}><i aria-hidden>{initialsOf(name)}</i><p><b>{name}</b><span>{easyName(home, "Your home")}</span></p></div>
        {checkIn && checkOut && (
          <div className={css.stay}>
            <p><span>In</span><b>{shortDay(checkIn, now)}</b></p>
            <u><em>{plural(Math.max(1, daysAway(checkOut, now) - daysAway(checkIn, now)), "night", "nights")}</em></u>
            <p><span>Out</span><b>{shortDay(checkOut, now)}</b></p>
          </div>
        )}
      </section>
      <section aria-label="Who asks and who pays" className={css.ends}>
        <p><i><Home aria-hidden /></i><span>From</span><b>{from.name}</b>{from.note && <small>{from.note}</small>}</p>
        <u aria-hidden><i><FileText /></i></u>
        <p><i><Wallet aria-hidden /></i><span>To</span><b>{to.name}</b>{to.note && <small>{to.note}</small>}</p>
      </section>
    </div>
  );
}

/** The owner's yes to the disbursement policy. */
export function Agree({ on, onChange, disabled }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <label className={css.agree}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden><Check /></i>
      <span>I agree to the <a href={process.env.NEXT_PUBLIC_DISBURSEMENT_POLICY_URL ?? "/owner/property-owner-disbursement-policy"} target="_blank" rel="noreferrer">disbursement policy</a></span>
    </label>
  );
}
