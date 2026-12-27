"use client";
import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, Calendar, Check, CheckCircle2, Loader2, Printer, Receipt, Search, Star, TrendingUp, Wallet, X } from "lucide-react";
import DatePicker from "@/components/ui/DatePicker";
import apiClient from "@/lib/apiClient";
import Chart from "@/components/Chart";
import type { ChartData } from "chart.js";
import DriversHeader, { DRIVER_MOTION_CSS, DriverPanel, FigureBar, PAYOUT_TABS, Sparkline, initials, titleCase } from "@/components/admin/drivers/DriversHeader";
import { payoutFacts, printDriverPayoutReceipt } from "@/components/admin/drivers/printDriverPayoutReceipt";
import { useAdminHref } from "@/lib/adminRecordRefs";

// Use same-origin for HTTP calls so Next.js rewrites proxy to the API
const api = apiClient;

function authify() {}

type PaidRow = {
  id: number;
  trip: {
    id: number;
    code: string;
    status: string;
    scheduledAt: string | null;
    pickup: string;
    dropoff: string;
    pickupCoordinate?: string | null;
    dropoffCoordinate?: string | null;
    distanceKm?: number | null;
    durationMinutes?: number | null;
    tripType?: string | null;
    vehicleType: string | null;
  };
  driver: { id: number; name: string; email: string; phone: string | null } | null;
  gross: number;
  commissionAmount: number;
  netPaid: number;
  paidAt: string;
  paymentMethod: string | null;
  paymentRef: string | null;
  paidBy: { id: number; name: string; email: string } | null;
};

type TripDetailsResponse = {
  trip: {
    id: number;
    tripCode: string;
    status: string;
    scheduledAt: string | null;
    pickupTime: string | null;
    dropoffTime: string | null;
    accomplishedAt: string | null;
    pickup: string;
    dropoff: string;
    pickupCoordinate?: string | null;
    dropoffCoordinate?: string | null;
    distanceKm?: number | null;
    durationMinutes?: number | null;
    tripType?: string | null;
    vehicleType: string | null;
    passengerCount: number | null;
    amount: number;
    currency: string;
    paymentStatus: string | null;
    paymentMethod: string | null;
    paymentRef: string | null;
    notes: string | null;
    customerRating: number | null;
    customerReview: string | null;
    driverRating: number | null;
    driverReview: string | null;
    createdAt: string | null;
    updatedAt: string | null;
    user: { id: number; name: string; email: string; phone: string | null } | null;
    driver: { id: number; name: string; email: string; phone: string | null } | null;
    payout: {
      id: number;
      status: string;
      currency: string;
      grossAmount: number | null;
      commissionPercent: number | null;
      commissionAmount: number | null;
      netPaid: number | null;
      approvedAt: string | null;
      paidAt: string | null;
      paymentMethod: string | null;
      paymentRef: string | null;
      createdAt: string | null;
      updatedAt: string | null;
      approvedBy: { id: number; name: string | null; email: string | null } | null;
      paidBy: { id: number; name: string | null; email: string | null } | null;
    } | null;
  };
};

type PaidStats = {
  date: string;
  count: number;
  totalPaid: number;
  totalCommission: number;
};

type PaidStatsResponse = {
  stats: PaidStats[];
  summary: {
    totalPaid: number;
    totalCount: number;
    totalCommission: number;
    averagePayment: number;
  };
  period: string;
  startDate: string;
  endDate: string;
};

/* Register table, same as Driver trips. */
const REG_TH = "whitespace-nowrap border border-solid border-neutral-200 bg-neutral-100 px-3 py-2.5 text-[13px] font-semibold text-neutral-700";
const REG_TD = "h-11 border border-solid border-neutral-200 px-3 py-1.5 align-middle";
const PERIOD_LABEL: Record<string, string> = { "7d": "Last 7 days", "30d": "Last 30 days", month: "This month", year: "This year" };
const PERIOD_SHORT: Record<string, string> = { "7d": "7 days", "30d": "30 days", month: "Month", year: "Year" };
const EAT_TZ = "Africa/Dar_es_Salaam";
const eatStamp = (iso: string | null | undefined) => {
  const d = new Date(String(iso ?? ""));
  return iso && Number.isFinite(d.getTime()) ? `${d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT_TZ })} EAT` : "Not recorded";
};
const eatShort = (iso: string | null | undefined) => {
  const d = new Date(String(iso ?? ""));
  return iso && Number.isFinite(d.getTime()) ? d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT_TZ }) : "-";
};
/** First part of an address, or the coordinate when there is none. */
function placeShort(address?: string | null, coordinate?: string | null) {
  const a = String(address ?? "").trim();
  if (!a || a === "N/A") return coordinate || "Not recorded";
  const first = a.split(/\s+-\s+|,/)[0]?.trim() || a;
  return first.split(/\s+/).map((w) => (w.length > 3 && w === w.toUpperCase() ? w.charAt(0) + w.slice(1).toLowerCase() : w)).join(" ");
}

type PaidSortKey = "trip" | "driver" | "route" | "gross" | "commission" | "netPaid" | "paidAt" | "paidBy";
type SortDir = "asc" | "desc";

