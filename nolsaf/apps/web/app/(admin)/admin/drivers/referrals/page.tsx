"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronRight, Copy, ExternalLink, Link2, Loader2, MapPin, Search, Users, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useAdminHref, useAdminQueryId } from "@/lib/adminRecordRefs";
import DriversHeader, { DRIVER_MOTION_CSS, DriverPanel, FigureBar, REWARD_TABS, initials, titleCase } from "@/components/admin/drivers/DriversHeader";

const api = apiClient;

type Driver = { id: number; name: string; email: string; phone?: string; suspendedAt?: string | null; createdAt?: string };
type Referral = {
  id: string;
  name: string;
  email: string;
  phone?: string;
  registeredAs?: "OWNER" | "DRIVER" | "CUSTOMER" | "USER" | "TRAVELLER";
  status: "active" | "completed";
  joinedAt: string;
  registeredAt: string;
  linkSharedAt: string;
  region?: string | null;
  district?: string | null;
  spend?: number;
  creditsEarned: number;
};
type ReferralData = {
  driver: Driver & { region?: string | null; district?: string | null };
  referralCode: string;
  referralLink: string;
  totalReferrals: number;
  activeReferrals: number;
  totalCredits: number;
  pendingCredits: number;
  referrals: Referral[];
};
type Tab = "all" | "with" | "none" | "suspended";
type SortKey = "driver" | "referred" | "active" | "credits" | "pending" | "last";
type RefSort = "name" | "registered" | "as" | "status" | "spend" | "credits";

const REG_TH = "whitespace-nowrap border border-solid border-neutral-200 bg-neutral-100 px-3 py-2.5 text-[13px] font-semibold text-neutral-700";
const REG_TD = "h-11 border border-solid border-neutral-200 px-3 py-1.5 align-middle";
const EAT_TZ = "Africa/Dar_es_Salaam";
const PAGE_SIZE = 20;
const tzs = (n: number | null | undefined) => `TZS ${Math.round(Number(n ?? 0)).toLocaleString()}`;
const eatStamp = (iso: string | null | undefined) => {
  const d = new Date(String(iso ?? ""));
  return iso && Number.isFinite(d.getTime())
    ? `${d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT_TZ })} EAT`
    : "Not recorded";
};
const eatDay = (iso: string | null | undefined) => {
  const d = new Date(String(iso ?? ""));
  return iso && Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT_TZ }) : "-";
};
const ROLE = (r?: Referral["registeredAs"]) =>
  r === "OWNER" ? { label: "Owner", tone: "bg-violet-500", chip: "bg-violet-50 text-violet-800 ring-violet-200" }
    : r === "DRIVER" ? { label: "Driver", tone: "bg-sky-500", chip: "bg-sky-50 text-sky-800 ring-sky-200" }
      : { label: "Traveller", tone: "bg-[#02665e]", chip: "bg-emerald-50 text-emerald-800 ring-emerald-200" };
const place = (r: { district?: string | null; region?: string | null }) => [r.district, r.region].filter(Boolean).join(", ");
const lastJoin = (d?: ReferralData) => (d?.referrals ?? []).reduce<string | null>((m, r) => (!m || new Date(r.registeredAt) > new Date(m) ? r.registeredAt : m), null);

/** Runs fn over items a few at a time, reporting each result as it lands. */
async function eachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

function Sortable<K extends string>({ k, label, sortBy, sortDir, onSort, align = "left" }: { k: K; label: string; sortBy: K; sortDir: "asc" | "desc"; onSort: (k: K) => void; align?: "left" | "right" | "center" }) {
  return (
    <th scope="col" className={`${REG_TH} ${align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left"}`}>
      <button type="button" onClick={() => onSort(k)}
        className={`inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold [font-family:inherit] ${sortBy === k ? "text-[#02665e]" : "text-neutral-700 hover:text-[#02665e]"}`}>
        {label}
        {sortBy === k ? (sortDir === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />) : <ArrowUpDown className="h-3 w-3 text-neutral-400" aria-hidden />}
      </button>
    </th>
  );
}

