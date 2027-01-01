import { ArrowRight, Clock3, Loader2, Lock, RefreshCw } from "lucide-react";
import { formatCountdown } from "./methods";
import css from "./pay.module.css";

/** One button for every way to pay. Under it, the one thing still to do, or what happens next. */
export default function PayButton({ amount, next, ready, retry, busy, wait, onPay, submit, verb = "Pay" }: {
  amount: string; next: string; ready: boolean; retry: boolean; /** What it is doing now. */ busy: string | null; /** Seconds before another try is allowed. */ wait: number; onPay?: () => void; /** Sends the form it stands in, so nothing is paid yet. */ submit?: boolean; verb?: string;
}) {
  return (
    <div className={css.go}>
      <button type={submit ? "submit" : "button"} onClick={onPay} disabled={!ready || Boolean(busy) || wait > 0}>
        {busy ? <><Loader2 className={css.spin} aria-hidden />{busy}</> : wait > 0 ? <><Clock3 aria-hidden />Try again in {formatCountdown(wait)}</> : <>{retry ? <RefreshCw aria-hidden /> : submit ? null : <Lock aria-hidden />}{retry ? `Try again, ${amount}` : `${verb} ${amount}`}<ArrowRight aria-hidden /></>}
      </button>
      <p aria-live="polite">{wait > 0 ? "Too many tries in a short time. You can pay again when the clock ends." : next}</p>
    </div>
  );
}
