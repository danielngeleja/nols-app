"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, BedDouble, Inbox, Minus, Plus, UserRound } from "lucide-react";
import { keepEventTrip, onEventTripShown, readEventTrip } from "@/lib/eventTrip";
import { groupStayPath, regionOfTown } from "@/lib/groupStayLink";
import { REGIONS } from "@/lib/tzRegions";
import css from "./group-card.module.css";

const FEWEST = 2, MOST = 999, SHARE = 2;

/** People travel to events together: say how many, and the group request opens with the city, the nights and the number filled in. */
export default function GroupCard({ town, checkIn, checkOut, back }: { town: string | null; checkIn: string; checkOut: string; back: string }) {
  const [people, setCount] = useState(8);
  const [typed, setTyped] = useState<string | null>(null);
  // The number set here, or on the request this guest has just come back from.
  useEffect(() => onEventTripShown(() => { const kept = readEventTrip(back).people; if (kept) setCount(Math.max(FEWEST, kept)); }), [back]);
  const setPeople = (n: number) => { setCount(n); keepEventTrip(back, { people: n }); };
  const set = (n: number) => { setTyped(null); setPeople(Math.min(MOST, Math.max(FEWEST, n))); };
  const rooms = Math.ceil(people / SHARE);
  return (
    <section className={css.box} aria-label="Group stays">
      <div className={css.card}>
        <div className={css.way}>
          <div className={css.people}>
            <button type="button" aria-label="Fewer people" disabled={people <= FEWEST} onClick={() => set(people - 1)}><Minus aria-hidden /></button>
            <label>
              <input type="text" inputMode="numeric" aria-label="How many people" value={typed ?? people} onChange={(e) => { const digits = e.target.value.replace(/\D/g, "").slice(0, 3); setTyped(digits); if (Number(digits) >= FEWEST) setPeople(Number(digits)); }} onBlur={() => setTyped(null)} />
              <small aria-hidden>people</small>
            </label>
            <button type="button" aria-label="More people" disabled={people >= MOST} onClick={() => set(people + 1)}><Plus aria-hidden /></button>
          </div>
          <span className={css.road} aria-hidden><span>{[0, 1, 2, 3].map((n) => <i key={n}><UserRound /></i>)}</span></span>
          <p className={css.rooms} aria-live="polite" aria-label={`About ${rooms} ${rooms === 1 ? "room" : "rooms"}`}>
            <i key={rooms} aria-hidden><BedDouble /></i><span aria-hidden><b>~{rooms}</b><small>{rooms === 1 ? "room" : "rooms"}</small></span>
          </p>
        </div>
        <Link href={groupStayPath({ place: regionOfTown(town, REGIONS), checkIn, checkOut, people, share: SHARE, type: "event", back })} className={css.go} aria-label="Coming as a group? Get group offers">
          <span className={css.tray} aria-hidden><i><BedDouble /></i><i><BedDouble /></i><Inbox /></span>
          <span className={css.say} aria-hidden><b>Coming as a group?</b><b>Owners send you offers</b></span>
          <span className={css.get} aria-hidden>Get offers<ArrowRight /></span>
        </Link>
      </div>
    </section>
  );
}