function formatDurationMinutes(value: number | null | undefined) {
  if (value == null || !Number.isFinite(Number(value))) return "N/A";
  const hours = Math.floor(Number(value) / 60);
  const minutes = Math.round(Number(value) % 60);
  if (hours <= 0) return `${minutes} min`;
  if (minutes <= 0) return `${hours} hr`;
  return `${hours} hr ${minutes} min`;
}

function formatTripType(value: string | null | undefined) {
  const normalized = String(value || "").toUpperCase();
  if (normalized.includes("AUTO")) return "Auto-dispatched";
  return "Scheduled";
}

function paymentClass(method: string | null | undefined) {
  const normalized = String(method || "").toUpperCase();
  if (normalized.includes("PESA") || normalized.includes("AIRTEL") || normalized.includes("TIGO") || normalized.includes("HALO")) {
    return "Mobile money payout";
  }
  if (normalized.includes("BANK")) return "Bank disbursement";
  if (normalized.includes("CASH")) return "Cash settlement";
  return "Driver payout";
}


export default function AdminDriversPaidPage() {
  const recordHref = useAdminHref();
  const [printErr, setPrintErr] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [date, setDate] = useState<string | string[]>("");
  const [q, setQ] = useState("");
  const [list, setList] = useState<PaidRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<PaidSortKey>("paidAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [total, setTotal] = useState(0);
  const pageSize = 30;
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  
  // Stats state
  const [statsPeriod, setStatsPeriod] = useState<string>("30d");
  const [statsData, setStatsData] = useState<PaidStatsResponse | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [detailsTripId, setDetailsTripId] = useState<number | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [detailsData, setDetailsData] = useState<TripDetailsResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params: any = {
        page,
        pageSize,
      };
      if (date) {
        if (Array.isArray(date)) {
          params.start = date[0];
          params.end = date[1];
        } else {
          params.date = date;
        }
      }
      if (q) params.q = q;

      const r = await api.get<{ items: PaidRow[]; total: number }>("/api/admin/drivers/paid", { params });
      setList(r.data?.items ?? []);
      setTotal(r.data?.total ?? 0);
    } catch (err) {
      console.error("Failed to load paid records", err);
      setList([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, date, q]);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const r = await api.get<PaidStatsResponse>("/api/admin/drivers/paid/stats", {
        params: { period: statsPeriod },
      });
      setStatsData(r.data);
    } catch (err) {
      console.error("Failed to load payment statistics", err);
      setStatsData(null);
    } finally {
      setStatsLoading(false);
    }
  }, [statsPeriod]);

  useEffect(() => {
    authify();
    load();
  }, [load]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const openDetails = useCallback(async (tripId: number) => {
    setDetailsTripId(tripId);
    setDetailsOpen(true);
    setDetailsLoading(true);
    setDetailsError(null);
    try {
      const response = await api.get<TripDetailsResponse>(`/api/admin/drivers/trips/${tripId}`);
      setDetailsData(response.data);
    } catch (err) {
      console.error("Failed to load trip details", err);
      setDetailsData(null);
      setDetailsError("Unable to load trip details right now.");
    } finally {
      setDetailsLoading(false);
    }
  }, []);

  const closeDetails = useCallback(() => {
    setPrintErr(null);
    setDetailsOpen(false);
    setDetailsTripId(null);
    setDetailsLoading(false);
    setDetailsError(null);
    setDetailsData(null);
  }, []);

  const pages = Math.max(1, Math.ceil(total / pageSize));
  const dateLabel = (() => {
    const day = (v: string) => {
      const d = new Date(`${v}T00:00:00`);
      return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : v;
    };
    if (!date || (Array.isArray(date) && date.length === 0)) return "";
    if (Array.isArray(date)) return date[1] && date[1] !== date[0] ? `${day(date[0])} to ${day(date[1])}` : day(date[0]);
    return day(date);
  })();
  const sortedPayments = useMemo(() => {
    const valueFor = (payment: PaidRow): string | number => {
      switch (sortKey) {
        case "trip":
          return payment.trip.code || "";
        case "driver":
          return payment.driver?.name || "";
        case "route":
          return `${payment.trip.pickup || ""} ${payment.trip.dropoff || ""}`;
        case "gross":
          return payment.gross;
        case "commission":
          return payment.commissionAmount;
        case "netPaid":
          return payment.netPaid;
        case "paidBy":
          return payment.paidBy?.name || "";
        case "paidAt":
        default:
          return new Date(payment.paidAt || "").getTime() || 0;
      }
    };

    return [...list].sort((a, b) => {
      const aValue = valueFor(a);
      const bValue = valueFor(b);
      const result =
        typeof aValue === "number" && typeof bValue === "number"
          ? aValue - bValue
          : String(aValue).localeCompare(String(bValue), undefined, { numeric: true, sensitivity: "base" });
      return sortDir === "asc" ? result : -result;
    });
  }, [list, sortDir, sortKey]);

  const handleSort = useCallback((key: PaidSortKey) => {
    setSortKey((current) => {
      if (current === key) {
        setSortDir((direction) => (direction === "asc" ? "desc" : "asc"));
        return current;
      }
      setSortDir(key === "paidAt" || key === "gross" || key === "commission" || key === "netPaid" ? "desc" : "asc");
      return key;
    });
  }, []);

  const SortTh = ({ k, label, align = "center" }: { k: PaidSortKey; label: string; align?: "left" | "center" | "right" }) => {
    const on = sortKey === k;
    return (
      <th scope="col" className={`${REG_TH} ${align === "left" ? "text-left" : align === "right" ? "text-right" : "text-center"}`} aria-sort={on ? (sortDir === "asc" ? "ascending" : "descending") : undefined}>
        <button type="button" onClick={() => handleSort(k)}
          className={`inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold [font-family:inherit] ${on ? "text-[#02665e]" : "text-neutral-700 hover:text-neutral-950"} ${align === "right" ? "w-full justify-end" : align === "center" ? "w-full justify-center" : ""}`}>
          {label}
          {on ? (sortDir === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />) : <ArrowUpDown className="h-3.5 w-3.5 text-neutral-400" />}
        </button>
      </th>
    );
  };

  const areaChartData = useMemo<ChartData<"line">>(() => {
    const stats = statsData?.stats ?? [];
    return {
      labels: stats.map((s) => new Date(s.date).toLocaleDateString("en-GB", statsPeriod === "year" ? { month: "short" } : { day: "numeric", month: "short" })),
      datasets: [
        { label: "Paid to drivers", data: stats.map((s) => s.totalPaid), fill: true, backgroundColor: "rgba(2,102,94,0.10)", borderColor: "#02665e", borderWidth: 2, tension: 0.35, pointRadius: 0, pointHoverRadius: 4 },
        { label: "NoLSAF commission", data: stats.map((s) => s.totalCommission), fill: false, borderColor: "#f59e0b", borderWidth: 1.5, borderDash: [4, 3], tension: 0.35, pointRadius: 0, pointHoverRadius: 4 },
      ],
    };
  }, [statsData, statsPeriod]);

  // Methods used on the rows on screen.
  const methods = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of list) {
      const key = p.paymentMethod || "Not recorded";
      m.set(key, (m.get(key) ?? 0) + 1);
    }
    const all = Math.max(1, list.length);
    const tones = ["bg-[#02665e]", "bg-emerald-300", "bg-sky-400", "bg-amber-400", "bg-neutral-400"];
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([label, n], i) => ({ label, n, pct: Math.round((n / all) * 100), tone: tones[i] ?? "bg-neutral-300" }));
  }, [list]);

  const sum = statsData?.summary;
  const spark = (statsData?.stats ?? []).map((s) => s.totalPaid);
  const commissionShare = sum && sum.totalPaid + sum.totalCommission > 0 ? Math.round((sum.totalCommission / (sum.totalPaid + sum.totalCommission)) * 100) : 0;

  const printReceipt = async () => {
    const t = detailsData?.trip;
    if (!t || printing) return;
    setPrintErr(null);
    setPrinting(true);
    try {
      const err = await printDriverPayoutReceipt(t);
      if (err) setPrintErr(err);
    } finally {
      setPrinting(false);
    }
  };

  const periodSwitch = (
    <div className="inline-flex h-8 items-center rounded-md border border-solid border-neutral-200 bg-neutral-50 p-0.5" role="group" aria-label="Period">
      {(["7d", "30d", "month", "year"] as const).map((p) => (
        <button key={p} type="button" aria-pressed={statsPeriod === p} onClick={() => setStatsPeriod(p)}
          className={`h-full cursor-pointer rounded border-0 px-2.5 text-[12px] font-medium [font-family:inherit] ${statsPeriod === p ? "bg-white text-neutral-900 shadow-sm" : "bg-transparent text-neutral-500 hover:text-neutral-800"}`}>
          {PERIOD_SHORT[p]}
        </button>
      ))}
    </div>
  );

  return (
    <div className="drv w-full min-w-0 space-y-4">
      <style>{DRIVER_MOTION_CSS}</style>

      <DriversHeader
        kicker="Driver payouts"
        title="Paid to drivers"
        subtitle="Every payout that has left NoLSAF, the trip it paid for and who sent it."
        tabs={PAYOUT_TABS}
        activeHref="/admin/drivers/paid"
        loading={statsLoading && !statsData}
        onRefresh={() => { void load(); void loadStats(); }}
        figures={[
          {
            label: "Paid out",
            icon: <Wallet className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: `TZS ${Math.round(sum?.totalPaid ?? 0).toLocaleString()}`,
            visual: spark.length > 1 ? <Sparkline values={spark} /> : undefined,
            hint: PERIOD_LABEL[statsPeriod],
          },
          {
            label: "Payouts",
            icon: <Receipt className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: sum?.totalCount ?? 0,
            hint: sum && sum.totalCount > 0 ? `TZS ${Math.round(sum.averagePayment).toLocaleString()} on average` : "None in this period",
          },
          {
            label: "NoLSAF commission",
            icon: <TrendingUp className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: `TZS ${Math.round(sum?.totalCommission ?? 0).toLocaleString()}`,
            visual: <FigureBar pct={commissionShare} tone="bg-amber-300" />,
            hint: `${commissionShare}% of trip fares`,
          },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <DriverPanel title="Money out over time" meta={PERIOD_LABEL[statsPeriod]} action={periodSwitch}>
          <div className="px-4 py-4">
            {statsLoading && !statsData ? (
              <div className="h-56 animate-pulse rounded bg-neutral-100" />
            ) : statsData && statsData.stats.length > 0 ? (
              <div className="h-56 w-full">
                <Chart type="line" data={areaChartData}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: "index", intersect: false },
                    plugins: {
                      legend: { display: true, position: "top", align: "end", labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 12 } } },
                      tooltip: { callbacks: { label: (c: any) => `${c.dataset.label}: TZS ${Number(c.parsed.y || 0).toLocaleString()}` } },
                    },
                    scales: {
                      y: { beginAtZero: true, ticks: { font: { size: 11 }, callback: (v: any) => Number(v).toLocaleString() }, grid: { color: "rgba(0,0,0,0.06)" } },
                      x: { grid: { display: false }, ticks: { font: { size: 11 }, maxRotation: 0, autoSkip: true } },
                    },
                  }} />
              </div>
            ) : (
              <p className="m-0 py-10 text-center text-[12.5px] text-neutral-500">No payouts in this period.</p>
            )}
          </div>
        </DriverPanel>

        <DriverPanel title="How drivers were paid" meta="Rows on screen">
          <div className="px-4 py-4">
            {methods.length === 0 ? (
              <p className="m-0 py-6 text-center text-[12.5px] text-neutral-500">No payouts to break down.</p>
            ) : (
              <>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
                  {methods.map((m) => <span key={m.label} className={`drv-seg h-full ${m.tone}`} style={{ width: `${m.pct}%` }} />)}
                </div>
                <ul className="m-0 mt-3.5 list-none space-y-2.5 p-0">
                  {methods.map((m) => (
                    <li key={m.label} className="flex items-center gap-2.5 text-[12.5px]">
                      <span className={`h-2.5 w-2.5 flex-shrink-0 rounded-[3px] ${m.tone}`} aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-neutral-800">{m.label}</span>
                      <span className="tabular-nums text-neutral-500">{m.n}</span>
                      <span className="w-10 text-right font-semibold tabular-nums text-neutral-900">{m.pct}%</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </DriverPanel>
      </div>

      <section className="drv-rise min-w-0 overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
        <div className="flex flex-col gap-2.5 border-0 border-b border-solid border-neutral-200 px-4 py-3.5 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input ref={searchRef} type="text" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }}
              placeholder="Search trip code, driver or payment reference" aria-label="Search payouts"
              className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-white pl-9 pr-9 text-[13px] text-neutral-900 outline-none [font-family:inherit] placeholder:text-neutral-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15" />
            {q ? (
              <button type="button" onClick={() => { setQ(""); setPage(1); }} aria-label="Clear search"
                className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:text-neutral-700"><X className="h-3.5 w-3.5" /></button>
            ) : null}
          </div>
          <div className="relative flex-shrink-0">
            <div className="inline-flex h-9 items-center rounded-md border border-solid border-neutral-200 bg-white">
              <button type="button" onClick={() => setPickerOpen((v) => !v)}
                className={`inline-flex h-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-3 text-[12.5px] font-medium [font-family:inherit] ${dateLabel ? "text-[#02665e]" : "text-neutral-600 hover:text-neutral-900"}`}>
                <Calendar className="h-4 w-4" aria-hidden />{dateLabel || "Any date"}
              </button>
              {dateLabel ? (
                <button type="button" onClick={() => { setDate(""); setPage(1); }} aria-label="Clear date"
                  className="mr-1 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:text-neutral-700"><X className="h-3.5 w-3.5" /></button>
              ) : null}
            </div>
            {pickerOpen ? (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setPickerOpen(false)} />
                <div className="fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2">
                  <DatePicker selected={date || undefined} onSelectAction={(s) => { setDate(s as string | string[]); setPage(1); }} onCloseAction={() => setPickerOpen(false)} />
                </div>
              </>
            ) : null}
          </div>
          {!loading ? <span className="flex-shrink-0 text-[12.5px] tabular-nums text-neutral-500">{total.toLocaleString()} payouts</span> : null}
        </div>

        {loading && list.length === 0 ? (
          <div className="space-y-px py-2">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="mx-4 my-3 h-9 animate-pulse rounded bg-neutral-100" />)}</div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <Wallet className="h-7 w-7 text-neutral-300" aria-hidden />
            <p className="m-0 text-[13px] font-semibold text-neutral-700">No payouts match</p>
            <p className="m-0 text-[12px] text-neutral-500">Try another date or search.</p>
          </div>
        ) : (
          <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[1280px] table-fixed border-collapse text-[13px] text-neutral-800">
                <colgroup>
                  <col className="w-[60px]" />
                  <col className="w-[132px]" />
                  <col className="w-[128px]" />
                  <col className="w-[170px]" />
                  <col />
                  <col className="w-[110px]" />
                  <col className="w-[110px]" />
                  <col className="w-[132px]" />
                  <col className="w-[150px]" />
                  <col className="w-[132px]" />
                  <col className="w-[112px]" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={`${REG_TH} text-center leading-tight`}>S/N</th>
                    <SortTh k="paidAt" label="Paid On" />
                    <SortTh k="trip" label="Trip Code" />
                    <SortTh k="driver" label="Driver" />
                    <SortTh k="route" label="Route" />
                    <SortTh k="gross" label="Trip Fare" align="right" />
                    <SortTh k="commission" label="Commission" align="right" />
                    <SortTh k="netPaid" label="Paid To Driver" align="right" />
                    <th scope="col" className={`${REG_TH} text-center`}>Method</th>
                    <SortTh k="paidBy" label="Paid By" />
                    <th scope="col" className={`${REG_TH} text-center`}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedPayments.map((p, idx) => (
                    <tr key={p.id} onDoubleClick={() => openDetails(p.trip.id)} title="Double-click to open"
                      className={`cursor-pointer transition-colors hover:bg-[#02665e]/[0.05] ${idx % 2 ? "bg-neutral-50/70" : "bg-white"}`}>
                      <td className={`${REG_TD} text-center tabular-nums text-neutral-500`}>{((page - 1) * pageSize + idx + 1).toLocaleString()}</td>
                      <td className={`${REG_TD} whitespace-nowrap text-center tabular-nums text-neutral-900`} title={eatStamp(p.paidAt)}>{eatShort(p.paidAt)}</td>
                      <td className={`${REG_TD} truncate text-center font-mono text-[12px] text-neutral-600`} title={p.trip.code}>{p.trip.code ? p.trip.code.split("-").slice(0, 2).join("-") : "-"}</td>
                      <td className={REG_TD}>
                        {p.driver ? (
                          <span className="flex min-w-0 items-center gap-2" title={p.driver.phone ? `${titleCase(p.driver.name)}, ${p.driver.phone}` : p.driver.email}>
                            <span className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[10px] font-semibold text-[#02665e]" aria-hidden>{initials(p.driver.name)}</span>
                            <span className="truncate text-neutral-900">{titleCase(p.driver.name)}</span>
                          </span>
                        ) : <span className="text-neutral-400">Unassigned</span>}
                      </td>
                      <td className={REG_TD} title={`${p.trip.pickup} to ${p.trip.dropoff}`}>
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="h-2 w-2 flex-shrink-0 rounded-full bg-emerald-500" aria-hidden />
                          <span className="min-w-0 truncate text-neutral-900">{placeShort(p.trip.pickup, p.trip.pickupCoordinate)}</span>
                          <span className="flex-shrink-0 text-neutral-300">to</span>
                          <span className="h-2 w-2 flex-shrink-0 rounded-[2px] bg-orange-500" aria-hidden />
                          <span className="min-w-0 truncate text-neutral-900">{placeShort(p.trip.dropoff, p.trip.dropoffCoordinate)}</span>
                        </span>
                      </td>
                      <td className={`${REG_TD} whitespace-nowrap text-right tabular-nums text-neutral-700`}>{Math.round(p.gross).toLocaleString()}</td>
                      <td className={`${REG_TD} whitespace-nowrap text-right tabular-nums text-amber-700`}>{p.commissionAmount ? `- ${Math.round(p.commissionAmount).toLocaleString()}` : "0"}</td>
                      <td className={`${REG_TD} whitespace-nowrap text-right`}>
                        <span className="inline-flex items-center justify-end gap-1.5">
                          <span className="font-semibold tabular-nums text-neutral-950">{Math.round(p.netPaid).toLocaleString()}</span>
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-label="Paid" />
                        </span>
                      </td>
                      <td className={`${REG_TD} truncate text-center text-neutral-700`} title={p.paymentRef ? `${p.paymentMethod || "Method not recorded"}, ref ${p.paymentRef}` : p.paymentMethod || "Method not recorded"}>
                        {p.paymentMethod || <span className="text-neutral-400">Not recorded</span>}
                      </td>
                      <td className={`${REG_TD} truncate text-center text-neutral-700`} title={p.paidBy?.email}>{p.paidBy?.name ? titleCase(p.paidBy.name) : <span className="text-neutral-400">Not recorded</span>}</td>
                      <td className={`${REG_TD} whitespace-nowrap text-center`}>
                        <button type="button" onClick={() => openDetails(p.trip.id)}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border-0 bg-sky-500 px-2.5 text-[12px] font-semibold text-white [font-family:inherit] hover:bg-sky-600">
                          <Receipt className="h-3.5 w-3.5" aria-hidden />Receipt
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="m-0 list-none divide-y divide-neutral-100 p-0 md:hidden">
              {sortedPayments.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => openDetails(p.trip.id)} className="block w-full cursor-pointer border-0 bg-transparent px-4 py-3.5 text-left text-[13px] [font-family:inherit]">
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-neutral-900">{p.driver?.name ? titleCase(p.driver.name) : "Unassigned"}</span>
                        <span className="block truncate text-[12px] text-neutral-500">{placeShort(p.trip.pickup, p.trip.pickupCoordinate)} to {placeShort(p.trip.dropoff, p.trip.dropoffCoordinate)}</span>
                        <span className="block text-[11.5px] text-neutral-400">{eatStamp(p.paidAt)}</span>
                      </span>
                      <span className="flex-shrink-0 text-right">
                        <span className="block font-semibold tabular-nums text-neutral-950">TZS {Math.round(p.netPaid).toLocaleString()}</span>
                        <span className="text-[12px] text-neutral-500">{p.paymentMethod || "Method not recorded"}</span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            {pages > 1 ? (
              <div className="flex flex-col items-center justify-between gap-3 border-0 border-t border-solid border-neutral-200 px-4 py-3 sm:flex-row">
                <p className="m-0 text-[12.5px] text-neutral-500">{((page - 1) * pageSize + 1).toLocaleString()} to {Math.min(page * pageSize, total).toLocaleString()} of {total.toLocaleString()} payouts</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setPage((v) => Math.max(1, v - 1))} disabled={page === 1}
                    className="inline-flex h-8 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
                  <button type="button" onClick={() => setPage((v) => Math.min(pages, v + 1))} disabled={page === pages}
                    className="inline-flex h-8 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40">Next</button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* Paid payout popup */}
      {detailsOpen ? (() => {
        const t = detailsData?.trip ?? null;
        const f = t ? payoutFacts(t) : null;
        const share = f && f.net != null && f.gross > 0 ? Math.max(0, Math.min(100, Math.round((f.net / f.gross) * 100))) : null;
        const money = (n: number | null) => (n == null ? "Not set" : `${f?.currency ?? "TZS"} ${Math.round(n).toLocaleString()}`);
        const stars = (r: number | null) => (
          <span className="mt-0.5 flex items-center gap-0.5" aria-label={r == null ? "Not rated" : `${r} out of 5`}>
            {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`h-3.5 w-3.5 ${r != null && i <= Math.round(r) ? "fill-amber-400 text-amber-400" : "text-neutral-300"}`} aria-hidden />)}
            <span className="ml-1 text-[12px] tabular-nums text-neutral-600">{r == null ? "Not rated" : r.toFixed(1)}</span>
          </span>
        );
        const times = t ? [
          { l: "Booked for", v: t.scheduledAt },
          { l: "Picked up", v: t.pickupTime },
          { l: "Dropped off", v: t.dropoffTime },
          { l: "Payout approved", v: t.payout?.approvedAt ?? null },
          { l: "Paid", v: t.payout?.paidAt ?? null },
        ] : [];
        return (
          <div className="drv fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Driver payout">
            <div className="absolute inset-0 bg-neutral-950/55" onClick={closeDetails} />
            <div className="pointer-events-none absolute inset-0 flex items-end justify-center sm:items-center sm:p-6">
              <div className="drv-rise pointer-events-auto flex w-full max-w-[860px] flex-col overflow-hidden rounded-t-xl bg-white shadow-2xl sm:rounded-xl" style={{ maxHeight: "min(94svh, 900px)" }}>
                <header className="flex-shrink-0 bg-[#0b2420] px-5 pb-4 pt-4 text-white">
                  <div className="flex items-start gap-3">
                    <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-emerald-400/15 text-emerald-300" aria-hidden><Receipt className="h-[18px] w-[18px]" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-[12px] font-semibold text-emerald-300">{f?.paid ? "Driver payout receipt" : "Driver payout"}</p>
                      <h2 className="m-0 mt-0.5 truncate text-[18px] font-bold tracking-tight">{t?.driver?.name ? titleCase(t.driver.name) : t ? "No driver" : "Loading payout"}</h2>
                      {t ? <p className="m-0 mt-1 truncate font-mono text-[11.5px] text-white/45" title={t.tripCode}>{t.tripCode}</p> : null}
                    </div>
                    <button type="button" onClick={closeDetails} aria-label="Close"
                      className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
                  </div>
                  {f ? (
                    <ol className="m-0 mt-4 grid list-none grid-cols-4 gap-1.5 p-0" aria-label="Payout progress">
                      {f.steps.map((s) => (
                        <li key={s.label} className="min-w-0">
                          <span className={`block h-1 rounded-full ${s.done ? "bg-emerald-400" : "bg-white/12"}`} aria-hidden />
                          <span className={`mt-1.5 flex items-center gap-1 text-[11.5px] font-medium ${s.done ? "text-white/85" : "text-white/35"}`}>
                            {s.done ? <Check className="h-3 w-3 flex-shrink-0 text-emerald-300" strokeWidth={3} aria-hidden /> : null}<span className="truncate">{s.label}</span>
                          </span>
                          <span className="block truncate text-[10.5px] text-white/40">{s.done && s.at ? eatShort(s.at) : ""}</span>
                        </li>
                      ))}
                    </ol>
                  ) : null}
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto bg-neutral-50 p-4 sm:p-5">
                  {detailsLoading ? (
                    <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-lg bg-neutral-100" />)}</div>
                  ) : detailsError || !t || !f ? (
                    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
                      <p className="m-0 text-[13px] font-semibold text-neutral-700">{detailsError || "This payout did not load"}</p>
                      {detailsTripId ? <button type="button" onClick={() => void openDetails(detailsTripId)} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] underline [font-family:inherit]">Try again</button> : null}
                    </div>
                  ) : (
                    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_280px]">
                      <div className="min-w-0 space-y-3">
                        <section className="rounded-lg border border-solid border-neutral-200 bg-white px-4 py-4">
                          <div className="flex items-end justify-between gap-3">
                            <div>
                              <p className="m-0 text-[12px] font-medium text-neutral-500">{f.paid ? "Paid to driver" : "Due to driver"}</p>
                              <p className="m-0 mt-1 text-[28px] font-bold leading-none tabular-nums tracking-tight text-neutral-950">{money(f.net)}</p>
                              <p className="m-0 mt-1.5 text-[12px] text-neutral-500">
                                {f.paid ? `${eatStamp(t.payout?.paidAt)}${t.payout?.paidBy?.name ? `, by ${titleCase(t.payout.paidBy.name)}` : ""}` : f.stageLabel}
                              </p>
                            </div>
                            {f.paid ? <span className="inline-flex -rotate-3 items-center gap-1 rounded border-2 border-solid border-emerald-600 px-2.5 py-1 text-[12px] font-extrabold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />PAID</span> : null}
                          </div>
                          {share != null ? (
                            <div className="mt-4">
                              <div className="flex h-2.5 overflow-hidden rounded-full bg-neutral-100" role="img" aria-label={`Driver kept ${share} percent of the fare`}>
                                <span className="drv-seg h-full bg-[#02665e]" style={{ width: `${share}%` }} />
                                <span className="h-full bg-neutral-300" style={{ width: `${100 - share}%` }} />
                              </div>
                              <div className="mt-1.5 flex justify-between text-[11.5px] text-neutral-500">
                                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-[#02665e]" aria-hidden />Driver {share}%</span>
                                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-neutral-300" aria-hidden />NoLSAF {100 - share}%</span>
                              </div>
                            </div>
                          ) : null}
                        </section>

                        <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
                          <p className="m-0 border-0 border-b border-solid border-neutral-100 px-4 py-2.5 text-[13px] font-semibold text-neutral-900">Breakdown</p>
                          <dl className="m-0 text-[13px]">
                            <div className="flex items-center justify-between gap-3 px-4 py-2.5"><dt className="text-neutral-600">Trip fare</dt><dd className="m-0 font-medium tabular-nums text-neutral-900">{money(f.gross)}</dd></div>
                            <div className="flex items-center justify-between gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-2.5"><dt className="text-neutral-600">NoLSAF commission{f.pct != null ? ` (${f.pct}%)` : ""}</dt><dd className="m-0 font-medium tabular-nums text-rose-600">{f.commission != null ? `- ${money(f.commission)}` : "Not set"}</dd></div>
                            <div className="flex items-center justify-between gap-3 border-0 border-t-2 border-solid border-[#02665e] bg-[#02665e]/[0.04] px-4 py-3"><dt className="font-semibold text-neutral-900">{f.paid ? "Paid to driver" : "Due to driver"}</dt><dd className="m-0 text-[15px] font-bold tabular-nums text-[#02665e]">{money(f.net)}</dd></div>
                          </dl>
                          <div className="grid grid-cols-2 gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 text-[12.5px]">
                            <div><p className="m-0 text-[11.5px] text-neutral-500">Method</p><p className="m-0 mt-0.5 font-medium text-neutral-900">{f.method || "Not recorded"}</p><p className="m-0 text-[11.5px] text-neutral-500">{paymentClass(f.method)}</p></div>
                            <div className="min-w-0"><p className="m-0 text-[11.5px] text-neutral-500">Payment reference</p><p className="m-0 mt-0.5 truncate font-mono text-[12px] text-neutral-900" title={f.ref ?? undefined}>{f.ref || "Not recorded"}</p></div>
                          </div>
                        </section>

                        <section className="rounded-lg border border-solid border-neutral-200 bg-white px-4 py-3">
                          <p className="m-0 text-[13px] font-semibold text-neutral-900">Trip</p>
                          <div className="mt-2.5 text-[13px]">
                            <p className="m-0 flex min-w-0 items-start gap-2 text-neutral-900"><span className="mt-[5px] h-2 w-2 flex-shrink-0 rounded-full bg-emerald-500" aria-hidden /><span>{t.pickup || "Pickup not recorded"}</span></p>
                            <span className="ml-[3px] block h-2.5 w-px bg-neutral-300" aria-hidden />
                            <p className="m-0 flex min-w-0 items-start gap-2 text-neutral-900"><span className="mt-[5px] h-2 w-2 flex-shrink-0 rounded-[2px] bg-orange-500" aria-hidden /><span>{t.dropoff || "Drop-off not recorded"}</span></p>
                          </div>
                          <dl className="m-0 mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-0 border-t border-solid border-neutral-100 pt-3 text-[12.5px] sm:grid-cols-4">
                            <div><dt className="text-[11.5px] text-neutral-500">Type</dt><dd className="m-0 text-neutral-900">{formatTripType(t.tripType)}</dd></div>
                            <div><dt className="text-[11.5px] text-neutral-500">Distance</dt><dd className="m-0 text-neutral-900">{t.distanceKm != null ? `${Number(t.distanceKm).toFixed(1)} km` : "Not recorded"}</dd></div>
                            <div><dt className="text-[11.5px] text-neutral-500">Duration</dt><dd className="m-0 text-neutral-900">{t.durationMinutes != null ? formatDurationMinutes(t.durationMinutes) : "Not recorded"}</dd></div>
                            <div><dt className="text-[11.5px] text-neutral-500">Passengers</dt><dd className="m-0 text-neutral-900">{t.passengerCount ?? "Not recorded"}</dd></div>
                          </dl>
                        </section>
                      </div>

                      <div className="space-y-3">
                        <section className="rounded-lg border border-solid border-neutral-200 bg-white px-4 py-3">
                          <p className="m-0 text-[11.5px] font-medium text-neutral-500">Driver</p>
                          {t.driver ? (
                            <div className="mt-2 flex items-center gap-2.5">
                              <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e] text-[12px] font-semibold text-white" aria-hidden>{initials(t.driver.name)}</span>
                              <div className="min-w-0">
                                <Link href={recordHref("driver", t.driver.id)} className="block truncate text-[13.5px] font-semibold text-neutral-900 no-underline hover:text-[#02665e]">{titleCase(t.driver.name)}</Link>
                                <p className="m-0 truncate text-[12px] text-neutral-500">{t.driver.phone || t.driver.email}</p>
                              </div>
                            </div>
                          ) : <p className="m-0 mt-1 text-[13px] text-neutral-500">No driver recorded.</p>}
                          <p className="m-0 mt-3 text-[11.5px] font-medium text-neutral-500">Customer</p>
                          <p className="m-0 mt-0.5 text-[13px] text-neutral-900">{t.user?.name ? titleCase(t.user.name) : "Not recorded"}</p>
                          {t.user?.phone || t.user?.email ? <p className="m-0 text-[12px] text-neutral-500">{t.user?.phone || t.user?.email}</p> : null}
                        </section>

                        <section className="rounded-lg border border-solid border-neutral-200 bg-white px-4 py-3">
                          <p className="m-0 text-[13px] font-semibold text-neutral-900">Ratings</p>
                          <p className="m-0 mt-2 text-[11.5px] text-neutral-500">Customer rated the driver</p>
                          {stars(t.customerRating)}
                          <p className="m-0 mt-2 text-[11.5px] text-neutral-500">Driver rated the customer</p>
                          {stars(t.driverRating)}
                        </section>

                        <section className="rounded-lg border border-solid border-neutral-200 bg-white px-4 py-3">
                          <p className="m-0 text-[13px] font-semibold text-neutral-900">Timeline</p>
                          <ol className="m-0 mt-2.5 list-none p-0">
                            {times.map((x, i) => (
                              <li key={x.l} className="relative pb-2.5 pl-4 last:pb-0">
                                {i < times.length - 1 ? <span className="absolute bottom-0 left-[3px] top-3 w-px bg-neutral-200" aria-hidden /> : null}
                                <span className={`absolute left-0 top-[5px] h-[7px] w-[7px] rounded-full ${x.v ? "bg-[#02665e]" : "bg-neutral-300"}`} aria-hidden />
                                <p className="m-0 text-[12.5px] text-neutral-900">{x.l}</p>
                                <p className="m-0 text-[11.5px] text-neutral-500">{x.v ? eatStamp(x.v) : "Not recorded"}</p>
                              </li>
                            ))}
                          </ol>
                        </section>
                      </div>
                    </div>
                  )}
                  {printErr ? <p className="m-0 mt-3 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-[12.5px] font-medium text-rose-700">{printErr}</p> : null}
                </div>

                <footer className="flex flex-shrink-0 items-center gap-3 border-0 border-t border-solid border-neutral-200 bg-white px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:pb-3">
                  <p className="m-0 min-w-0 flex-1 text-[12px] text-neutral-500">Prints on the sealed NoLSAF template with a verify code. Choose Save as PDF to keep a copy.</p>
                  <button type="button" onClick={closeDetails} className="inline-flex h-9 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-3.5 text-[13px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50">Close</button>
                  <button type="button" onClick={printReceipt} disabled={detailsLoading || !t || printing}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white [font-family:inherit] hover:bg-[#015049] disabled:cursor-not-allowed disabled:opacity-40">
                    {printing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}{f?.paid ? "Print receipt" : "Print advice"}
                  </button>
                </footer>
              </div>
            </div>
          </div>
        );
      })() : null}
    </div>
  );
}
