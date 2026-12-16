"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Award, BarChart3, Check, ChevronRight, Edit, FileText, Gem, Gift, Loader2, Plus, Search, Trophy, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useAdminHref, useAdminQueryId } from "@/lib/adminRecordRefs";
import DriversHeader, { DRIVER_MOTION_CSS, DriverPanel, FigureBar, REWARD_TABS, initials, titleCase } from "@/components/admin/drivers/DriversHeader";

const api = apiClient;

type Driver = { id: number; name: string; email: string; phone?: string | null; suspendedAt?: string | null };
type BonusItem = {
  id: string;
  date: string;
  amount: number;
  period: string;
  status: string;
  reason: string | null;
  bonusReasonType?: string | null;
  paidAt: string | null;
  grantedBy: { id: number; name: string; email: string } | null;
};
type Row = BonusItem & { driver: Driver };
type ReasonType = { type: string; label: string; description?: string; defaultAmount?: number; icon?: string };
type SortKey = "date" | "driver" | "reason" | "period" | "amount" | "by";

/** Used only when the reason list cannot be loaded. */
const FALLBACK_REASONS: ReasonType[] = [
  { type: "PERFORMANCE_EXCELLENCE", label: "Performance excellence", description: "High ratings and completion rate", defaultAmount: 150000, icon: "Trophy" },
  { type: "VOLUME_ACHIEVEMENT", label: "Volume achievement", description: "Trip milestones and consistent activity", defaultAmount: 100000, icon: "BarChart3" },
  { type: "LOYALTY_RETENTION", label: "Loyalty and retention", description: "Long-term service and consistent availability", defaultAmount: 200000, icon: "Gem" },
  { type: "CUSTOM", label: "Custom reason", description: "Other reasons not covered above", defaultAmount: 0, icon: "Edit" },
];
const REASON_TONE: Record<string, string> = {
  PERFORMANCE_EXCELLENCE: "bg-amber-400",
  VOLUME_ACHIEVEMENT: "bg-sky-500",
  LOYALTY_RETENTION: "bg-violet-500",
  CUSTOM: "bg-neutral-400",
};
function ReasonIcon({ name, className = "h-4 w-4" }: { name?: string; className?: string }) {
  const map: Record<string, typeof Trophy> = { Trophy, BarChart3, Gem, Edit, FileText };
  const Icon = (name && map[name]) || Award;
  return <Icon className={className} aria-hidden />;
}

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
const monthKey = (d: Date) => d.toLocaleDateString("en-GB", { month: "2-digit", year: "numeric", timeZone: EAT_TZ });
const thisPeriod = () => new Date().toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: EAT_TZ });

