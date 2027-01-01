"use client";

import type { CSSProperties } from "react";
import { Clock, Minus, Plus } from "lucide-react";
import { hostRank, keeps, roomWords, shillings } from "@/lib/programmes";
import css from "./give.module.css";

/** How many rooms. Where there is nothing to choose, it says so instead of showing dead buttons. */
export function Rooms({ value, least, most, all, onChange }: { value: number; least: number; most: number; all: number | null; onChange: (rooms: number) => void }) {
  if (least >= most) return <p className={css.only}><b>{roomWords(value)}</b>{all ? "all you have" : null}</p>;
  return <div className={css.rooms}><div className={css.count}><button type="button" aria-label="One room fewer" disabled={value <= least} onClick={() => onChange(value - 1)}><Minus aria-hidden /></button><output aria-live="polite">{value}</output><button type="button" aria-label="One room more" disabled={value >= most} onClick={() => onChange(value + 1)}><Plus aria-hidden /></button></div>{all ? <span>of {all}</span> : null}</div>;
}

/** The percents on one line that fills up to the one chosen, each with what the owner receives a night. */
export function Percents({ levels, value, price, later, onChange }: { levels: number[]; value: number | null; price: number | null; later?: boolean; onChange: (percent: number | null) => void }) {
  const stops = [...(later ? [null] : []), ...levels], at = stops.indexOf(value);
  return (
    <div className={css.line} role="group" aria-label="Percent" style={{ "--stops": stops.length } as CSSProperties}>
      {stops.map((level, i) => (
        <button key={level ?? "later"} type="button" aria-pressed={level === value} data-in={(level != null && i <= at) || undefined} onClick={() => onChange(level)}>
          <i>{level == null ? <Clock aria-hidden /> : `${level}%`}</i>
          <span>{level == null ? "Decide later" : price ? shillings(keeps(price, level)) : "of the price"}</span>
          {level != null && levels.length > 1 ? <small>{hostRank(level, levels).name}</small> : null}
        </button>
      ))}
      {value != null && levels.length > 1 ? <p aria-live="polite">{hostRank(value, levels).brings}</p> : null}
    </div>
  );
}

/** One night, split: what stays with the owner and what they give. */
export function Receive({ price, percent }: { price: number | null; percent: number | null }) {
  if (!price) return <div className={css.receive}><p>Your price stays yours</p><small>{percent == null ? "Less the percent you choose, from event stays only." : `Less ${percent}%, from event stays only.`}</small></div>;
  const mine = keeps(price, percent ?? 0);
  return (
    <div className={css.receive} aria-live="polite">
      <p>{percent == null ? "Your price a night" : "You receive a night"}</p><b>{shillings(mine)}</b>
      <div aria-hidden data-open={percent == null || undefined}><i style={{ width: `${100 - (percent ?? 0)}%` }} /></div>
      <small>{percent == null ? "Press a percent to see what you receive." : <>You give {shillings(price - mine)} from your {shillings(price)}</>}</small>
    </div>
  );
}
