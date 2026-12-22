"use client";

/**
 * The way back to stays the visitor already opened: a light row of round photos,
 * small enough that the results stay in view on a phone. Each price is checked
 * again; a lower one turns the ring amber and says so, and a stay that is no
 * longer listed quietly leaves.
 */
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { ImageIcon, X } from "lucide-react";
import { PriceDisplay } from "./PriceDisplay";
import { formatMoney } from "@/lib/money";
import { calculatePriceWithCommission } from "@/lib/priceUtils";
import { propertyDetailHref } from "@/lib/propertyNavigation";
import { forgetAllStays, forgetStay, readRecentStays, sinceText, toRecentStay, type RecentStay } from "@/lib/recentStays";

const CSS = `
.rs, .rs * { box-sizing: border-box; }
.rs-row { scrollbar-width: none; }
.rs-row::-webkit-scrollbar { display: none; }
@keyframes rs-in { from { opacity: 0; transform: translateY(10px) scale(.94); } to { opacity: 1; transform: none; } }
@keyframes rs-draw { from { stroke-dashoffset: 100; } to { stroke-dashoffset: 0; } }
.rs-stay { animation: rs-in .45s cubic-bezier(.22,.8,.24,1) calc(var(--k) * .08s) backwards; }
.rs-ring { stroke-dasharray: 100; animation: rs-draw .9s cubic-bezier(.4,0,.2,1) calc(.2s + var(--k) * .08s) backwards; transition: stroke .4s ease; }
.rs-photo img { transition: transform .5s cubic-bezier(.22,.8,.24,1), opacity .45s ease; }
.rs-second { opacity: 0; }
.rs-remove { opacity: 0; transition: opacity .2s ease; pointer-events: none; }
.rs-remove:focus-visible { opacity: 1; pointer-events: auto; }
@media (hover: hover) {
  .rs-stay:hover .rs-photo img { transform: scale(1.08); }
  .rs-stay:hover .rs-second { opacity: 1; }
  .rs-stay:hover .rs-remove { opacity: 1; pointer-events: auto; }
}
@media (prefers-reduced-motion: reduce) { .rs * , .rs-stay { animation: none !important; transition: none !important; } }
`;

/** Checked prices are kept for a few minutes, so paging through results does not ask again. */
const FRESH_MS = 5 * 60_000;
const checked = new Map<string, { at: number; stay: RecentStay | null }>();

async function checkStay(old: RecentStay): Promise<RecentStay | null | undefined> {
  const key = `${old.slug}:${old.per}`, known = checked.get(key);
  if (known && Date.now() - known.at < FRESH_MS) return known.stay;
  try {
    const res = await fetch(`/api/public/properties/${encodeURIComponent(old.slug)}`);
    if (!res.ok && res.status !== 404) return undefined;
    const stay = res.status === 404 ? null : toRecentStay((await res.json())?.property, old.per === "month");
    checked.set(key, { at: Date.now(), stay });
    return stay;
  } catch { return undefined; }
}

export default function RecentStays({ systemCommission, resultsHref }: { systemCommission: number; resultsHref?: string }) {
  const [stays, setStays] = useState<RecentStay[]>([]);
  const [now, setNow] = useState(0);
  const [latest, setLatest] = useState<Record<string, RecentStay>>({});

  useEffect(() => {
    let mounted = true;
    const saved = readRecentStays();
    setStays(saved);
    setNow(Date.now());
    saved.forEach(async (old) => {
      const stay = await checkStay(old);
      if (!mounted || stay === undefined) return;
      if (stay === null) setStays(forgetStay(old.slug));
      else setLatest((all) => ({ ...all, [old.slug]: stay }));
    });
    return () => { mounted = false; };
  }, []);

  if (!stays.length) return null;
  const total = (row: RecentStay) => row.price == null ? null : row.per === "month" ? row.price : calculatePriceWithCommission(row.price, row.commission ?? systemCommission);

  return (
    <section aria-labelledby="recent-stays-title" className="rs mt-3 min-w-0">
      <style>{CSS}</style>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="recent-stays-title" className="m-0 text-[17px] font-bold leading-tight tracking-tight text-slate-950">Recently viewed</h2>
        <button type="button" aria-label="Clear recently viewed stays" onClick={() => setStays(forgetAllStays())} className="min-h-8 flex-none cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-slate-600 [font-family:inherit] hover:text-[#02665e] hover:underline">Clear</button>
      </div>
      <ul className="rs-row m-0 -mx-2 mt-1.5 flex list-none snap-x scroll-px-2 gap-2 overflow-x-auto overscroll-x-contain px-2 pb-1 pt-0.5 sm:mx-0 sm:mt-2 sm:pt-1 sm:scroll-px-0 sm:gap-5 sm:px-0">
        {stays.map((old, k) => {
          const stay = latest[old.slug] ?? old;
          const price = total(stay), before = total(old);
          const lower = stay !== old && stay.per === old.per && stay.currency === old.currency && price != null && before != null && Math.round(price) < Math.round(before);
          const seen = sinceText(old.at, now);
          const detail = propertyDetailHref(stay.slug, resultsHref);
          return (
            <li key={old.slug} style={{ "--k": k } as CSSProperties} className="rs-stay relative w-20 flex-none snap-start sm:w-[116px]">
              <Link href={stay.per === "month" ? `${detail}${detail.includes("?") ? "&" : "?"}rental=long-stay` : detail} title={[stay.title, stay.place, seen && `Viewed ${seen}`].filter(Boolean).join("\n")} className="group block rounded-xl text-center text-slate-950 no-underline hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#02665e]">
                <span className="relative mx-auto block aspect-square w-16 sm:w-[108px]">
                  <svg viewBox="0 0 108 108" aria-hidden className="absolute inset-0 h-full w-full -rotate-90"><circle cx="54" cy="54" r="52" fill="none" pathLength={100} stroke={lower ? "#d97706" : "#02665e"} className="rs-ring [stroke-width:3.6] sm:[stroke-width:2.5]" /></svg>
                  <span className="rs-photo absolute inset-[6.5%] grid place-items-center overflow-hidden rounded-full bg-slate-100 text-slate-400">
                    {stay.photos.length ? stay.photos.map((url, n) => <Image key={url} src={url} alt="" fill sizes="108px" unoptimized={/cloudinary/i.test(url)} className={`object-cover ${n ? "rs-second" : ""}`} />) : <ImageIcon className="h-6 w-6" aria-hidden />}
                  </span>
                </span>
                <span className="mt-1 block truncate text-[12px] font-bold leading-snug sm:mt-2 sm:text-[13px] group-hover:text-[#02665e]">{stay.title}</span>
                <span className="block text-[11.5px] leading-snug tabular-nums text-slate-600 sm:text-[12.5px]">
                  {price == null ? "On request" : stay.per === "month" ? <>{formatMoney(price, stay.currency)} <span className="whitespace-nowrap">a month</span></> : <PriceDisplay amountTzs={price} showNote={false} />}
                </span>
                {lower ? <span className="block text-[11.5px] font-bold leading-snug text-[#b45309] sm:text-[12.5px]">Lower price</span> : null}
              </Link>
              <button type="button" aria-label={`Remove ${stay.title}`} onClick={() => setStays(forgetStay(old.slug))} className="rs-remove absolute right-0 top-0 grid h-7 w-7 cursor-pointer place-items-center rounded-full border border-solid border-slate-200 bg-white p-0 text-slate-600 shadow-sm hover:text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#02665e]"><X className="h-3.5 w-3.5" aria-hidden /></button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