export default function AdminDriversBonusesPage() {
  const searchParams = useSearchParams();
  const queryDriverId = useAdminQueryId("driver", searchParams?.get("driverId"), "driverId");
  const recordHref = useAdminHref();

  const [rows, setRows] = useState<Row[]>([]);
  const [rewarded, setRewarded] = useState<Driver[]>([]);
  const [allDrivers, setAllDrivers] = useState<Driver[]>([]);
  const [reasons, setReasons] = useState<ReasonType[]>(FALLBACK_REASONS);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [reasonFilter, setReasonFilter] = useState("");
  const [driverFilter, setDriverFilter] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [viewing, setViewing] = useState<Row | null>(null);

  // Grant form
  const [granting, setGranting] = useState(false);
  const [grantOpen, setGrantOpen] = useState(false);
  const [grantErr, setGrantErr] = useState<string | null>(null);
  const [grantDone, setGrantDone] = useState<string | null>(null);
  const [pickQuery, setPickQuery] = useState("");
  const [grantDriver, setGrantDriver] = useState<Driver | null>(null);
  const [form, setForm] = useState({ type: "PERFORMANCE_EXCELLENCE", period: thisPeriod(), reason: "" });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadErr(null);
    try {
      const r = await api.get<{ items: Driver[] }>("/api/admin/drivers/bonuses/drivers", { params: { take: 500 } });
      const list = r.data?.items ?? [];
      setRewarded(list);
      // One small request per rewarded driver; the list only holds drivers who were ever granted a bonus.
      const results = await Promise.all(
        list.slice(0, 80).map(async (d) => {
          try {
            const b = await api.get<{ items: BonusItem[] }>(`/admin/drivers/${d.id}/bonuses`, { params: { page: 1, pageSize: 100 } });
            return (b.data?.items ?? []).map((it) => ({ ...it, driver: d }));
          } catch {
            return [] as Row[];
          }
        }),
      );
      setRows(results.flat());
    } catch (err) {
      console.error("Failed to load bonuses", err);
      setLoadErr("Bonuses could not be loaded. Refresh to try again.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    (async () => {
      try {
        const r = await api.get<any>("/admin/bonuses/reason-types");
        const list: ReasonType[] = r.data?.data?.reasonTypes ?? r.data?.reasonTypes ?? [];
        if (list.length) setReasons(list);
      } catch {
        /* keep the fallback list */
      }
    })();
  }, [load]);

  const loadAllDrivers = useCallback(async () => {
    if (allDrivers.length) return;
    try {
      const r = await api.get<{ items: Driver[] }>("/api/admin/drivers", { params: { page: 1, pageSize: 500 } });
      setAllDrivers(r.data?.items ?? []);
    } catch {
      setAllDrivers(rewarded);
    }
  }, [allDrivers.length, rewarded]);

  // Deep link ?driverId= filters the ledger to that driver.
  useEffect(() => {
    if (queryDriverId && queryDriverId > 0) setDriverFilter(queryDriverId);
  }, [queryDriverId]);

  const reasonOf = useCallback((t?: string | null) => reasons.find((r) => r.type === t) ?? null, [reasons]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (driverFilter && r.driver.id !== driverFilter) return false;
      if (reasonFilter && (r.bonusReasonType || "CUSTOM") !== reasonFilter) return false;
      if (!q) return true;
      return [r.driver.name, r.driver.email, r.reason, r.period, r.grantedBy?.name].some((v) => String(v ?? "").toLowerCase().includes(q));
    });
  }, [rows, search, reasonFilter, driverFilter]);

  const sorted = useMemo(() => {
    const read = (r: Row): string | number => {
      switch (sortBy) {
        case "date": return new Date(r.date).getTime() || 0;
        case "driver": return r.driver.name.toLowerCase();
        case "reason": return reasonOf(r.bonusReasonType)?.label ?? "Custom";
        case "period": return new Date(`1 ${r.period}`).getTime() || 0;
        case "amount": return r.amount;
        case "by": return (r.grantedBy?.name ?? "").toLowerCase();
      }
    };
    return [...filtered].sort((a, b) => {
      const av = read(a);
      const bv = read(b);
      const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [filtered, sortBy, sortDir, reasonOf]);

  useEffect(() => setPage(1), [search, reasonFilter, driverFilter, sortBy, sortDir]);

  const totalAmount = rows.reduce((n, r) => n + (r.amount || 0), 0);
  const nowKey = monthKey(new Date());
  const thisMonth = rows.filter((r) => monthKey(new Date(r.date)) === nowKey).reduce((n, r) => n + (r.amount || 0), 0);
  const shownTotal = filtered.reduce((n, r) => n + (r.amount || 0), 0);

  const byReason = useMemo(() => {
    const m = new Map<string, { n: number; amount: number }>();
    for (const r of rows) {
      const k = r.bonusReasonType || "CUSTOM";
      const cur = m.get(k) ?? { n: 0, amount: 0 };
      m.set(k, { n: cur.n + 1, amount: cur.amount + (r.amount || 0) });
    }
    return [...m.entries()].sort((a, b) => b[1].amount - a[1].amount);
  }, [rows]);

  const topDrivers = useMemo(() => {
    const m = new Map<number, { d: Driver; n: number; amount: number; last: string }>();
    for (const r of rows) {
      const cur = m.get(r.driver.id) ?? { d: r.driver, n: 0, amount: 0, last: r.date };
      m.set(r.driver.id, { d: r.driver, n: cur.n + 1, amount: cur.amount + (r.amount || 0), last: new Date(r.date) > new Date(cur.last) ? r.date : cur.last });
    }
    return [...m.values()].sort((a, b) => b.amount - a.amount).slice(0, 5);
  }, [rows]);

  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, pages);
  const start = (safePage - 1) * PAGE_SIZE;
  const paged = sorted.slice(start, start + PAGE_SIZE);

  function toggleSort(k: SortKey) {
    if (sortBy === k) setSortDir((p) => (p === "asc" ? "desc" : "asc"));
    else {
      setSortBy(k);
      setSortDir(k === "driver" || k === "reason" || k === "by" ? "asc" : "desc");
    }
  }
  const SortTh = ({ k, label, align = "left" }: { k: SortKey; label: string; align?: "left" | "right" }) => (
    <th scope="col" className={`${REG_TH} ${align === "right" ? "text-right" : "text-left"}`}>
      <button type="button" onClick={() => toggleSort(k)}
        className={`inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold [font-family:inherit] ${sortBy === k ? "text-[#02665e]" : "text-neutral-700 hover:text-[#02665e]"}`}>
        {label}
        {sortBy === k ? (sortDir === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />) : <ArrowUpDown className="h-3 w-3 text-neutral-400" aria-hidden />}
      </button>
    </th>
  );

  const selectedReason = reasonOf(form.type) ?? reasons[0];
  const amount = Number(selectedReason?.defaultAmount ?? 0);
  const driverHistory = grantDriver ? rows.filter((r) => r.driver.id === grantDriver.id) : [];
  const samePeriod = driverHistory.filter((r) => r.period.trim().toLowerCase() === form.period.trim().toLowerCase());
  const pickList = useMemo(() => {
    const q = pickQuery.trim().toLowerCase();
    const src = allDrivers.length ? allDrivers : rewarded;
    return src.filter((d) => !q || d.name.toLowerCase().includes(q) || d.email.toLowerCase().includes(q) || String(d.phone ?? "").includes(q)).slice(0, 8);
  }, [allDrivers, rewarded, pickQuery]);

  const openGrant = (d?: Driver) => {
    setGrantErr(null);
    setGrantDriver(d ?? null);
    setPickQuery("");
    setForm({ type: "PERFORMANCE_EXCELLENCE", period: thisPeriod(), reason: "" });
    setGrantOpen(true);
    void loadAllDrivers();
  };

  async function grant() {
    if (!grantDriver || amount <= 0) return;
    setGranting(true);
    setGrantErr(null);
    try {
      await api.post("/admin/bonuses/grant-driver", {
        driverId: grantDriver.id,
        amount,
        bonusReasonType: form.type,
        reason: form.reason.trim() || undefined,
        period: form.period.trim() || undefined,
      });
      setGrantOpen(false);
      setGrantDone(`${tzs(amount)} granted to ${titleCase(grantDriver.name)}`);
      setTimeout(() => setGrantDone(null), 5000);
      await load();
    } catch (err: any) {
      setGrantErr(err?.response?.data?.error || err?.response?.data?.message || "The bonus was not granted. Try again.");
    } finally {
      setGranting(false);
    }
  }

  const filterDriver = driverFilter ? rewarded.find((d) => d.id === driverFilter) ?? rows.find((r) => r.driver.id === driverFilter)?.driver : null;

  return (
    <div className="drv w-full min-w-0 space-y-4">
      <style>{DRIVER_MOTION_CSS}</style>

      <DriversHeader
        kicker="Rewards"
        title="Driver bonuses"
        subtitle="Money NoLSAF gives drivers on top of trip earnings. Every bonus is recorded as a NoLSAF expense."
        loading={loading}
        onRefresh={() => void load()}
        activeHref="/admin/drivers/bonuses"
        tabs={REWARD_TABS}
        figures={[
          { label: "Granted in total", value: tzs(totalAmount) },
          { label: "This month", value: tzs(thisMonth), visual: <FigureBar pct={totalAmount ? (thisMonth / totalAmount) * 100 : 0} />, hint: "EAT calendar month" },
          { label: "Bonuses", value: rows.length },
          { label: "Drivers rewarded", value: rewarded.length },
        ]}
        actions={
          <button type="button" onClick={() => openGrant()}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-emerald-400 px-3 text-[12.5px] font-semibold text-[#0b2420] [font-family:inherit] hover:bg-emerald-300">
            <Plus className="h-4 w-4" aria-hidden />Grant bonus
          </button>
        }
      />

      {grantDone ? (
        <div className="flex items-center gap-2 rounded-lg border border-solid border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[13px] text-emerald-800" role="status"><Check className="h-4 w-4" aria-hidden />{grantDone}</div>
      ) : null}
      {loadErr ? (
        <div className="flex items-center gap-2 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700"><AlertTriangle className="h-4 w-4" aria-hidden />{loadErr}</div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DriverPanel title="Where the money went" meta="By reason">
          {byReason.length === 0 ? (
            <p className="m-0 p-4 text-[13px] text-neutral-500">{loading ? "Loading..." : "No bonuses granted yet."}</p>
          ) : (
            <ul className="m-0 list-none space-y-3 p-4">
              {byReason.map(([k, v]) => {
                const r = reasonOf(k);
                const active = reasonFilter === k;
                return (
                  <li key={k}>
                    <button type="button" onClick={() => setReasonFilter(active ? "" : k)} aria-pressed={active}
                      className={`block w-full cursor-pointer rounded-md border border-solid p-2 text-left [font-family:inherit] ${active ? "border-[#02665e] bg-[#02665e]/[0.04]" : "border-transparent bg-transparent hover:bg-neutral-50"}`}>
                      <span className="flex items-center gap-2 text-[13px]">
                        <ReasonIcon name={r?.icon} className="h-4 w-4 text-neutral-500" />
                        <span className="flex-1 truncate font-medium text-neutral-900">{r?.label ?? titleCase(k.replace(/_/g, " "))}</span>
                        <span className="text-[12px] text-neutral-500">{v.n}</span>
                        <span className="w-[120px] text-right font-semibold tabular-nums text-neutral-900">{tzs(v.amount)}</span>
                      </span>
                      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
                        <span className={`drv-seg block h-full rounded-full ${REASON_TONE[k] ?? "bg-[#02665e]"}`} style={{ width: `${totalAmount ? (v.amount / totalAmount) * 100 : 0}%` }} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </DriverPanel>

        <DriverPanel title="Most rewarded drivers" meta="Top 5">
          {topDrivers.length === 0 ? (
            <p className="m-0 p-4 text-[13px] text-neutral-500">{loading ? "Loading..." : "No drivers rewarded yet."}</p>
          ) : (
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
              {topDrivers.map(({ d, n, amount: a, last }, i) => (
                <li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="w-4 text-[12px] font-semibold tabular-nums text-neutral-400">{i + 1}</span>
                  <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>{initials(d.name)}</span>
                  <button type="button" onClick={() => setDriverFilter(driverFilter === d.id ? null : d.id)} className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left [font-family:inherit]">
                    <span className="block truncate text-[13px] font-medium text-neutral-900 hover:text-[#02665e]">{titleCase(d.name)}</span>
                    <span className="block text-[11.5px] text-neutral-500">{n} {n === 1 ? "bonus" : "bonuses"}, last {eatDay(last)}</span>
                  </button>
                  <span className="text-[13px] font-semibold tabular-nums text-neutral-900">{tzs(a)}</span>
                  <button type="button" onClick={() => openGrant(d)} aria-label={`Grant ${titleCase(d.name)} a bonus`}
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-600 hover:border-[#02665e] hover:text-[#02665e]"><Gift className="h-3.5 w-3.5" aria-hidden /></button>
                </li>
              ))}
            </ul>
          )}
        </DriverPanel>
      </div>

      <section className="drv-rise rounded-lg border border-solid border-neutral-200 bg-white">
        <header className="flex flex-wrap items-center gap-2 border-0 border-b border-solid border-neutral-100 p-3">
          <h2 className="m-0 mr-2 text-[14px] font-semibold text-neutral-900">All bonuses</h2>
          {filterDriver ? (
            <span className="inline-flex items-center gap-1 rounded bg-[#02665e]/10 px-2 py-1 text-[12px] font-medium text-[#02665e]">
              {titleCase(filterDriver.name)}
              <button type="button" onClick={() => setDriverFilter(null)} aria-label="Show all drivers" className="cursor-pointer border-0 bg-transparent p-0 text-[#02665e]"><X className="h-3.5 w-3.5" /></button>
            </span>
          ) : null}
          {reasonFilter ? (
            <span className="inline-flex items-center gap-1 rounded bg-neutral-100 px-2 py-1 text-[12px] font-medium text-neutral-700">
              {reasonOf(reasonFilter)?.label ?? reasonFilter}
              <button type="button" onClick={() => setReasonFilter("")} aria-label="Show all reasons" className="cursor-pointer border-0 bg-transparent p-0 text-neutral-500"><X className="h-3.5 w-3.5" /></button>
            </span>
          ) : null}
          <span className="text-[12.5px] tabular-nums text-neutral-500">{filtered.length} shown, {tzs(shownTotal)}</span>
          <label className="relative ml-auto min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search driver, note or period"
              className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-3 text-[13px] outline-none focus:border-[#02665e]" />
          </label>
        </header>

        {loading && rows.length === 0 ? (
          <div className="flex items-center justify-center gap-2 p-12 text-[13px] text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Loading bonuses...</div>
        ) : sorted.length === 0 ? (
          <div className="p-12 text-center text-[13px] text-neutral-500">
            {rows.length === 0 ? "No bonuses have been granted yet." : "No bonuses match these filters."}
          </div>
        ) : (
          <>
            <div className={`overflow-x-auto p-3 ${loading ? "opacity-60" : ""}`}>
              <table className="w-full min-w-[1000px] table-fixed border-collapse text-[13px]">
                <colgroup>
                  <col className="w-[52px]" /><col className="w-[170px]" /><col className="w-[200px]" /><col className="w-[190px]" />
                  <col /><col className="w-[100px]" /><col className="w-[130px]" /><col className="w-[140px]" /><col className="w-[64px]" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={`${REG_TH} text-center`}>S/N</th>
                    <SortTh k="date" label="Granted on" />
                    <SortTh k="driver" label="Driver" />
                    <SortTh k="reason" label="Reason" />
                    <th scope="col" className={`${REG_TH} text-left`}>Note</th>
                    <SortTh k="period" label="Period" />
                    <SortTh k="amount" label="Amount" align="right" />
                    <SortTh k="by" label="Granted by" />
                    <th scope="col" className={`${REG_TH} text-center`}>Open</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((r, idx) => {
                    const rt = reasonOf(r.bonusReasonType);
                    return (
                      <tr key={`${r.driver.id}-${r.id}`} onDoubleClick={() => setViewing(r)} className={`cursor-pointer transition-colors hover:bg-[#02665e]/[0.04] ${idx % 2 ? "bg-neutral-50/70" : "bg-white"}`}>
                        <td className={`${REG_TD} text-center text-[12.5px] font-medium tabular-nums text-neutral-500`}>{start + idx + 1}</td>
                        <td className={`${REG_TD} whitespace-nowrap text-[12.5px] tabular-nums text-neutral-700`}>{eatStamp(r.date)}</td>
                        <td className={REG_TD}>
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>{initials(r.driver.name)}</span>
                            <span className="truncate font-medium text-neutral-900">{titleCase(r.driver.name)}</span>
                          </span>
                        </td>
                        <td className={REG_TD}>
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className={`h-2 w-2 flex-shrink-0 rounded-full ${REASON_TONE[r.bonusReasonType || "CUSTOM"] ?? "bg-neutral-400"}`} aria-hidden />
                            <span className="truncate text-neutral-800">{rt?.label ?? (r.bonusReasonType ? titleCase(r.bonusReasonType.replace(/_/g, " ")) : "Custom")}</span>
                          </span>
                        </td>
                        <td className={REG_TD}><span className="block truncate text-neutral-600" title={r.reason ?? ""}>{r.reason || "No note"}</span></td>
                        <td className={`${REG_TD} whitespace-nowrap text-neutral-700`}>{r.period}</td>
                        <td className={`${REG_TD} text-right font-semibold tabular-nums text-neutral-900`}>{tzs(r.amount)}</td>
                        <td className={REG_TD}><span className="block truncate text-neutral-700">{r.grantedBy?.name ? titleCase(r.grantedBy.name) : "Not recorded"}</span></td>
                        <td className={`${REG_TD} text-center`}>
                          <button type="button" onClick={() => setViewing(r)} aria-label="Open bonus"
                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-600 hover:border-[#02665e] hover:text-[#02665e]"><ChevronRight className="h-4 w-4" aria-hidden /></button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-0 border-t border-solid border-neutral-100 px-4 py-2.5">
              <p className="m-0 text-[12.5px] text-neutral-500">{start + 1} to {Math.min(start + PAGE_SIZE, sorted.length)} of {sorted.length} bonuses</p>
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

      {/* Bonus detail */}
      {viewing ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4" role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget) setViewing(null); }}>
          <div className="drv drv-rise w-full max-w-md overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-2xl">
            <header className="bg-[#0b2420] px-5 py-4 text-white">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="m-0 text-[12px] font-semibold text-emerald-300/90">Driver bonus</p>
                  <p className="m-0 mt-1 text-[24px] font-semibold tabular-nums">{tzs(viewing.amount)}</p>
                  <p className="m-0 mt-0.5 text-[12px] text-white/55">{reasonOf(viewing.bonusReasonType)?.label ?? "Custom"} · {viewing.period}</p>
                </div>
                <button type="button" onClick={() => setViewing(null)} aria-label="Close" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
              </div>
            </header>
            <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3 p-5 text-[13px]">
              <div className="col-span-2"><dt className="text-[11.5px] text-neutral-500">Driver</dt><dd className="m-0 mt-0.5 font-medium text-neutral-900">{titleCase(viewing.driver.name)} <span className="font-normal text-neutral-500">· {viewing.driver.email}</span></dd></div>
              <div><dt className="text-[11.5px] text-neutral-500">Granted on</dt><dd className="m-0 mt-0.5 font-medium text-neutral-900">{eatStamp(viewing.date)}</dd></div>
              <div><dt className="text-[11.5px] text-neutral-500">Granted by</dt><dd className="m-0 mt-0.5 font-medium text-neutral-900">{viewing.grantedBy?.name ? titleCase(viewing.grantedBy.name) : "Not recorded"}</dd></div>
              <div className="col-span-2"><dt className="text-[11.5px] text-neutral-500">Note</dt><dd className="m-0 mt-0.5 whitespace-pre-line text-neutral-800">{viewing.reason || "No note"}</dd></div>
              <div className="col-span-2 rounded-md bg-neutral-50 px-3 py-2 text-[12px] text-neutral-600">Recorded as a NoLSAF expense under partner bonuses.</div>
            </dl>
            <footer className="flex justify-end gap-2 border-0 border-t border-solid border-neutral-100 px-5 py-3">
              <button type="button" onClick={() => { const d = viewing.driver; setViewing(null); openGrant(d); }}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-3 text-[13px] font-semibold text-neutral-700 [font-family:inherit] hover:bg-neutral-50"><Gift className="h-4 w-4" aria-hidden />Grant another</button>
              <Link href={recordHref("driver", viewing.driver.id)} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#02665e] px-4 text-[13px] font-semibold text-white no-underline hover:bg-[#015049]">Driver file<ChevronRight className="h-4 w-4" aria-hidden /></Link>
            </footer>
          </div>
        </div>
      ) : null}

      {/* Grant */}
      {grantOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4" role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget && !granting) setGrantOpen(false); }}>
          <div className="drv drv-rise flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-2xl">
            <header className="flex items-start justify-between gap-3 bg-[#0b2420] px-5 py-4 text-white">
              <div>
                <p className="m-0 text-[12px] font-semibold text-emerald-300/90">Rewards</p>
                <h2 className="m-0 mt-0.5 text-[17px] font-semibold">Grant a bonus</h2>
              </div>
              <button type="button" onClick={() => setGrantOpen(false)} disabled={granting} aria-label="Close" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              {/* 1 Driver */}
              <section>
                <p className="m-0 text-[12px] font-semibold text-neutral-500"><span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#02665e] text-[10px] text-white">1</span>Driver</p>
                {grantDriver ? (
                  <div className="mt-2 flex items-center gap-3 rounded-md border border-solid border-[#02665e]/30 bg-[#02665e]/[0.04] p-2.5">
                    <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[11px] font-semibold text-[#02665e]" aria-hidden>{initials(grantDriver.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-neutral-900">{titleCase(grantDriver.name)}</span>
                      <span className="block truncate text-[11.5px] text-neutral-500">{driverHistory.length ? `${driverHistory.length} earlier ${driverHistory.length === 1 ? "bonus" : "bonuses"}, ${tzs(driverHistory.reduce((n, r) => n + r.amount, 0))}` : "First bonus for this driver"}</span>
                    </span>
                    <button type="button" onClick={() => setGrantDriver(null)} className="cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-[#02665e] [font-family:inherit]">Change</button>
                  </div>
                ) : (
                  <div className="mt-2">
                    <label className="relative block">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
                      <input autoFocus value={pickQuery} onChange={(e) => setPickQuery(e.target.value)} placeholder="Search any driver by name, email or phone"
                        className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-3 text-[13px] outline-none focus:border-[#02665e]" />
                    </label>
                    <ul className="m-0 mt-1 max-h-[220px] list-none divide-y divide-neutral-100 overflow-y-auto rounded-md border border-solid border-neutral-200 p-0">
                      {pickList.length === 0 ? <li className="px-3 py-3 text-[12.5px] text-neutral-500">{allDrivers.length ? "No driver matches." : "Loading drivers..."}</li> : pickList.map((d) => (
                        <li key={d.id}>
                          <button type="button" onClick={() => setGrantDriver(d)} disabled={Boolean(d.suspendedAt)}
                            className="flex w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent px-3 py-2 text-left [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50">
                            <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[11px] font-semibold text-neutral-600" aria-hidden>{initials(d.name)}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium text-neutral-900">{titleCase(d.name)}</span>
                              <span className="block truncate text-[11.5px] text-neutral-500">{d.phone || d.email}</span>
                            </span>
                            {d.suspendedAt ? <span className="text-[11px] font-semibold text-rose-700">Suspended</span> : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              {/* 2 Reason */}
              <section>
                <p className="m-0 text-[12px] font-semibold text-neutral-500"><span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#02665e] text-[10px] text-white">2</span>Reason</p>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {reasons.map((r) => {
                    const on = form.type === r.type;
                    return (
                      <button key={r.type} type="button" onClick={() => setForm((f) => ({ ...f, type: r.type }))} aria-pressed={on}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-md border border-solid p-2.5 text-left [font-family:inherit] ${on ? "border-[#02665e] bg-[#02665e]/[0.04]" : "border-neutral-200 bg-white hover:border-neutral-300"}`}>
                        <span className={`mt-0.5 inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md ${on ? "bg-[#02665e] text-white" : "bg-neutral-100 text-neutral-600"}`}><ReasonIcon name={r.icon} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-semibold text-neutral-900">{r.label}</span>
                          <span className="block text-[11.5px] leading-4 text-neutral-500">{r.description}</span>
                          <span className="mt-1 block text-[12px] font-semibold tabular-nums text-neutral-800">{r.defaultAmount ? tzs(r.defaultAmount) : "No set amount"}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 3 Details */}
              <section className="grid grid-cols-1 gap-3 sm:grid-cols-[140px_minmax(0,1fr)]">
                <label className="block">
                  <span className="text-[12px] font-semibold text-neutral-500"><span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#02665e] text-[10px] text-white">3</span>Period</span>
                  <input value={form.period} onChange={(e) => setForm((f) => ({ ...f, period: e.target.value }))} placeholder="Dec 2026"
                    className="mt-2 h-9 w-full rounded-md border border-solid border-neutral-200 bg-white px-3 text-[13px] outline-none focus:border-[#02665e]" />
                </label>
                <label className="block">
                  <span className="text-[12px] font-semibold text-neutral-500">Note for the driver (optional)</span>
                  <input value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} maxLength={240} placeholder="Leave empty to use the standard wording"
                    className="mt-2 h-9 w-full rounded-md border border-solid border-neutral-200 bg-white px-3 text-[13px] outline-none focus:border-[#02665e]" />
                </label>
              </section>

              {samePeriod.length ? (
                <p className="m-0 flex items-start gap-1.5 rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden />This driver already has {samePeriod.length === 1 ? "a bonus" : `${samePeriod.length} bonuses`} for {form.period}. Check it is not a double grant.
                </p>
              ) : null}
              {selectedReason && !amount ? (
                <p className="m-0 flex items-start gap-1.5 rounded-md bg-neutral-100 px-3 py-2 text-[12px] text-neutral-700">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden />{selectedReason.label} has no set amount, so it cannot be granted from here yet.
                </p>
              ) : null}
              {grantErr ? <p className="m-0 rounded-md bg-rose-50 px-3 py-2 text-[12px] text-rose-700">{grantErr}</p> : null}
            </div>

            <footer className="flex items-center justify-between gap-3 border-0 border-t border-solid border-neutral-100 px-5 py-3">
              <span className="min-w-0">
                <span className="block text-[11.5px] text-neutral-500">Bonus amount, set by the reason</span>
                <span className="block text-[18px] font-semibold tabular-nums text-neutral-900">{tzs(amount)}</span>
              </span>
              <span className="flex gap-2">
                <button type="button" onClick={() => setGrantOpen(false)} disabled={granting}
                  className="h-9 cursor-pointer rounded-md border border-solid border-neutral-200 bg-white px-4 text-[13px] font-semibold text-neutral-700 [font-family:inherit] hover:bg-neutral-50">Not now</button>
                <button type="button" onClick={() => void grant()} disabled={granting || !grantDriver || amount <= 0}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white [font-family:inherit] hover:bg-[#015049] disabled:cursor-not-allowed disabled:opacity-50">
                  {granting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Gift className="h-4 w-4" aria-hidden />}Grant {tzs(amount)}
                </button>
              </span>
            </footer>
          </div>
        </div>
      ) : null}
    </div>
  );
}
