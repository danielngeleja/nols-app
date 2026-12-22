"use client";

/**
 * The top of an operator's page: one cover photo that carries their name, their
 * verification seal and the stops of the photo tour. Pointing at a stop shows
 * it on the cover; choosing it opens the tour there.
 */
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ChevronRight, MapPin, Play, Share2, ShieldCheck, Star, X } from "lucide-react";

export type HeroVerification = { certificateId: string; verificationUrl: string | null; checks?: string[] } | null;
export type HeroStop = { key: string; label: string; first: number };

const CSS = `
.oh, .oh * { box-sizing: border-box; }
.oh button { font-family: inherit; cursor: pointer; }
.oh button:focus-visible, .oh a:focus-visible { outline: 2px solid #6ee7b7; outline-offset: 2px; }
/* Dark behind the words, clear over the rest of the photo. */
.oh-shade { background: radial-gradient(ellipse 62% 80% at 0% 78%, rgba(4,18,15,.82) 0%, rgba(4,18,15,.72) 45%, rgba(4,18,15,0) 100%), linear-gradient(to top, rgba(4,18,15,.94) 0%, rgba(4,18,15,.62) 30%, rgba(4,18,15,0) 68%); }
@media (max-width: 767px) { .oh-shade { background: linear-gradient(to top, rgba(4,18,15,.96) 0%, rgba(4,18,15,.84) 50%, rgba(4,18,15,0) 88%); } }
.oh-row { scrollbar-width: none; }
.oh-row::-webkit-scrollbar { display: none; }
.oh-cover { transition: opacity .6s ease; }
.oh-ring { transform-origin: 50% 50%; animation: oh-turn 40s linear infinite; }
@keyframes oh-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .oh-cover { transition: none; } .oh-ring { animation: none; } }
`;

