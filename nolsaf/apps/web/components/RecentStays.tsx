"use client";

/**
 * The way back to stays the visitor already opened: low tiles, photo first, that
 * share the full width on a computer and slide on a phone. Each price is checked
 * again; a lower one shows in amber and says so, and a stay that is no
 * longer listed quietly leaves.
 */
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { ArrowDown, History, ImageIcon, X } from "lucide-react";
import { PriceDisplay } from "./PriceDisplay";
import { formatMoney } from "@/lib/money";
import { calculatePriceWithCommission } from "@/lib/priceUtils";
import { propertyDetailHref } from "@/lib/propertyNavigation";
import { forgetAllStays, forgetStay, readRecentStays, sinceText, toRecentStay, type RecentStay } from "@/lib/recentStays";

const CSS = `
.rs, .rs * { box-sizing: border-box; }
.rs-row { display: grid; margin-inline: 0; padding-inline: 0; grid-template-columns: repeat(var(--n), minmax(0, 400px)); gap: 14px; }
.rs-stay { position: relative; animation: rs-in .4s cubic-bezier(.22,.8,.24,1) calc(var(--k) * .06s) backwards; }
.rs-tile { display: grid; grid-template-columns: 116px minmax(0, 1fr); height: 92px; overflow: hidden; border: 1px solid #c6ddd5; border-radius: 12px; background: #fff; color: #063f3a; text-decoration: none; transition: border-color .2s ease, box-shadow .2s ease; }
.rs-tile:focus-visible { outline: 2px solid #02665e; outline-offset: 2px; }
.rs-photo { position: relative; display: grid; place-items: center; overflow: hidden; background: #eef8f5; color: #7b8d87; }
.rs-words { display: grid; align-content: center; gap: 3px; min-width: 0; padding: 0 14px; }
.rs-words > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rs-name { font-size: 14.5px; font-weight: 600; line-height: 1.3; }
.rs-place { color: #566b65; font-size: 12px; line-height: 1.3; }
.rs-price { margin-top: 3px; color: #02665e; font-size: 14px; font-weight: 700; line-height: 1.3; font-variant-numeric: tabular-nums; }
.rs-price small { color: #566b65; font-size: 12px; font-weight: 400; }
.rs-price[data-lower] { color: #b45309; }
@media (max-width: 1279.98px) {
  /* Slides, and the next tile always shows a part of itself. */
  .rs-row { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: 266px; gap: 10px; margin-inline: -8px; padding-inline: 8px; scroll-padding-inline: 8px; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x proximity; scrollbar-width: none; }
  .rs-row::-webkit-scrollbar { display: none; }
  .rs-stay { scroll-snap-align: start; }
  .rs-tile { grid-template-columns: 84px minmax(0, 1fr); height: 80px; }
  .rs-words { padding: 0 11px; }
  .rs-name, .rs-price { font-size: 13.5px; }
}
@keyframes rs-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.rs-photo img { transition: transform .5s cubic-bezier(.22,.8,.24,1), opacity .45s ease; }
.rs-second { opacity: 0; }
.rs-remove { opacity: 0; transition: opacity .2s ease; pointer-events: none; }
.rs-remove:focus-visible { opacity: 1; pointer-events: auto; }
@media (hover: hover) {
  .rs-tile:hover { border-color: #02665e; box-shadow: 0 6px 18px -10px rgba(2,102,94,.45); }
  .rs-stay:hover .rs-photo img { transform: scale(1.05); }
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
      <div className="flex items-center justify-between gap-3">
        <h2 id="recent-stays-title" className="m-0 inline-flex items-center gap-2 text-[16px] font-semibold leading-tight text-[#063f3a]"><History className="h-[18px] w-[18px] text-[#02665e]" aria-hidden />Recently viewed</h2>
        <button type="button" aria-label="Clear recently viewed stays" onClick={() => setStays(forgetAllStays())} className="min-h-8 flex-none cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-slate-600 [font-family:inherit] hover:text-[#02665e] hover:underline">Clear</button>
      </div>
      <ul className="rs-row mb-0 mt-2 list-none pb-1 pt-0" style={{ "--n": stays.length } as CSSProperties}>
        {stays.map((old, k) => {
          const stay = latest[old.slug] ?? old;
          const price = total(stay), before = total(old);
          const lower = stay !== old && stay.per === old.per && stay.currency === old.currency && price != null && before != null && Math.round(price) < Math.round(before);
          const seen = sinceText(old.at, now);
          const detail = propertyDetailHref(stay.slug, resultsHref);
          return (
            <li key={old.slug} style={{ "--k": k } as CSSProperties} className="rs-stay">
              <Link href={stay.per === "month" ? `${detail}${detail.includes("?") ? "&" : "?"}rental=long-stay` : detail} title={[stay.title, stay.place, seen && `Viewed ${seen}`].filter(Boolean).join("\n")} className="rs-tile">
                <span className="rs-photo">
                  {stay.photos.length ? stay.photos.map((url, n) => <Image key={url} src={url} alt="" fill sizes="116px" unoptimized={/cloudinary/i.test(url)} className={`object-cover ${n ? "rs-second" : ""}`} />) : <ImageIcon className="h-6 w-6" aria-hidden />}
                </span>
                <span className="rs-words">
                  <span className="rs-name">{stay.title}</span>
                  {stay.place ? <span className="rs-place">{stay.place}</span> : null}
                  <span className="rs-price" data-lower={lower || undefined}>
                    {lower ? <ArrowDown role="img" aria-label="Lower price than when you looked" className="mr-1 inline h-3.5 w-3.5 align-[-2px] [stroke-width:3]" /> : null}
                    {price == null ? "On request" : stay.per === "month" ? formatMoney(price, stay.currency) : <PriceDisplay amountTzs={price} showNote={false} />}
                    {price == null ? null : <small> a {stay.per}</small>}
                  </span>
                </span>
              </Link>
              <button type="button" aria-label={`Remove ${stay.title}`} onClick={() => setStays(forgetStay(old.slug))} className="rs-remove absolute right-1.5 top-1.5 grid h-7 w-7 cursor-pointer place-items-center rounded-full border border-solid border-slate-200 bg-white p-0 text-slate-600 shadow-sm hover:text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#02665e]"><X className="h-3.5 w-3.5" aria-hidden /></button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
