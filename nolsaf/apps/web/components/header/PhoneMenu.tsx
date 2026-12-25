"use client";

import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight, MapPin, PlusSquare, X } from "lucide-react";
import { eventStop, type UpcomingEvents } from "./EventsMenu";
import css from "./phone-menu.module.css";

type Place = { href: string; label: string };
const MOST_EVENTS = 5;
/** Pulled down this far, the menu closes. */
const CLOSE_AT = 80;

/** One event at a time, across the whole phone. They pass by once on their own and rest; a touch takes over. */
function Coming({ events, onGo }: { events: UpcomingEvents; onGo: () => void }) {
  const [at, setAt] = useState(0), [alone, setAlone] = useState(true);
  const track = useRef<HTMLOListElement>(null);
  const shown = events.items.slice(0, MOST_EVENTS);
  const next = () => {
    const to = (at + 1) % shown.length;
    if (!to) setAlone(false);
    track.current?.scrollTo({ left: to * track.current.clientWidth, behavior: "smooth" });
  };
  return (
    <section className={css.events} aria-labelledby="phone-menu-events">
      <p><b id="phone-menu-events">Going to an event?</b><Link href="/public/events" onClick={onGo}>{events.total > shown.length ? `All ${events.total}` : "See all"}<ArrowRight aria-hidden /></Link></p>
      {shown.length > 1 ? <div className={css.bars} aria-hidden>{shown.map(({ slug }, n) => <i key={slug} data-is={n < at ? "past" : n === at ? "now" : undefined}><u key={n === at ? "now" : "not"} data-runs={(alone && n === at) || undefined} onAnimationEnd={next} /></i>)}</div> : null}
      <ol ref={track} onPointerDown={() => setAlone(false)} onFocus={() => setAlone(false)} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {shown.map((event, n) => {
          const { Icon, at: near, count, left, heat, where } = eventStop(event);
          return (
            <li key={event.slug} data-heat={heat}>
              <Link href={`/public/events/${event.slug}`} onClick={onGo}>
                <span className={css.ring}>
                  <svg viewBox="0 0 64 64" aria-hidden><circle cx="32" cy="32" r="29" /><circle cx="32" cy="32" r="29" pathLength={100} strokeDasharray={`${n === at ? near * 100 : 0} 100`} /></svg>
                  {count ? <span><b>{count[0]}</b>{count[1]}</span> : <Icon aria-hidden />}
                </span>
                <span className={css.what}><b>{event.name}</b><small>{count ? where : <><b>{left}</b>{where}</>}</small></span>
                <ChevronRight aria-hidden />
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The menu on a phone: the places on one line, the coming events, then the quiet links. It fits one screen. */
export default function PhoneMenu({ box, places, icons, pathname, events, links, authed, workspace, onRegions, onClose }: {
  box: RefObject<HTMLDivElement>; places: Place[]; icons: Record<string, ComponentType<{ className?: string }>>; pathname: string | null;
  events: UpcomingEvents; links: Place[]; authed: boolean; workspace: ReactNode; onRegions: () => void; onClose: () => void;
}) {
  const from = useRef<number | null>(null);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, [box]);

  const pulled = (e: PointerEvent) => (from.current == null ? 0 : Math.max(0, e.clientY - from.current));
  const pull = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => { if ((e.target as Element).closest("button")) return; from.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); },
    onPointerMove: (e: PointerEvent) => { if (from.current != null && box.current) { box.current.style.transition = "none"; box.current.style.transform = `translateY(${pulled(e)}px)`; } },
    onPointerUp: (e: PointerEvent) => { const far = pulled(e); from.current = null; if (far > CLOSE_AT) onClose(); else if (box.current) box.current.style.cssText = ""; },
    onPointerCancel: () => { from.current = null; if (box.current) box.current.style.cssText = ""; },
  };

  return (
    <div className={css.menu} role="dialog" aria-modal="true" aria-label="Menu">
      <button type="button" className={css.back} aria-label="Close menu" tabIndex={-1} onClick={onClose} />
      <div ref={box} className={css.sheet} tabIndex={-1}>
        <header className={css.head} {...pull}><b>Where to next?</b><button type="button" aria-label="Close menu" onClick={onClose}><X aria-hidden /></button></header>
        <div className={css.body}>
          <nav className={css.places} aria-label="Explore NoLSAF">
            {places.map(({ href, label }, n) => {
              const Icon = icons[href] ?? MapPin;
              return <Link key={href} href={href} onClick={onClose} aria-current={pathname === href ? "page" : undefined} style={{ "--n": n } as CSSProperties}><i><Icon aria-hidden /></i>{label}</Link>;
            })}
          </nav>
          {events.items.length ? <Coming events={events} onGo={onClose} /> : null}
          <div className={css.two}>
            <button type="button" onClick={onRegions}><MapPin aria-hidden />Browse by region</button>
            <Link href="/account/register?role=owner" onClick={onClose}><PlusSquare aria-hidden />List your property</Link>
          </div>
          {authed ? <div className={css.space}>{workspace}</div> : null}
          <nav className={css.links} aria-label="Help and policies">{links.map(({ href, label }) => <Link key={href} href={href} onClick={onClose}>{label}</Link>)}</nav>
        </div>
        {authed ? null : <footer className={css.foot}><Link href="/account/login" onClick={onClose}>Sign in</Link><Link href="/account/register" onClick={onClose}>Register</Link></footer>}
      </div>
    </div>
  );
}
