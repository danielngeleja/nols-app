"use client";

/**
 * A tour in a partner's collection. The photo leads and the route is what tells
 * one tour from the next, so the stops sit on one line that draws itself in.
 */
import { useState, type CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Compass } from "lucide-react";
import { tourLength, tourName, tourStops } from "@/lib/tourCardText";

export type Tour = { key: string; title: string; operator: string; destination: string | null; category: string | null; duration: string | null; photo: string | null; pricePerPerson: number; currency: string; minPax: number; maxPax: number; href: string };

export const TOUR_CARD_CSS = `
.tc, .tc * { box-sizing: border-box; }
.tc { transition: box-shadow .3s ease; }
.tc-photo { transition: transform .7s cubic-bezier(.22,.8,.24,1); }
.tc-go { transition: transform .25s ease; }
.tc:hover .tc-photo { transform: scale(1.04); }
.tc:hover .tc-go { transform: translateX(3px); }
.tc:hover { box-shadow: 0 1px 2px rgba(11,43,38,.08), 0 22px 40px -22px rgba(11,43,38,.55); }
@keyframes tc-line { from { transform: scaleX(0); } }
@keyframes tc-stop { from { opacity: 0; transform: scale(.4); } }
.tc-line { transform-origin: left; animation: tc-line .4s ease calc(.25s + var(--n) * .3s) backwards; }
.tc-dot { animation: tc-stop .25s ease calc(.15s + var(--n) * .3s) backwards; }
@media (prefers-reduced-motion: reduce) { .tc, .tc * { animation: none !important; transition: none !important; } }
`;

/** Stops shown before the rest are counted. */
const SHOWN = 4;

const pill = "absolute top-3.5 z-[1] whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-[12.5px] leading-none text-slate-600";
const strong = "text-[15px] font-bold tabular-nums text-[#02665e]";

export default function TourCard({ tour, href, price, onOpen }: { tour: Tour; href: string; price: string; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);
  const length = tourLength(tour.duration);
  const stops = tourStops(tour.destination);
  const shown = stops.length > SHOWN ? stops.slice(0, SHOWN - 1) : stops;
  const rest = stops.length - shown.length;
  const line = rest ? [...shown, `+${rest} more`] : shown;
  return (
    <Link href={href} onClick={onOpen} className="tc flex h-full min-w-0 flex-col overflow-hidden rounded-xl bg-white text-[#0f1f1c] no-underline shadow-[0_1px_2px_rgba(11,43,38,0.08),0_16px_34px_-24px_rgba(11,43,38,0.5)] hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#02665e]">
      <span className="relative block h-[190px] flex-none overflow-hidden bg-gradient-to-br from-[#02665e] to-[#053b35] sm:h-[214px]">
        {tour.photo && !broken
          ? <Image src={tour.photo} alt="" fill sizes="(min-width: 1152px) 560px, (min-width: 768px) 50vw, 100vw" unoptimized={!tour.photo.includes("res.cloudinary.com")} onError={() => setBroken(true)} className="tc-photo object-cover" />
          : <Compass className="absolute left-1/2 top-[42%] h-9 w-9 -translate-x-1/2 -translate-y-1/2 text-white/60" aria-hidden />}
        <span aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,transparent_40%,rgba(2,27,24,0.7)_78%,rgba(2,27,24,0.9))]" />
        {length
          ? <span className={`${pill} left-3.5`}><b className={strong}>{length.days}</b> {length.days === 1 ? "day" : "days"}{length.nights ? <>, <b className={strong}>{length.nights}</b> {length.nights === 1 ? "night" : "nights"}</> : null}</span>
          : tour.duration ? <span className={`${pill} left-3.5 max-w-[55%] truncate`}>{tour.duration}</span> : null}
        {tour.maxPax > 1 ? <span className={`${pill} right-3.5`}>{tour.maxPax > tour.minPax ? <><b className={strong}>{tour.minPax}</b> to </> : null}<b className={strong}>{tour.maxPax}</b> people</span> : null}
        <strong className="absolute inset-x-4 bottom-3.5 z-[1] line-clamp-2 break-words text-[16.5px] font-bold leading-snug tracking-tight text-white sm:text-[18px]">{tourName(tour.title)}</strong>
      </span>

      {line.length ? (
        <span role="list" aria-label="Route" className="flex gap-0 px-4 pb-3.5 pt-[18px]">
          {line.map((stop, n) => {
            const last = n === line.length - 1;
            return (
              <span role="listitem" key={stop} style={{ "--n": n } as CSSProperties} className={`relative min-w-0 pt-[19px] text-[12px] font-semibold leading-4 text-[#1f3531] sm:text-[12.5px] ${last && n ? "max-w-[45%] flex-none" : "flex-1 pr-2"}`}>
                {last ? null : <span aria-hidden className="tc-line absolute left-[13px] right-0 top-[5.5px] h-0.5 bg-[#9fcfc5]" />}
                <span aria-hidden className={`tc-dot absolute left-0 top-0 h-[13px] w-[13px] rounded-full border-[3px] border-solid border-[#02665e] ${last ? "bg-[#02665e]" : "bg-white"}`} />
                <span className="line-clamp-2 break-words">{stop}</span>
              </span>
            );
          })}
        </span>
      ) : null}

      <span className="mx-4 mt-auto flex items-center justify-between gap-3 border-0 border-t border-solid border-[#e9eeec] pb-[15px] pt-[13px]">
        <span className="min-w-0">
          <span className="block text-[12.5px] text-slate-600"><b className="text-[18px] font-bold tabular-nums tracking-tight text-[#02665e] sm:text-[20px]">{price}</b> per person</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-slate-700"><BadgeCheck className="h-[17px] w-[17px] flex-none fill-[#02665e] text-white" aria-hidden /><span className="truncate"><span className="sr-only">Verified operator: </span>{tour.operator}</span></span>
        </span>
        <span className="inline-flex flex-none items-center gap-1.5 rounded-lg bg-[#02665e] px-3 py-2.5 text-[13.5px] font-semibold text-white sm:px-4">See tour<ArrowRight className="tc-go h-4 w-4" aria-hidden /></span>
      </span>
    </Link>
  );
}
