"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { motion } from "framer-motion";
import { ArrowRight, ArrowUpRight, Building2, MapPin, Search } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { readSalesPortfolioToken, saveSalesPortfolioToken } from "@/lib/salesPortfolioToken";

type Property = { id: number; slug: string; title: string; type: string; location: string; primaryImage: string | null; basePrice: number | null; currency: string | null; rentalMode: string; longStay?: { monthlyRent: number; currency: string } | null };
type Portfolio = { partner: { name: string }; properties: Property[]; total: number; pageSize: number };

function source(): string | undefined {
  const value = new URLSearchParams(window.location.search).get("channel")?.toLowerCase();
  return value && ["instagram", "facebook", "whatsapp", "copy", "other"].includes(value) ? value : undefined;
}

function price(property: Property): string | null {
  const longStay = property.rentalMode === "LONG_STAY";
  const value = longStay ? property.longStay?.monthlyRent : property.basePrice;
  if (!value || value <= 0) return null;
  const currency = longStay ? property.longStay?.currency : property.currency;
  return `${currency === "TZS" ? "TSh" : currency || "TZS"} ${Math.round(value).toLocaleString("en-US")}`;
}

export default function SalesPartnerPublicPortfolio() {
  const { code } = useParams<{ code: string }>();
  const [data, setData] = useState<Portfolio | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [query, setQuery] = useState("");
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
        setData({ ...first.data, properties: [first.data, ...rest.map((r) => r.data)].flatMap((r) => r.properties) });
        if (openedCode.current !== encoded) {
          openedCode.current = encoded;
          void apiClient.post<{ token: string | null }>(`/api/public/sales-portfolios/${encoded}/open`, { token: readSalesPortfolioToken(), source: source() })
            .then((visit) => { if (!cancelled && visit.data?.token) { saveSalesPortfolioToken(visit.data.token); setToken(visit.data.token); } })
            .catch(() => undefined);
        }
      } catch (cause: any) {
        if (!cancelled) setError(cause?.response?.status === 404 ? "This collection is unavailable right now." : "We couldn't load these stays. Please try again.");
      } finally { if (!cancelled) setLoading(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [code]);

  const shown = useMemo(() => (data?.properties || []).filter((p) => `${p.title} ${p.location}`.toLowerCase().includes(query.trim().toLowerCase())), [data, query]);
  return <main className="min-h-screen bg-[#f7f9f7] text-slate-950">
    <div className="border-0 border-b border-solid border-[#e1e9e5] bg-white"><div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8"><Link href="/public" className="inline-flex items-center gap-2.5 text-[#063f38] no-underline"><span className="grid h-8 w-8 place-items-center rounded-lg bg-[#063f38] text-lg font-black text-white">N</span><span className="text-lg font-extrabold tracking-tight">NoLSAF</span></Link><Link href="/public/properties" className="inline-flex items-center gap-1 text-sm font-semibold text-[#075c50] no-underline hover:underline">Explore all stays <ArrowUpRight className="h-4 w-4" /></Link></div></div>
    <div className="mx-auto max-w-7xl px-5 pb-16 pt-8 sm:px-8 sm:pt-10">
      {loading && !data ? <div className="grid min-h-72 place-items-center"><span className="h-8 w-8 animate-spin rounded-full border-[3px] border-[#087667]/15 border-t-[#087667]" aria-label="Loading stays" /></div> : null}
      {error ? <div className="mx-auto max-w-xl py-20 text-center"><h1 className="m-0 text-2xl font-bold">Stays are unavailable</h1><p className="mt-3 text-sm text-slate-600">{error}</p><Link href="/public/properties" className="mt-4 inline-flex items-center gap-2 font-semibold text-[#075c50]">Explore all stays <ArrowRight className="h-4 w-4" /></Link></div> : null}
      {data ? <>
        <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="relative overflow-hidden rounded-xl bg-[#073f38] px-6 py-8 text-white sm:px-10 sm:py-10">
          <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-[40%] bg-[radial-gradient(circle_at_70%_35%,rgba(53,190,155,0.25),transparent_65%)]" />
          <div className="relative max-w-2xl"><p className="m-0 text-xs font-semibold uppercase tracking-[0.2em] text-[#a7e4d0]">A NoLSAF collection</p><h1 className="m-0 mt-3 text-[clamp(2rem,4vw,3.5rem)] font-bold leading-[1.08] tracking-tight">Find a stay that feels right.</h1><p className="m-0 mt-4 text-base leading-7 text-emerald-50/85">Explore these stays and choose the one for your next trip.</p><p className="m-0 mt-5 border-0 border-t border-solid border-white/15 pt-4 text-sm text-emerald-50/75">Shared by <span className="font-semibold text-white">{data.partner.name}</span></p></div>
        </motion.section>
        <div className="mt-9 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="m-0 text-xs font-semibold uppercase tracking-[0.17em] text-[#087667]">Explore</p><h2 className="m-0 mt-1 text-2xl font-bold tracking-tight">Stays in this collection</h2>{data.total > 0 ? <p className="m-0 mt-1 text-sm text-slate-500">{query ? `${shown.length} ${shown.length === 1 ? "stay" : "stays"} found` : `${data.total} ${data.total === 1 ? "stay" : "stays"} to explore`}</p> : null}</div>{data.total > 0 ? <label className="relative block w-full sm:w-72"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" /><span className="sr-only">Search stays</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search stays or places" className="box-border h-11 w-full rounded-lg border border-solid border-[#cbdad4] bg-white pl-10 pr-3 text-sm outline-none focus:border-[#087667] focus:ring-2 focus:ring-[#087667]/15" /></label> : null}</div>
        {shown.length ? <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{shown.map((p, index) => <motion.div key={p.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: Math.min(index, 6) * 0.035 }}><Link href={`/public/properties/${encodeURIComponent(p.slug)}${token ? `?sdv=${token}` : ""}`} className="group flex h-full flex-col overflow-hidden rounded-xl border border-solid border-[#e0e8e4] bg-white text-slate-950 no-underline shadow-[0_3px_18px_rgba(7,47,39,0.04)] transition duration-200 hover:-translate-y-0.5 hover:border-[#b0d2c4] hover:shadow-[0_12px_30px_rgba(7,47,39,0.12)]"><div className="relative aspect-[16/11] overflow-hidden bg-[#e6eeea]">{p.primaryImage ? <Image src={p.primaryImage} alt={p.title} fill sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" unoptimized={!p.primaryImage.includes("res.cloudinary.com")} className="object-cover transition-transform duration-500 group-hover:scale-[1.03]" /> : <Building2 className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 text-[#90aaa0]" />}</div><div className="flex flex-1 flex-col p-4 sm:p-5"><p className="m-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#087667]">{p.rentalMode === "LONG_STAY" ? "Long stay" : p.type || "Stay"}</p><h3 className="m-0 mt-1 line-clamp-2 text-lg font-bold leading-snug">{p.title}</h3><p className="m-0 mt-2 inline-flex items-center gap-1.5 text-sm text-slate-500"><MapPin className="h-3.5 w-3.5 shrink-0" />{p.location || "Tanzania"}</p><div className="mt-auto flex items-end justify-between gap-3 border-0 border-t border-solid border-[#edf1ee] pt-4"><div>{price(p) ? <><p className="m-0 text-[11px] text-slate-500">From</p><p className="m-0 text-base font-bold text-slate-950">{price(p)} <span className="text-xs font-normal text-slate-500">/{p.rentalMode === "LONG_STAY" ? "month" : "night"}</span></p></> : <span className="text-sm font-semibold text-[#075c50]">See stay details</span>}</div><span className="inline-flex items-center gap-1 text-xs font-bold text-[#075c50]">View stay <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /></span></div></div></Link></motion.div>)}</div> : <div className="mt-5 rounded-xl border border-solid border-[#e0e8e4] bg-white px-6 py-12 text-center"><h3 className="m-0 text-lg font-bold">{query ? "No stays match your search" : "There are no stays here yet"}</h3><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">{query ? "Try another place or property name." : "You can still find a place to stay across NoLSAF."}</p>{query ? <button type="button" onClick={() => setQuery("")} className="mt-3 cursor-pointer border-0 bg-transparent font-semibold text-[#075c50] underline">Clear search</button> : <Link href="/public/properties" className="mt-4 inline-flex items-center gap-2 font-semibold text-[#075c50]">Explore all stays <ArrowRight className="h-4 w-4" /></Link>}</div>}
      </> : null}
    </div>
  </main>;
}
