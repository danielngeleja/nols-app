"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BedDouble, Check, Medal, Ticket } from "lucide-react";
import { tripDates } from "@/lib/stayTrip";
import css from "./event-mark.module.css";

type Stay = { checkIn: string; checkOut: string };
type Mark = Stay & { slug: string; title: string; dates: string; fee: number; soldOut: boolean };
/**
 * This place hosts a sponsored event: sleep here, run, and the entry goes on
 * the same booking. One line, starting from this place. Silent everywhere else.
 */
export default function EventMark({ propertyId, stay, onNights }: { propertyId: number; /** The nights in the booking card. */ stay: Stay; onNights: (checkIn: string, checkOut: string) => void }) {
  const [mark, setMark] = useState<Mark | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/public/event-entries/mark?property=${propertyId}`, { signal: stop.signal }).then((r) => (r.ok ? r.json() : null)).then((body) => setMark(body?.event?.checkIn ? body.event : null)).catch(() => undefined);
    return () => stop.abort();
  }, [propertyId]);
  if (!mark) return null;
  // Any night of the event lets a guest add an entry.
  const chosen = Boolean(stay.checkIn && stay.checkOut && stay.checkIn < mark.checkOut && stay.checkOut > mark.checkIn);
  const mine = chosen ? stay : mark;
  return (
    <ol className={css.mark} aria-label={`${mark.title}, from this place`}>
      <li data-on={chosen || undefined}>
        <button type="button" onClick={() => onNights(mine.checkIn, mine.checkOut)} aria-label={chosen ? "See your nights in the booking card" : `Choose the event nights, ${tripDates(mark.checkIn, mark.checkOut)}`}>
          <i aria-hidden>{chosen ? <Check /> : <BedDouble />}</i><b>Sleep here</b><small>{tripDates(mine.checkIn, mine.checkOut)}</small>
        </button>
        <span className={css.wire} aria-hidden><s /></span>
      </li>
      <li><Link href={`/public/events/${mark.slug}`}><i aria-hidden><Medal /></i><b>{mark.title}</b><small>{mark.dates.replace(/ \d{4}$/, "")}</small></Link><span className={css.wire} data-cut={mark.soldOut || undefined} aria-hidden><s /></span></li>
      <li data-off={mark.soldOut || undefined}><div><i aria-hidden><Ticket /></i><b>{mark.soldOut ? "Entries sold out" : `Entry TSh ${mark.fee.toLocaleString("en-US")}`}</b><small>{mark.soldOut ? "Stays are open" : "With your booking"}</small></div></li>
    </ol>
  );
}
