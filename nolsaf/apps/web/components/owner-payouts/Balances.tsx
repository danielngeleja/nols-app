"use client";

import { Building2, CalendarClock, Check, Clock3, PauseCircle } from "lucide-react";
import { PayoutLogo } from "@/components/SecurePayoutPreferenceCard";
import { dayWords } from "@/lib/programmes";
import { formatEat, formatTzs, readableDestination, type OwnerBalance } from "./shared";
import css from "./balances.module.css";

/** Two places the money can go, one under the other. The one chosen is the one withdrawn from. */
export default function Balances({ balances, chosen, onChoose }: { balances: OwnerBalance[]; chosen: string; onChoose: (key: string) => void }) {
  return (
    <fieldset className={css.set}>
      <legend className="sr-only">Withdraw from</legend>
      {balances.map((b) => {
        const event = b.kind === "EVENT", resting = b.places.some((p) => p.resting), provider = b.destination.split(" ***")[0];
        return (
          <label key={b.key} className={css.one} data-on={b.key === chosen || undefined}>
            <input type="radio" name="balance" checked={b.key === chosen} onChange={() => onChoose(b.key)} />
            <i aria-hidden>{/bank/i.test(provider) ? <Building2 /> : <PayoutLogo provider={provider} />}</i>
            <span className={css.who}>
              <b>{event ? [...new Set(b.places.map((p) => p.title))].join(", ") : "Your other places"}</b>
              <span>{readableDestination(b.destination)}</span>
              {event ? b.places.slice(0, 1).map((p) => <small key={p.title} data-warm={resting || undefined}>{resting ? <PauseCircle aria-hidden /> : <CalendarClock aria-hidden />}{resting ? `${p.sponsor} is not working now. This place is paid to your usual account.` : `${p.event}, until ${dayWords(p.until)}`}</small>) : null}
              {b.waitsUntil ? <small data-warm=""><Clock3 aria-hidden />Opens for payouts {formatEat(b.waitsUntil)}</small> : null}
            </span>
            <strong>{formatTzs(b.ready)}</strong>
            <u aria-hidden><Check /></u>
          </label>
        );
      })}
    </fieldset>
  );
}
