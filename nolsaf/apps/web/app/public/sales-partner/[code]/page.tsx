"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { motion } from "framer-motion";
import { ArrowRight, BadgeCheck, Building2, MapPin, Search, ShieldCheck } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { readSalesPortfolioToken, saveSalesPortfolioToken } from "@/lib/salesPortfolioToken";

type Property = { id: number; slug: string; title: string; location: string; primaryImage: string | null; basePrice: number | null; currency: string | null; rentalMode: string; longStay?: { monthlyRent: number; currency: string } | null };
type Portfolio = { partner: { code: string; name: string; region: string | null; avatarUrl: string | null }; properties: Property[]; total: number; page: number; pageSize: number };

function source(): string | undefined {
  const value = new URLSearchParams(window.location.search).get("channel")?.toLowerCase();
  return value && ["instagram", "facebook", "whatsapp", "copy", "other"].includes(value) ? value : undefined;
}

function price(property: Property): string | null {
  const value = property.rentalMode === "LONG_STAY" ? property.longStay?.monthlyRent : property.basePrice;
  if (!value || value <= 0) return null;
  const currency = property.rentalMode === "LONG_STAY" ? property.longStay?.currency : property.currency;
  return `${currency === "TZS" ? "TSh" : currency || "TZS"} ${Math.round(value).toLocaleString("en-US")}${property.rentalMode === "LONG_STAY" ? " / month" : " / night"}`;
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
            .catch(() => { /* Portfolio stays usable if aggregate tracking is unavailable. */ });
        }
      } catch (cause: any) {
        if (!cancelled) setError(cause?.response?.status === 404 ? "This partner portfolio is not available." : "Could not load this portfolio.");
      } finally { if (!cancelled) setLoading(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [code]);

  const shown = useMemo(() => (data?.properties || []).filter((p) => `${p.title} ${p.location}`.toLowerCase().includes(query.trim().toLowerCase())), [data, query]);
  return (
    <main className="mx-auto w-full max-w-7xl px-4 pb-16 pt-6 sm:px-6 lg:px-8">
      {loading ? <div className="grid min-h-[55vh] place-items-center"><div className="text-center"><span className="mx-auto block h-9 w-9 animate-spin rounded-full border-[3px] border-[#02665e]/20 border-t-[#02665e]" /><p className="mt-3 text-sm text-slate-500">Opening the partner collection…</p></div></div> : null}
      {error ? <div className="grid min-h-[50vh] place-items-center text-center"><div><Building2 className="mx-auto h-9 w-9 text-slate-400" /><h1 className="mt-4 text-xl font-semibold text-slate-900">Portfolio unavailable</h1><p className="text-sm text-slate-500">{error}</p><Link href="/public/properties" className="font-semibold text-[#02665e]">Explore NoLSAF stays</Link></div></div> : null}
      {data ? <>
        <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.38 }} className="relative overflow-hidden rounded-2xl bg-[#073d37] px-6 py-8 text-white sm:px-9 sm:py-10">
          <div className="pointer-events-none absolute -right-16 -top-28 h-72 w-72 rounded-full border border-white/10 bg-emerald-300/10 blur-2xl" />
          <div className="relative max-w-3xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-emerald-100"><ShieldCheck className="h-3.5 w-3.5" /> NoLSAF Sales Partner collection</span>
            <h1 className="mb-0 mt-5 text-3xl font-bold tracking-tight sm:text-4xl">Stays introduced by {data.partner.name}</h1>
            <p className="mb-0 mt-3 max-w-xl text-sm leading-6 text-emerald-50/80">Explore approved NoLSAF properties and complete your booking directly with NoLSAF.</p>
            <div className="mt-6 flex flex-wrap items-center gap-3 text-xs text-emerald-50/85"><span className="inline-flex items-center gap-1.5"><BadgeCheck className="h-4 w-4" /> Verified partner</span>{data.partner.region ? <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" /> {data.partner.region}</span> : null}<span>{data.total} approved {data.total === 1 ? "property" : "properties"}</span></div>
          </div>
        </motion.section>

        <div className="mt-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div><p className="m-0 text-xs font-bold uppercase tracking-[0.16em] text-[#087f68]">Partner collection</p><h2 className="m-0 mt-1 text-2xl font-bold tracking-tight text-slate-950">Find your stay</h2><p className="m-0 mt-1 text-sm text-slate-500">{query ? `${shown.length} matching properties` : `${data.total} properties ready to explore`}</p></div>
          <label className="relative block w-full sm:w-72"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><span className="sr-only">Search this collection</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search property or place" className="h-11 w-full rounded-lg border border-solid border-slate-300 bg-white pl-10 pr-3 text-sm text-slate-900 outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15" /></label>
        </div>

        {shown.length ? <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((p, index) => <motion.div key={p.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: Math.min(index, 8) * 0.035 }}>
            <Link href={`/public/properties/${encodeURIComponent(p.slug)}${token ? `?sdv=${token}` : ""}`} className="group flex h-full flex-col overflow-hidden rounded-xl border border-solid border-slate-200 bg-white text-slate-900 no-underline transition duration-200 hover:-translate-y-1 hover:border-emerald-300 hover:shadow-xl hover:shadow-slate-900/10">
              <div className="relative aspect-[4/3] overflow-hidden bg-gradient-to-br from-emerald-50 to-slate-100">{p.primaryImage ? <Image src={p.primaryImage} alt={p.title} fill sizes="(min-width: 1280px) 25vw, (min-width: 640px) 50vw, 100vw" unoptimized={!p.primaryImage.includes("res.cloudinary.com")} className="object-cover transition duration-500 group-hover:scale-105" /> : <Building2 className="absolute left-1/2 top-1/2 h-9 w-9 -translate-x-1/2 -translate-y-1/2 text-emerald-700/40" />}</div>
              <div className="flex flex-1 flex-col p-4"><h3 className="m-0 line-clamp-1 text-base font-bold">{p.title}</h3><p className="m-0 mt-1 line-clamp-1 text-xs text-slate-500">{p.location || "Tanzania"}</p><div className="mt-auto flex items-end justify-between gap-2 pt-4"><span className="text-sm font-semibold text-[#02665e]">{price(p) || "View details"}</span><ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-1 group-hover:text-[#02665e]" /></div></div>
            </Link>
          </motion.div>)}
        </div> : <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center text-sm text-slate-500">{query ? "No properties match that search." : "No approved properties are currently available in this collection."}</div>}
        <p className="mt-7 text-center text-xs text-slate-500">Bookings and payments are handled by NoLSAF. Property details and availability are shown on each listing.</p>
      </> : null}
    </main>
  );
}
