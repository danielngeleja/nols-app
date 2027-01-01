"use client";

import { useEffect, useState } from "react";
import { Minus, PersonStanding, Phone, PhoneCall, Plus, Shirt, Ticket, UserRound } from "lucide-react";
import { MOST_RUNNERS, NOBODY, type EventOffer, type Runner, missingFor, phoneOnly } from "@/lib/eventEntry";
import css from "./event-runners.module.css";

const money = (n: number) => `TSh ${Math.round(n).toLocaleString("en-US")}`;

/** Who of the guests runs. One person is one stop on the line; the stops filled in are the runners. */
export default function EventRunners({ offer, runners, guests, first, checked, onChange }: {
  offer: EventOffer; runners: Runner[]; guests: number;
  /** The person checking in, offered as the first runner. */
  first: { name: string; phone: string }; checked: boolean; onChange: (runners: Runner[]) => void;
}) {
  const [open, setOpen] = useState(0);
  const most = offer.soldOut ? 0 : Math.min(guests, MOST_RUNNERS, offer.left ?? MOST_RUNNERS), count = runners.length;
  useEffect(() => { if (open >= count) setOpen(Math.max(0, count - 1)); }, [count, open]);
  const add = () => { if (count >= most) return; onChange([...runners, { ...NOBODY, ...(count === 0 ? first : {}) }]); setOpen(count); };
  const less = () => onChange(runners.slice(0, -1));
  const edit = (change: Partial<Runner>) => onChange(runners.map((r, n) => (n === open ? { ...r, ...change } : r)));
  const now = runners[open], missing = now && missingFor(now);
  return (
    <section className={css.box} aria-labelledby="who-runs">
      <header>
        <i aria-hidden><Ticket /></i>
        <div><h3 id="who-runs">Who is running?</h3><p>{offer.title}, {offer.dates}</p></div>
        {offer.soldOut ? <b className={css.gone}>Entries sold out</b> : (
          <div className={css.count} role="group" aria-label="How many of you run">
            <button type="button" onClick={less} disabled={!count} aria-label="One runner less"><Minus aria-hidden /></button>
            <output aria-live="polite">{count}<span className="sr-only"> running</span></output>
            <button type="button" onClick={add} disabled={count >= most} aria-label="One runner more"><Plus aria-hidden /></button>
          </div>
        )}
      </header>
      {offer.soldOut ? null : <p className={css.sum}>{count ? <><b>{money(count * offer.fee)}</b><span>{count === 1 ? "one entry" : `${count} entries, ${money(offer.fee)} each`}</span></> : <><b>{money(offer.fee)}</b><span>for each runner, or stay as a supporter</span></>}{offer.left ? <em>{offer.left} left</em> : null}</p>}
      {now ? (
        <>
          <div className={css.line} role="group" aria-label="Runners">
            {runners.map((r, n) => {
              const lacks = missingFor(r);
              return <button key={n} type="button" aria-pressed={n === open} data-done={!lacks || undefined} data-lacks={(checked && lacks) || undefined} onClick={() => setOpen(n)}><i aria-hidden><PersonStanding /></i><b>{r.name.trim().split(/\s+/)[0] || `Runner ${n + 1}`}</b></button>;
            })}
          </div>
          <div className={css.form} key={open}>
            <label data-bad={(checked && now.name.trim().length < 3) || undefined}><span>Runner&apos;s full name</span><UserRound aria-hidden /><input data-field-focus="" value={now.name} maxLength={120} onChange={(e) => edit({ name: e.target.value })} placeholder="As on their ID" autoComplete="off" /></label>
            <label><span>Runner&apos;s phone</span><Phone aria-hidden /><input data-field-focus="" type="tel" inputMode="tel" value={now.phone} maxLength={20} onChange={(e) => edit({ phone: phoneOnly(e.target.value) })} placeholder="07XX XXX XXX" autoComplete="off" /></label>
            <label><span>Someone to call for them</span><PhoneCall aria-hidden /><input data-field-focus="" type="tel" inputMode="tel" value={now.emergencyPhone} maxLength={20} onChange={(e) => edit({ emergencyPhone: phoneOnly(e.target.value) })} placeholder="Another person's phone" autoComplete="off" /></label>
            <div className={css.shirts} role="group" aria-label="Shirt size"><Shirt aria-hidden />{offer.shirts.map((size) => <button key={size} type="button" aria-pressed={now.shirt === size} onClick={() => edit({ shirt: size })}>{size}</button>)}</div>
          </div>
          {checked && missing ? <p className={css.wrong} role="alert">Runner {open + 1} still needs {missing}.</p> : <p className={css.quiet}>Cannot run? Return the entry by {offer.refundWords} and get its money back, or give it to another runner by {offer.nameWords}.</p>}
        </>
      ) : null}
    </section>
  );
}
