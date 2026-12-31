"use client";

/** The one strip under the map of what is near: the place, the choices, and our team when nothing fits. The map keeps the rest. */
import { BedDouble, CalendarRange, Flag, LoaderCircle, Moon, Send } from "lucide-react";
import { ANY_SIZE, SPOT_NAME, bedrooms, type NearAsk, type NearStays } from "@/lib/nearPlace";
import css from "./near-strip.module.css";

const SIZES = [{ key: ANY_SIZE, name: "Any" }, { key: "1", name: "1" }, { key: "2", name: "2" }, { key: "3", name: "3+" }];

export default function NearStrip({ ask, answer, dates, busy, onAsk, onWant }: { ask: NearAsk; answer: NearStays; dates: string; busy: boolean; onAsk: (ask: NearAsk) => void; onWant: () => void }) {
  const many = answer.stays.length, word = ask.per === "month" ? "home" : "stay";
  return (
    <div className={css.strip}>
      <div className={css.place}>
        <i aria-hidden><Flag /></i>
        <div>
          <b>{ask.place.name === SPOT_NAME ? "Around your spot" : ask.place.name}</b>
          <p aria-live="polite">{busy ? <><LoaderCircle className={css.spin} aria-hidden />Looking around it</>
            : many ? <span>{many} {word}{many === 1 ? "" : "s"} within {answer.within} km{dates ? `, free ${dates}` : ""}</span>
            : <><span>No {word}s{ask.size ? ` with ${bedrooms(ask.size)}` : ""} here yet</span>{answer.otherSizes ? <button type="button" onClick={() => onAsk({ ...ask, size: ANY_SIZE })}>See {answer.otherSizes} of other sizes</button> : null}</>}</p>
        </div>
      </div>
      <div className={css.choices}>
        <div role="group" aria-label="How long">{([["night", "Night", Moon], ["month", "Month", CalendarRange]] as const).map(([key, name, Icon]) => <button key={key} type="button" aria-label={`By the ${key}`} aria-pressed={ask.per === key} disabled={busy} onClick={() => ask.per !== key && onAsk({ ...ask, per: key })}><Icon aria-hidden />{name}</button>)}</div>
        <div role="group" aria-label="Bedrooms"><BedDouble aria-hidden />{SIZES.map(({ key, name }) => <button key={name} type="button" aria-label={key === ANY_SIZE ? "Any number of bedrooms" : key === "3" ? "3 or more bedrooms" : `${key} bedroom${key === "1" ? "" : "s"}`} aria-pressed={ask.size === key} disabled={busy} onClick={() => ask.size !== key && onAsk({ ...ask, size: key })}>{name}</button>)}</div>
      </div>
      <button type="button" className={css.want} data-main={many || busy ? undefined : ""} onClick={onWant}><Send aria-hidden />Find one for me</button>
    </div>
  );
}
