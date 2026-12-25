"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { ArrowRight, Check, TriangleAlert, X } from "lucide-react";
import { KINDS, STEPS, bookedOn, type CheckedBooking } from "./model";
import css from "./lifecycle-health.module.css";

/** One booking, read from its first record to its last. */
export default function BookingPopup({ booking, onClose }: { booking: CheckedBooking; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const { name, Icon } = KINDS[booking.kind];
  return (
    <dialog ref={dialog} className={css.popup} aria-labelledby="booking-health-title" onClose={onClose} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div>
        <header>
          <i aria-hidden><Icon /></i>
          <div><h2 id="booking-health-title">{booking.title}</h2><p>{[booking.who, name, bookedOn(booking.createdAt)].filter(Boolean).join(" · ")}</p></div>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}><X aria-hidden /></button>
        </header>
        <ol className={css.story}>
          {STEPS.map(({ key, label, Icon: StepIcon }) => {
            const step = booking.steps[key], bad = booking.problems.some((problem) => problem.step === key);
            return <li key={key} data-state={step.state} data-bad={bad ? "" : undefined}><i aria-hidden>{bad ? <TriangleAlert /> : <StepIcon />}</i><b>{label}</b>{step.says !== label && <span>{step.says}</span>}</li>;
          })}
        </ol>
        {booking.problems.length > 0
          ? <ul className={css.wrongs}>{booking.problems.map((problem) => <li key={problem.code}><TriangleAlert aria-hidden /><span>{problem.says}</span>{problem.since && <time dateTime={problem.since}>{bookedOn(problem.since)}</time>}</li>)}</ul>
          : <p className={css.agree}><Check aria-hidden />All its records agree</p>}
        <footer>
          <p>{booking.code && <code>{booking.code}</code>}<span>Next: <b>{booking.next}</b></span></p>
          <Link href={booking.href}>Open booking<ArrowRight aria-hidden /></Link>
        </footer>
      </div>
    </dialog>
  );
}
