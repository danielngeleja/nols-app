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
    <div className="border-0 border-b border-solid border-[#e1e9e5] bg-white"><div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6"><Link href="/public" className="inline-flex items-center gap-2 text-[#063f38] no-underline"><Image src="/assets/NoLS2025-04.png" alt="" width={27} height={27} className="h-7 w-7 object-contain" /><span className="text-base font-bold tracking-tight">NoLSAF</span></Link><Link href="/public/properties" className="inline-flex items-center gap-1 text-xs font-semibold text-[#075c50] no-underline hover:underline">All stays <ArrowUpRight className="h-3.5 w-3.5" /></Link></div></div>
    <div className="mx-auto max-w-7xl px-4 pb-14 pt-7 sm:px-6">
      {loading && !data ? <div className="grid min-h-72 place-items-center"><span className="h-8 w-8 animate-spin rounded-full border-[3px] border-[#087667]/15 border-t-[#087667]" aria-label="Loading stays" /></div> : null}
      {error ? <div className="mx-auto max-w-xl py-20 text-center"><h1 className="m-0 text-2xl font-bold">Stays are unavailable</h1><p className="mt-3 text-sm text-slate-600">{error}</p><Link href="/public/properties" className="mt-4 inline-flex items-center gap-2 font-semibold text-[#075c50]">Explore all stays <ArrowRight className="h-4 w-4" /></Link></div> : null}
      {data ? <>
        <motion.section initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="border-0 border-b border-solid border-[#dfe8e3] pb-5"><p className="m-0 text-[11px] font-bold uppercase tracking-[0.15em] text-[#087667]">Shared by {data.partner.name}</p><h1 className="m-0 mt-1.5 text-2xl font-bold tracking-tight sm:text-3xl">Places to stay</h1><p className="m-0 mt-1 text-sm text-slate-600">Explore the stays in this collection and choose your favourite.</p></motion.section>
        <div className="mt-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><p className="m-0 text-xs font-semibold text-slate-500">{data.total > 0 ? query ? `${shown.length} results` : `${data.total} ${data.total === 1 ? "stay" : "stays"}` : "Collection"}</p>{data.total > 0 ? <label className="relative block w-full sm:w-64"><Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" /><span className="sr-only">Search stays</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search stays or places" className="box-border h-9 w-full rounded-md border border-solid border-[#cbdad4] bg-white pl-9 pr-3 text-xs outline-none focus:border-[#087667] focus:ring-2 focus:ring-[#087667]/15" /></label> : null}</div>
        {shown.length ? <div className="mt-3 grid gap-3 md:grid-cols-2">
          {shown.map((p, index) => <motion.div key={p.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, delay: Math.min(index, 6) * 0.025 }}>
            <Link href={`/public/properties/${encodeURIComponent(p.slug)}${token ? `?sdv=${token}` : ""}`} className="group grid h-full min-h-32 grid-cols-[112px_minmax(0,1fr)] overflow-hidden rounded-lg border border-solid border-[#e0e8e4] bg-white text-slate-950 no-underline transition hover:border-[#8bc7ae] hover:shadow-[0_5px_18px_rgba(7,47,39,0.08)] sm:grid-cols-[140px_minmax(0,1fr)]">
              <div className="relative min-h-32 bg-[#e6eeea]">{p.primaryImage ? <Image src={p.primaryImage} alt={p.title} fill sizes="(min-width: 640px) 140px, 112px" unoptimized={!p.primaryImage.includes("res.cloudinary.com")} className="object-cover transition-transform duration-300 group-hover:scale-[1.03]" /> : <Building2 className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 text-[#90aaa0]" />}</div>
              <div className="flex min-w-0 flex-col px-3 py-3 sm:px-4"><p className="m-0 truncate text-[10px] font-bold uppercase tracking-[0.1em] text-[#087667]">{p.rentalMode === "LONG_STAY" ? "Long stay" : p.type || "Stay"}</p><h3 className="m-0 mt-1 line-clamp-2 text-sm font-bold leading-5">{p.title}</h3><p className="m-0 mt-1.5 flex min-w-0 items-center gap-1 text-xs text-slate-500"><MapPin className="h-3 w-3 shrink-0" /><span className="truncate">{p.location || "Tanzania"}</span></p><div className="mt-auto flex items-end justify-between gap-2 pt-2"><span className="min-w-0 truncate text-xs font-bold text-slate-900">{price(p) ? <>{price(p)} <span className="font-normal text-slate-500">/{p.rentalMode === "LONG_STAY" ? "mo" : "night"}</span></> : "View details"}</span><ArrowUpRight className="h-4 w-4 shrink-0 text-[#087667] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /></div></div>
            </Link>
          </motion.div>)}
        </div> : <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-solid border-[#e0e8e4] bg-white px-4 py-5"><div><h3 className="m-0 text-sm font-bold">{query ? "No stays match your search" : "No stays in this collection yet"}</h3><p className="m-0 mt-1 text-xs text-slate-500">{query ? "Try another place or property name." : "You can explore all stays on NoLSAF."}</p></div>{query ? <button type="button" onClick={() => setQuery("")} className="cursor-pointer border-0 bg-transparent text-xs font-bold text-[#075c50] underline">Clear search</button> : <Link href="/public/properties" className="inline-flex items-center gap-1 text-xs font-bold text-[#075c50]">All stays <ArrowRight className="h-3.5 w-3.5" /></Link>}</div>}
      </> : null}
    </div>
  </main>;
}
