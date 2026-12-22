"use client";

/**
 * Where to stay: the regions that have stays, the biggest one leading. Every photo is of a
 * real stay in that place and is named, one card changes at a time, and nothing moves while
 * the visitor is on it.
 */
import Link from "next/link";
import NextImage from "next/image";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "framer-motion";
import { ChevronRight } from "lucide-react";
import { readable } from "@/lib/shareText";

export type HomePlace = {
  name: string;
  region: string;
  stays: number;
  from: number | null;
  picks?: Array<{ title: string; slug: string; image: string }>;
};
type Photo = { src: string; stay: string | null };

const SHOWN = 5;
/** The one place people know by sight. It opens its card, before the stays there. */
const LANDMARKS: Record<string, string> = { kilimanjaro: "/assets/kilimanjaro-peak.jpg" };

/** Owners often type names in capitals; short ones such as "BM" or "R36" are kept. */
const stayName = (title: string) => (title === title.toUpperCase()
  ? title.split(" ").map((word) => (word.length > 3 ? readable(word) : word)).join(" ")
  : title);

function PlaceCard({ place, turn, lead, className }: { place: HomePlace; turn: number; lead: boolean; className: string }) {
  const still = useReducedMotion();
  const picks = place.picks ?? [];
  const photos: Photo[] = [
    ...(LANDMARKS[place.region] ? [{ src: LANDMARKS[place.region], stay: null }] : []),
    ...picks.map((pick) => ({ src: pick.image, stay: stayName(pick.title) })),
  ];
  const photo = photos.length ? photos[turn % photos.length] : null;
  const only = place.stays === 1 ? picks[0] : undefined;
  const from = place.from ? `from TSh ${place.from.toLocaleString("en-US")}` : null;
  const what = only ? stayName(only.title) : `${place.stays.toLocaleString("en-US")} ${place.stays === 1 ? "stay" : "stays"}`;
  const caption = only ? null : photo?.stay;

  return (
    <Link
      href={only ? `/public/properties/${only.slug}` : `/public/properties?region=${encodeURIComponent(place.region)}`}
      aria-label={`${place.name}: ${what}${from ? `, ${from} a night` : ""}`}
      className={`group/place relative box-border block h-[210px] w-[78%] flex-none snap-start overflow-hidden rounded-lg bg-[#02443f] text-white no-underline outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-[#02665e] focus-visible:ring-offset-2 md:h-auto md:w-auto ${className}`}
    >
      <AnimatePresence initial={false}>
        {photo ? (
          <motion.span key={photo.src} aria-hidden className="absolute inset-0 block" initial={still ? false : { opacity: 0, scale: 1.05 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: still ? 0 : 1.1, ease: [0.22, 1, 0.36, 1] }}>
            <NextImage src={photo.src} alt="" fill unoptimized={photo.src.includes("cloudinary")} sizes={lead ? "(min-width: 768px) 50vw, 78vw" : "(min-width: 768px) 25vw, 78vw"} className="object-cover transition-transform duration-700 ease-out group-hover/place:scale-[1.03]" />
          </motion.span>
        ) : null}
      </AnimatePresence>
      {/* A shade in the corner where the words sit, with no edge of its own; the rest of the photo stays open. */}
      <span aria-hidden className={`absolute inset-0 ${lead ? "bg-[radial-gradient(120%_85%_at_0%_100%,rgba(0,0,0,0.78)_0%,rgba(0,0,0,0.5)_35%,transparent_72%)]" : "bg-[radial-gradient(190%_85%_at_0%_100%,rgba(0,0,0,0.78)_0%,rgba(0,0,0,0.55)_40%,transparent_75%)]"}`} />
      <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-3.5 sm:p-4 [text-shadow:0_1px_2px_rgba(0,0,0,0.6),0_0_10px_rgba(0,0,0,0.45)]">
        <span className="min-w-0">
          <span className={`block truncate font-bold leading-tight tracking-tight ${lead ? "text-[22px] md:text-[26px]" : "text-[18px]"}`}>{place.name}</span>
          <span className={`mt-0.5 flex min-w-0 text-[13px] font-medium tabular-nums text-[#c9f5e6] ${only ? "md:flex-col lg:flex-row" : ""}`}>
            <span className={only ? "min-w-0 truncate" : "flex-none"}>{what}</span>
            {from ? <span className="flex-none whitespace-pre"><span className={only ? "md:hidden lg:inline" : ""}> · </span>{from}</span> : null}
          </span>
        </span>
        {lead && caption ? (
          <span className="hidden max-w-[45%] flex-none overflow-hidden text-xs font-medium text-white md:block">
            <motion.span key={caption} className="block truncate" initial={still ? false : { y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.4 }}>{caption}</motion.span>
          </span>
        ) : null}
      </span>
    </Link>
  );
}

