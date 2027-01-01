"use client";

import { useState, type RefObject } from "react";
import { Check, ChevronDown, CircleAlert, Info, Minus, Plus, Users } from "lucide-react";
import css from "./confirm.module.css";

export type Party = { adults: number; children: number; pets: number };
type Status = "idle" | "checking" | "available" | "unavailable";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (iso: string | null | undefined) => {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d.getTime()) ? { short: d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }), week: d.toLocaleDateString("en-GB", { weekday: "long" }), year: d.getFullYear() } : null;
};

/** The two dates on one line that also carries the answer: running while we check, then free or not. The guests are under it. */
export default function StayStrip({ checkIn, checkOut, nights, status, message, party, tooMany, inRef, outRef, onIn, onOut, onParty }: {
  checkIn?: string | null; checkOut?: string | null; nights: number; status: Status; message?: string; party: Party; /** What to say when they do not fit the room. */ tooMany: string | null;
  inRef: RefObject<HTMLButtonElement>; outRef: RefObject<HTMLButtonElement>; onIn: () => void; onOut: () => void; onParty: (party: Party) => void;
}) {
  const [open, setOpen] = useState(false);
  const date = (label: string, iso: string | null | undefined, ref: RefObject<HTMLButtonElement>, change: () => void) => {
    const d = day(iso);
    return <button ref={ref} type="button" onClick={change} aria-label={`${label}, ${d ? `${d.week} ${d.short} ${d.year}` : "no date yet"}. Change`}><small>{label}</small><b>{d?.short ?? "Add date"}<ChevronDown aria-hidden /></b><small>{d?.week ?? "\u00a0"}</small></button>;
  };
  const Icon = status === "available" ? Check : status === "unavailable" ? CircleAlert : Info;
  return (
    <div className={css.stay} data-status={status}>
      <div className={css.dates}>
        {date("Check-in", checkIn, inRef, onIn)}
        <span aria-hidden><i /><b>{nights > 0 ? plural(nights, "night") : "Nights"}</b></span>
        {date("Check-out", checkOut, outRef, onOut)}
      </div>
      <div className={css.under}>
        <p aria-live="polite">
          {status === "checking" ? <s aria-hidden /> : <Icon aria-hidden />}
          <span>{status === "available" ? "Available on your dates" : status === "checking" ? "Checking your dates" : status === "unavailable" ? message || "Not available on these dates. Try other dates or another room." : checkIn && checkOut ? "Choose a check-out date after your check-in" : "Add both dates to see if it is available"}</span>
        </p>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><Users aria-hidden /><span className="sr-only">Guests: </span>{[plural(party.adults, "adult"), party.children ? plural(party.children, "child", "children") : "", party.pets ? plural(party.pets, "pet") : ""].filter(Boolean).join(", ")}<ChevronDown aria-hidden /></button>
      </div>
      {open ? (
        <div className={css.party}>
          {([["adults", "Adults", 1], ["children", "Children", 0], ["pets", "Pets", 0]] as const).map(([key, label, least]) => (
            <p key={key} role="group" aria-label={label}><span>{label}</span><button type="button" aria-label={`Fewer ${key}`} disabled={party[key] <= least} onClick={() => onParty({ ...party, [key]: party[key] - 1 })}><Minus aria-hidden /></button><output aria-live="polite">{party[key]}</output><button type="button" aria-label={`More ${key}`} onClick={() => onParty({ ...party, [key]: party[key] + 1 })}><Plus aria-hidden /></button></p>
          ))}
        </div>
      ) : null}
      {tooMany ? <p className={css.wrong} role="alert">{tooMany}</p> : null}
    </div>
  );
}
