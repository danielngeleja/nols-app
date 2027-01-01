"use client";

/** The parts of the nightly booking card: arrival joined to departure, the rooms free on those nights, and what they cost. */
import type { ReactNode } from "react";
import { ArrowUpDown, Check, LogIn, LogOut } from "lucide-react";
import { PriceDisplay } from "@/components/PriceDisplay";
import css from "./booking-card.module.css";

const nightsText = (n: number) => `${n} night${n === 1 ? "" : "s"}`;

/** Two days and the nights between them, on one line. The calendars open under it. */
export function BookingDates({ checkIn, checkOut, nights, open, onOpen, children }: { /** In words, or empty. */ checkIn: string; checkOut: string; nights: number; open: "in" | "out" | null; onOpen: (which: "in" | "out") => void; children?: ReactNode }) {
  return (
    <div className={css.dates} data-ready={nights > 0 || undefined}>
      <button type="button" aria-expanded={open === "in"} data-set={checkIn ? "" : undefined} onClick={() => onOpen("in")}><small><LogIn aria-hidden />Check in</small><b>{checkIn || "Add date"}</b></button>
      <span className={css.nights}>{nights > 0 ? <b>{nightsText(nights)}</b> : null}</span>
      <button type="button" aria-expanded={open === "out"} data-set={checkOut ? "" : undefined} onClick={() => onOpen("out")}><small>Check out<LogOut aria-hidden /></small><b>{checkOut || "Add date"}</b></button>
      {children}
    </div>
  );
}

export type RoomChoice = { code: string; label: string; detail: string | null; free: number; price: number | null };

export function RoomChoices({ title, rooms, picked, lowest, entire, sort, onSort, onPick }: { title: string; rooms: RoomChoice[]; picked: string | null | undefined; lowest: number | null; entire: boolean; /** Null when there is nothing to put in order. */ sort: "asc" | "desc" | null; onSort: () => void; onPick: (code: string | null) => void }) {
  return (
    <fieldset className={css.rooms}>
      <legend className="sr-only">{title}</legend>
      <header><b aria-hidden>{title}</b>{sort ? <button type="button" onClick={onSort} aria-label={sort === "asc" ? "Lowest price first. Switch to highest first" : "Highest price first. Switch to lowest first"}><ArrowUpDown aria-hidden />{sort === "asc" ? "Lowest first" : "Highest first"}</button> : null}</header>
      <div role="radiogroup" aria-label={title}>
        {rooms.map(({ code, label, detail, free, price }) => {
          const selected = picked === code, gone = free <= 0;
          return (
            <button key={code} type="button" role="radio" aria-checked={selected} disabled={gone} onClick={() => onPick(selected ? null : code)}>
              <i aria-hidden>{selected ? <Check /> : null}</i>
              <span><b>{label}</b><small>{detail ? `${detail} · ` : ""}{gone ? "Sold out" : free <= 3 ? <em>{entire ? "Available" : `Only ${free} left`}</em> : `${free} free`}</small></span>
              {price != null ? <span><b><PriceDisplay amountTzs={price} showNote={false} /></b><small>{!gone && lowest != null && price === lowest ? <mark>Lowest price</mark> : "a night"}</small></span> : null}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** What the chosen room costs for the whole stay, right above the button that books it. */
export function StayTotal({ nightly, nights }: { nightly: number; nights: number }) {
  return <p className={css.total}><span><b>{nightsText(nights)}</b><small><PriceDisplay amountTzs={nightly} showNote={false} /> a night</small></span><strong><PriceDisplay amountTzs={nightly * nights} showNote={false} /></strong></p>;
}
