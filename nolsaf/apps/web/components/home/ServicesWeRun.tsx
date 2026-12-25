"use client";

// Home section: three services as three pictures of how NoLSAF runs them.
//
// Long stays: a year of months with a stay planned on it (YearStay). Events: the place
// pinned in the middle, with stays on rings around it. Tour packages: one day
// as an arch, from morning to evening (SunDay). The three words under each picture must stay true to what the system does.
//
// Phones show one picture at a time, at full size: swipe it, or touch a name above it. The
// line under the names follows the finger and fills over one minute; when it is full, the
// next service slides in. It waits while the section is off the screen. Wider screens show all three side by side.

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, BedDouble, Binoculars, CalendarDays, Camera, CircleCheck, Flag, KeyRound, ListChecks, Lock, MapPin, Share2, ShieldCheck, type LucideIcon } from "lucide-react";
import SunDay from "./SunDay";
import YearStay from "./YearStay";
import css from "./services-we-run.module.css";

const icon = (Icon: LucideIcon, x: number, y: number, size: number, className: string) => (
  <Icon className={className} x={x - size / 2} y={y - size / 2} width={size} height={size} strokeWidth={2} />
);

const STAYS = [[125, 51], [60, 104], [33, 48], [152, 121]];
const PLACE = (
  <>
    <circle className={css.reach} cx={95} cy={80} r={70} />
    <circle className={css.reach} cx={95} cy={80} r={42} />
    <circle className={css.solid} cx={95} cy={80} r={19} />
    {icon(Flag, 95, 80, 18, css.white)}
    {STAYS.map(([x, y]) => <g key={x}><circle className={css.stop} cx={x} cy={y} r={14} />{icon(BedDouble, x, y, 15, css.green)}</g>)}
    <rect className={css.paper} x={73} y={113} width={44} height={17} /><text x={95} y={126}>2 km</text>
    <rect className={css.paper} x={73} y={141} width={44} height={17} /><text x={95} y={154}>6 km</text>
  </>
);

const SERVICES: { name: string; tab: string; TabIcon: LucideIcon; href: string; picture: ReactNode; arch?: boolean; control: [LucideIcon, string][] }[] = [
  { name: "Long stays", tab: "Long stays", TabIcon: CalendarDays, href: "/public/long-stays", picture: <YearStay />, control: [[Camera, "Home visited"], [Lock, "First month held"], [KeyRound, "You move in"]] },
  { name: "Events", tab: "Events", TabIcon: Flag, href: "/public/events", picture: PLACE, control: [[MapPin, "Place pinned"], [BedDouble, "Stays opened"], [Share2, "Shared by partners"]] },
  { name: "Tour packages", tab: "Tours", TabIcon: Binoculars, href: "/public/tour-packages", picture: <SunDay />, arch: true, control: [[ShieldCheck, "Operator checked"], [ListChecks, "Plan shown"], [CircleCheck, "You confirm the trip"]] },
];

export default function ServicesWeRun() {
  const tabs = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(0);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    if (!row.current || typeof IntersectionObserver === "undefined") return;
    const watcher = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { threshold: 0.4 });
    watcher.observe(row.current);
    return () => watcher.disconnect();
  }, []);

  const follow = () => {
    if (!row.current) return;
    const at = row.current.scrollLeft / row.current.clientWidth;
    tabs.current?.style.setProperty("--at", String(at));
    setOpen(Math.round(at));
  };
  const show = (i: number) => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.current?.scrollTo({ left: i * row.current.clientWidth, behavior: still ? "auto" : "smooth" });
  };

  return (
    <section aria-labelledby="services-we-run" className={css.card}>
      <h2 id="services-we-run"><span>Bigger plans need more than a listing.</span> <span>NoLSAF stands behind them.</span></h2>
      <div ref={tabs} className={css.tabs}>
        {SERVICES.map(({ tab, TabIcon }, i) => (
          <button key={tab} type="button" aria-current={i === open} onClick={() => show(i)}><TabIcon size={16} strokeWidth={1.9} aria-hidden />{tab}</button>
        ))}
        <span className={css.line} aria-hidden>
          <span key={open} className={css.fill} data-wait={!seen} onAnimationEnd={() => show((open + 1) % SERVICES.length)} />
        </span>
      </div>
      <div ref={row} className={css.row} onScroll={follow}>
        {SERVICES.map(({ name, href, picture, arch, control }) => (
          <Link key={name} href={href} className={css.service}>
            <svg className={css.picture} data-arch={arch} viewBox={arch ? "3 26 184 112" : "15 0 160 160"} fill="none" aria-hidden>{picture}</svg>
            <b className={css.name}>{name}<span className={css.go}><ArrowRight size={15} aria-hidden /></span></b>
            <span className={css.control}>
              {control.map(([Icon, text]) => <span key={text}><Icon size={20} strokeWidth={1.9} aria-hidden />{text}</span>)}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