/** Where each card sits beside the lead, so any number of places fills the block with no gap. */
const beside = (index: number, count: number) => {
  if (count === 1) return "md:col-span-2 md:row-span-2";
  if (count === 2 || (count === 3 && index === 0)) return "md:col-span-2";
  return "";
};

export default function PlacesToStay({ places, loading }: { places: HomePlace[]; loading: boolean }) {
  const still = useReducedMotion();
  const block = useRef<HTMLElement>(null);
  const seen = useInView(block, { amount: 0.3 });
  const [held, setHeld] = useState(false);
  const [tick, setTick] = useState(0);
  const shown = places.slice(0, SHOWN);
  const count = shown.length;

  useEffect(() => {
    if (still || held || !seen || !count) return;
    const timer = window.setInterval(() => setTick((now) => now + 1), 3200);
    return () => window.clearInterval(timer);
  }, [still, held, seen, count]);

  if (!loading && !count) return null;
  const [lead, ...others] = shown;
  /** Cards take turns: the first tick moves the first card, the next tick the second. */
  const turnOf = (index: number) => Math.floor((tick + count - 1 - index) / count);
  const grid = "-mx-3 mt-4 flex snap-x snap-mandatory scroll-px-3 gap-2.5 overflow-x-auto px-3 scrollbar-hide ![scrollbar-width:none] md:mx-0 md:grid md:h-[340px] md:grid-cols-4 md:grid-rows-2 md:gap-3 md:overflow-visible md:px-0";

  return (
    <section ref={block} aria-labelledby="places-heading" className="mt-10 sm:mt-12">
      <div className="flex items-center justify-between gap-4">
        <h2 id="places-heading" className="m-0 text-[20px] font-bold leading-tight tracking-tight text-slate-900 sm:text-[24px]">Where to stay in Tanzania</h2>
        <Link href="/public/properties" className="group/all inline-flex flex-none items-center gap-0.5 text-[13.5px] font-semibold text-[#02665e] no-underline hover:no-underline">
          See all
          <ChevronRight className="h-4 w-4 transition-transform group-hover/all:translate-x-0.5" aria-hidden />
        </Link>
      </div>
      {loading && !count ? (
        <div className={grid} aria-hidden>
          {[0, 1, 2, 3, 4].map((index) => <span key={index} className={`block h-[210px] w-[78%] flex-none animate-pulse rounded-lg bg-slate-200/70 md:h-auto md:w-auto ${index ? "" : "md:col-span-2 md:row-span-2"}`} />)}
        </div>
      ) : (
        <div className={grid} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)} onTouchStart={() => setHeld(true)} onTouchEnd={() => setHeld(false)} onTouchCancel={() => setHeld(false)}>
          <PlaceCard place={lead} turn={turnOf(0)} lead className={count === 1 ? "md:col-span-4 md:row-span-2" : "md:col-span-2 md:row-span-2"} />
          {others.map((place, index) => <PlaceCard key={place.region} place={place} turn={turnOf(index + 1)} lead={false} className={beside(index, others.length)} />)}
        </div>
      )}
    </section>
  );
}
