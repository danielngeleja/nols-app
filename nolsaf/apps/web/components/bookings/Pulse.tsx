"use client";

// Small live figures beside the Bookings title. A figure with bookings behind
// it lists exactly those when touched.

import { useEffect, useState } from "react";
import apiClient from "@/lib/apiClient";
import css from "./pulse.module.css";

export type Moment = "arriving" | "leaving" | "week";
type Facts = { days: Array<{ day: string; made: number }>; made: number; before: number; arriving: number; leaving: number; week: number; came: number; due: number };
const dayName = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });
const change = ({ made, before }: Facts) => (made === before ? "same as the 14 days before" : `${Math.abs(made - before)} ${made > before ? "more" : "fewer"} than the 14 days before`);

export default function Pulse({ chosen, onChoose, beat }: { chosen: Moment | null; onChoose: (moment: Moment) => void; beat: number }) {
  const [facts, setFacts] = useState<Facts | null>(null);
  useEffect(() => { let on = true; apiClient.get<Facts>("/api/admin/bookings/pulse").then(({ data }) => { if (on) setFacts(data); }).catch(() => { if (on) setFacts(null); }); return () => { on = false; }; }, [beat]);
  // Unknown figures are left out: a zero here would say nobody is arriving.
  if (!facts) return <div className={css.pulse} aria-hidden />;
  const top = Math.max(1, ...facts.days.map((one) => one.made)), share = facts.due ? facts.came / facts.due : 0;
  return (
    <div className={css.pulse} role="group" aria-label="Bookings at a glance">
      <span className={css.made} title={change(facts)}>
        <i role="img" aria-label={facts.days.map((one) => `${dayName(one.day)}: ${one.made}`).join(", ")}>{facts.days.map((one, i) => <em key={one.day} title={`${dayName(one.day)}: ${one.made} booked`} style={{ height: one.made ? `${Math.max(18, (one.made / top) * 100)}%` : undefined, animationDelay: `${i * 25}ms` }} data-none={!one.made || undefined} />)}</i>
        <span><b>{facts.made}</b> booked in 14 days<small>{change(facts)}</small></span>
      </span>
      {([["arriving", "Arrive today"], ["leaving", "Leave today"], ["week", "Arrive in 7 days"]] as Array<[Moment, string]>).map(([key, name]) => <button key={key} type="button" aria-pressed={chosen === key} disabled={!facts[key] && chosen !== key} onClick={() => onChoose(key)}><b>{facts[key]}</b>{name}</button>)}
      {facts.due ? (
        <span className={css.came} title="Paid guests whose stay began in the last 90 days">
          <svg viewBox="0 0 36 36" aria-hidden><circle cx="18" cy="18" r="15" /><circle cx="18" cy="18" r="15" pathLength={100} strokeDasharray={`${share * 100} 100`} /></svg>
          <span><b>{facts.came} of {facts.due}</b>guests checked in</span>
        </span>
      ) : null}
    </div>
  );
}
