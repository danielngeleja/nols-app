"use client";

import Link from "next/link";
import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Loader2, RefreshCw, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { ENDS, ROAD, cash, day, nameOf, type Charges, type Step } from "./model";
import css from "./cancellations.module.css";

export function Waiting({ text }: { text: string }) {
  return <div className={css.page}><section className={`${css.card} ${css.first}`} role="status"><i className={css.scan} aria-hidden /><p>{text}</p></section></div>;
}

/** The head of one record: whose it is, where it stands, and the road it has walked. */
export function RecordHead({ back, title, facts, step, dates, busy, onAgain }: { back: string; title: ReactNode; facts: Array<string | null | undefined>; step: Step; dates: Partial<Record<Step, string | null>>; busy: boolean; onAgain: () => void }) {
  const end = ENDS.find((one) => one.key === step), road = end ? [...ROAD.slice(0, 2), end] : ROAD.filter((one) => one.key !== "guest" || step === "guest"), at = road.findIndex((one) => one.key === step);
  return (
    <>
      <header className={css.head}>
        <Link href={back} aria-label="Back to cancellations"><ArrowLeft aria-hidden /></Link>
        <div><h1>{title}</h1><p>{facts.filter(Boolean).join(" · ")}</p></div>
        <button type="button" onClick={onAgain} disabled={busy} aria-label="Read again" title="Read again"><RefreshCw aria-hidden className={busy ? css.turning : undefined} /></button>
      </header>
      <ol className={css.steps}>
        {road.map(({ key, label, Icon }, i) => {
          const state = i < at || (i === at && (key === "refunded" || end)) ? "done" : i === at ? "now" : "next";
          return <li key={key} data-state={state} data-end={end?.key === key || undefined} aria-current={i === at ? "step" : undefined}><i aria-hidden>{i < at ? <Check /> : <Icon />}</i><b>{label}</b><span>{state === "next" ? "Not yet" : dates[key] ? day(dates[key]) : i === at ? "Now" : "Day not kept"}</span></li>;
        })}
      </ol>
    </>
  );
}

/** What was paid, what the policy gives back, what is taken off, and what reaches the guest. */
export function MoneyLine({ paid, percent, refund, charges, currency, sent }: { paid: number; percent: number; refund: number; charges: Charges | null; currency: string; sent: boolean }) {
  const off = Number(charges?.totalCharges ?? 0);
  return (
    <ol className={css.money} aria-label="The money">
      <li><span>Guest paid</span><b>{cash(paid, currency)}</b></li>
      <li><span>Policy gives back</span><b>{percent}%</b><small>{cash(refund, currency)}</small></li>
      <li><span>Charges</span><b>{off ? `- ${cash(off, currency)}` : "None"}</b>{off > 0 && <small>{[["card", charges?.cardSurcharge], ["bank", charges?.bankCharges], ["office", charges?.adminCharge]].filter(([, amount]) => Number(amount) > 0).map(([name, amount]) => `${name} ${Number(amount).toLocaleString("en-GB")}`).join(", ")}</small>}</li>
      <li data-last><span>{sent ? "Guest received" : "Guest will get"}</span><b>{cash(charges?.netRefundAmount ?? refund, currency)}</b></li>
    </ol>
  );
}

export function Ticks({ items }: { items: Array<{ ok: boolean; yes: string; no: string }> }) {
  return <ul className={css.ticks}>{items.map(({ ok, yes, no }) => <li key={yes} data-no={ok ? undefined : ""}>{ok ? <Check aria-hidden /> : <TriangleAlert aria-hidden />}{ok ? yes : no}</li>)}</ul>;
}

export type Choice = { key: string; label: string; says: string; Icon: LucideIcon; stop?: string | null; main?: boolean; hot?: boolean };
/** Every decision stays a person's: nothing here runs by itself. */
export function Decide({ step, note, choices, onChoose, children }: { step: Step; note?: string | null; choices: Choice[]; onChoose: (key: string) => void; children?: ReactNode }) {
  return (
    <section className={css.card} aria-labelledby="decide">
      <h2 id="decide" className={css.title}>{choices.length ? "Your decision" : nameOf(step)}</h2>
      {note && <p className={css.quote}>{note}</p>}
      {choices.length > 0 && <ul className={css.choices}>{choices.map(({ key, label, says, Icon, stop, main, hot }) => (
        <li key={key}><button type="button" data-main={main || undefined} data-hot={hot || undefined} disabled={Boolean(stop)} onClick={() => onChoose(key)}><i aria-hidden><Icon /></i><span><b>{label}</b>{stop || says}</span><ArrowRight aria-hidden /></button></li>
      ))}</ul>}
      {children}
    </section>
  );
}

export function Popup({ Icon, title, says, action, busy, off, wrong, hot, onClose, onSend, children }: { Icon: LucideIcon; title: string; says: string; action: string; busy: boolean; off: boolean; wrong: string | null; hot?: boolean; onClose: () => void; onSend: () => void; children?: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  const send = (event: FormEvent) => { event.preventDefault(); if (!off && !busy) onSend(); };
  return (
    <dialog ref={box} className={css.popup} data-hot={hot || undefined} aria-labelledby="popup-title" onClose={onClose}>
      <header><i><Icon aria-hidden /></i><h2 id="popup-title">{title}</h2><button type="button" onClick={() => box.current?.close()} aria-label="Close"><X aria-hidden /></button></header>
      <form onSubmit={send}>
        <p className={css.says}>{says}</p>
        <div className={css.fill}>{children}</div>
        {wrong && <p className={css.wrong} role="alert"><TriangleAlert aria-hidden />{wrong}</p>}
        <footer><button type="button" data-quiet onClick={() => box.current?.close()}>Not now</button><button type="submit" disabled={busy || off}>{busy && <Loader2 className={css.turning} aria-hidden />}{action}</button></footer>
      </form>
    </dialog>
  );
}
