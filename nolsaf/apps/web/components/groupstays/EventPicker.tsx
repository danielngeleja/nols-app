"use client";

import { useState, type CSSProperties } from "react";
import { Check, ChevronDown, MapPinned } from "lucide-react";
import { eventDays, shortDay } from "@/lib/eventStays";
import type { GroupEventOption } from "@/lib/groupEvents";
import css from "./event-picker.module.css";

const FIRST = 4;

/** The guest picks the event, not a region: one line of events by date, and what the choice means for owners. */
export default function EventPicker({ options, value, onPick, onArea }: { options: GroupEventOption[] | null; value: string; onPick: (option: GroupEventOption) => void; onArea: () => void }) {
  const [all, setAll] = useState(false);
  const picked = options?.find((o) => o.key === value) ?? null;
  // The chosen one is always in sight.
  const shown = !options ? [] : all ? options : options.filter((o, i) => i < FIRST || o.key === value);
  const more = (options?.length ?? 0) - shown.length;
  return (
    <div>
      <div role="radiogroup" aria-label="Event" aria-busy={!options} className={css.road}>
        {!options ? [0, 1].map((i) => <i key={i} className={css.wait} aria-hidden />) : shown.map((o, i) => {
          const [day, month] = shortDay(o.startsOn).split(" ");
          return (
            <button key={o.key} type="button" role="radio" aria-checked={o.key === value} onClick={() => onPick(o)} className={css.stop} style={{ "--n": Math.min(i, 6) } as CSSProperties}>
              <span className={css.day} aria-hidden><b>{day}</b>{month}</span>
              <span className={css.words}><b>{o.name}</b><small>{o.region} · {eventDays({ ...o, expected: null })}</small></span>
              <span className={css.tick} aria-hidden><Check /></span>
            </button>
          );
        })}
      </div>
      {picked ? (
        <p className={css.reach} aria-live="polite"><span aria-hidden><MapPinned /></span><span>Only owners within <b>{picked.radiusKm} km</b> of {picked.venue ?? picked.region} get your request</span></p>
      ) : null}
      <div className={css.foot}>
        {more > 0 ? <button type="button" onClick={() => setAll(true)}>{more} more event{more === 1 ? "" : "s"}<ChevronDown aria-hidden /></button> : null}
        <button type="button" onClick={onArea}>My event is not here</button>
      </div>
    </div>
  );
}
