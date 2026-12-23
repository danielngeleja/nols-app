"use client";

import { useMemo, useState } from "react";
import { ArrowRight, Minus, Moon, Plus } from "lucide-react";
import { addDays, aroundDay, chooseDay, isLong, nightsOf, shortDay, stripDays, weekday, type Days, type KeyDay, type Nights } from "@/lib/eventStays";
import css from "./event-stays.module.css";

type Props = { event: Days; keyDays: KeyDay[]; today: string; nights: Nights; onChange: (nights: Nights) => void };
const between = (from: string, to: string) => nightsOf({ checkIn: from, checkOut: to });

function Stepper({ label, value, less, more, onLess, onMore }: { label: string; value: number; less: boolean; more: boolean; onLess: () => void; onMore: () => void }) {
  return (
    <div className={css.stepper} role="group" aria-label={label}>
      <span>{label}</span>
      <button type="button" aria-label={`${label}: one night less`} disabled={!less} onClick={onLess}><Minus aria-hidden /></button>
      <b key={value} aria-live="polite">{value}</b>
      <button type="button" aria-label={`${label}: one night more`} disabled={!more} onClick={onMore}><Plus aria-hidden /></button>
    </div>
  );
}

/** A race or a weekend: its days in the middle, joined to arrival and departure by the nights slept. */
function ShortTrip({ event, today, nights, onChange }: Props) {
  const days = useMemo(() => stripDays(event), [event]);
  const set = (next: Partial<Nights>) => onChange({ ...nights, ...next });
  const count = nightsOf(nights);
  return (
    <>
      <ol className={css.trip}>
        {days.map((day) => {
          const inside = day >= nights.checkIn && day <= nights.checkOut, main = day >= event.startsOn && day <= event.endsOn;
          const role = day === nights.checkIn ? "Arrive" : day === nights.checkOut ? "Leave" : main && day === event.startsOn ? "Event" : "";
          return (
            <li key={day} aria-hidden={!inside} className={`${inside ? "" : css.away} ${main ? css.main : ""} ${day < nights.checkOut && inside ? css.slept : ""}`}>
              <small>{weekday(day)}</small><b>{Number(day.slice(8))}</b><em>{role}</em>
              <i aria-hidden><Moon /></i>
            </li>
          );
        })}
      </ol>
      <div className={css.steppers}>
        <Stepper label="Nights before" value={Math.max(0, between(nights.checkIn, event.startsOn))}
          less={nights.checkIn < event.startsOn && count > 1} more={nights.checkIn > days[0] && nights.checkIn > today}
          onLess={() => set({ checkIn: addDays(nights.checkIn, 1) })} onMore={() => set({ checkIn: addDays(nights.checkIn, -1) })} />
        <Stepper label="Nights after" value={Math.max(0, between(event.endsOn, nights.checkOut))}
          less={nights.checkOut > event.endsOn && count > 1} more={nights.checkOut < days[days.length - 1]}
          onLess={() => set({ checkOut: addDays(nights.checkOut, -1) })} onMore={() => set({ checkOut: addDays(nights.checkOut, 1) })} />
      </div>
    </>
  );
}

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const slot = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

/** A tournament: its weeks, with the days something is on in this city marked. */
function LongTrip({ event, keyDays, today, nights, onChange, leaving, setLeaving }: Props & { leaving: boolean; setLeaving: (on: boolean) => void }) {
  const days = useMemo(() => stripDays(event, today), [event, today]);
  const label = useMemo(() => new Map(keyDays.map((d) => [d.on, d.label])), [keyDays]);
  const [over, setOver] = useState<string | null>(null);
  const reach = leaving && over && over > nights.checkIn ? over : nights.checkOut;
  const coming = keyDays.filter((d) => d.on >= today);
  return (
    <>
      {coming.length ? (
        <div className={css.matches} role="group" aria-label="Choose what you are coming for">
          {coming.map((d) => <button key={d.on} type="button" aria-pressed={nights.checkIn <= d.on && nights.checkOut > d.on} onClick={() => { setLeaving(false); onChange(aroundDay(d.on, today)); }}><b>{shortDay(d.on)}</b>{d.label}</button>)}
        </div>
      ) : null}
      <div className={css.weeks} role="group" aria-label="Choose your nights" onPointerLeave={() => setOver(null)}>
        {WEEK.map((d) => <span key={d} aria-hidden>{d}</span>)}
        {days.map((day, i) => {
          const next = chooseDay(day, nights, event, today, leaving);
          const end = day === nights.checkIn ? css.first : day === nights.checkOut ? css.last : "";
          return (
            <button key={day} type="button" disabled={!next} title={label.get(day)} aria-pressed={Boolean(end)}
              style={i === 0 ? { gridColumnStart: slot(day) + 1 } : undefined}
              aria-label={`${weekday(day)} ${shortDay(day)}${label.has(day) ? `, ${label.get(day)}` : ""}${day === nights.checkIn ? ", arrive" : day === nights.checkOut ? ", leave" : ""}`}
              onPointerEnter={() => { if (leaving) setOver(day); }}
              onClick={() => { if (!next) return; setOver(null); setLeaving(!(leaving && day > nights.checkIn)); onChange(next); }}
              className={`${end} ${day >= nights.checkIn && day <= reach ? css.inside : ""} ${day === reach ? css.reach : ""} ${label.has(day) ? css.match : ""} ${day < event.startsOn || day > event.endsOn ? css.outside : ""}`}>
              <b>{Number(day.slice(8))}</b>{i === 0 || day.endsWith("-01") ? <small>{shortDay(day).split(" ")[1]}</small> : null}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** The guest's stay as one card: when they arrive, the nights, when they leave. */
export default function TripCard(props: Props) {
  const { event, nights } = props;
  const long = isLong(event);
  const [leaving, setLeaving] = useState(false);
  const count = nightsOf(nights);
  const when = (day: string) => <b key={day}>{weekday(day)} {shortDay(day)}</b>;
  return (
    <section className={css.card} aria-label="Your stay">
      <header>
        <p>{long ? <>{when(nights.checkIn)}<ArrowRight aria-hidden />{leaving ? <span>day you leave?</span> : when(nights.checkOut)}</> : <b>Your stay</b>}</p>
        <span className={css.count}><Moon aria-hidden /><b key={count}>{count}</b> {count === 1 ? "night" : "nights"}</span>
      </header>
      {long ? <LongTrip {...props} leaving={leaving} setLeaving={setLeaving} /> : <ShortTrip {...props} />}
    </section>
  );
}
