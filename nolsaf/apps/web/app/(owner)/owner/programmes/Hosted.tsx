import type { ReactNode } from "react";
import Image from "next/image";
import { Check, Hotel } from "lucide-react";
import { howFar, keeps, shillings, type HostPlace } from "@/lib/programmes";
import css from "./hosted.module.css";

/** `at`: behind us, where the place stands today, or still ahead. */
export type Stop = { title: string; note: string; at: "done" | "now" | "next" };

/** A place that hosts, or is on its way to, as a pass: the place and what happens, then what a night brings on the part that tears off. */
export default function Hosted({ place, state, sure, ask, rooms, percent, trail, children }: { place: HostPlace; state: string; /** Accepted, not only offered. */ sure?: boolean; /** The owner must answer. */ ask?: boolean; rooms: number; percent: number | null; trail: Stop[]; children: ReactNode }) {
  const { price } = place;
  return (
    <section className={css.pass} aria-label={place.title}>
      <div className={css.main}>
        <header>
          <i className={css.photo} aria-hidden>{place.photo ? <Image src={place.photo} alt="" fill sizes="64px" unoptimized /> : <Hotel />}</i>
          <div><h2>{place.title}</h2><p>{howFar(place)}</p></div>
          <p className={css.state} data-sure={sure || undefined} data-ask={ask || undefined}>{state}</p>
        </header>
        <ol className={css.trail} aria-label="What happens">{trail.map((stop) => <li key={stop.title} data-at={stop.at} aria-current={stop.at === "now" ? "step" : undefined}><i aria-hidden>{stop.at === "done" ? <Check /> : null}</i><b>{stop.title}</b><span>{stop.note}</span></li>)}</ol>
        <div className={css.acts}>{children}</div>
      </div>
      <div className={css.stub}>
        <p>{percent == null ? "Your price a night" : price ? "You receive a night" : "You keep, of your price"}</p>
        <strong>{price ? shillings(keeps(price, percent ?? 0)) : percent == null ? "Your own price" : `${100 - percent}%`}</strong>
        <dl>
          <div data-open={percent == null || undefined}><dt>You give</dt><dd>{percent == null ? "Not chosen" : `${percent}%`}</dd></div>
          <div><dt>Rooms kept</dt><dd>{rooms}{place.rooms ? <small> of {place.rooms}</small> : null}</dd></div>
        </dl>
      </div>
    </section>
  );
}
