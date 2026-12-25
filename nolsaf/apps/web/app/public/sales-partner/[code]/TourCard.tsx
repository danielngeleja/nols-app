"use client";

/**
 * A tour, told by its photos: they run behind the whole card and everything
 * else stands on them. The round stops are the photo tour's own, the ring
 * around the one in view fills for as long as that photo stays.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Compass, MapPin, Pause, Play } from "lucide-react";
import { cloudinaryPreviewUrl } from "@/components/PropertyPhotoGrid";
import { tourLength, tourName, tourStops } from "@/lib/tourCardText";

/** `photos` is missing on answers kept from before the card moved. */
export type Tour = { key: string; title: string; operator: string; destination: string | null; category: string | null; duration: string | null; photo: string | null; photos?: string[]; pricePerPerson: number; currency: string; minPax: number; maxPax: number; href: string };

const SECONDS = 5;

export const TOUR_CARD_CSS = `
.tc, .tc * { box-sizing: border-box; }
.tc { position: relative; isolation: isolate; display: flex; flex-direction: column; justify-content: flex-end; height: 100%; min-height: 336px; overflow: hidden; border-radius: 10px; background: linear-gradient(135deg, #02665e, #053b35); color: #fff; }
.tc-open { position: absolute; inset: 0; z-index: 2; border-radius: inherit; }
.tc-open:focus-visible { outline: 3px solid #7fe0c8; outline-offset: -4px; }
.tc-reel { position: absolute; inset: 0; z-index: -2; overflow: hidden; }
.tc-shot { position: absolute; inset: 0; opacity: 0; transition: opacity 1.1s ease; }
.tc-shot[data-on] { opacity: 1; }
.tc-shot img, .tc-pic img { width: 100%; height: 100%; object-fit: cover; }
/* Each photo drifts its own way without ever starting over, so nothing jumps as one gives way to the next. */
.tc[data-live] .tc-move { animation: tc-drift ${SECONDS * 2.4}s ease-in-out infinite alternate; }
.tc-move { position: absolute; inset: 0; } .tc-shot:nth-child(2n) .tc-move { --x: 2.5%; --y: 1%; } .tc-shot:nth-child(3n) .tc-move { --x: -1%; --y: -2.5%; }
.tc[data-held] .tc-move, .tc[data-held] .tc-fill { animation-play-state: paused; }
.tc-shade { position: absolute; inset: 0; z-index: -1; background: linear-gradient(180deg, rgba(2,27,24,.42), transparent 26%, transparent 36%, rgba(2,27,24,.78) 66%, rgba(2,27,24,.94)); }
.tc-size { position: absolute; left: 14px; top: 14px; display: flex; max-width: calc(100% - 76px); margin: 0; padding: 0; list-style: none; border-radius: 6px; background: #fff; font-size: 12.5px; line-height: 1; color: #3f5650; white-space: nowrap; }
.tc-size li { padding: 8px 10px; overflow: hidden; text-overflow: ellipsis; } .tc-size li + li { border-left: 1px solid #dbe6e2; } .tc-size b { font-size: 14px; font-weight: 700; color: #02665e; }
.tc-stops { position: absolute; right: 12px; top: 12px; z-index: 3; display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
.tc-stops li { position: relative; } .tc-stops li + li::before { content: ""; position: absolute; left: 50%; top: -11px; width: 2px; height: 12px; margin-left: -1px; background: rgba(255,255,255,.75); }
.tc-stops button { position: relative; display: grid; place-items: center; width: 38px; height: 38px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: #fff; cursor: pointer; }
.tc-stops button:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }
.tc-pic { position: relative; display: block; width: 28px; height: 28px; overflow: hidden; border-radius: 50%; background: #053b35; box-shadow: 0 0 0 2px rgba(255,255,255,.8); transition: transform .4s cubic-bezier(.22,.8,.24,1), box-shadow .3s; }
.tc-stops button:hover .tc-pic { transform: scale(1.08); }
.tc-stops [aria-current] .tc-pic { box-shadow: none; }
.tc-sign { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(2,27,24,.5); opacity: 0; transition: opacity .2s; } .tc-stops button:hover .tc-sign, .tc-stops button:focus-visible .tc-sign, .tc-sign[data-held] { opacity: 1; }
.tc-ring { position: absolute; inset: 0; width: 38px; height: 38px; transform: rotate(-90deg); }
.tc-fill { stroke-dasharray: 100 100; } .tc[data-live] .tc-fill { animation: tc-fill ${SECONDS}s linear both; }
.tc-body { padding: 0 16px 15px; }
.tc-name { margin: 0; font-size: 19px; font-weight: 700; line-height: 1.25; letter-spacing: -.01em; color: #fff; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.tc-stops ~ .tc-body .tc-name { padding-right: 46px; }
.tc-place { display: flex; align-items: center; gap: 6px; margin: 6px 0 0; font-size: 13px; line-height: 1.35; color: #dff3ec; } .tc-place svg { flex: none; width: 15px; height: 15px; color: #7fe0c8; }
.tc-route { display: flex; margin: 11px 0 0; padding: 0; list-style: none; }
.tc-route li { position: relative; flex: 1; min-width: 0; padding: 16px 8px 0 0; font-size: 12.5px; font-weight: 600; line-height: 1.3; color: #eaf7f3; } .tc-route li:last-child { flex: none; max-width: 45%; padding-right: 0; }
.tc-route li > span:last-child { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.tc-dot { position: absolute; left: 0; top: 0; width: 11px; height: 11px; border: 2.5px solid #7fe0c8; border-radius: 50%; } .tc-route li:last-child .tc-dot { background: #7fe0c8; }
.tc-line { position: absolute; left: 13px; right: 2px; top: 4.5px; height: 2px; background: rgba(127,224,200,.65); transform-origin: left; }
.tc[data-live] .tc-line { animation: tc-line .4s ease calc(.25s + var(--n) * .3s) backwards; }
.tc[data-live] .tc-dot { animation: tc-stop .25s ease calc(.15s + var(--n) * .3s) backwards; }
.tc-pay { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 13px; padding-top: 12px; border-top: 1px solid rgba(255,255,255,.24); }
.tc-pay > span:first-child { min-width: 0; }
.tc-price { display: block; font-size: 12.5px; line-height: 1.3; color: #dff3ec; } .tc-price b { font-size: 19px; font-weight: 700; letter-spacing: -.01em; color: #fff; }
.tc-by { display: flex; align-items: center; gap: 5px; min-width: 0; margin-top: 2px; font-size: 12.5px; line-height: 1.35; color: #dff3ec; } .tc-by svg { flex: none; width: 16px; height: 16px; fill: #7fe0c8; color: #053b35; } .tc-by > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tc-go { flex: none; display: inline-flex; align-items: center; gap: 6px; padding: 10px 14px; border-radius: 6px; background: #fff; font-size: 13.5px; font-weight: 650; line-height: 1.2; color: #02665e; } .tc-go svg { width: 16px; height: 16px; transition: transform .25s ease; } .tc:hover .tc-go svg { transform: translateX(3px); }
@keyframes tc-drift { from { transform: scale(1.03); } to { transform: scale(1.14) translate(var(--x, -2.5%), var(--y, 1.5%)); } }
@keyframes tc-fill { from { stroke-dashoffset: 100; } to { stroke-dashoffset: 0; } }
@keyframes tc-line { from { transform: scaleX(0); } }
@keyframes tc-stop { from { opacity: 0; transform: scale(.4); } }
@media (prefers-reduced-motion: reduce) { .tc, .tc * { animation: none !important; transition: none !important; } }
`;