export default function AdminDriversReferralsPage() {
  const searchParams = useSearchParams();
  const queryDriverId = useAdminQueryId("driver", searchParams?.get("driverId"), "driverId");
  const recordHref = useAdminHref();

  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [byDriver, setByDriver] = useState<Record<number, ReferralData | "error">>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [sortBy, setSortBy] = useState<SortKey>("referred");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<number | null>(null);
  const [viewing, setViewing] = useState<Referral | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [refSort, setRefSort] = useState<RefSort>("registered");
  const [refDir, setRefDir] = useState<"asc" | "desc">("desc");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await api.get<{ items: Driver[] }>("/api/admin/drivers", { params: { page: 1, pageSize: 500 } });
      const list = r.data?.items ?? [];
      setDrivers(list);
      setByDriver({});
      setLoading(false);
      await eachLimited(list, 6, async (d) => {
        try {
          const res = await api.get<ReferralData>(`/api/admin/drivers/${d.id}/referrals`);
          setByDriver((m) => ({ ...m, [d.id]: res.data }));
        } catch {
          setByDriver((m) => ({ ...m, [d.id]: "error" }));
        }
      });
    } catch (err: any) {
      setError(err?.response?.data?.error || "Drivers could not be loaded.");
      setDrivers([]);
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (queryDriverId && queryDriverId > 0 && drivers.some((d) => d.id === queryDriverId)) setOpenId(queryDriverId);
  }, [queryDriverId, drivers]);

  const dataOf = (id: number) => {
    const v = byDriver[id];
    return v && v !== "error" ? v : undefined;
  };
  const loaded = Object.keys(byDriver).length;
  const scanning = !loading && loaded < drivers.length;

  const all = useMemo(() => Object.values(byDriver).filter((v): v is ReferralData => v !== "error"), [byDriver]);
  const peopleTotal = all.reduce((n, d) => n + (d.totalReferrals || 0), 0);
  const creditsTotal = all.reduce((n, d) => n + (d.totalCredits || 0), 0);
  const pendingTotal = all.reduce((n, d) => n + (d.pendingCredits || 0), 0);
  const referrers = all.filter((d) => d.totalReferrals > 0).length;

  const mix = useMemo(() => {
    const m = { Traveller: 0, Owner: 0, Driver: 0 } as Record<string, number>;
    for (const d of all) for (const r of d.referrals) m[ROLE(r.registeredAs).label] += 1;
    return (["Traveller", "Owner", "Driver"] as const).map((k) => ({ k, n: m[k], tone: ROLE(k === "Owner" ? "OWNER" : k === "Driver" ? "DRIVER" : "TRAVELLER").tone }));
  }, [all]);
  const mixTotal = mix.reduce((n, m) => n + m.n, 0);

  const top = useMemo(
    () => drivers.map((d) => ({ d, x: dataOf(d.id) })).filter((r) => (r.x?.totalReferrals ?? 0) > 0).sort((a, b) => (b.x!.totalReferrals - a.x!.totalReferrals) || (b.x!.totalCredits - a.x!.totalCredits)).slice(0, 5),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drivers, byDriver],
  );
  const topMax = top[0]?.x?.totalReferrals ?? 1;

  const counts = {
    all: drivers.length,
    with: drivers.filter((d) => (dataOf(d.id)?.totalReferrals ?? 0) > 0).length,
    none: drivers.filter((d) => dataOf(d.id) && dataOf(d.id)!.totalReferrals === 0).length,
    suspended: drivers.filter((d) => d.suspendedAt).length,
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = drivers.filter((d) => {
      const x = dataOf(d.id);
      if (tab === "with" && !((x?.totalReferrals ?? 0) > 0)) return false;
      if (tab === "none" && !(x && x.totalReferrals === 0)) return false;
      if (tab === "suspended" && !d.suspendedAt) return false;
      if (!q) return true;
      return d.name.toLowerCase().includes(q) || d.email.toLowerCase().includes(q) || String(d.phone ?? "").includes(q) || String(x?.referralCode ?? "").toLowerCase().includes(q);
    });
    const read = (d: Driver): string | number => {
      const x = dataOf(d.id);
      switch (sortBy) {
        case "driver": return d.name.toLowerCase();
        case "referred": return x?.totalReferrals ?? -1;
        case "active": return x?.activeReferrals ?? -1;
        case "credits": return x?.totalCredits ?? -1;
        case "pending": return x?.pendingCredits ?? -1;
        case "last": return lastJoin(x) ? new Date(lastJoin(x)!).getTime() : 0;
      }
    };
    return list.sort((a, b) => {
      const av = read(a);
      const bv = read(b);
      const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return (sortDir === "asc" ? cmp : -cmp) || a.name.localeCompare(b.name);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drivers, byDriver, search, tab, sortBy, sortDir]);

  useEffect(() => setPage(1), [search, tab, sortBy, sortDir]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pages);
  const start = (safePage - 1) * PAGE_SIZE;
  const paged = rows.slice(start, start + PAGE_SIZE);

  const onSort = (k: SortKey) => {
    if (sortBy === k) setSortDir((p) => (p === "asc" ? "desc" : "asc"));
    else { setSortBy(k); setSortDir(k === "driver" ? "asc" : "desc"); }
  };
  const onRefSort = (k: RefSort) => {
    if (refSort === k) setRefDir((p) => (p === "asc" ? "desc" : "asc"));
    else { setRefSort(k); setRefDir(k === "name" || k === "as" || k === "status" ? "asc" : "desc"); }
  };

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      /* clipboard blocked */
    }
  };

  const open = openId != null ? drivers.find((d) => d.id === openId) ?? null : null;
  const openData = openId != null ? byDriver[openId] : undefined;
  const openRefs = useMemo(() => {
    const list = openData && openData !== "error" ? [...openData.referrals] : [];
    const read = (r: Referral): string | number => {
      switch (refSort) {
        case "name": return r.name.toLowerCase();
        case "registered": return new Date(r.registeredAt).getTime() || 0;
        case "as": return ROLE(r.registeredAs).label;
        case "status": return r.status;
        case "spend": return r.spend ?? 0;
        case "credits": return r.creditsEarned ?? 0;
      }
    };
    return list.sort((a, b) => {
      const av = read(a);
      const bv = read(b);
      const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return refDir === "asc" ? cmp : -cmp;
    });
  }, [openData, refSort, refDir]);

  useEffect(() => {
    if (openId == null) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { if (viewing) setViewing(null); else setOpenId(null); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId, viewing]);

  const CopyBtn = ({ k, text, label }: { k: string; text: string; label: string }) => (
    <button type="button" onClick={(e) => { e.stopPropagation(); void copy(k, text); }} aria-label={label}
      className="inline-flex h-6 w-6 flex-shrink-0 cursor-pointer items-center justify-center rounded border border-solid border-neutral-200 bg-white text-neutral-500 hover:text-[#02665e]">
      {copied === k ? <Check className="h-3 w-3 text-[#02665e]" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
    </button>
  );

  return (
    <div className="drv w-full min-w-0 space-y-4">
      <style>{DRIVER_MOTION_CSS}</style>

      <DriversHeader
        kicker="Rewards"
        title="Driver referrals"
        subtitle="People who joined NoLSAF through a driver's link, and the credits it earned that driver."
        loading={loading}
        onRefresh={() => void load()}
        activeHref="/admin/drivers/referrals"
        tabs={REWARD_TABS}
        figures={[
          { label: "People referred", value: peopleTotal, hint: scanning ? `Counting, ${loaded} of ${drivers.length} drivers` : undefined },
          { label: "Drivers referring", value: referrers, visual: <FigureBar pct={drivers.length ? (referrers / drivers.length) * 100 : 0} />, hint: `of ${drivers.length} drivers` },
          { label: "Credits earned", value: tzs(creditsTotal) },
          { label: "Not paid yet", value: tzs(pendingTotal), warn: pendingTotal > 0 },
        ]}
      />

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700"><AlertTriangle className="h-4 w-4" aria-hidden />{error}</div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <DriverPanel title="Top referrers" meta="By people referred">
          {top.length === 0 ? (
            <p className="m-0 p-4 text-[13px] text-neutral-500">{loading || scanning ? "Counting referrals..." : "No driver has referred anyone yet."}</p>
          ) : (
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
              {top.map(({ d, x }, i) => (
                <li key={d.id}>
                  <button type="button" onClick={() => setOpenId(d.id)} className="flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-4 py-2.5 text-left [font-family:inherit] hover:bg-neutral-50">
                    <span className="w-4 text-[12px] font-semibold tabular-nums text-neutral-400">{i + 1}</span>
                    <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>{initials(d.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium text-neutral-900">{titleCase(d.name)}</span>
                        <span className="text-[12px] tabular-nums text-neutral-500"><span className="font-semibold text-neutral-900">{x!.totalReferrals}</span> people · {tzs(x!.totalCredits)}</span>
                      </span>
                      <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden><span className="drv-seg block h-full rounded-full bg-[#02665e]" style={{ width: `${(x!.totalReferrals / topMax) * 100}%` }} /></span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DriverPanel>

        <DriverPanel title="Who joined" meta={mixTotal ? `${mixTotal} people` : undefined}>
          <div className="p-4">
            <div className="flex h-3 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
              {mix.map((m) => <span key={m.k} className={`drv-seg block h-full ${m.tone}`} style={{ width: `${mixTotal ? (m.n / mixTotal) * 100 : 0}%` }} />)}
            </div>
            <ul className="m-0 mt-4 list-none space-y-2.5 p-0">
              {mix.map((m) => (
                <li key={m.k} className="flex items-center gap-2 text-[13px]">
                  <span className={`h-2.5 w-2.5 rounded-full ${m.tone}`} aria-hidden />
                  <span className="flex-1 text-neutral-700">{m.k}s</span>
                  <span className="text-[12px] tabular-nums text-neutral-400">{mixTotal ? Math.round((m.n / mixTotal) * 100) : 0}%</span>
                  <span className="w-8 text-right font-semibold tabular-nums text-neutral-900">{m.n}</span>
                </li>
              ))}
            </ul>
            <p className="m-0 mt-4 text-[11.5px] leading-4 text-neutral-500">Only travellers who complete bookings earn the driver credits. Owners and drivers count toward levels and bonuses.</p>
          </div>
        </DriverPanel>
      </div>

      <section className="drv-rise rounded-lg border border-solid border-neutral-200 bg-white">
        <div className="flex flex-wrap items-end gap-3 border-0 border-b border-solid border-neutral-100 px-3 pt-2">
          <nav className="flex gap-5" aria-label="Referral filters">
            {([["all", "All drivers"], ["with", "Referring"], ["none", "No referrals yet"], ["suspended", "Suspended"]] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined}
                className={`-mb-px inline-flex cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid bg-transparent px-0 py-2.5 text-[13px] font-medium [font-family:inherit] ${tab === k ? "border-[#02665e] text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}>
                {label}<span className="rounded bg-neutral-100 px-1.5 text-[11px] font-semibold tabular-nums text-neutral-600">{counts[k]}</span>
              </button>
            ))}
          </nav>
          <label className="relative mb-2 ml-auto min-w-[240px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input value={search} onChange={(e) => setSearch(e.target.value.replace(/[<>]/g, ""))} maxLength={100} placeholder="Search driver, phone or code"
              className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-3 text-[13px] outline-none focus:border-[#02665e]" />
          </label>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-[13px] text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading drivers...</div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center text-[13px] text-neutral-500">No drivers here.</div>
        ) : (
          <>
            <div className="overflow-x-auto p-3">
              <table className="w-full min-w-[1080px] table-fixed border-collapse text-[13px]">
                <colgroup>
                  <col className="w-[52px]" /><col /><col className="w-[190px]" /><col className="w-[110px]" /><col className="w-[90px]" />
                  <col className="w-[130px]" /><col className="w-[130px]" /><col className="w-[130px]" /><col className="w-[64px]" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={`${REG_TH} text-center`}>S/N</th>
                    <Sortable k="driver" label="Driver" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                    <th scope="col" className={`${REG_TH} text-left`}>Referral code</th>
                    <Sortable k="referred" label="Referred" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="right" />
                    <Sortable k="active" label="Active" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="right" />
                    <Sortable k="credits" label="Credits" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="right" />
                    <Sortable k="pending" label="Not paid" sortBy={sortBy} sortDir={sortDir} onSort={onSort} align="right" />
                    <Sortable k="last" label="Last joined" sortBy={sortBy} sortDir={sortDir} onSort={onSort} />
                    <th scope="col" className={`${REG_TH} text-center`}>Open</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((d, idx) => {
                    const raw = byDriver[d.id];
                    const x = raw && raw !== "error" ? raw : undefined;
                    const pending = raw === undefined;
                    const dash = pending ? <span className="inline-block h-3 w-8 animate-pulse rounded bg-neutral-100 align-middle" /> : raw === "error" ? <span className="text-[12px] text-rose-600">Failed</span> : null;
                    const activePct = x && x.totalReferrals ? (x.activeReferrals / x.totalReferrals) * 100 : 0;
                    return (
                      <tr key={d.id} onDoubleClick={() => setOpenId(d.id)} className={`cursor-pointer transition-colors hover:bg-[#02665e]/[0.04] ${idx % 2 ? "bg-neutral-50/70" : "bg-white"}`}>
                        <td className={`${REG_TD} text-center text-[12.5px] font-medium tabular-nums text-neutral-500`}>{start + idx + 1}</td>
                        <td className={REG_TD}>
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>{initials(d.name)}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium text-neutral-900">{titleCase(d.name)}</span>
                              <span className="block truncate text-[11.5px] text-neutral-500">{d.phone || d.email}</span>
                            </span>
                            {d.suspendedAt ? <span className="rounded bg-rose-50 px-1.5 text-[11px] font-semibold text-rose-700">Suspended</span> : null}
                          </span>
                        </td>
                        <td className={REG_TD}>
                          {x?.referralCode ? (
                            <span className="flex items-center gap-1.5"><span className="truncate font-mono text-[12.5px] font-semibold tracking-wide text-neutral-800">{x.referralCode}</span><CopyBtn k={`c${d.id}`} text={x.referralCode} label="Copy code" /></span>
                          ) : dash ?? <span className="text-[12px] text-neutral-400">None</span>}
                        </td>
                        <td className={`${REG_TD} text-right`}>{x ? <span className={`font-semibold tabular-nums ${x.totalReferrals ? "text-neutral-900" : "text-neutral-400"}`}>{x.totalReferrals}</span> : dash}</td>
                        <td className={`${REG_TD} text-right`}>
                          {x ? (
                            <span className="block">
                              <span className="block tabular-nums text-neutral-800">{x.activeReferrals}</span>
                              {x.totalReferrals ? <span className="mt-0.5 block h-1 overflow-hidden rounded-full bg-neutral-100" aria-hidden><span className="block h-full rounded-full bg-sky-500" style={{ width: `${activePct}%` }} /></span> : null}
                            </span>
                          ) : dash}
                        </td>
                        <td className={`${REG_TD} text-right tabular-nums`}>{x ? <span className={x.totalCredits ? "font-semibold text-neutral-900" : "text-neutral-400"}>{tzs(x.totalCredits)}</span> : dash}</td>
                        <td className={`${REG_TD} text-right tabular-nums`}>{x ? <span className={x.pendingCredits ? "font-semibold text-amber-700" : "text-neutral-400"}>{tzs(x.pendingCredits)}</span> : dash}</td>
                        <td className={`${REG_TD} whitespace-nowrap text-[12.5px] text-neutral-600`}>{x ? (lastJoin(x) ? eatDay(lastJoin(x)) : <span className="text-neutral-400">Never</span>) : dash}</td>
                        <td className={`${REG_TD} text-center`}>
                          <button type="button" onClick={() => setOpenId(d.id)} aria-label={`Open ${titleCase(d.name)}`}
                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-600 hover:border-[#02665e] hover:text-[#02665e]"><ChevronRight className="h-4 w-4" aria-hidden /></button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-0 border-t border-solid border-neutral-100 px-4 py-2.5">
              <p className="m-0 text-[12.5px] text-neutral-500">{start + 1} to {Math.min(start + PAGE_SIZE, rows.length)} of {rows.length} drivers{scanning ? `, counting referrals ${loaded} of ${drivers.length}` : ""}</p>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage <= 1}
                  className="h-8 cursor-pointer rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50">Previous</button>
                <span className="text-[12.5px] tabular-nums text-neutral-600">{safePage} of {pages}</span>
                <button type="button" onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={safePage >= pages}
                  className="h-8 cursor-pointer rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50">Next</button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Driver referrals popup */}
      {open ? (() => {
        const x = openData && openData !== "error" ? openData : undefined;
        const completed = x ? x.referrals.filter((r) => r.status === "completed").length : 0;
        const funnel = x ? [
          { label: "Joined with the link", n: x.totalReferrals, tone: "bg-neutral-400" },
          { label: "Active", n: x.activeReferrals, tone: "bg-sky-500" },
          { label: "Completed", n: completed, tone: "bg-[#02665e]" },
        ] : [];
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4" role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpenId(null); }}>
            <div className="drv drv-rise flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-2xl">
              <header className="bg-[#0b2420] px-5 pb-4 pt-4 text-white">
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-white/10 text-[14px] font-semibold" aria-hidden>{initials(open.name)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 text-[12px] font-semibold text-emerald-300/90">Driver referrals</p>
                    <h2 className="m-0 mt-0.5 truncate text-[18px] font-semibold">{titleCase(open.name)}</h2>
                    <p className="m-0 mt-0.5 truncate text-[12px] text-white/55">{[open.phone || open.email, x ? place(x.driver) : ""].filter(Boolean).join(" · ")}</p>
                  </div>
                  <button type="button" onClick={() => setOpenId(null)} aria-label="Close" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
                </div>
                {x ? (
                  <dl className="m-0 mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                    {[["People referred", x.totalReferrals.toLocaleString()], ["Active now", x.activeReferrals.toLocaleString()], ["Credits earned", tzs(x.totalCredits)], ["Not paid yet", tzs(x.pendingCredits)]].map(([k, v], i) => (
                      <div key={k}>
                        <dt className="text-[11.5px] text-white/50">{k}</dt>
                        <dd className={`m-0 mt-0.5 text-[20px] font-semibold tabular-nums leading-none ${i === 3 && x.pendingCredits > 0 ? "text-amber-300" : "text-white"}`}>{v}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto">
                {openData === undefined ? (
                  <div className="flex items-center justify-center gap-2 p-12 text-[13px] text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading referrals...</div>
                ) : openData === "error" ? (
                  <div className="p-12 text-center text-[13px] text-rose-700">This driver&apos;s referrals could not be loaded. Refresh the page to try again.</div>
                ) : x ? (
                  <div className="space-y-4 p-5">
                    <section className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                      <div className="rounded-md border border-solid border-neutral-200 p-3">
                        <p className="m-0 text-[12px] font-semibold text-neutral-500">Referral link</p>
                        <div className="mt-2 flex items-center gap-2">
                          <span className="rounded bg-neutral-100 px-2 py-1 font-mono text-[13px] font-semibold tracking-wide text-neutral-900">{x.referralCode || "None"}</span>
                          {x.referralCode ? <CopyBtn k="pc" text={x.referralCode} label="Copy code" /> : null}
                        </div>
                        {x.referralLink ? (
                          <div className="mt-2 flex items-center gap-2">
                            <a href={x.referralLink} target="_blank" rel="noopener noreferrer" className="flex min-w-0 flex-1 items-center gap-1 text-[12.5px] text-[#02665e] no-underline hover:underline"><Link2 className="h-3.5 w-3.5 flex-shrink-0" aria-hidden /><span className="truncate">{x.referralLink}</span></a>
                            <CopyBtn k="pl" text={x.referralLink} label="Copy link" />
                          </div>
                        ) : null}
                      </div>
                      <div className="rounded-md border border-solid border-neutral-200 p-3">
                        <p className="m-0 text-[12px] font-semibold text-neutral-500">How far they got</p>
                        <ul className="m-0 mt-2 list-none space-y-2 p-0">
                          {funnel.map((f) => (
                            <li key={f.label}>
                              <span className="flex items-center justify-between text-[12px]"><span className="text-neutral-600">{f.label}</span><span className="font-semibold tabular-nums text-neutral-900">{f.n}</span></span>
                              <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden><span className={`drv-seg block h-full rounded-full ${f.tone}`} style={{ width: `${x.totalReferrals ? (f.n / x.totalReferrals) * 100 : 0}%` }} /></span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </section>

                    {openRefs.length === 0 ? (
                      <div className="flex flex-col items-center rounded-md border border-dashed border-neutral-300 p-10 text-center text-[13px] text-neutral-500"><Users className="mb-2 h-7 w-7 text-neutral-300" aria-hidden />Nobody has joined through this driver&apos;s link yet.</div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[820px] table-fixed border-collapse text-[13px]">
                          <colgroup>
                            <col className="w-[52px]" /><col /><col className="w-[150px]" /><col className="w-[120px]" /><col className="w-[100px]" />
                            <col className="w-[100px]" /><col className="w-[120px]" /><col className="w-[120px]" />
                          </colgroup>
                          <thead>
                            <tr>
                              <th scope="col" className={`${REG_TH} text-center`}>S/N</th>
                              <Sortable k="name" label="Person" sortBy={refSort} sortDir={refDir} onSort={onRefSort} />
                              <th scope="col" className={`${REG_TH} text-left`}>Area</th>
                              <Sortable k="registered" label="Joined" sortBy={refSort} sortDir={refDir} onSort={onRefSort} />
                              <Sortable k="as" label="Joined as" sortBy={refSort} sortDir={refDir} onSort={onRefSort} />
                              <Sortable k="status" label="Status" sortBy={refSort} sortDir={refDir} onSort={onRefSort} />
                              <Sortable k="spend" label="Spent" sortBy={refSort} sortDir={refDir} onSort={onRefSort} align="right" />
                              <Sortable k="credits" label="Credits" sortBy={refSort} sortDir={refDir} onSort={onRefSort} align="right" />
                            </tr>
                          </thead>
                          <tbody>
                            {openRefs.map((r, idx) => {
                              const role = ROLE(r.registeredAs);
                              return (
                                <tr key={r.id} onClick={() => setViewing(r)} className={`cursor-pointer transition-colors hover:bg-[#02665e]/[0.04] ${idx % 2 ? "bg-neutral-50/70" : "bg-white"}`}>
                                  <td className={`${REG_TD} text-center text-[12.5px] font-medium tabular-nums text-neutral-500`}>{idx + 1}</td>
                                  <td className={REG_TD}>
                                    <span className="block truncate font-medium text-neutral-900">{titleCase(r.name)}</span>
                                    <span className="block truncate text-[11.5px] text-neutral-500">{r.phone || r.email}</span>
                                  </td>
                                  <td className={REG_TD}>{place(r) ? <span className="flex items-center gap-1 truncate text-neutral-700"><MapPin className="h-3 w-3 flex-shrink-0 text-neutral-400" aria-hidden />{place(r)}</span> : <span className="text-[12px] text-neutral-400">Not recorded</span>}</td>
                                  <td className={`${REG_TD} whitespace-nowrap text-[12.5px] tabular-nums text-neutral-700`}>{eatDay(r.registeredAt)}</td>
                                  <td className={REG_TD}><span className={`rounded px-1.5 py-0.5 text-[12px] font-semibold ring-1 ring-inset ${role.chip}`}>{role.label}</span></td>
                                  <td className={REG_TD}><span className={`inline-flex items-center gap-1.5 text-[12.5px] font-medium ${r.status === "completed" ? "text-emerald-700" : "text-sky-700"}`}><span className={`h-1.5 w-1.5 rounded-full ${r.status === "completed" ? "bg-emerald-500" : "bg-sky-500"}`} aria-hidden />{r.status === "completed" ? "Completed" : "Active"}</span></td>
                                  <td className={`${REG_TD} text-right tabular-nums text-neutral-900`}>{tzs(r.spend)}</td>
                                  <td className={`${REG_TD} text-right font-semibold tabular-nums text-neutral-900`}>{tzs(r.creditsEarned)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>

              <footer className="flex items-center justify-between gap-2 border-0 border-t border-solid border-neutral-100 px-5 py-3">
                {x && x.totalCredits > 0 ? (
                  <Link href="/admin/driver/referral" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#02665e] no-underline hover:underline">Manage referral credits<ExternalLink className="h-3.5 w-3.5" aria-hidden /></Link>
                ) : <span />}
                <Link href={recordHref("driver", open.id)} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#02665e] px-4 text-[13px] font-semibold text-white no-underline hover:bg-[#015049]">Driver file<ChevronRight className="h-4 w-4" aria-hidden /></Link>
              </footer>
            </div>
          </div>
        );
      })() : null}

      {/* Referred person */}
      {viewing ? (() => {
        const role = ROLE(viewing.registeredAs);
        const steps = [
          { label: "Link shared", at: viewing.linkSharedAt, done: true },
          { label: "Joined NoLSAF", at: viewing.registeredAt, done: true },
          { label: viewing.status === "completed" ? "Completed" : "Active", at: null as string | null, done: viewing.status === "completed" },
        ];
        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-neutral-950/40 p-4" role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget) setViewing(null); }}>
            <div className="drv drv-rise w-full max-w-md overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-2xl">
              <header className="flex items-start gap-3 border-0 border-b border-solid border-neutral-100 px-5 py-4">
                <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[13px] font-semibold text-neutral-600" aria-hidden>{initials(viewing.name)}</span>
                <div className="min-w-0 flex-1">
                  <h3 className="m-0 truncate text-[15px] font-semibold text-neutral-900">{titleCase(viewing.name)}</h3>
                  <p className="m-0 mt-0.5 text-[12px] text-neutral-500"><span className={`mr-1.5 rounded px-1.5 py-px text-[11px] font-semibold ring-1 ring-inset ${role.chip}`}>{role.label}</span>{place(viewing)}</p>
                </div>
                <button type="button" onClick={() => setViewing(null)} aria-label="Close" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-500 hover:text-neutral-900"><X className="h-4 w-4" /></button>
              </header>
              <div className="space-y-4 p-5">
                <ol className="m-0 list-none p-0">
                  {steps.map((s, i) => (
                    <li key={s.label} className="relative flex gap-3 pb-3 last:pb-0">
                      {i < steps.length - 1 ? <span className="absolute left-[9px] top-5 h-[calc(100%-12px)] w-0.5 bg-neutral-200" aria-hidden /> : null}
                      <span className={`relative inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full ${s.done ? "bg-[#02665e] text-white" : "bg-white ring-2 ring-sky-500"}`}>{s.done ? <Check className="h-3 w-3" aria-hidden /> : null}</span>
                      <span>
                        <span className="block text-[13px] font-medium text-neutral-900">{s.label}</span>
                        <span className="block text-[11.5px] text-neutral-500">{s.at ? eatStamp(s.at) : s.done ? "Done" : "Still using NoLSAF"}</span>
                      </span>
                    </li>
                  ))}
                </ol>
                <dl className="m-0 grid grid-cols-3 gap-3">
                  {[["Spent", tzs(viewing.spend)], ["Credits", tzs(viewing.creditsEarned)], ["Contact", viewing.phone || viewing.email || "None"]].map(([k, v]) => (
                    <div key={k} className="min-w-0 rounded-md bg-neutral-50 p-3">
                      <dt className="text-[11.5px] text-neutral-500">{k}</dt>
                      <dd className="m-0 mt-0.5 truncate text-[13px] font-semibold tabular-nums text-neutral-900" title={v}>{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
        );
      })() : null}
    </div>
  );
}
