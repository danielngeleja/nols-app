"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, MapPin } from "lucide-react";
import { kindOf } from "@/lib/eventScene";
import { eventDays, inWords, placesLine, untilNext, type EventBasics, type ProgrammeShort } from "@/lib/eventStays";
import EventScene from "./[slug]/EventScene";
import scene from "./[slug]/story.module.css";
import css from "./events.module.css";

/** `stays`: how many are near it, once they have been counted. */
export type RoadEvent = EventBasics & { stays?: number | null; programme?: ProgrammeShort | null };

/** One event: the same picture its own page opens with, so the two feel like one place. */
function EventCard({ event, today }: { event: RoadEvent; today: string }) {
  const card = useRef<HTMLAnchorElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!card.current) return;
    const watch = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio >= 0.25) setSeen(true);
      // Its picture stands still while it is off the screen.
      entry.target.toggleAttribute("data-rest", !entry.isIntersecting);
    }, { threshold: [0, 0.25] });
    watch.observe(card.current);
    return () => watch.disconnect();
  }, []);
  const open = event.places.filter((p) => p.open);
  return (
    <div className={scene.box}>
      <Link ref={card} href={`/public/events/${event.slug}`} className={`${scene.story} ${css.card}`} data-seen={seen || undefined}>
        <div className={scene.scene}><EventScene kind={kindOf(event.name, inWords(event.story))} region={(open[0] ?? event.places[0])?.region ?? null} today={today} startsOn={event.startsOn} endsOn={event.endsOn} /></div>
        <div className={`${scene.words} ${css.words}`}>
          <h2>{event.name}</h2>
          <p><MapPin aria-hidden />{placesLine(event.places)}</p>
        </div>
        <span className={css.go}>{!open.length || event.stays === 0 ? "See the event" : event.stays ? `See ${event.stays} ${event.stays === 1 ? "stay" : "stays"}` : "See stays"}<ArrowRight aria-hidden /></span>
      </Link>
    </div>
  );
}

/** One road through the year: each event stands on it at its date, and the road says how long until the next. */
export default function EventRoad({ events, today, label }: { events: RoadEvent[]; today: string; label?: string }) {
  return (
    <ol className={css.road} aria-labelledby={label}>
      {events.map((event, i) => {
        const next = events[i + 1] ? untilNext(event, events[i + 1]) : null;
        return (
          <li key={event.slug} style={{ "--n": i % 4 } as CSSProperties}>
            <div className={css.stop}>
              <span className={css.date}><CalendarDays aria-hidden />{eventDays(event)}</span>
              <i className={css.way} aria-hidden />
              {next ? <span className={css.next}>{next}</span> : null}
              {next ? <i className={`${css.way} ${css.short}`} aria-hidden /> : null}
            </div>
            <EventCard event={event} today={today} />
          </li>
        );
      })}
    </ol>
  );
}
