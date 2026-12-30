"use client";

/* The homes let by the month, lowest rent first: their bedrooms, and the rent the price card will show. */
import { useEffect, useRef } from "react";
import { BedDouble, Check, House } from "lucide-react";
import { toMiddle } from "@/lib/toMiddle";
import { money } from "./LeasePayments";
import type { LeasePrice } from "./leaseSummary";
import css from "./request-card.module.css";

type Option = { room?: { code: string; label: string } | null; monthlyRent: number; minimumLeasePrice?: LeasePrice | null; availableNow?: boolean; availableFrom?: string | null; open?: boolean };

const rentOf = (option: Option) => option.minimumLeasePrice?.monthlyRent ?? option.monthlyRent;

export default function UnitPicker({ options, picked, currency, onPick, className = "" }: { options: Option[]; picked: string; currency: string; onPick: (code: string) => void; className?: string }) {
  const units = options.flatMap((option) => (option.room ? [{ ...option, room: option.room }] : [])).sort((a, b) => rentOf(a) - rentOf(b));
  // The picked home is never left out of sight in a row that slides.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { const chosen = row.current?.querySelector<HTMLElement>("[aria-pressed=true]"); if (chosen) toMiddle(chosen); }, [picked]);
  return (
    <section aria-label={units.length > 1 ? "Choose your home" : "Your home"} className={`stay-edge ${css.picker} ${className}`}>
      <h3>{units.length > 1 ? "Choose your home" : "Your home"}</h3>
      <div ref={row} className={css.units}>
        {units.map(({ room, monthlyRent, minimumLeasePrice, availableNow, availableFrom, open }) => {
          const beds = Math.min(4, Number(/(\d+)[ -]?bed/i.exec(room.label)?.[1] ?? 0));
          // "Available" only when it can really be booked; the card below says what it waits for.
          const when = !availableFrom ? "No dates yet" : !open ? null : availableNow ? "Available now" : `From ${new Date(`${availableFrom.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`;
          return (
            <button key={room.code} type="button" aria-pressed={room.code === picked} onClick={() => onPick(room.code)}>
              <span className={css.beds} aria-hidden>{beds ? Array.from({ length: beds }, (_, i) => <BedDouble key={i} />) : <House />}<i><Check /></i></span>
              <b>{room.label || "Home"}</b>
              <strong>{money(rentOf({ monthlyRent, minimumLeasePrice }), currency)}</strong>
              {when ? <small>{when}</small> : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
