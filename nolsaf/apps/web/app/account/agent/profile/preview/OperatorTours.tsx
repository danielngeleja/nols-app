"use client";

/**
 * The tour chooser: each tour in its own border, the chosen one opening in place
 * and the rest staying slim. Kept plain on purpose: one colour, and only what
 * really tells tours apart, which is how long, where and how much.
 * Days nobody has written yet are left out here; the operator is reminded of
 * them on their own page.
 */
import Link from "next/link";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, BadgeCheck, CalendarClock, Check, Lock, Minus, Plus, type LucideIcon } from "lucide-react";

const CSS = `
.ot, .ot * { box-sizing: border-box; }
.ot-fold { display: grid; grid-template-rows: 0fr; visibility: hidden; transition: grid-template-rows .45s cubic-bezier(.22,.8,.24,1), visibility 0s .45s; }
.ot-row[data-open="true"] .ot-fold { grid-template-rows: 1fr; visibility: visible; transition: grid-template-rows .45s cubic-bezier(.22,.8,.24,1), visibility 0s; }
.ot-row { transition: border-color .25s ease, box-shadow .25s ease; }
.ot-row[data-open="false"]:hover { border-color: #02665e; }
.ot-row[data-open="true"] { border-color: #02665e; box-shadow: 0 0 0 1px #02665e; }
.ot-mark { transition: background-color .25s ease, border-color .25s ease; }
@keyframes ot-up { from { opacity: 0; transform: translateY(7px); } to { opacity: 1; transform: none; } }
.ot-row[data-open="true"] .ot-in { animation: ot-up .4s ease calc(.12s + var(--k) * .07s) backwards; }
.ot-swap { animation: ot-up .3s ease both; }
.ot-arrow { transition: transform .25s ease; }
.ot-plan:hover .ot-arrow { transform: translateX(4px); }
@media (prefers-reduced-motion: reduce) { .ot *, .ot-row { animation: none !important; transition: none !important; } }
`;

export type TourChoice = {
  key: string; name: string;
  /** "5 days", as the operator wrote it. */
  length: string;
  place: string;
  /** Null when the price is on request. */
  price: number | null;
  currency: string;
  /** How many days the price covers; 0 when unknown. */
  days: number;
  plan: Array<{ day: number; title: string }>;
  hasPlan: boolean;
  /** Everything written in the itinerary, untitled days included. */
  activities: number;
  transport: string; stay: string; meals: string;
  included: string[];
  discount: string | null;
};

/** Days shown before the rest move into the itinerary. */
const SHOWN = 3;

