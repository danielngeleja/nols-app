"use client";

/**
 * The stay at a glance, in one left-aligned piece parted only by hairlines: how the
 * host tells it, with NoLSAF's check; its rooms; and what the place offers. The kinds
 * of services are plain tabs on one line, and a marker slides along it to the chosen
 * one. Room amenities stay with the rooms.
 */
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Bandage, Beer, Car, Check, ChefHat, Coffee, ConciergeBell, Dumbbell, FireExtinguisher, Gamepad2, Luggage, PartyPopper, PlayCircle, Shield, ShieldCheck, ShoppingBag, Store, Thermometer, UtensilsCrossed, WashingMachine, Waves, Wifi, type LucideIcon } from "lucide-react";
import { stayServices, textBlocks } from "@/lib/stayOffer";
import CheckedSeal from "./CheckedSeal";
import RoomBar, { type StayPart } from "./RoomBar";

const ICONS: Record<string, LucideIcon> = {
  food: UtensilsCrossed, leisure: Waves, practical: Luggage, safety: ShieldCheck,
  breakfast: Coffee, restaurant: UtensilsCrossed, bar: Beer, "room-service": ConciergeBell, chef: ChefHat,
  pool: Waves, sauna: Thermometer, gym: Dumbbell, sports: Gamepad2, hall: PartyPopper,
  parking: Car, wifi: Wifi, laundry: WashingMachine, shop: ShoppingBag, mall: Store,
  security: Shield, "first-aid": Bandage, fire: FireExtinguisher,
};
const LINK = "inline-flex min-h-9 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] no-underline [font-family:inherit] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#02665e]";
const MOVE = "duration-500 ease-[cubic-bezier(.22,.8,.24,1)] motion-reduce:transition-none";

export default function StayOverview({ headline, detail, parts, about, included, available, verification, videoUrl }: {
  headline: string;
  detail: string;
  parts: StayPart[];
  about: { text: string; collapsed: string; hasMore: boolean };
  included: string[];
  available: string[];
  verification: { status: string; verifiedAt: string | null; checklist: string[]; verificationUrl?: string | null };
  videoUrl?: string | null;
}) {
  const still = useReducedMotion();
  const [reading, setReading] = useState(false);
  const [at, setAt] = useState(0);
  const id = useId();
  const stops = useRef<Array<HTMLButtonElement | null>>([]);
  const groups = stayServices({ included, available });
  const verified = verification.status === "VERIFIED";
  const checkedAt = verification.verifiedAt ? new Date(verification.verifiedAt) : null;
  const checkedOn = verified && checkedAt && !Number.isNaN(checkedAt.getTime())
    ? checkedAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }) : "";
  const onKey = (event: KeyboardEvent) => {
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: groups.length - 1 }[event.key];
    if (to == null || !groups[to]) return;
    event.preventDefault();
    setAt(to);
    stops.current[to]?.focus();
  };

  return (
    <section id="stay-about" aria-label="About this stay" className="stay-edge overflow-hidden rounded-2xl border border-solid border-slate-200 bg-white text-slate-950 [&_*]:box-border">
      <div className="px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
        <div className="flex flex-col gap-x-8 gap-y-3 sm:flex-row sm:items-start sm:justify-between">
          {headline ? <div className="order-2 min-w-0 sm:order-1">
            <h2 className="m-0 text-balance text-[18px] font-semibold leading-snug tracking-[-0.01em]">{headline}</h2>
            {detail ? <p className="m-0 text-[13.5px] leading-snug text-slate-600">{detail}</p> : null}
          </div> : null}
          {verified ? <div className="order-1 w-fit flex-none sm:order-2"><CheckedSeal date={checkedOn} href={verification.verificationUrl} checklist={verification.checklist} /></div> : null}
        </div>
        <div id="property-about-description" className="mt-2 max-w-[92ch] break-words text-[14px] leading-[1.6] text-slate-700">
          {reading || !about.hasMore
            ? textBlocks(about.text).map((block, n) => <p key={n} className={`m-0 ${n ? "mt-2.5" : ""}`}>{block}</p>)
            : <p className="m-0 whitespace-pre-wrap">{about.collapsed}</p>}
        </div>
        <span className="flex flex-wrap items-center gap-x-5">
          {about.hasMore ? <button type="button" onClick={() => setReading((open) => !open)} aria-expanded={reading} aria-controls="property-about-description" className={LINK}>{reading ? "Show less" : "Read more"}</button> : null}
          {videoUrl ? <a href={videoUrl} target="_blank" rel="noopener noreferrer" className={LINK}><PlayCircle className="h-4 w-4" aria-hidden />Watch the check</a> : null}
          {verified ? null : <span className="text-[13px] leading-9 text-slate-600">NoLSAF is still checking this place</span>}
        </span>
      </div>
      {parts.length ? <RoomBar parts={parts} /> : null}

      {groups.length ? (
        <div className="border-0 border-t border-solid border-slate-200">
          <h2 className="sr-only">What this place offers</h2>
          {groups.length > 1 ? (
            <div role="tablist" aria-label="What this place offers" onKeyDown={onKey} className="flex justify-between gap-x-3 border-0 border-b border-solid border-slate-200 px-4 sm:justify-start sm:gap-x-7 sm:px-6">
              {groups.map((group, k) => {
                const Icon = ICONS[group.key], on = k === at;
                return (
                  <button key={group.key} ref={(el) => { stops.current[k] = el; }} type="button" role="tab" id={`${id}-tab-${k}`} aria-selected={on} aria-controls={`${id}-panel-${k}`} tabIndex={on ? 0 : -1} onClick={() => setAt(k)}
                    className={`relative -mb-px flex h-11 cursor-pointer items-center gap-1.5 whitespace-nowrap border-0 bg-transparent p-0 text-[13.5px] transition-colors [font-family:inherit] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#02665e] ${on ? "font-semibold text-[#02665e]" : "font-medium text-slate-600 hover:text-slate-950"}`}>
                    <Icon className="hidden h-4 w-4 flex-none sm:block" strokeWidth={1.8} aria-hidden />
                    {group.title}
                    {on ? <motion.span layoutId={`${id}-line`} aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-[#02665e]" transition={still ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 38 }} /> : null}
                  </button>
                );
              })}
            </div>
          ) : null}
          {/* All the rows share one cell, so the card keeps its height while they slide. */}
          <div className="grid overflow-hidden">
            {groups.map((group, k) => (
              <ul key={group.key} role={groups.length > 1 ? "tabpanel" : undefined} id={`${id}-panel-${k}`} aria-labelledby={groups.length > 1 ? `${id}-tab-${k}` : undefined} aria-hidden={k !== at}
                className={`col-start-1 row-start-1 m-0 flex list-none flex-wrap content-start items-center gap-x-6 gap-y-2.5 px-4 py-3.5 transition-[opacity,transform,visibility] sm:px-6 ${MOVE} ${k === at ? "visible opacity-100" : `invisible opacity-0 ${k < at ? "-translate-x-6" : "translate-x-6"}`}`}>
                {group.items.map(({ key, label, note }) => {
                  const Icon = ICONS[key] ?? Check;
                  return <li key={key} className="flex min-w-0 items-center gap-1.5 text-[13.5px] leading-snug text-slate-800"><Icon className="h-4 w-4 flex-none text-[#02665e]" strokeWidth={1.8} aria-hidden /><span className="min-w-0">{label}{note ? <span className="text-slate-600"> {note}</span> : null}</span></li>;
                })}
              </ul>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