/** Stops shown before the rest are counted. */
const SHOWN = 4;

export default function TourCard({ tour, href, price, onOpen }: { tour: Tour; href: string; price: string; onOpen: () => void }) {
  const [broken, setBroken] = useState<string[]>([]);
  const photos = useMemo(() => [...new Set(tour.photos?.length ? tour.photos : tour.photo ? [tour.photo] : [])].filter((src) => !broken.includes(src)), [tour.photo, tour.photos, broken]);
  const total = photos.length, many = total > 1;
  const card = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  // How far the photos have been asked for: always one ahead, never all at once.
  const [reach, setReach] = useState(1);
  const [inView, setInView] = useState(false);
  const [held, setHeld] = useState(false);
  const [still, setStill] = useState(false);
  const at = total ? step % total : 0;
  const running = many && inView && !held && !still;

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setStill(true); setHeld(true); }
    if (!card.current) return;
    const watch = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.4 });
    watch.observe(card.current);
    return () => watch.disconnect();
  }, []);
  const show = (n: number) => { setStep(n); setReach((far) => Math.max(far, n + 1)); };
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => { setStep(at + 1); setReach((far) => Math.max(far, at + 2)); }, SECONDS * 1000);
    return () => window.clearTimeout(timer);
  }, [at, running]);

  const length = tourLength(tour.duration);
  const stops = tourStops(tour.destination);
  const shown = stops.length > SHOWN ? stops.slice(0, SHOWN - 1) : stops;
  const rest = stops.length - shown.length;
  const line = rest ? [...shown, `+${rest} more`] : shown;
  const name = tourName(tour.title);

  return (
    <article ref={card} className="tc" data-live={inView && !still ? true : undefined} data-held={held ? true : undefined}>
      {total ? (
        <span aria-hidden className="tc-reel">
          {photos.map((src, n) => (
            <span key={src} className="tc-shot" data-on={n === at ? true : undefined}>
              {n === at || (inView && n <= reach) ? <span className="tc-move"><Image src={src} alt="" fill sizes="(min-width: 768px) 560px, 100vw" unoptimized={!src.includes("res.cloudinary.com")} onError={() => setBroken((all) => [...all, src])} /></span> : null}
            </span>
          ))}
        </span>
      ) : <Compass className="absolute left-1/2 top-[34%] -z-[1] h-9 w-9 -translate-x-1/2 -translate-y-1/2 text-white/60" aria-hidden />}
      <span aria-hidden className="tc-shade" />
      <Link href={href} onClick={onOpen} className="tc-open" aria-label={`See tour: ${name}`} />

      {length || tour.duration || tour.maxPax > 1 ? (
        <ul className="tc-size">
          {length ? <li><b>{length.days}</b> {length.days === 1 ? "day" : "days"}{length.nights ? <>, <b>{length.nights}</b> {length.nights === 1 ? "night" : "nights"}</> : null}</li> : tour.duration ? <li>{tour.duration}</li> : null}
          {tour.maxPax > 1 ? <li>{tour.maxPax > tour.minPax ? <><b>{tour.minPax}</b> to </> : null}<b>{tour.maxPax}</b> people</li> : null}
        </ul>
      ) : null}

      {many ? (
        <ol className="tc-stops" aria-label={`Photos of ${name}`}>
          {photos.map((src, n) => {
            const here = n === at, Sign = held ? Play : Pause;
            return (
              <li key={src}>
                <button type="button" aria-current={here ? "step" : undefined} aria-label={here && !still ? (held ? "Play the photos" : "Pause the photos") : `Photo ${n + 1} of ${total}`} onClick={() => { if (!here) show(n); else if (!still) setHeld(!held); }}>
                  {here ? <svg className="tc-ring" viewBox="0 0 38 38" fill="none" strokeWidth="3" aria-hidden><circle cx="19" cy="19" r="17" stroke="#fff" strokeOpacity=".45" /><circle key={`${at}-${inView}`} className="tc-fill" cx="19" cy="19" r="17" pathLength={100} stroke="#7fe0c8" strokeLinecap="round" /></svg> : null}
                  <span className="tc-pic"><Image src={cloudinaryPreviewUrl(src, "120px", "object-cover")} alt="" fill sizes="28px" unoptimized onError={() => setBroken((all) => [...all, src])} />{here && !still ? <span className="tc-sign" data-held={held ? true : undefined}><Sign width={12} height={12} fill="currentColor" aria-hidden /></span> : null}</span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : null}

      <div className="tc-body">
        <div className="min-w-0">
          <h3 className="tc-name">{name}</h3>
          {line.length > 1 ? (
            <ol aria-label="Route" className="tc-route">
              {line.map((stop, n) => <li key={stop} style={{ "--n": n } as CSSProperties}>{n < line.length - 1 ? <span aria-hidden className="tc-line" /> : null}<span aria-hidden className="tc-dot" /><span>{stop}</span></li>)}
            </ol>
          ) : line.length ? <p className="tc-place"><MapPin aria-hidden />{line[0]}</p> : null}
        </div>
        <div className="tc-pay">
          <span>
            <span className="tc-price"><b>{price}</b> per person</span>
            <span className="tc-by"><BadgeCheck aria-hidden /><span><span className="sr-only">Verified operator: </span>{tour.operator}</span></span>
          </span>
          <span className="tc-go" aria-hidden>See tour<ArrowRight /></span>
        </div>
      </div>
    </article>
  );
}