export default function OperatorTours({ tours, picked, onPick, onItinerary, money, travellers, least, most, group, onTravellers, href, closed, note, shared = -1 }: {
  tours: TourChoice[];
  picked: number;
  onPick: (index: number) => void;
  onItinerary: (index: number) => void;
  money: (value: number, currency: string) => string;
  travellers: number; least: number; most: number;
  group: string;
  onTravellers: (count: number) => void;
  href: string | null;
  /** Shown instead of the button when booking is not possible here. */
  closed: string;
  note?: string;
  /** The tour a sales partner shared with this guest. */
  shared?: number;
}) {
  const id = useId();
  const root = useRef<HTMLElement>(null);
  const [touched, setTouched] = useState(false);
  const chosen = tours[picked];

  // The tour above folding away can carry the chosen one off the screen; bring it back.
  useEffect(() => {
    if (!touched) return;
    const timer = window.setTimeout(() => {
      const row = root.current?.querySelector<HTMLElement>('.ot-row[data-open="true"]');
      if (row && row.getBoundingClientRect().top < 80) row.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }, 470);
    return () => window.clearTimeout(timer);
  }, [picked, touched]);

  if (!chosen) return null;
  const many = tours.length > 1;
  const total = chosen.price == null ? null : chosen.price * travellers;

  return (
    <section ref={root} id="toursSection" aria-labelledby={`${id}-title`} className="ot min-w-0 scroll-mt-28 overflow-hidden rounded-2xl border border-solid border-slate-200 bg-white">
      <style>{CSS}</style>
      <div className="flex items-baseline justify-between gap-3 px-4 pb-3 pt-5 sm:px-5">
        <h2 id={`${id}-title`} className="m-0 text-[19px] font-bold leading-tight tracking-tight text-slate-950">{many ? "Choose your tour" : "Your tour"}</h2>
        <span className="text-[12.5px] text-slate-600">Price per person</span>
      </div>
      {note ? <p className="m-0 px-4 pb-3 text-[12.5px] text-slate-600 sm:px-5">{note}</p> : null}

      <fieldset className="m-0 grid min-w-0 gap-2.5 border-0 px-3 pb-4 pt-0 sm:px-4">
        <legend className="sr-only">Select a tour</legend>
        {tours.map((tour, n) => {
          const open = n === picked;
          const facts = [tour.transport, tour.stay, tour.meals].filter(Boolean).join(", ");
          const stops = tour.plan.slice(0, SHOWN), more = tour.plan.length - stops.length;
          const inside = more > 0 ? `${more} more day${more === 1 ? "" : "s"}` : tour.activities ? `${tour.activities} ${tour.activities === 1 ? "activity" : "activities"}` : "";
          return (
            <div key={tour.key} data-open={open} className="ot-row min-w-0 scroll-mt-24 rounded-xl border border-solid border-slate-300 bg-white">
              <label className={`flex min-w-0 items-start gap-3 rounded-xl px-3.5 py-3.5 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#02665e] ${many ? "cursor-pointer" : ""}`}>
                {many ? (
                  <>
                    <input type="radio" name={`${id}-tour`} className="sr-only" checked={open} onChange={() => { setTouched(true); onPick(n); }} />
                    <span aria-hidden className={`ot-mark mt-px grid h-[22px] w-[22px] flex-none place-items-center rounded-full border-2 border-solid ${open ? "border-[#02665e] bg-[#02665e] text-white" : "border-slate-300 bg-white text-transparent"}`}><Check className="h-3 w-3" strokeWidth={3.5} /></span>
                  </>
                ) : null}
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-[15px] font-bold leading-snug text-slate-950">{tour.name}</span>
                  {many && n === shared ? <span className="mt-0.5 block text-[13px] font-semibold leading-snug text-[#02665e]">Shared with you</span> : null}
                  <span className="mt-0.5 block break-words text-[13px] leading-snug text-slate-600">{[tour.length, tour.place].filter(Boolean).join(", ")}</span>
                </span>
                <span className="flex-none text-right tabular-nums">
                  <span className="block text-[15px] font-bold leading-snug text-slate-950">{tour.price == null ? "On request" : money(tour.price, tour.currency)}</span>
                  {tour.price != null && tour.days > 1 ? <span className="mt-0.5 block text-[13px] leading-snug text-slate-600">{money(tour.price / tour.days, tour.currency)} a day</span> : null}
                </span>
              </label>

              <div className="ot-fold">
                <div className="min-h-0 overflow-hidden">
                  <div className="px-3.5 pb-4">
                    {stops.length ? (
                      <ol className={`m-0 mb-3.5 grid list-none gap-2 border-0 border-t border-solid border-slate-200 p-0 pt-3.5 ${many ? "ml-[34px]" : ""}`} aria-label={`Days of ${tour.name}`}>
                        {stops.map((stop, k) => (
                          <li key={`${stop.day}-${k}`} style={{ "--k": k } as CSSProperties} className="ot-in flex min-w-0 items-baseline gap-3 text-[14px] leading-snug">
                            <span className="flex-none text-[13px] tabular-nums text-slate-600">Day {stop.day}</span>
                            <span className="line-clamp-1 min-w-0 break-words font-medium text-slate-950" title={stop.title}>{stop.title}</span>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                    <button type="button" aria-haspopup="dialog" onClick={() => onItinerary(n)} style={{ "--k": stops.length } as CSSProperties} className="ot-plan ot-in flex min-h-[50px] w-full cursor-pointer items-center gap-3 rounded-xl border-0 bg-[#02665e] px-4 py-2.5 text-left text-white transition-colors [font-family:inherit] hover:bg-[#014e47] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#02665e]">
                      <span className="min-w-0 flex-1 text-[15px] font-bold leading-tight">{tour.hasPlan ? "See the itinerary" : "See the tour details"}<span className="sr-only"> for {tour.name}</span></span>
                      {inside ? <span className="flex-none text-[13px] tabular-nums text-white/85">{inside}</span> : null}
                      <ArrowRight className="ot-arrow h-[18px] w-[18px] flex-none" aria-hidden />
                    </button>
                    {facts || tour.included.length || tour.discount ? (
                      <div style={{ "--k": stops.length + 1 } as CSSProperties} className="ot-in mt-4 grid gap-1.5 text-[13.5px] leading-normal text-slate-700">
                        {facts ? <p className="m-0 break-words">{facts}</p> : null}
                        {tour.included.length ? <p className="m-0 break-words"><b className="font-semibold text-slate-950">Included:</b> {tour.included.slice(0, 4).join(", ")}{tour.included.length > 4 ? <> and <button type="button" aria-haspopup="dialog" onClick={() => onItinerary(n)} className="cursor-pointer border-0 bg-transparent p-0 text-[length:inherit] font-semibold text-[#02665e] [font-family:inherit] hover:underline">{tour.included.length - 4} more</button></> : null}</p> : null}
                        {tour.discount ? <p className="m-0 flex items-start gap-1.5 font-semibold text-[#02665e]"><BadgeCheck className="mt-0.5 h-4 w-4 flex-none" aria-hidden />{tour.discount}</p> : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </fieldset>

      {/* The same card carries on into the booking, for whichever tour is open. */}
      <div className="bg-[#053b35] px-4 py-4 text-white sm:px-5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="block text-[14px] font-bold leading-tight">Travellers</span>
            <span className="mt-0.5 block text-[12.5px] text-white/80">{group}</span>
          </div>
          <div role="group" aria-label="Number of travellers" className="flex flex-none items-center gap-1.5">
            <Step label="Fewer travellers" off={travellers <= least} onClick={() => onTravellers(travellers - 1)} Icon={Minus} />
            <span key={travellers} className="ot-swap w-8 text-center text-[19px] font-bold tabular-nums">{travellers}</span>
            <Step label="More travellers" off={travellers >= most} onClick={() => onTravellers(travellers + 1)} Icon={Plus} />
          </div>
        </div>
        <div aria-live="polite" aria-atomic="true" className="mt-3.5 flex flex-wrap items-end justify-between gap-x-3 gap-y-1 border-0 border-t border-solid border-white/15 pt-3.5">
          <span className="min-w-0"><span className="block break-words text-[14px] font-bold leading-tight">{chosen.name}</span><span className="mt-0.5 block text-[12.5px] tabular-nums text-white/80">{chosen.price == null ? "" : `${money(chosen.price, chosen.currency)} × `}{travellers} traveller{travellers === 1 ? "" : "s"}</span></span>
          <strong key={total ?? "ask"} className="ot-swap text-[24px] font-bold leading-none tracking-tight tabular-nums">{total == null ? "On request" : money(total, chosen.currency)}</strong>
        </div>
        {href ? (
          <>
            <Link href={`${href}&travelers=${travellers}`} className="mt-4 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-3 text-[15px] font-bold text-[#053b35] no-underline transition-colors hover:bg-[#dff0e9] hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"><CalendarClock className="h-[18px] w-[18px]" aria-hidden />Choose a date</Link>
            <p className="m-0 mt-2.5 flex items-center justify-center gap-1.5 text-center text-[12px] text-white/80"><Lock className="h-3 w-3" aria-hidden />Estimated total. The final price is confirmed at checkout.</p>
          </>
        ) : <p className="m-0 mt-4 text-center text-[13.5px] font-semibold text-white/85">{closed}</p>}
      </div>
    </section>
  );
}

function Step({ label, off, onClick, Icon }: { label: string; off: boolean; onClick: () => void; Icon: LucideIcon }) {
  return <button type="button" aria-label={label} aria-disabled={off} onClick={() => { if (!off) onClick(); }} className={`grid h-10 w-10 flex-none place-items-center rounded-full border border-solid border-white/40 bg-transparent p-0 text-white transition-colors [font-family:inherit] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${off ? "cursor-not-allowed opacity-40" : "cursor-pointer hover:bg-white hover:text-[#053b35]"}`}><Icon className="h-4 w-4" aria-hidden /></button>;
}
