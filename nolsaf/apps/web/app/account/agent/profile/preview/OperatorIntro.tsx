"use client";

/**
 * Who will be taking you, in one compact card: languages, crew, vehicles and
 * kinds of trip joined on a single line, all in view at once, with the
 * operator's own words underneath. On a computer the line runs on into the
 * price card beside it.
 *
 * The line draws itself the first time it comes into view: each stop appears as
 * the line reaches it and its number counts up. Pointing at a stop runs the
 * line to it. Everything simply stands there for people who asked for less motion.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Car, ChevronDown, ChevronRight, Compass, Languages, Users, type LucideIcon } from "lucide-react";

const CSS = `
.oi, .oi * { box-sizing: border-box; }
.oi-stop { --wait: calc(var(--n) * .42s); transition: opacity .3s ease; }
.oi-run { transform-origin: left top; transition: transform .45s cubic-bezier(.4,0,.2,1) calc(var(--n) * .05s); }
.oi-node { transition: transform .3s cubic-bezier(.3,1.5,.5,1), box-shadow .3s ease; }
.oi-stop[data-here="true"] .oi-node { transform: scale(1.14); box-shadow: 0 0 0 5px rgba(2,102,94,.14); }
.oi-go { transition: transform .25s ease; }
.oi-stop:hover .oi-go { transform: translateX(3px); }
@keyframes oi-pop { from { opacity: 0; transform: scale(.3); } 70% { transform: scale(1.14); } to { opacity: 1; transform: none; } }
@keyframes oi-up { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes oi-grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes oi-line-y { from { transform: scaleY(0); } to { transform: scaleY(1); } }
.oi[data-motion="wait"] .oi-node, .oi[data-motion="wait"] .oi-text { opacity: 0; }
.oi[data-motion="wait"] .oi-run { transform: scale(0); }
.oi[data-motion="play"] .oi-node { animation: oi-pop .5s cubic-bezier(.3,1.3,.5,1) var(--wait) both; }
.oi[data-motion="play"] .oi-text { animation: oi-up .5s ease calc(var(--wait) + .12s) both; }
.oi[data-motion="play"] .oi-bar { transform-origin: left; animation: oi-grow .8s cubic-bezier(.22,.8,.24,1) calc(var(--wait) + .3s) both; }
.oi[data-motion="play"] .oi-trip { animation: oi-up .4s ease calc(var(--wait) + .25s + var(--k) * .07s) both; }
.oi[data-motion="play"] .oi-run { animation: oi-line-y .42s linear calc(var(--wait) + .1s) both; }
@media (min-width: 768px) {
  .oi-route { grid-template-columns: var(--cols); }
  .oi[data-motion="play"] .oi-run { animation-name: oi-grow; }
}
@media (hover: hover) and (min-width: 768px) { .oi-route[data-pointing="true"] .oi-stop[data-here="false"] { opacity: .45; } }
@media (prefers-reduced-motion: reduce) { .oi * { animation: none !important; transition: none !important; } }
`;

export type TourStyle = { name: string; Icon: LucideIcon; hex: string };
type Motion = "still" | "wait" | "play" | "done";
type Stop = { key: string; Icon: LucideIcon; total: number; unit: string; width: string; detail: ReactNode; go?: () => void };

export default function OperatorIntro({ name, description, styles, team, guides, vehicles, seats, onVehicles, onTrips, languages, joined }: {
  name: string;
  description: string;
  styles: TourStyle[];
  team: number;
  guides: number;
  /** One entry per kind of vehicle. */
  vehicles: Array<{ type: string; count: number }>;
  seats: number;
  onVehicles: () => void;
  onTrips?: () => void;
  languages: string[];
  /** The price card stands beside it, so the line may run on into it. */
  joined: boolean;
}) {
  const words = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const text = words.current;
    if (!text || open) return;
    const measure = () => setLong(text.scrollHeight > text.clientHeight + 1);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(text);
    return () => watch.disconnect();
  }, [description, open]);

  const root = useRef<HTMLElement>(null);
  const [motion, setMotion] = useState<Motion>("still");
  const [here, setHere] = useState<number | null>(null);
  useEffect(() => {
    const box = root.current;
    if (!box || typeof IntersectionObserver === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer = 0;
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) { setMotion("wait"); return; }
      watch.disconnect();
      setMotion("play");
      timer = window.setTimeout(() => setMotion("done"), 3200);
    }, { threshold: 0.35 });
    watch.observe(box);
    return () => { watch.disconnect(); window.clearTimeout(timer); };
  }, []);

  const people = Math.max(team, guides);
  const fleet = vehicles.reduce((sum, vehicle) => sum + vehicle.count, 0);
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const stops: Stop[] = [];
  if (languages.length) stops.push({ key: "languages", Icon: Languages, width: "1fr", total: languages.length, unit: languages.length === 1 ? "language" : "languages", detail: languages.join(", ") });
  if (people) stops.push({
    key: "crew", Icon: Users, width: "1fr", total: people, unit: people === 1 ? "person" : "people",
    detail: guides > 0 ? (
      <>
        {guides < people ? <span aria-hidden className="mb-1.5 mt-1 flex h-1.5 max-w-[150px] overflow-hidden rounded-full bg-[#cfe5dc]"><span className="oi-bar rounded-full bg-[#02665e]" style={{ width: `${(guides / people) * 100}%` }} /></span> : null}
        {guides < people ? count(guides, "guide", "guides") : people === 1 ? "Your guide" : "All of them guides"}
      </>
    ) : "On the team",
  });
  if (fleet) stops.push({
    key: "vehicles", Icon: Car, width: "1.1fr", total: fleet, unit: fleet === 1 ? "vehicle" : "vehicles", go: onVehicles,
    detail: (
      <>
        {vehicles.slice(0, 2).map((vehicle) => <span key={vehicle.type} className="block">{vehicles.length > 1 || vehicle.count > 1 ? `${vehicle.count} × ` : ""}{vehicle.type}</span>)}
        {[vehicles.length > 2 ? `${vehicles.length - 2} more ${vehicles.length === 3 ? "kind" : "kinds"}` : "", seats > 0 ? `${seats} seats` : ""].filter(Boolean).join(", ")}
      </>
    ),
  });
  if (styles.length) stops.push({
    key: "trips", Icon: Compass, width: "1.9fr", total: styles.length, unit: styles.length === 1 ? "kind of trip" : "kinds of trip", go: onTrips,
    detail: <span className="mt-1.5 grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-x-3 gap-y-1.5">{styles.map(({ name: style, Icon, hex }, k) => <span key={style} style={{ "--k": k } as CSSProperties} className="oi-trip flex min-w-0 items-center gap-2 leading-tight"><Icon className="h-4 w-4 flex-none" style={{ color: hex }} aria-hidden />{style}</span>)}</span>,
  });

  if (!stops.length && !description) return null;

  return (
    <section ref={root} data-motion={motion} aria-label={`About ${name}`} className="oi relative min-w-0 rounded-2xl border border-solid border-slate-200 bg-white px-4 sm:px-6">
      <style>{CSS}</style>
      {stops.length ? (
        <ul data-pointing={here != null} onMouseLeave={() => setHere(null)} className="oi-route m-0 grid list-none p-0 pb-1 pt-5 md:pb-5 md:pt-[25px]" style={{ "--cols": stops.map((stop) => `minmax(0,${stop.width})`).join(" ") } as CSSProperties}>
          {stops.map((stop, n) => {
            const last = n === stops.length - 1;
            return (
              <li key={stop.key} data-here={here === n} onMouseEnter={() => setHere(n)} style={{ "--n": n } as CSSProperties} className="oi-stop relative min-w-0 pb-5 pl-12 md:pb-0 md:pl-0">
                {/* Each stop draws its own piece of the route, so together they make one line. */}
                {last && !joined ? null : (
                  <span aria-hidden className={`absolute left-[17px] top-0 w-0.5 bg-[#d5e8e0] md:bottom-auto md:left-0 md:top-[17px] md:h-0.5 md:w-auto ${last ? "hidden md:-right-6 md:block lg:-right-12" : "bottom-0 md:right-0"}`}>
                    <span className={`oi-run absolute inset-0 bg-[#02665e] ${here != null && n >= here ? "scale-0 md:scale-x-0 md:scale-y-100" : ""}`} />
                  </span>
                )}
                <span aria-hidden className="oi-node absolute left-0 top-0 grid h-9 w-9 place-items-center rounded-full bg-[#02665e] text-white"><stop.Icon className="h-[17px] w-[17px]" /></span>
                <div className="oi-text md:pr-5 md:pt-12">
                  <p className="m-0 text-[17px] font-bold leading-tight tracking-tight tabular-nums text-slate-950">
                    {stop.go ? (
                      <button type="button" onClick={stop.go} onFocus={() => setHere(n)} onBlur={() => setHere(null)} className="inline-flex cursor-pointer items-center gap-1 rounded border-0 bg-transparent p-0 text-left text-[length:inherit] font-bold leading-tight tracking-tight text-slate-950 [font-family:inherit] hover:text-[#02665e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#02665e]">
                        <Counted total={stop.total} motion={motion} order={n} /> {stop.unit}<ChevronRight aria-hidden className="oi-go h-4 w-4 flex-none text-[#02665e]" />
                      </button>
                    ) : <><Counted total={stop.total} motion={motion} order={n} /> {stop.unit}</>}
                  </p>
                  <div className="mt-1 text-[13px] leading-[1.45] text-slate-600">{stop.detail}</div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {description ? (
        <div className={`py-5 ${stops.length ? "border-0 border-t border-solid border-slate-100" : ""}`}>
          <h2 className="m-0 break-words text-[17px] font-bold leading-tight tracking-tight text-slate-950">About {name}</h2>
          <p ref={words} className={`m-0 mt-1.5 whitespace-pre-line break-words text-[14.5px] leading-[1.6] text-slate-700 ${open ? "" : "line-clamp-2"}`}>{description}</p>
          {long || open ? <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-0.5 inline-flex min-h-8 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] [font-family:inherit] hover:underline">{open ? "Show less" : "Read more"}<ChevronDown className={`h-4 w-4 ${open ? "rotate-180" : ""}`} aria-hidden /></button> : null}
        </div>
      ) : null}
    </section>
  );
}

/** Counts up as the line arrives. Screen readers only ever get the real number. */
function Counted({ total, motion, order }: { total: number; motion: Motion; order: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (motion !== "play") return;
    const begin = performance.now() + order * 420 + 150;
    let frame = 0;
    const step = (now: number) => {
      const part = Math.min(1, Math.max(0, (now - begin) / 700));
      setShown(Math.round(total * (1 - (1 - part) ** 3)));
      if (part < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [motion, order, total]);
  return <><span className="sr-only">{total}</span><span aria-hidden>{motion === "play" ? shown : total}</span></>;
}
