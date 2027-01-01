"use client";

import { useState, type ReactNode } from "react";
import Image from "next/image";
import { ChevronDown, type LucideIcon } from "lucide-react";
import css from "./pay.module.css";

export type BillLine = { label: string; note?: string; amount: string; less?: boolean };
export type BillFact = { Icon: LucideIcon; text: ReactNode; small?: string | null };

/** The half of the ticket that says what is paid for. On a phone it folds to the name and the total. */
export default function Bill({ title, kind, photo, Blank, direct, dates, facts, lines, total, small, foot, paid }: {
  title: string; kind?: string | null; photo: string | null; /** Drawn when there is no photo. */ Blank: LucideIcon; /** The photo is served as it is, from the operator's own address. */ direct?: boolean;
  dates?: { from: { label: string; at: string }; to?: { label: string; at: string } | null; middle?: { Icon: LucideIcon; text: string } }; facts: BillFact[]; lines: BillLine[]; total: string; /** The same total in shillings, when it is shown in another currency. */ small?: string | null; foot?: ReactNode; paid: boolean;
}) {
  const [open, setOpen] = useState(false), [broken, setBroken] = useState(false);
  const part = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Dar_es_Salaam", ...options });
  const sum = <><small>{paid ? "Paid" : "Total to pay"}</small><strong>{total}</strong>{small ? <small>{small}</small> : null}</>;
  return (
    <aside className={css.bill} data-open={open || undefined} aria-label="What you are paying for">
      <div className={css.photo}>{photo && !broken ? <Image src={photo} alt="" fill sizes="(max-width: 899px) 100vw, 400px" priority unoptimized={direct} onError={() => setBroken(true)} /> : <Blank aria-hidden />}</div>
      <div className={css.what}>
        <h2>{title}</h2>
        {kind ? <p>{kind}</p> : null}
      </div>
      <button type="button" className={css.fold} aria-expanded={open} aria-controls="the-bill" onClick={() => setOpen(!open)}><span>{sum}</span><ChevronDown aria-hidden /><span className="sr-only">{open ? "Hide the details" : "See the details"}</span></button>
      <div id="the-bill" className={css.more}>
        {dates ? (
          <div className={css.dates} data-one={dates.to ? undefined : ""}>
            {[dates.from, dates.to].map((day) => day ? <p key={day.label}><small>{day.label}</small><b>{part(day.at, { day: "numeric", month: "short" })}</b><small>{part(day.at, { weekday: "long" })}</small></p> : null)}
            {dates.middle ? <span><dates.middle.Icon aria-hidden />{dates.middle.text}</span> : null}
          </div>
        ) : null}
        <ul className={css.who}>{facts.map(({ Icon, text, small }, n) => <li key={n}><Icon aria-hidden /><span>{text}{small ? <small>{small}</small> : null}</span></li>)}</ul>
        <dl className={css.lines}>{lines.map((line) => <div key={line.label} data-less={line.less || undefined}><dt>{line.label}{line.note ? <small>{line.note}</small> : null}</dt><dd>{line.amount}</dd></div>)}</dl>
        <p className={css.total}>{sum}</p>
        {foot}
      </div>
    </aside>
  );
}
