"use client";

/**
 * Photos as a journey, for a tour operator or a place to stay: the photo in view stands in the middle,
 * whole and never cropped, with the ones before and after it waiting at its
 * sides. The photo groups are stops on a route, with what we know
 * about each; with only one group, each photo is its own stop. It moves by itself until the traveller takes over, and never by
 * itself for someone who asked their device for less motion.
 */
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight, ImageOff, Pause, Play, X } from "lucide-react";
import { cloudinaryPreviewUrl } from "@/components/PropertyPhotoGrid";

export type PhotoChapter = { key: string; label: string; facts: string[]; photos: string[] };

const SECONDS = 5;
const CSS = `
.jt, .jt * { box-sizing: border-box; }
.jt button { font-family: inherit; cursor: pointer; }
.jt button:focus-visible { outline: 2px solid #6ee7b7; outline-offset: 2px; }
@keyframes jt-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes jt-text { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.jt-glow { animation: jt-in .8s ease both; }
/* The ring glides to the stop in view; its lit piece runs for as long as the photo stays. */
@keyframes jt-run { from { stroke-dasharray: 0 var(--pieces); } }
.jt-run { animation: jt-run ${SECONDS}s linear both; }
.jt-ring { transition: left .6s cubic-bezier(.22,.8,.24,1); }
.jt-stop { transition: transform .5s cubic-bezier(.22,.8,.24,1), filter .4s ease; }
.jt-now { animation: jt-in .5s ease both; }
.jt-route { scrollbar-width: none; }
.jt-route::-webkit-scrollbar { display: none; }
.jt-text { animation: jt-text .45s ease both; }
/* The deck measures itself, so every photo keeps its own shape inside it. */
.jt-stage { container-type: size; --wide: 84cqw; --side: 72cqw; }
.jt-card { position: absolute; left: 50%; top: 50%; padding: 0; border: 0; overflow: hidden; border-radius: 14px; background: #10211c; box-shadow: 0 24px 60px -20px rgba(0,0,0,.7);
  width: min(var(--wide), calc(100cqh * var(--shape))); aspect-ratio: var(--shape);
  transform: translate(-50%, -50%) translateX(calc(var(--step) * var(--side))) scale(var(--size)); opacity: var(--show); z-index: var(--level);
  transition: transform .6s cubic-bezier(.22,.8,.24,1), opacity .5s ease; }
@media (min-width: 1024px) { .jt-stage { --wide: 60cqw; --side: min(41cqw, 120cqh); } }
.jt-big { --wide: 100cqw; --side: 100cqw; }
@media (prefers-reduced-motion: reduce) { .jt-glow, .jt-text, .jt-run, .jt-now { animation: none; } .jt-ring, .jt-stop { transition: none; } .jt-card { transition: none; } }
`;

/** Photos come at the size they are shown, so a long tour stays quick. */
const large = (src: string) => cloudinaryPreviewUrl(src, "100vw", "");
const small = (src: string) => cloudinaryPreviewUrl(src, "120px", "object-cover");

