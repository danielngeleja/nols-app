"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { motion } from "framer-motion";
import { ArrowRight, ArrowUpRight, Building2, CalendarCheck2, CircleCheck, Compass, FileText, MapPin, Search, ShieldCheck, Star, Users } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { readSalesPortfolioToken, saveSalesPortfolioToken } from "@/lib/salesPortfolioToken";

type CardPrice = { kind: "NIGHT"; amount: number; currency: string } | { kind: "MONTHLY"; amount: number; currency: string; deposit: number };
type Property = { pinned?: boolean; slug: string; title: string; type: string; location: string; city: string | null; regionName: string | null; district: string | null; ward: string | null; primaryImage: string | null; rentalMode: string; cardPrice: CardPrice | null; rating: { average: number; count: number } | null };
type Tour = { key: string; title: string; operator: string; destination: string | null; category: string | null; duration: string | null; photo: string | null; pricePerPerson: number; currency: string; minPax: number; maxPax: number; href: string };
type Portfolio = { partner: { name: string; note: string | null; verifyUrl: string | null }; properties: Property[]; total: number; pageSize: number; lines?: string[]; tours?: Tour[] };

function source(): string | undefined {
  const value = new URLSearchParams(window.location.search).get("channel")?.toLowerCase();
  if (value && ["instagram", "facebook", "whatsapp", "tiktok", "website", "search", "copy", "qr", "other"].includes(value)) return value;
  try {
    const referrer = new URL(document.referrer);
    const host = referrer.hostname.toLowerCase();
    if (!host || host === window.location.hostname) return undefined;
    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
    if (host === "instagram.com" || host.endsWith(".instagram.com")) return "instagram";
    if (host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.com") return "facebook";
    if (host === "whatsapp.com" || host.endsWith(".whatsapp.com")) return "whatsapp";
    if (/^(www\.)?(google|bing|yahoo|duckduckgo)\./.test(host)) return "search";
    if (host === "nolsaf.com" || host.endsWith(".nolsaf.com")) return undefined;
    return "website";
  } catch { return undefined; }
}

function money(value: number, currency: string): string {
  return `${currency === "TZS" ? "TSh" : currency} ${value.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
}

/** Capitalise each word (including after a hyphen, slash or bracket), the way place and stay names are written. */
function titleCase(value: string): string {
  return value.toLocaleLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (_match, lead: string, letter: string) => lead + letter.toLocaleUpperCase());
}

/** Place names with their standard spelling, whatever case or hyphens they were saved with. */
const PLACE_SPELLING: Array<[RegExp, string]> = [[/^dar[\s-]*es[\s-]*salaam$/i, "Dar es Salaam"]];
function placeName(value: string): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  const known = PLACE_SPELLING.find(([pattern]) => pattern.test(trimmed));
  return known ? known[1] : titleCase(trimmed);
}

function place(property: Property): string {
  const region = property.regionName?.trim() || property.city?.trim() || property.location.split(",")[0]?.trim() || "Tanzania";
  const area = property.ward?.trim() || property.district?.trim();
  const parts = area && area.toLocaleLowerCase() !== region.toLocaleLowerCase() ? [region, area] : [region];
  return parts.map(placeName).join(", ");
}

/** A name typed entirely in capitals reads as shouting; one with deliberate casing is left as the owner wrote it. */
function stayName(title: string): string {
  const letters = title.replace(/[^\p{L}]/gu, "");
  return letters.length > 3 && letters === letters.toLocaleUpperCase() ? titleCase(title) : title;
}

/** A single-stay share link (?stay=slug) opens the collection, records the visit, then shows that stay. */
function requestedStay(): string | null {
  const value = new URLSearchParams(window.location.search).get("stay");
  return value && /^[a-z0-9-]{1,220}$/i.test(value) ? value : null;
}

export default function SalesPartnerPublicPortfolio() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const [data, setData] = useState<Portfolio | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"ALL" | "NIGHTLY" | "LONG_STAY" | "TOURS">("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const openedCode = useRef("");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true); setError("");
      try {
        const encoded = encodeURIComponent(String(code || ""));
        const first = await apiClient.get<Portfolio>(`/api/public/sales-portfolios/${encoded}`);
        const pages = Math.ceil(first.data.total / first.data.pageSize);
        const rest = pages > 1 ? await Promise.all(Array.from({ length: pages - 1 }, (_, i) => apiClient.get<Portfolio>(`/api/public/sales-portfolios/${encoded}`, { params: { page: i + 2 } }))) : [];
        if (cancelled) return;
        const all = [first.data, ...rest.map((r) => r.data)].flatMap((r) => r.properties);
        const stay = requestedStay();
        // Only a stay that is in this collection; anything else just shows the collection.
        const target = stay && all.some((p) => p.slug === stay) ? stay : null;
        if (!target) setData({ ...first.data, properties: all });
        if (openedCode.current !== encoded) {
          openedCode.current = encoded;
          const visit = apiClient.post<{ token: string | null }>(`/api/public/sales-portfolios/${encoded}/open`, { token: readSalesPortfolioToken(), source: source() })
            .then((response) => { const value = response.data?.token || null; if (value) saveSalesPortfolioToken(value); if (!cancelled && value) setToken(value); return value; })
            .catch(() => null);
          if (target) {
            const value = await visit;
            if (!cancelled) { redirecting = true; router.replace(`/public/properties/${encodeURIComponent(target)}${value ? `?sdv=${value}` : ""}`); }
            return;
          }
        } else if (target) setData({ ...first.data, properties: all });
      } catch (cause: any) {
        if (!cancelled) setError(cause?.response?.status === 404 ? "This collection is unavailable right now." : "We couldn't load these stays. Please try again.");
      } finally { if (!cancelled && !redirecting) setLoading(false); }
    };
    let redirecting = false;
    void load();
    return () => { cancelled = true; };
  }, [code]);

  const shown = useMemo(() => (mode === "TOURS" ? [] : (data?.properties || [])).filter((p) =>
    (mode === "ALL" || p.rentalMode === mode) && `${p.title} ${p.location}`.toLowerCase().includes(query.trim().toLowerCase()),
  ), [data, mode, query]);
  const tours = useMemo(() => (mode === "ALL" || mode === "TOURS" ? (data?.tours || []) : []).filter((t) =>
    `${t.title} ${t.operator} ${t.destination || ""} ${t.category || ""}`.toLowerCase().includes(query.trim().toLowerCase()),
  ), [data, mode, query]);
  // Tabs follow what this partner sells: no "Monthly rentals" tab for a partner who never shows them.
  const tabs = useMemo(() => {
    const has = (m: string) => (data?.properties || []).some((p) => p.rentalMode === m);
    return ([["ALL", "All"], ["NIGHTLY", "Short stays"], ["LONG_STAY", "Monthly rentals"], ["TOURS", "Tours"]] as const)
      .filter(([value]) => value === "ALL" || (value === "TOURS" ? (data?.tours || []).length > 0 : has(value)));
  }, [data]);
  const onlyTours = Boolean(data && !data.properties.length && (data.tours || []).length);
  const withTours = Boolean(data && (data.tours || []).length);
  return <main className="min-h-screen bg-[#f6f4ef] pb-12 text-neutral-950">
    <div className="mx-auto max-w-6xl px-2 pt-2 sm:px-4 sm:pt-4">
      {loading && !data ? <div className="grid min-h-72 place-items-center"><span className="h-8 w-8 animate-spin rounded-full border-[3px] border-[#087667]/15 border-t-[#087667]" aria-label="Loading stays" /></div> : null}
      {error ? <div className="mx-auto max-w-xl py-20 text-center"><h1 className="m-0 text-2xl font-bold">Stays are unavailable</h1><p className="mt-3 text-sm text-slate-600">{error}</p><Link href="/public/properties" className="mt-4 inline-flex items-center gap-2 font-semibold text-[#075c50]">Explore all stays <ArrowRight className="h-4 w-4" /></Link></div> : null}
      {data ? <>
        <motion.section initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }} className="relative overflow-hidden rounded-[14px] bg-[#073f35] px-5 pb-6 pt-4 text-white shadow-[0_14px_38px_rgba(7,63,53,0.14)] sm:px-8 sm:pb-7 sm:pt-5">
          <div aria-hidden className="pointer-events-none absolute -right-20 -top-28 h-64 w-64 rounded-full border border-white/10" />
          <div className="relative flex items-center justify-between gap-3"><Link href="/public" className="inline-flex items-center gap-2 text-sm font-bold text-white no-underline"><Image src="/assets/NoLS2025-04.png" alt="" width={24} height={24} className="h-6 w-6 object-contain brightness-0 invert" />NoLSAF</Link><Link href="/public/properties" className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-100 no-underline hover:text-white">All stays <ArrowUpRight className="h-3.5 w-3.5" /></Link></div>
          <div className="relative mt-6 max-w-2xl"><p className="m-0 text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-200/75">Shared by {data.partner.name}</p><h1 className="m-0 mt-1.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">{onlyTours ? "Explore your next trip" : withTours ? "Stays and tours, picked for you" : "Explore your next stay"}</h1><p className="m-0 mt-2 text-sm leading-6 text-emerald-50/75">{withTours ? "Browse these places and trips, find the right fit, then book on NoLSAF." : "Browse these places, find the right fit, then book on NoLSAF."}</p>{data.partner.note ? <p className="m-0 mt-3 max-w-xl whitespace-pre-line border-0 border-l-2 border-solid border-emerald-200/50 pl-3 text-[13px] italic leading-5 text-emerald-50/90">{data.partner.note}</p> : null}</div>
          <div className="relative mt-5 border-0 border-t border-solid border-white/15">
            <span aria-hidden="true" className="pointer-events-none absolute left-[16.666%] right-[16.666%] top-[30px] h-px bg-gradient-to-r from-emerald-200/65 via-emerald-200/40 to-emerald-200/65" />
            <ol aria-label="How to book" className="relative m-0 grid list-none grid-cols-3 gap-0 p-0 pt-4">
              {([[onlyTours ? "Browse tours" : withTours ? "Browse" : "Browse stays", Search], ["View details", FileText], [onlyTours ? "Book your trip" : withTours ? "Book on NoLSAF" : "Book your stay", CalendarCheck2]] as const).map(([label, Icon]) => <li key={label} className="relative flex min-w-0 flex-col items-center gap-2 px-1 text-center"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-solid border-emerald-200/60 bg-[#073f35] text-emerald-100 shadow-[0_0_0_4px_#073f35]"><Icon className="h-3.5 w-3.5" aria-hidden="true" /></span><span className="text-[11px] font-semibold leading-4 text-emerald-50/85">{label}</span></li>)}
            </ol>
          </div>
        </motion.section>
        <div className="sticky top-2 z-20 mt-3 flex flex-col gap-2 rounded-xl border border-solid border-stone-200 bg-white/95 p-2.5 shadow-[0_8px_24px_rgba(38,35,28,0.07)] backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 gap-1 overflow-x-auto rounded-lg bg-stone-100 p-1" role="group" aria-label="What to show">{tabs.map(([value, label]) => <button key={value} type="button" onClick={() => setMode(value)} aria-pressed={mode === value} className={`inline-flex h-8 shrink-0 items-center rounded-md border-0 px-3 text-[12px] font-bold transition ${mode === value ? "bg-[#073f35] text-white shadow-sm" : "bg-transparent text-neutral-500 hover:bg-white hover:text-emerald-800"}`}>{label}</button>)}</div>
          <label className="relative block w-full sm:w-64"><Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" /><span className="sr-only">Search this collection</span><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={withTours ? "Search stays and tours" : "Search these stays"} className="box-border h-9 w-full rounded-lg border border-solid border-stone-200 bg-stone-50 pl-9 pr-3 text-[12.5px] text-neutral-900 outline-none transition focus:border-emerald-400 focus:bg-white focus:ring-2 focus:ring-emerald-500/10" /></label>
        </div>
        <div className="px-2 pt-5 sm:px-4">{mode !== "TOURS" && (data.properties.length || !withTours) ? <><p className="m-0 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-400">{shown.length} {shown.length === 1 ? "stay" : "stays"}</p>
        {shown.length ? <div className="mt-3 grid gap-3 md:grid-cols-2">
          {shown.map((p, index) => <motion.div key={p.slug} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, delay: Math.min(index, 6) * 0.025 }}>
            <Link href={`/public/properties/${encodeURIComponent(p.slug)}${token ? `?sdv=${token}` : ""}`} className="group grid h-full min-h-40 grid-cols-[minmax(0,1fr)_108px] overflow-hidden rounded-lg border border-solid border-stone-200 bg-white text-neutral-950 no-underline shadow-[0_5px_20px_rgba(38,35,28,0.04)] transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-[0_10px_28px_rgba(6,78,59,0.09)] sm:grid-cols-[minmax(0,1fr)_132px]">
              <div className="flex min-w-0 flex-col px-3 py-3 sm:px-4 sm:py-3.5">
                <p className="m-0 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-700">{p.rentalMode === "LONG_STAY" ? "Monthly rental" : p.type || "Stay"}{p.pinned ? <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[9px] normal-case tracking-normal text-amber-800">Recommended</span> : null}</p>
                <h3 className="m-0 mt-1 line-clamp-2 text-[15px] font-bold leading-5 text-neutral-950">{stayName(p.title)}</h3>
                <p className="m-0 mt-1 flex min-w-0 items-start gap-1 text-[12px] leading-4 text-neutral-500"><MapPin className="mt-0.5 h-3 w-3 shrink-0" /><span className="line-clamp-2 min-w-0">{place(p)}</span></p>
                {p.rating?.count ? <p className="m-0 mt-1 flex items-center gap-1 text-[11px] text-neutral-600" aria-label={`Rated ${p.rating.average.toFixed(1)} out of 5 from ${p.rating.count} ${p.rating.count === 1 ? "review" : "reviews"}`}><Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" /><strong className="tabular-nums text-neutral-900">{p.rating.average.toFixed(1)}</strong><span>({p.rating.count} {p.rating.count === 1 ? "review" : "reviews"})</span></p> : null}
                <div className="mt-auto min-w-0 border-0 border-t border-solid border-stone-100 pt-2.5">
                  {p.cardPrice?.kind === "MONTHLY" ? <>
                    <div className="flex items-end justify-between gap-2"><div className="min-w-0"><p className="m-0 text-[10px] font-medium text-neutral-500">Monthly rent</p><strong className="mt-0.5 block text-[16px] font-bold tabular-nums tracking-tight text-emerald-800">{money(p.cardPrice.amount, p.cardPrice.currency)} <span className="text-[10px] font-normal text-neutral-500">/ month</span></strong></div><span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-emerald-50 text-emerald-800 transition group-hover:bg-emerald-100" aria-hidden="true"><ArrowUpRight className="h-4 w-4" /></span></div>
                    {p.cardPrice.deposit > 0
                      ? <span className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold leading-4 text-amber-800"><ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">Refundable deposit {money(p.cardPrice.deposit, p.cardPrice.currency)}</span></span>
                      : <span className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-semibold leading-4 text-emerald-800"><CircleCheck className="h-3 w-3 shrink-0" aria-hidden="true" />No deposit</span>}
                  </> : p.cardPrice?.kind === "NIGHT" ? <><div className="flex items-end justify-between gap-2"><div><p className="m-0 text-[10px] font-medium text-neutral-500">Nightly rate from</p><strong className="mt-0.5 block text-[16px] font-bold tabular-nums text-emerald-800">{money(p.cardPrice.amount, p.cardPrice.currency)} <span className="text-[10px] font-normal text-neutral-500">/ night</span></strong></div><span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-emerald-50 text-emerald-800 transition group-hover:bg-emerald-100" aria-hidden="true"><ArrowUpRight className="h-4 w-4" /></span></div><p className="m-0 mt-1 text-[10px] leading-4 text-neutral-500">Choose dates for the stay total</p></> : <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800">View price and availability <ArrowRight className="h-3.5 w-3.5" /></span>}
                </div>
              </div>
              <div className="relative m-2 ml-0 min-h-36 overflow-hidden rounded-md bg-gradient-to-br from-emerald-50 to-stone-100">{p.primaryImage ? <Image src={p.primaryImage} alt={p.title} fill sizes="(min-width: 640px) 124px, 100px" unoptimized={!p.primaryImage.includes("res.cloudinary.com")} className="object-cover transition duration-500 group-hover:scale-[1.03]" /> : <Building2 className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 text-emerald-800/25" />}</div>
            </Link>
          </motion.div>)}
        </div> : <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-solid border-stone-200 bg-white px-4 py-5"><div><h3 className="m-0 text-sm font-bold">{query || mode !== "ALL" ? "No stays match your search" : "No stays in this collection yet"}</h3><p className="m-0 mt-1 text-xs text-neutral-500">{query || mode !== "ALL" ? "Try another search or stay type." : "You can explore all stays on NoLSAF."}</p></div>{query || mode !== "ALL" ? <button type="button" onClick={() => { setQuery(""); setMode("ALL"); }} className="cursor-pointer border-0 bg-transparent text-xs font-bold text-emerald-800 underline">Clear filters</button> : <Link href="/public/properties" className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800">All stays <ArrowRight className="h-3.5 w-3.5" /></Link>}</div>}</> : null}
        {withTours && (mode === "ALL" || mode === "TOURS") ? <section aria-label="Tours" className={mode === "ALL" && data.properties.length ? "mt-8" : ""}>
          <p className="m-0 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-400">{tours.length} {tours.length === 1 ? "tour" : "tours"}</p>
          {tours.length ? <div className="mt-3 grid gap-3 md:grid-cols-2">
            {tours.map((t, index) => <motion.div key={t.key} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, delay: Math.min(index, 6) * 0.025 }}>
              <Link href={`${t.href}${token ? `&sdv=${token}` : ""}`} className="group grid h-full min-h-40 grid-cols-[minmax(0,1fr)_108px] overflow-hidden rounded-lg border border-solid border-stone-200 bg-white text-neutral-950 no-underline shadow-[0_5px_20px_rgba(38,35,28,0.04)] transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-[0_10px_28px_rgba(6,78,59,0.09)] sm:grid-cols-[minmax(0,1fr)_132px]">
                <div className="flex min-w-0 flex-col px-3 py-3 sm:px-4 sm:py-3.5">
                  <p className="m-0 text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-700">{["Tour", t.category, t.duration].filter(Boolean).join(" · ")}</p>
                  <h3 className="m-0 mt-1 line-clamp-2 text-[15px] font-bold leading-5 text-neutral-950">{stayName(t.title)}</h3>
                  <p className="m-0 mt-1 flex min-w-0 items-start gap-1 text-[12px] leading-4 text-neutral-500"><MapPin className="mt-0.5 h-3 w-3 shrink-0" /><span className="line-clamp-2 min-w-0">{[t.destination ? placeName(t.destination) : null, `by ${t.operator}`].filter(Boolean).join(", ")}</span></p>
                  <div className="mt-auto min-w-0 border-0 border-t border-solid border-stone-100 pt-2.5">
                    <div className="flex items-end justify-between gap-2"><div><p className="m-0 text-[10px] font-medium text-neutral-500">Price per person</p><strong className="mt-0.5 block text-[16px] font-bold tabular-nums text-emerald-800">{money(t.pricePerPerson, t.currency)}</strong></div><span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-emerald-50 text-emerald-800 transition group-hover:bg-emerald-100" aria-hidden="true"><ArrowUpRight className="h-4 w-4" /></span></div>
                    <p className="m-0 mt-1 flex items-center gap-1 text-[10px] leading-4 text-neutral-500"><Users className="h-3 w-3" aria-hidden="true" />{t.minPax === t.maxPax ? `${t.minPax} ${t.minPax === 1 ? "traveller" : "travellers"}` : `${t.minPax} to ${t.maxPax} travellers`}</p>
                  </div>
                </div>
                <div className="relative m-2 ml-0 min-h-36 overflow-hidden rounded-md bg-gradient-to-br from-emerald-50 to-stone-100">{t.photo ? <Image src={t.photo} alt={t.title} fill sizes="(min-width: 640px) 124px, 100px" unoptimized={!t.photo.includes("res.cloudinary.com")} className="object-cover transition duration-500 group-hover:scale-[1.03]" /> : <Compass className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 text-emerald-800/25" />}</div>
              </Link>
            </motion.div>)}
          </div> : <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-solid border-stone-200 bg-white px-4 py-5"><div><h3 className="m-0 text-sm font-bold">No tours match your search</h3><p className="m-0 mt-1 text-xs text-neutral-500">Try another search.</p></div><button type="button" onClick={() => setQuery("")} className="cursor-pointer border-0 bg-transparent text-xs font-bold text-emerald-800 underline">Clear search</button></div>}
        </section> : null}
        </div>
        <footer className="mt-6 flex items-center justify-between gap-3 rounded-md border border-solid border-stone-200 bg-white/75 px-3 py-2.5 text-[11px] text-stone-500 sm:px-4"><span className="truncate">© {new Date().getFullYear()} NoLSAF · {data.partner.name}</span>{data.partner.verifyUrl ? <a href={data.partner.verifyUrl} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#075c50] no-underline hover:underline">Verify partner ID <ArrowUpRight className="h-3 w-3" /></a> : <span className="shrink-0">ID check unavailable</span>}</footer>
      </> : null}
    </div>
  </main>;
}
