import Link from "next/link";
import { Check, Clock3, Fingerprint, RotateCcw, Send, Smartphone, UserCheck } from "lucide-react";
import { formatEat, formatTzs, readableDestination, type OwnerWithdrawal } from "./shared";
import css from "./pay-trip.module.css";

const MINUTE = 60_000;
/** Money the system sends itself normally leaves well inside this. */
const SYSTEM_MINUTES = 30;
/** What owners are told when a person must look. */
const PERSON_HOURS = 5;

/** What to tell the owner about one withdrawal, and whether it is running late. */
export function tripWords(w: OwnerWithdrawal, now: number): { step: string; title: string; says: string; late?: boolean } {
  const to = readableDestination(w.destination);
  const waited = w.requestedAt ? now - new Date(w.requestedAt).getTime() : 0;
  if (w.state === "PAID") return { step: "Sent", title: "Money sent to your account", says: `To ${to}${w.paidAt ? `, ${formatEat(w.paidAt)}` : ""}.` };
  if (w.state === "RETURNED") return { step: "Not sent", title: "The money did not go through", says: "Nothing is lost. It is ready again above, so you can withdraw it once more." };
  if (w.state === "CHECKING" || (w.state === "SENDING" && !w.automatic)) {
    const late = waited > PERSON_HOURS * 60 * MINUTE;
    const [step, title] = w.state === "CHECKING" ? ["Checking", "Our team is checking this one"] : ["Sending", "Approved, your money is next to go"];
    return { step, title, late, says: late ? `To ${to}. This has taken more than ${PERSON_HOURS} hours.` : `To ${to}. Usually paid within 5 minutes to ${PERSON_HOURS} hours. We email you when it is paid.` };
  }
  const late = waited > SYSTEM_MINUTES * MINUTE;
  const says = late ? `To ${to}. This is taking longer than usual. We email you when it is paid.` : `To ${to}. Usually a few minutes.`;
  return w.state === "PREPARING" ? { step: "Preparing", title: "We have your request", says, late } : { step: "Sending", title: "Your money is on its way", says, late };
}

/** One withdrawal on its way: you, NoLSAF, your account. It moves by itself as the page looks again. */
export default function PayTrip({ withdrawal: w, now, onClose }: { withdrawal: OwnerWithdrawal; now: number; onClose?: () => void }) {
  const { step, title, says, late } = tripWords(w, now);
  const paid = w.state === "PAID", back = w.state === "RETURNED";
  const Middle = paid ? Check : back ? RotateCcw : w.state === "CHECKING" ? UserCheck : w.state === "PREPARING" ? Clock3 : Send;
  return (
    <section className={css.trip} aria-label="Your withdrawal">
      <ol className={css.line} data-paid={paid || undefined} data-go={(!paid && !back) || undefined}>
        <li data-done><i><Fingerprint aria-hidden /></i>You confirmed</li>
        <li data-done={paid || undefined} data-now={(!paid && !back) || undefined} data-back={back || undefined}><i><Middle aria-hidden /></i>{step}</li>
        <li data-done={paid || undefined}><i>{paid ? <Check aria-hidden /> : <Smartphone aria-hidden />}</i>Your account</li>
      </ol>
      <div className={css.words} role="status">
        <h2>{title}</h2>
        <b>{formatTzs(w.amount)}</b>
        <p data-late={late || undefined}>{says}{late && <> <Link href="/owner/support">Contact NoLSAF</Link></>}</p>
      </div>
      {onClose && (
        <div className={css.end}>
          {paid && <Link href="/owner/payouts/history">See my payouts</Link>}
          <button type="button" onClick={onClose}>Done</button>
        </div>
      )}
    </section>
  );
}