export default function PhotoTour({ name, chapters, start, autoPlay = true, onClose, action }: {
  name: string;
  chapters: PhotoChapter[];
  start: number;
  /** Off when someone chose one photo, so it stays until they move on. */
  autoPlay?: boolean;
  onClose: () => void;
  action?: { label: string; onClick: () => void };
}) {
  const stops = useMemo(() => {
    let first = 0;
    return chapters.map((chapter) => {
      const stop = { ...chapter, first };
      first += chapter.photos.length;
      return stop;
    });
  }, [chapters]);
  const photos = useMemo(() => chapters.flatMap((chapter) => chapter.photos), [chapters]);
  const total = photos.length;

  const [at, setAt] = useState(Math.min(Math.max(0, start), Math.max(0, total - 1)));
  const [playing, setPlaying] = useState(false);
  // Each photo's own width to height, known once it has loaded.
  const [shapes, setShapes] = useState<Record<string, number>>({});
  // One photo as large as the screen allows, for reading a poster or a detail.
  const [big, setBig] = useState(false);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const root = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const src = photos[at];
  const stopIndex = Math.max(0, stops.findIndex((stop) => at >= stop.first && at < stop.first + stop.photos.length));
  const stop = stops[stopIndex];
  /** The route: the groups, or the photos themselves when they are all one group. */
  const single = stops.length === 1;
  const line = single ? photos.map((photo, first) => ({ key: photo, label: "", cover: photo, first })) : stops.map(({ key, label, photos: own, first }) => ({ key, label, cover: own[0]!, first }));
  const lineAt = single ? at : stopIndex;
  /** The ring has one piece per photo in the stop, or one long piece when there are too many to tell apart. */
  const count = single ? 1 : stop?.photos.length ?? 1, place = single || !stop ? 0 : at - stop.first;
  const split = count <= 14, pieces = split ? count : 1, gap = pieces > 1 ? (pieces * 9) / 188.5 : 0;

  const go = useCallback((next: number) => { setPlaying(false); setAt((next + total) % total); }, [total]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const page = document.documentElement;
    const overflow = [page.style.overflow, document.body.style.overflow];
    page.style.overflow = document.body.style.overflow = "hidden";
    root.current?.focus();
    if (autoPlay && total > 1 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(true);
    return () => { [page.style.overflow, document.body.style.overflow] = overflow; before?.focus?.(); };
  }, [autoPlay, total]);

  useEffect(() => {
    if (!playing || total < 2) return;
    // Stops at the last photo instead of going round forever.
    const timer = window.setTimeout(() => { if (at >= total - 1) setPlaying(false); else setAt(at + 1); }, SECONDS * 1000);
    return () => window.clearTimeout(timer);
  }, [at, playing, total]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); if (big) setBig(false); else onClose(); }
      else if (event.key === "ArrowRight") go(at + 1);
      else if (event.key === "ArrowLeft") go(at - 1);
      else if (event.key === "Tab" && root.current) {
        // Keep the keyboard inside the tour while it covers the page.
        const items = Array.from(root.current.querySelectorAll<HTMLElement>("button")).filter((el) => el.offsetParent !== null);
        const first = items[0], last = items[items.length - 1];
        if (!first || !last) return;
        if (event.shiftKey && (document.activeElement === first || document.activeElement === root.current)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, big, go, onClose]);

  // With many stops the route is wider than a phone: keep the current one in the middle.
  const route = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = route.current, here = list?.firstElementChild?.children[lineAt] as HTMLElement | undefined;
    if (!list || !here || list.scrollWidth <= list.clientWidth) return;
    list.scrollTo({ left: here.offsetLeft - (list.clientWidth - here.offsetWidth) / 2, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [lineAt, big]);

  if (!stop || !src) return null;

  const play = () => { if (!playing && at >= total - 1) setAt(0); setPlaying(!playing); };
  const round = "grid h-11 w-11 shrink-0 place-items-center rounded-full border border-solid border-white/20 bg-white/10 text-white hover:bg-white/20";

  return (
    <div ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Photo tour of ${name}`} className="jt fixed inset-0 z-[2147483647] flex flex-col overflow-hidden bg-[#06110e] text-white outline-none" style={{ isolation: "isolate" }}>
      <style>{CSS}</style>
      {/* The photo's own colours light the room. */}
      {broken[src] ? null : <div key={`glow-${at}`} aria-hidden className="jt-glow pointer-events-none absolute -inset-16 -z-10 opacity-40 blur-3xl"><Image src={small(src)} alt="" fill sizes="50vw" className="object-cover" unoptimized /></div>}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[#06110e]/80" />

      <header className="flex items-center gap-3 px-4 py-3 sm:px-6">
        <p className="m-0 min-w-0 flex-1 truncate text-sm font-semibold">{name}</p>
        {action ? <button type="button" onClick={action.onClick} className="h-10 shrink-0 rounded-full border-0 bg-white px-4 text-[13px] font-bold text-[#02665e] hover:bg-emerald-50">{action.label}</button> : null}
        <button type="button" onClick={onClose} aria-label="Close photo tour" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-solid border-white/20 bg-white/10 text-white hover:bg-white/20"><X className="h-4 w-4" aria-hidden /></button>
      </header>

      <div className="flex min-h-0 w-full flex-1 flex-col gap-4 pb-4 sm:gap-5 sm:pb-6">
        {big ? null : <div key={stop.key} className="jt-text px-4 text-center sm:px-6">
          <h2 className="m-0 text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl">{stop.label}</h2>
          {stop.facts.length ? <ul className="m-0 mt-1.5 flex list-none flex-wrap justify-center gap-x-5 gap-y-0.5 p-0 text-sm text-emerald-50">{stop.facts.map((fact) => <li key={fact}>{fact}</li>)}</ul> : null}
        </div>}

        {/* The deck */}
        <div className={`jt-stage relative min-h-0 flex-1 overflow-hidden ${big ? "jt-big" : ""}`}
          onTouchStart={(event) => { const t = event.changedTouches[0]; touch.current = { x: t.clientX, y: t.clientY }; }}
          onTouchEnd={(event) => {
            const from = touch.current, t = event.changedTouches[0];
            touch.current = null;
            if (from && total > 1 && Math.abs(t.clientX - from.x) > 45 && Math.abs(t.clientX - from.x) > Math.abs(t.clientY - from.y)) go(at + (t.clientX < from.x ? 1 : -1));
          }}>
          {photos.map((photo, index) => {
            const step = index - at;
            // Two away stay ready but unseen, so a photo always slides in instead of popping up.
            if (Math.abs(step) > 2) return null;
            const here = step === 0;
            const side = Math.abs(step) === 1;
            const style = { "--shape": shapes[photo] ?? 1.5, "--step": step, "--size": here ? 1 : 0.68, "--show": here ? 1 : side && !big ? 0.45 : 0, "--level": 3 - Math.abs(step) } as CSSProperties;
            const group = stops.find((item) => index >= item.first && index < item.first + item.photos.length) ?? stop;
            return (
              <button key={photo} type="button" className="jt-card" style={style} tabIndex={here ? 0 : -1} aria-hidden={here ? undefined : true}
                aria-label={here ? (big ? "Make the photo smaller" : "Make the photo larger") : undefined}
                onClick={() => { if (here) { setPlaying(false); setBig(!big); } else go(index); }}>
                {broken[photo]
                  ? <span className="absolute inset-0 grid place-items-center text-sm text-white/80"><span className="text-center"><ImageOff className="mx-auto mb-2 block h-6 w-6" aria-hidden />This photo cannot be shown</span></span>
                  : <Image src={large(photo)} alt={here ? `${name}, ${group.label.toLowerCase()}, photo ${index - group.first + 1} of ${group.photos.length}` : ""} fill sizes="(min-width: 1024px) 60vw, 84vw" className="object-contain" unoptimized priority={here}
                      onError={() => setBroken((all) => ({ ...all, [photo]: true }))}
                      onLoad={(event) => {
                        const { naturalWidth, naturalHeight } = event.currentTarget;
                        if (naturalWidth && naturalHeight) setShapes((all) => ({ ...all, [photo]: naturalWidth / naturalHeight }));
                      }} />}
              </button>
            );
          })}
        </div>

        {/* Controls stand under the photo, never on it */}
        {total > 1 ? <div className="mx-auto flex w-full max-w-md items-center gap-3 px-4">
          <button type="button" onClick={() => go(at - 1)} aria-label="Previous photo" className={round}><ChevronLeft className="h-5 w-5" aria-hidden /></button>
          <p role="status" className="m-0 min-w-0 flex-1 text-center text-sm tabular-nums text-white"><span className="sr-only">{stop.label}, photo </span>{single ? at + 1 : place + 1} of {single ? total : count}</p>
          <button type="button" onClick={play} aria-label={playing ? "Pause the tour" : "Play the tour"} className={round}>{playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}</button>
          <button type="button" onClick={() => go(at + 1)} aria-label="Next photo" className={round}><ChevronRight className="h-5 w-5" aria-hidden /></button>
        </div> : null}

        {/* The route */}
        {line.length > 1 && !big ? <div ref={route} className="jt-route relative w-full overflow-x-auto px-2">
          <ol aria-label="Stops on this tour" className="relative isolate mx-auto my-0 flex list-none px-0 pb-1 pt-3" style={{ minWidth: line.length * (single ? 68 : 88), maxWidth: single ? `min(60rem, ${line.length * 6}rem)` : `max(42rem, ${line.length * 6.5}rem)` }}>
            {line.map((item, n) => { const here = n === lineAt, passed = n < lineAt, last = n === line.length - 1; return (
              <li key={item.key} className="relative min-w-0 flex-1 basis-0">
                {last ? null : <span aria-hidden className="absolute left-1/2 top-[21px] z-0 h-0.5 w-full overflow-hidden bg-white/20"><span className={`block h-full origin-left bg-emerald-300 transition-transform duration-500 motion-reduce:transition-none ${passed ? "scale-x-100" : "scale-x-0"}`} /></span>}
                <button type="button" onClick={() => go(item.first)} aria-current={here ? "step" : undefined} aria-label={single ? `Photo ${n + 1} of ${total}` : undefined} className="relative z-20 flex w-full min-w-0 flex-col items-center border-0 bg-transparent p-0 text-center text-white">
                  <span className={`jt-stop relative block h-11 w-11 shrink-0 overflow-hidden rounded-full bg-[#06110e] ${here ? "scale-[1.16]" : passed ? "scale-90" : "scale-90 brightness-[.6]"}`}>
                    {broken[item.cover] ? null : <Image src={small(item.cover)} alt="" fill sizes="52px" className="object-cover" unoptimized />}
                    {/* Inside the ring is the photo in view, not only the stop's first one. */}
                    {here && src !== item.cover && !broken[src] ? <Image key={src} src={small(src)} alt="" fill sizes="52px" className="jt-now object-cover" unoptimized /> : null}
                  </span>
                  {item.label ? <span className={`mt-3.5 block w-full truncate px-1 text-[12px] leading-tight transition-colors sm:text-[13px] ${here ? "font-bold text-white" : "font-medium text-white/65"}`}>{item.label}</span> : <span className="block h-3" />}
                </button>
              </li>
            ); })}
            <li role="presentation" aria-hidden className="jt-ring pointer-events-none absolute top-0 z-10 -ml-[34px] h-[68px] w-[68px]" style={{ left: `${((lineAt + 0.5) / line.length) * 100}%` }}>
              <svg viewBox="0 0 68 68" className="block h-full w-full" style={{ "--pieces": pieces } as CSSProperties}>
                <circle cx="34" cy="34" r="33" fill="#06110e" />
                <g fill="none" strokeWidth="3" strokeLinecap="round" transform="rotate(-90 34 34)">
                  {Array.from({ length: pieces }, (_, k) => {
                    const length = split ? 1 - gap : (place + 1) / count;
                    const shape = { cx: 34, cy: 34, r: 30, pathLength: pieces, strokeDashoffset: -(k + gap / 2) };
                    return <g key={k}>
                      <circle {...shape} stroke="#fff" strokeOpacity=".22" strokeDasharray={`${1 - gap} ${pieces}`} />
                      {split && k > place ? null : <circle key={k === place ? `${at}-${playing}` : "seen"} {...shape} stroke={k === place ? "#6ee7b7" : "#fff"} strokeDasharray={`${length} ${pieces}`} className={split && k === place && playing ? "jt-run" : undefined} />}
                    </g>;
                  })}
                </g>
              </svg>
            </li>
          </ol>
        </div> : null}
      </div>
    </div>
  );
}
