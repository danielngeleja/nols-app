"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, Flag, Goal, Music, PartyPopper, Presentation, Sailboat, Ticket, Trophy, type LucideIcon } from "lucide-react";
import { daysLeft, kindOf, runsOut, sunOf, type EventKind } from "@/lib/eventScene";
import { shortDay, type EventBasics, type EventPlace } from "@/lib/eventStays";
import css from "./events-menu.module.css";

type MenuEvent = Pick<EventBasics, "slug" | "name" | "startsOn" | "endsOn" | "expected"> & { programme?: boolean; places: Pick<EventPlace, "region" | "countryName">[] };
export type UpcomingEvents = { items: MenuEvent[]; total: number };

const NONE: UpcomingEvents = { items: [], total: 0 };
const KEEP_MS = 5 * 60_000;
let known: { at: number; events: Promise<UpcomingEvents> } | null = null;

function ask(): Promise<UpcomingEvents> {
  if (!known || Date.now() - known.at > KEEP_MS) {
    const events = fetch("/api/public/event-stays?menu=1").then(async (r): Promise<UpcomingEvents> => {
      if (!r.ok) throw new Error();
      const { items, total } = await r.json();
      return { items, total };
    }).catch(() => { known = null; return NONE; });
    known = { at: Date.now(), events };
  }
  return known.events;
}

/** The next events NoLSAF has live. Empty until they are known, and when there are none: then nothing is shown. */
export function useUpcomingEvents(): UpcomingEvents {
  const [events, setEvents] = useState(NONE);
  useEffect(() => {
    let gone = false;
    void ask().then((found) => { if (!gone) setEvents(found); });
    return () => { gone = true; };
  }, []);
  return events;
}

const ICONS: Record<EventKind, LucideIcon> = { ROAD: Flag, MOTOR: Trophy, STADIUM: Goal, STAGE: Music, HALL: Presentation, SAIL: Sailboat, GATHERING: PartyPopper };

/** What the menus say of an event: its kind, how full its ring is (nearer until it starts, less in its last week), how long to go or left, its day and its city. */
export function eventStop(event: MenuEvent) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" });
  const { state, days, ...sun } = sunOf(today, event.startsOn, event.endsOn);
  const cities = [...new Set(event.places.map((p) => p.region))];
  let count: [string, string] | null = [`${days}`, days === 1 ? "day" : "days"];
  const ending = runsOut(today, event.startsOn, event.endsOn), at = ending?.part ?? sun.at;
  let day = event.startsOn ? `${shortDay(event.startsOn)}, ` : "";
  let left = days === 1 ? "Tomorrow" : `${days} days`;
  if (state === "ON") {
    // Under way: the last day matters now.
    const starts = event.startsOn!, ends = event.endsOn ?? starts, over = daysLeft(today, starts, ends);
    left = over ?? "On now";
    count = over?.endsWith("left") ? over.split(" ").slice(0, 2) as [string, string] : null;
    day = ends === today ? "" : `Ends ${shortDay(ends)}, `;
  } else if (state !== "COMING") { left = "Dates soon"; count = null; }
  // Far away the year says more than a count of days.
  else if (days! > 365) { left = `In ${event.startsOn!.slice(0, 4)}`; count = [event.startsOn!.slice(0, 4), ""]; }
  return { Icon: event.programme ? Ticket : ICONS[kindOf(event.name)], at, count, left, now: state === "ON", heat: ending?.heat, where: `${day}${cities.length === 1 ? cities[0] : `${cities.length} cities`}` };
}

/** The coming events as stops on one line, soonest first; the line ends at all of them. A light glides to the stop in hand. */
function EventsList({ events, most, onGo }: { events: UpcomingEvents; most: number; onGo: () => void }) {
  const [at, setAt] = useState(0);
  const shown = events.items.slice(0, most);
  const stop = (n: number) => ({ style: { "--n": n } as CSSProperties, "data-at": at === n || undefined, onMouseEnter: () => setAt(n), onFocus: () => setAt(n) });
  return (
    <ol className={css.line} style={{ "--at": at } as CSSProperties}>
      {shown.map((event, n) => {
        const { Icon, left, now, heat, where } = eventStop(event);
        return (
          <li key={event.slug} {...stop(n)}>
            <Link href={`/public/events/${event.slug}`} onClick={onGo}>
              <i><Icon aria-hidden /></i>
              <span><b>{event.name}</b><small>{where}</small></span>
              <em data-now={now || undefined} data-heat={heat}>{left}</em>
            </Link>
          </li>
        );
      })}
      <li {...stop(shown.length)}><Link href="/public/events" onClick={onGo}><i><ArrowRight aria-hidden /></i><span><b>{events.total > most ? `All ${events.total} events` : "All events"}</b></span></Link></li>
    </ol>
  );
}

/** Events in the header on a laptop. It stands last in the menu, so nothing moves when it arrives. */
export default function EventsMenu({ events, active }: { events: UpcomingEvents; active: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("click", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("click", outside); document.removeEventListener("focusin", outside); document.removeEventListener("keydown", key); };
  }, [open]);
  if (!events.items.length) return null;
  return (
    <div ref={box} className={css.menu}>
      <button ref={button} type="button" aria-expanded={open} aria-controls="events-menu" onClick={() => setOpen(!open)} data-active={active || undefined}><i aria-hidden />Events<ChevronDown aria-hidden /></button>
      {open ? <div id="events-menu" className={css.panel}><EventsList events={events} most={5} onGo={() => setOpen(false)} /></div> : null}
    </div>
  );
}
