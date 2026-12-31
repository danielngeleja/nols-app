"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Ticket } from "lucide-react";
import css from "./event-mark.module.css";

type Mark = { slug: string; title: string; dates: string; fee: number; soldOut: boolean };
/** This place hosts a sponsored event: a guest can add an entry to a stay on those nights. Silent for every other place. */
export default function EventMark({ propertyId }: { propertyId: number }) {
  const [mark, setMark] = useState<Mark | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/public/event-entries/mark?property=${propertyId}`, { signal: stop.signal }).then((r) => (r.ok ? r.json() : null)).then((body) => setMark(body?.event ?? null)).catch(() => undefined);
    return () => stop.abort();
  }, [propertyId]);
  if (!mark) return null;
  return (
    <Link href={`/public/events/${mark.slug}`} className={css.mark}>
      <i aria-hidden><Ticket /></i>
      <span><b>{mark.title}</b><small>{mark.dates}. {mark.soldOut ? "Entries are sold out, stays are open" : `Sleep here and run: entry TSh ${mark.fee.toLocaleString("en-US")}`}</small></span>
      <ArrowRight aria-hidden />
    </Link>
  );
}