export default function OperatorHero({ name, logoUrl, years, rating, location, tourCount, onSeeTours, photos, stops, onOpen, onShare, shareNote, verified, verification, collection = null, shared = null }: {
  name: string;
  logoUrl: string | null;
  years: number;
  rating: { value: number; word: string; count: number } | null;
  location: string;
  tourCount: number;
  onSeeTours: () => void;
  photos: string[];
  stops: HeroStop[];
  onOpen: (index: number) => void;
  onShare: () => void;
  shareNote: string | null;
  verified: boolean;
  verification: HeroVerification;
  /** The partner collection the guest came from, when there is one to go back to. */
  collection?: string | null;
  /** The tour a partner shared, kept in reach while the guest looks around. */
  shared?: { name: string; onItinerary: () => void } | null;
}) {
  const [cover, setCover] = useState(0);
  const [showChecks, setShowChecks] = useState(false);
  // Only the covers that were asked for are loaded.
  const [seen, setSeen] = useState<number[]>([0]);
  const show = (index: number) => { setCover(index); setSeen((all) => (all.includes(index) ? all : [...all, index])); };
  // The title of the list already says who checked.
  const checks = (verification?.checks ?? []).map((check) => check.replace(/ reviewed by NoLSAF$/, ""));
  const glass = "pointer-events-auto inline-flex h-10 items-center gap-1.5 rounded-full border border-solid border-white/25 bg-black/35 text-[13px] font-semibold text-white no-underline backdrop-blur-md hover:bg-black/60";

  return (
    <>
    {/* Back stands on the page, not on the photo, as on the stay pages. */}
    <div className="mb-3 flex min-w-0 items-center justify-between gap-3">
    <Link href={collection ?? "/public/tour-packages"} className="inline-flex flex-none h-9 items-center gap-1.5 rounded-md border border-solid border-[#02665e]/15 bg-[#02665e]/[0.07] px-3 text-xs font-semibold text-[#02665e] no-underline transition-colors duration-200 hover:bg-[#02665e]/[0.13] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02665e]/40">
      <ChevronLeft className="h-3.5 w-3.5" aria-hidden /> {collection ? <span>Back<span className="hidden sm:inline"> to the collection</span></span> : "All tours"}
    </Link>
    {shared ? (
      <button type="button" onClick={shared.onItinerary} aria-haspopup="dialog" className="group inline-flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-md border-0 bg-[#02665e] px-3 text-xs text-white transition-colors [font-family:inherit] hover:bg-[#014e48] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02665e]/40 focus-visible:ring-offset-2">
        <span className="hidden flex-none text-white/80 md:inline">Shared with you</span>
        <span className="truncate font-bold">{shared.name}</span>
        <span className="inline-flex flex-none items-center gap-1 border-0 border-l border-solid border-white/25 pl-2 font-semibold">Itinerary<ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden /></span>
      </button>
    ) : null}
    </div>
    <section aria-label={name} className={`oh relative isolate flex flex-col justify-between overflow-hidden rounded-2xl bg-[#053b35] text-white ${photos.length ? "min-h-[500px] md:min-h-[clamp(480px,42vw,600px)]" : "min-h-[300px]"}`}>
      <style>{CSS}</style>
      {photos.length ? (
        <button type="button" onClick={() => onOpen(cover)} aria-label="Open photo gallery" className="absolute inset-0 -z-10 border-0 bg-transparent p-0">
          {seen.filter((index) => photos[index]).map((index) => (
            <Image key={photos[index]} src={photos[index]} alt={index === 0 ? `${name} photo 1` : ""} fill sizes="100vw" className={`oh-cover object-cover ${index === cover ? "opacity-100" : "opacity-0"}`} unoptimized priority={index === 0} />
          ))}
          {/* Keeps the words readable on any photo, bright ones included. */}
          <span aria-hidden className="absolute inset-0 oh-shade" />
          <span aria-hidden className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/50 to-transparent" />
        </button>
      ) : null}

      <div className="pointer-events-none flex justify-end p-4 sm:p-6">
        <span className="flex items-center gap-2">
          {shareNote ? <span role="status" className="rounded-full bg-black/50 px-3 py-1.5 text-[12px] font-semibold">{shareNote}</span> : null}
          <button type="button" onClick={onShare} aria-label="Share this operator" className={`${glass} w-10 justify-center p-0`}><Share2 className="h-4 w-4" aria-hidden /></button>
        </span>
      </div>

      <div className="pointer-events-none p-4 pt-0 sm:p-6 sm:pt-0 lg:p-8 lg:pt-0">
        <div className="flex items-end justify-between gap-6">
          <div className="min-w-0">
            {logoUrl ? <span className="relative mb-4 block h-14 w-14 overflow-hidden rounded-xl bg-white sm:h-16 sm:w-16"><Image src={logoUrl} alt={`${name} logo`} fill sizes="64px" className="object-contain p-1.5" unoptimized /></span> : null}
            <h1 className="m-0 max-w-[16ch] break-words text-[34px] font-bold leading-[1.04] tracking-tight text-white sm:max-w-[22ch] sm:text-5xl lg:text-6xl">{name}</h1>
            <p className="m-0 mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[14px] text-white/90 sm:text-[15px]">
              {rating ? <span className="inline-flex items-center gap-1.5"><Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden /><b className="tabular-nums text-white">{rating.value.toFixed(1)}</b> {rating.word}, {rating.count} rating{rating.count === 1 ? "" : "s"}</span> : <span>New on NoLSAF</span>}
              {location ? <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" aria-hidden />{location}</span> : null}
              {years > 0 ? <span>{years}+ years in business</span> : null}
              {tourCount ? <button type="button" onClick={onSeeTours} className="pointer-events-auto border-0 bg-transparent p-0 text-[length:inherit] font-semibold text-white underline decoration-white/50 underline-offset-4 hover:decoration-white">{tourCount} tour{tourCount === 1 ? "" : "s"}</button> : null}
            </p>
            {verified ? <button type="button" onClick={() => setShowChecks(true)} className="pointer-events-auto mt-4 inline-flex h-10 items-center gap-2 rounded-full border-0 bg-white px-4 text-[13px] font-semibold text-[#02665e] md:hidden"><ShieldCheck className="h-4 w-4" aria-hidden />Verified by NoLSAF{checks.length ? `, ${checks.length} check${checks.length === 1 ? "" : "s"}` : ""}</button> : null}
          </div>
          {verified ? <Seal checks={checks.length} onOpen={() => setShowChecks(true)} /> : null}
        </div>

        {photos.length > 1 ? (
          <div className="mt-6 flex gap-2 oh-row overflow-x-auto sm:gap-3" onMouseLeave={() => show(0)}>
            <button type="button" onClick={() => onOpen(0)} aria-label="View all photos" className="pointer-events-auto flex h-20 w-28 flex-none flex-col items-start justify-between rounded-xl border-0 bg-white p-3 text-left text-[#02665e] hover:bg-emerald-50 lg:h-24 lg:w-36">
              <Play className="h-5 w-5 fill-current" aria-hidden />
              <span className="text-[13px] font-bold leading-tight">Photo tour<span className="block text-[12px] font-medium text-slate-600">{photos.length} photos</span></span>
            </button>
            {stops.map((stop) => (
              <button key={stop.key} type="button" onClick={() => onOpen(stop.first)} onMouseEnter={() => show(stop.first)} onFocus={() => show(stop.first)} aria-label={`Photos: ${stop.label}`}
                className={`pointer-events-auto relative h-20 w-32 flex-none overflow-hidden rounded-xl border-2 border-solid bg-[#053b35] p-0 text-left lg:h-24 lg:w-auto lg:min-w-0 lg:max-w-[220px] lg:flex-1 ${cover === stop.first ? "border-white" : "border-white/25 hover:border-white/70"}`}>
                <Image src={photos[stop.first]} alt="" fill sizes="220px" className="object-cover" unoptimized />
                <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                <span className="absolute inset-x-3 bottom-2 truncate text-[13px] font-semibold text-white">{stop.label}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {showChecks ? <ChecksPopup name={name} checks={checks} verification={verification} onClose={() => setShowChecks(false)} /> : null}
    </section>
    </>
  );
}

/** The stamp NoLSAF puts on an operator it has checked. */
function Seal({ checks, onOpen }: { checks: number; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} aria-label={`Verified by NoLSAF${checks ? `, see the ${checks} checks` : ""}`} className="group pointer-events-auto relative hidden h-36 w-36 flex-none rounded-full border-0 bg-white p-0 text-[#02665e] shadow-2xl md:block lg:h-40 lg:w-40">
      <svg viewBox="0 0 160 160" className="oh-ring absolute inset-0 h-full w-full" aria-hidden>
        <defs><path id="oh-seal-path" d="M80 80 m-61 0 a61 61 0 1 1 122 0 a61 61 0 1 1 -122 0" /></defs>
        <circle cx="80" cy="80" r="75" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="80" cy="80" r="50" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="1.5 5" strokeLinecap="round" />
        <text fill="currentColor" fontSize="13" fontWeight="700"><textPath href="#oh-seal-path" textLength="376" lengthAdjust="spacing">Verified by NoLSAF • Verified by NoLSAF • </textPath></text>
      </svg>
      <span className="absolute inset-0 grid place-items-center">
        <span className="text-center">
          <ShieldCheck className="mx-auto block h-7 w-7" strokeWidth={2.2} aria-hidden />
          {checks ? <><span className="mt-0.5 block text-2xl font-bold leading-none tabular-nums">{checks}</span><span className="block text-[12px] font-semibold group-hover:underline">check{checks === 1 ? "" : "s"}</span></> : null}
        </span>
      </span>
    </button>
  );
}

function ChecksPopup({ name, checks, verification, onClose }: { name: string; checks: string[]; verification: HeroVerification; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const done = useRef(onClose);
  useEffect(() => { done.current = onClose; });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    close.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") done.current();
      if (event.key !== "Tab" || !box.current) return;
      const items = box.current.querySelectorAll<HTMLElement>("a, button");
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; before?.focus?.(); };
  }, []);
  const action = "mt-6 flex h-12 w-full items-center justify-center gap-1 rounded-xl bg-[#02665e] text-[14px] font-bold text-white no-underline hover:bg-[#014e48]";
  return createPortal(
    <div className="oh fixed inset-0 z-[2147483647] grid place-items-center overflow-y-auto bg-[#04120f]/70 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label="What NoLSAF checked" className="w-full max-w-md rounded-2xl bg-white p-6 text-slate-900 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div><h2 className="m-0 text-xl font-bold leading-tight">Verified by NoLSAF</h2><p className="m-0 mt-1 text-[13.5px] text-slate-600">{checks.length ? `What we checked for ${name}` : "Company and profile checked before listing"}</p></div>
          <button ref={close} type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 flex-none place-items-center rounded-full border-0 bg-slate-100 text-slate-700 hover:bg-slate-200"><X className="h-4 w-4" aria-hidden /></button>
        </div>
        {checks.length ? <ul className="m-0 mt-5 grid list-none gap-3 p-0">{checks.map((check) => <li key={check} className="flex items-center gap-3 text-[15px] font-medium"><span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-[#02665e] text-white"><Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden /></span>{check}</li>)}</ul> : null}
        {verification?.verificationUrl
          ? <a href={verification.verificationUrl} target="_blank" rel="noopener noreferrer" className={action}>Open the certificate <ChevronRight className="h-4 w-4" aria-hidden /></a>
          : <Link href="/verification-policy" className={action}>How we verify <ChevronRight className="h-4 w-4" aria-hidden /></Link>}
        {verification?.certificateId ? <p className="m-0 mt-3 text-center text-[12.5px] tabular-nums text-slate-600">{verification.certificateId}</p> : null}
      </div>
    </div>,
    document.body,
  );
}
