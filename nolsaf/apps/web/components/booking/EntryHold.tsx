"use client";

import { useEffect, useState } from "react";
import { Hourglass, Ticket } from "lucide-react";
import { entryWord, holdLeft, type EventOnBill } from "@/lib/eventEntry";
import css from "./entry-hold.module.css";

const HOLD = 30 * 60_000;
/** Entries wait for this guest for a short time: how much is left, or what happens now that it is over. */
export default function EntryHold({ event }: { event: EventOnBill }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const tick = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(tick); }, []);
  if (!event.entries || !["HELD", "LAPSED"].includes(event.state) || now == null) return null;
  const left = event.state === "HELD" ? holdLeft(event.heldUntil, now) : null, part = Math.max(0, Math.min(1, (Date.parse(event.heldUntil) - now) / HOLD));
  return (
    <div className={css.hold} data-over={!left || undefined} data-late={(left && part < 0.17) || undefined} role="status">
      <i aria-hidden>{left ? <Ticket /> : <Hourglass />}</i>
      <p><b>{left ? `${entryWord(event.entries)} kept for you` : "Your 30 minutes are over"}</b><span>{left ? event.title : "You can still pay. If entries are left, they are yours."}</span></p>
      {left ? <strong aria-hidden>{left}</strong> : null}
      {left ? <s aria-hidden><u style={{ transform: `scaleX(${part})` }} /></s> : null}
    </div>
  );
}
