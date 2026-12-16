"use client";
import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, BarChart3, Calendar, Car, Eye, Search, Star, TrendingDown, TrendingUp, X } from "lucide-react";
import DatePicker from "@/components/ui/DatePicker";
import apiClient from "@/lib/apiClient";
import Chart from "@/components/Chart";
import type { ChartData } from "chart.js";
import DriversHeader, { DRIVER_MOTION_CSS, DriverPanel, FigureBar, PAYOUT_TABS, Sparkline, initials, titleCase, vehicleLabel } from "@/components/admin/drivers/DriversHeader";
import { useAdminHref } from "@/lib/adminRecordRefs";

// Use same-origin for HTTP calls so Next.js rewrites proxy to the API
const api = apiClient;
function authify() {}

type RevenueRow = {
  id: number;
  driver: { id: number; name: string; email: string; phone: string | null } | null;
  areaRegistered: string | null;
  vehicleType: string | null;
  registrationNumber: string | null;
  grossRevenue: number;
  commissionAmount: number;
  netRevenue: number;
  tripCount: number;
  invoiceCount: number;
  lastPaymentDate: string | null;
};

type RevenueStats = {
  date: string;
  grossRevenue: number;
  netRevenue: number;
  commissionAmount: number;
  tripCount: number;
};

type RevenueStatsResponse = {
  stats: RevenueStats[];
  summary: {
    totalGrossRevenue: number;
    totalNetRevenue: number;
    totalCommission: number;
    totalTrips: number;
    totalInvoices: number;
    averageRevenue: number;
    growthRate: number;
  };
  topDrivers: Array<{
    driverId: number;
    driverName: string;
    totalRevenue: number;
    tripCount: number;
  }>;
  period: string;
  startDate: string;
  endDate: string;
};

type RevenueDriverDetails = {
  driver: {
    id: number;
    name: string;
    email: string;
    phone: string | null;
    vehicleType: string | null;
    registrationNumber: string | null;
    payout: string | { payoutPreferred?: string | null; mobileMoneyNumber?: string | null; mobileMoneyProvider?: string | null } | null;
    paymentPhone: string | null;
    kycStatus: string | null;
  } | null;
  summary: {
    grossRevenue: number;
    commissionAmount: number;
    netRevenue: number;
    tripCount: number;
    invoiceCount: number;
    averageCustomerRating: number | null;
    averageDriverRating: number | null;
    lastPaymentDate: string | null;
  };
  trips: Array<{
    payoutId: number;
    tripId: number | null;
    tripCode: string;
    status: string;
    areaRegistered: string | null;
    pickup: string;
    dropoff: string;
    vehicleType: string | null;
    registrationNumber: string | null;
    passengerCount: number | null;
    grossRevenue: number;
    commissionAmount: number;
    netRevenue: number;
    customerRating: number | null;
    driverRating: number | null;
    scheduledAt: string | null;
    pickupTime: string | null;
    dropoffTime: string | null;
    paidAt: string | null;
    paymentMethod: string | null;
    paymentRef: string | null;
    customer: { id: number; name: string | null; email: string | null; phone: string | null } | null;
  }>;
};

type RevenueSortKey = "driver" | "areaRegistered" | "vehicleType" | "registrationNumber" | "grossRevenue" | "commissionAmount" | "netRevenue" | "tripCount" | "invoiceCount" | "lastPaymentDate";
type TripDetailSortKey = "tripCode" | "route" | "areaRegistered" | "vehicleType" | "grossRevenue" | "commissionAmount" | "netRevenue" | "customerRating" | "paidAt";
type SortDir = "asc" | "desc";

function formatDriverPayout(value: RevenueDriverDetails["driver"] extends null ? never : NonNullable<RevenueDriverDetails["driver"]>["payout"]) {
  if (!value) return "N/A";
  if (typeof value === "string") return value;
  return [value.payoutPreferred, value.mobileMoneyProvider, value.mobileMoneyNumber].filter(Boolean).join(" · ") || "N/A";
}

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
const eatDay = (iso: string) => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: EAT_TZ }) : "-";
};
/** First part of an address. */
function placeShort(address?: string | null) {
  const a = String(address ?? "").trim();
  if (!a || a === "N/A") return "Not recorded";
  const first = a.split(/\s+-\s+|,/)[0]?.trim() || a;
  return first.split(/\s+/).map((w) => (w.length > 3 && w === w.toUpperCase() ? w.charAt(0) + w.slice(1).toLowerCase() : w)).join(" ");
}

export default function AdminDriversRevenuesPage() {
  const recordHref = useAdminHref();
  const [date, setDate] = useState<string | string[]>("");
  const [q, setQ] = useState("");
  const [list, setList] = useState<RevenueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<RevenueSortKey>("netRevenue");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [total, setTotal] = useState(0);
  const pageSize = 30;
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  
  // Stats state
  const [statsPeriod, setStatsPeriod] = useState<string>("30d");
  const [statsData, setStatsData] = useState<RevenueStatsResponse | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [detailsData, setDetailsData] = useState<RevenueDriverDetails | null>(null);
  const [tripDetailSortKey, setTripDetailSortKey] = useState<TripDetailSortKey>("paidAt");
  const [tripDetailSortDir, setTripDetailSortDir] = useState<SortDir>("desc");
  const [tripDetailPage, setTripDetailPage] = useState(1);
  const tripDetailPageSize = 8;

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

      const r = await api.get<{ items: RevenueRow[]; total: number }>("/api/admin/drivers/revenues", { params });
      setList(r.data?.items ?? []);
      setTotal(r.data?.total ?? 0);
    } catch (err) {
      console.error("Failed to load revenues", err);
      setList([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, date, q]);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const r = await api.get<RevenueStatsResponse>("/api/admin/drivers/revenues/stats", {
        params: { period: statsPeriod },
      });
      setStatsData(r.data);
    } catch (err) {
      console.error("Failed to load revenue statistics", err);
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
    authify();
    loadStats();
  }, [loadStats]);

  const pages = Math.max(1, Math.ceil(total / pageSize));

  const openDriverDetails = useCallback(async (row: RevenueRow) => {
    if (!row.driver?.id) return;
    setDetailsOpen(true);
    setDetailsLoading(true);
    setDetailsError(null);
    setDetailsData(null);
    setTripDetailPage(1);
    try {
      const params: any = {};
      if (date) {
        if (Array.isArray(date)) {
          params.start = date[0];
          params.end = date[1];
        } else {
          params.date = date;
        }
      }
      const response = await api.get<RevenueDriverDetails>(`/api/admin/drivers/revenues/${row.driver.id}/details`, { params });
      setDetailsData(response.data);
    } catch (err) {
      console.error("Failed to load driver revenue details", err);
      setDetailsError("Unable to load driver revenue details right now.");
    } finally {
      setDetailsLoading(false);
    }
  }, [date]);

  const closeDriverDetails = useCallback(() => {
    setDetailsOpen(false);
    setDetailsLoading(false);
    setDetailsError(null);
    setDetailsData(null);
    setTripDetailPage(1);
  }, []);

  const sortedDetailTrips = useMemo(() => {
    if (!detailsData?.trips) return [];
    const valueFor = (trip: RevenueDriverDetails["trips"][number]): string | number => {
      switch (tripDetailSortKey) {
        case "tripCode":
          return trip.tripCode || "";
        case "route":
          return `${trip.pickup || ""} ${trip.dropoff || ""}`;
        case "areaRegistered":
          return trip.areaRegistered || "";
        case "vehicleType":
          return trip.vehicleType || "";
        case "grossRevenue":
          return trip.grossRevenue;
        case "commissionAmount":
          return trip.commissionAmount;
        case "netRevenue":
          return trip.netRevenue;
        case "customerRating":
          return trip.customerRating ?? 0;
        case "paidAt":
        default:
          return new Date(trip.paidAt || "").getTime() || 0;
      }
    };

    return [...detailsData.trips].sort((a, b) => {
      const aValue = valueFor(a);
      const bValue = valueFor(b);
      const result =
        typeof aValue === "number" && typeof bValue === "number"
          ? aValue - bValue
          : String(aValue).localeCompare(String(bValue), undefined, { numeric: true, sensitivity: "base" });
      return tripDetailSortDir === "asc" ? result : -result;
    });
  }, [detailsData?.trips, tripDetailSortDir, tripDetailSortKey]);

  const handleTripDetailSort = useCallback((key: TripDetailSortKey) => {
    setTripDetailPage(1);
    setTripDetailSortKey((current) => {
      if (current === key) {
        setTripDetailSortDir((direction) => (direction === "asc" ? "desc" : "asc"));
        return current;
      }
      setTripDetailSortDir(["grossRevenue", "commissionAmount", "netRevenue", "customerRating", "paidAt"].includes(key) ? "desc" : "asc");
      return key;
    });
  }, []);

  const tripDetailPages = Math.max(1, Math.ceil(sortedDetailTrips.length / tripDetailPageSize));
  const pagedDetailTrips = useMemo(
    () => sortedDetailTrips.slice((tripDetailPage - 1) * tripDetailPageSize, tripDetailPage * tripDetailPageSize),
    [sortedDetailTrips, tripDetailPage, tripDetailPageSize],
  );

  const sortedRevenues = useMemo(() => {
    const valueFor = (row: RevenueRow): string | number => {
      switch (sortKey) {
        case "driver":
          return row.driver?.name || "";
        case "areaRegistered":
          return row.areaRegistered || "";
        case "vehicleType":
          return row.vehicleType || "";
        case "registrationNumber":
          return row.registrationNumber || "";
        case "grossRevenue":
          return row.grossRevenue;
        case "commissionAmount":
          return row.commissionAmount;
        case "netRevenue":
          return row.netRevenue;
        case "tripCount":
          return row.tripCount;
        case "invoiceCount":
          return row.invoiceCount;
        case "lastPaymentDate":
        default:
          return new Date(row.lastPaymentDate || "").getTime() || 0;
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

  const handleSort = useCallback((key: RevenueSortKey) => {
    setSortKey((current) => {
      if (current === key) {
        setSortDir((direction) => (direction === "asc" ? "desc" : "asc"));
        return current;
      }
      setSortDir(key === "driver" ? "asc" : "desc");
      return key;
    });
  }, []);

  const SortTh = ({ k, label, align = "center" }: { k: RevenueSortKey; label: string; align?: "left" | "center" | "right" }) => {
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

  const TripSortTh = ({ k, label, align = "center" }: { k: TripDetailSortKey; label: string; align?: "left" | "center" | "right" }) => {
    const on = tripDetailSortKey === k;
    return (
      <th scope="col" className={`${REG_TH} ${align === "left" ? "text-left" : align === "right" ? "text-right" : "text-center"}`}>
        <button type="button" onClick={() => handleTripDetailSort(k)}
          className={`inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[12.5px] font-semibold [font-family:inherit] ${on ? "text-[#02665e]" : "text-neutral-700 hover:text-neutral-950"} ${align === "right" ? "w-full justify-end" : align === "center" ? "w-full justify-center" : ""}`}>
          {label}
          {on ? (tripDetailSortDir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 text-neutral-400" />}
        </button>
      </th>
    );
  };

  const revenueChartData = useMemo<ChartData<"line">>(() => {
    const stats = statsData?.stats ?? [];
    return {
      labels: stats.map((s) => new Date(s.date).toLocaleDateString("en-GB", statsPeriod === "year" ? { month: "short" } : { day: "numeric", month: "short" })),
      datasets: [
        { label: "Trip fares", data: stats.map((s) => s.grossRevenue), fill: true, backgroundColor: "rgba(2,102,94,0.08)", borderColor: "#02665e", borderWidth: 2, tension: 0.35, pointRadius: 0, pointHoverRadius: 4 },
        { label: "NoLSAF commission", data: stats.map((s) => s.commissionAmount), fill: true, backgroundColor: "rgba(245,158,11,0.10)", borderColor: "#f59e0b", borderWidth: 2, tension: 0.35, pointRadius: 0, pointHoverRadius: 4 },
      ],
    };
  }, [statsData, statsPeriod]);

  const sum = statsData?.summary;
  const commissionSpark = (statsData?.stats ?? []).map((s) => s.commissionAmount);
  const takeRate = sum && sum.totalGrossRevenue > 0 ? Math.round((sum.totalCommission / sum.totalGrossRevenue) * 100) : 0;
  const growth = sum ? Number(sum.growthRate || 0) : 0;
  const top = (statsData?.topDrivers ?? []).slice(0, 5);
  const topMax = Math.max(1, ...top.map((d) => d.totalRevenue));
  const dateLabel = (() => {
    const day = (v: string) => {
      const d = new Date(`${v}T00:00:00`);
      return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : v;
    };
    if (!date || (Array.isArray(date) && date.length === 0)) return "";
    if (Array.isArray(date)) return date[1] && date[1] !== date[0] ? `${day(date[0])} to ${day(date[1])}` : day(date[0]);
    return day(date);
  })();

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
        title="NoLSAF earnings"
        subtitle="What driver trips earned NoLSAF: the fares, our commission and what went to drivers."
        tabs={PAYOUT_TABS}
        activeHref="/admin/drivers/revenues"
        loading={statsLoading && !statsData}
        onRefresh={() => { void load(); void loadStats(); }}
        figures={[
          {
            label: "Commission earned",
            icon: <TrendingUp className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: `TZS ${Math.round(sum?.totalCommission ?? 0).toLocaleString()}`,
            visual: commissionSpark.length > 1 ? <Sparkline values={commissionSpark} /> : undefined,
            hint: PERIOD_LABEL[statsPeriod],
          },
          {
            label: "Trip fares",
            icon: <Car className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: `TZS ${Math.round(sum?.totalGrossRevenue ?? 0).toLocaleString()}`,
            visual: <FigureBar pct={takeRate} tone="bg-amber-300" />,
            hint: `NoLSAF keeps ${takeRate}%`,
          },
          {
            label: "Paid trips",
            icon: <BarChart3 className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: sum?.totalTrips ?? 0,
            hint: sum && sum.totalTrips > 0 ? `TZS ${Math.round(sum.averageRevenue).toLocaleString()} fare on average` : "None in this period",
          },
          {
            label: "Change",
            icon: growth < 0 ? <TrendingDown className="h-3.5 w-3.5 text-amber-300" aria-hidden /> : <TrendingUp className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: `${growth > 0 ? "+" : ""}${growth.toFixed(1)}%`,
            warn: growth < 0,
            hint: "Against the period before",
          },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <DriverPanel title="Fares and commission over time" meta={PERIOD_LABEL[statsPeriod]} action={periodSwitch}>
          <div className="px-4 py-4">
            {statsLoading && !statsData ? (
              <div className="h-56 animate-pulse rounded bg-neutral-100" />
            ) : statsData && statsData.stats.length > 0 ? (
              <div className="h-56 w-full">
                <Chart type="line" data={revenueChartData}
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
              <p className="m-0 py-10 text-center text-[12.5px] text-neutral-500">No paid trips in this period.</p>
            )}
          </div>
        </DriverPanel>

        <DriverPanel title="Top drivers by fares" meta={PERIOD_LABEL[statsPeriod]}>
          <div className="px-4 py-3">
            {top.length === 0 ? (
              <p className="m-0 py-8 text-center text-[12.5px] text-neutral-500">No drivers earned in this period.</p>
            ) : (
              <ol className="m-0 list-none space-y-3 p-0">
                {top.map((d, i) => (
                  <li key={d.driverId}>
                    <div className="flex items-center gap-2.5 text-[12.5px]">
                      <span className="w-4 text-center font-semibold tabular-nums text-neutral-400">{i + 1}</span>
                      <span className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[10px] font-semibold text-[#02665e]" aria-hidden>{initials(d.driverName)}</span>
                      <span className="min-w-0 flex-1 truncate text-neutral-900">{titleCase(d.driverName) || "Driver"}</span>
                      <span className="font-semibold tabular-nums text-neutral-900">{Math.round(d.totalRevenue).toLocaleString()}</span>
                    </div>
                    <div className="ml-[3.25rem] mt-1 flex items-center gap-2">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
                        <span className={`drv-seg block h-full rounded-full ${i === 0 ? "bg-[#02665e]" : "bg-emerald-300"}`} style={{ width: `${(d.totalRevenue / topMax) * 100}%` }} />
                      </span>
                      <span className="text-[11px] tabular-nums text-neutral-400">{d.tripCount} trip{d.tripCount === 1 ? "" : "s"}</span>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </DriverPanel>
      </div>

      <section className="drv-rise min-w-0 overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
        <div className="flex flex-col gap-2.5 border-0 border-b border-solid border-neutral-200 px-4 py-3.5 sm:flex-row sm:items-center">
          <p className="m-0 text-[14px] font-semibold text-neutral-900 sm:mr-2">Earnings by driver</p>
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input ref={searchRef} type="text" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }}
              placeholder="Search driver, area or plate" aria-label="Search drivers"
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
        </div>

        {loading && list.length === 0 ? (
          <div className="space-y-px py-2">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="mx-4 my-3 h-9 animate-pulse rounded bg-neutral-100" />)}</div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <TrendingUp className="h-7 w-7 text-neutral-300" aria-hidden />
            <p className="m-0 text-[13px] font-semibold text-neutral-700">No driver earnings match</p>
            <p className="m-0 text-[12px] text-neutral-500">Try another date or search.</p>
          </div>
        ) : (
          <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[1240px] table-fixed border-collapse text-[13px] text-neutral-800">
                <colgroup>
                  <col className="w-[60px]" />
                  <col />
                  <col className="w-[140px]" />
                  <col className="w-[104px]" />
                  <col className="w-[112px]" />
                  <col className="w-[72px]" />
                  <col className="w-[122px]" />
                  <col className="w-[150px]" />
                  <col className="w-[128px]" />
                  <col className="w-[118px]" />
                  <col className="w-[96px]" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={`${REG_TH} text-center leading-tight`}>S/N</th>
                    <SortTh k="driver" label="Driver" />
                    <SortTh k="areaRegistered" label="Area" />
                    <SortTh k="vehicleType" label="Vehicle" />
                    <SortTh k="registrationNumber" label="Plate" />
                    <SortTh k="tripCount" label="Trips" />
                    <SortTh k="grossRevenue" label="Trip Fares" align="right" />
                    <SortTh k="commissionAmount" label="NoLSAF Commission" align="right" />
                    <SortTh k="netRevenue" label="Paid To Driver" align="right" />
                    <SortTh k="lastPaymentDate" label="Last Paid" />
                    <th scope="col" className={`${REG_TH} text-center`}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRevenues.map((row, idx) => {
                    const rate = row.grossRevenue > 0 ? Math.round((row.commissionAmount / row.grossRevenue) * 100) : 0;
                    return (
                      <tr key={row.id} onDoubleClick={() => void openDriverDetails(row)} title="Double-click to open"
                        className={`cursor-pointer transition-colors hover:bg-[#02665e]/[0.05] ${idx % 2 ? "bg-neutral-50/70" : "bg-white"}`}>
                        <td className={`${REG_TD} text-center tabular-nums text-neutral-500`}>{((page - 1) * pageSize + idx + 1).toLocaleString()}</td>
                        <td className={REG_TD}>
                          {row.driver ? (
                            <span className="flex min-w-0 items-center gap-2" title={row.driver.phone || row.driver.email}>
                              <span className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[10px] font-semibold text-[#02665e]" aria-hidden>{initials(row.driver.name)}</span>
                              <span className="truncate text-neutral-900">{titleCase(row.driver.name)}</span>
                            </span>
                          ) : <span className="text-neutral-400">Unknown driver</span>}
                        </td>
                        <td className={`${REG_TD} truncate text-center text-neutral-700`}>{row.areaRegistered ? titleCase(row.areaRegistered) : <span className="text-neutral-400">Not set</span>}</td>
                        <td className={`${REG_TD} truncate text-center text-neutral-700`}>{titleCase(vehicleLabel(row.vehicleType)) || <span className="text-neutral-400">Not set</span>}</td>
                        <td className={`${REG_TD} truncate text-center font-mono text-[12px] text-neutral-700`}>{row.registrationNumber || <span className="font-sans text-neutral-400">Not set</span>}</td>
                        <td className={`${REG_TD} text-center tabular-nums text-neutral-900`}>{row.tripCount}</td>
                        <td className={`${REG_TD} whitespace-nowrap text-right tabular-nums text-neutral-700`}>{Math.round(row.grossRevenue).toLocaleString()}</td>
                        <td className={`${REG_TD} whitespace-nowrap text-right`}>
                          <span className="font-semibold tabular-nums text-amber-700">{Math.round(row.commissionAmount).toLocaleString()}</span>
                          <span className="ml-1.5 text-[11px] tabular-nums text-neutral-400">{rate}%</span>
                        </td>
                        <td className={`${REG_TD} whitespace-nowrap text-right font-semibold tabular-nums text-neutral-950`}>{Math.round(row.netRevenue).toLocaleString()}</td>
                        <td className={`${REG_TD} whitespace-nowrap text-center tabular-nums text-neutral-700`} title={eatStamp(row.lastPaymentDate)}>{row.lastPaymentDate ? eatDay(row.lastPaymentDate) : <span className="text-neutral-400">Never</span>}</td>
                        <td className={`${REG_TD} whitespace-nowrap text-center`}>
                          <button type="button" onClick={() => void openDriverDetails(row)} disabled={!row.driver?.id}
                            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border-0 bg-sky-500 px-2.5 text-[12px] font-semibold text-white [font-family:inherit] hover:bg-sky-600 disabled:opacity-40">
                            <Eye className="h-3.5 w-3.5" aria-hidden />Open
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className="m-0 list-none divide-y divide-neutral-100 p-0 md:hidden">
              {sortedRevenues.map((row) => (
                <li key={row.id}>
                  <button type="button" onClick={() => void openDriverDetails(row)} className="block w-full cursor-pointer border-0 bg-transparent px-4 py-3.5 text-left text-[13px] [font-family:inherit]">
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-neutral-900">{row.driver?.name ? titleCase(row.driver.name) : "Unknown driver"}</span>
                        <span className="block truncate text-[12px] text-neutral-500">{row.tripCount} trips{row.areaRegistered ? `, ${titleCase(row.areaRegistered)}` : ""}</span>
                      </span>
                      <span className="flex-shrink-0 text-right">
                        <span className="block font-semibold tabular-nums text-amber-700">TZS {Math.round(row.commissionAmount).toLocaleString()}</span>
                        <span className="text-[12px] text-neutral-500">of {Math.round(row.grossRevenue).toLocaleString()} fares</span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            {pages > 1 ? (
              <div className="flex flex-col items-center justify-between gap-3 border-0 border-t border-solid border-neutral-200 px-4 py-3 sm:flex-row">
                <p className="m-0 text-[12.5px] text-neutral-500">{((page - 1) * pageSize + 1).toLocaleString()} to {Math.min(page * pageSize, total).toLocaleString()} of {total.toLocaleString()} drivers</p>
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

      {/* Driver earnings popup */}
      {detailsOpen ? (() => {
        const d = detailsData?.driver ?? null;
        const s = detailsData?.summary ?? null;
        const share = s && s.grossRevenue > 0 ? Math.max(0, Math.min(100, Math.round((s.commissionAmount / s.grossRevenue) * 100))) : null;
        return (
          <div className="drv fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Driver earnings">
            <div className="absolute inset-0 bg-neutral-950/55" onClick={closeDriverDetails} />
            <div className="pointer-events-none absolute inset-0 flex items-end justify-center sm:items-center sm:p-6">
              <div className="drv-rise pointer-events-auto flex w-full max-w-[1040px] flex-col overflow-hidden rounded-t-xl bg-white shadow-2xl sm:rounded-xl" style={{ maxHeight: "min(94svh, 920px)" }}>
                <header className="flex-shrink-0 bg-[#0b2420] px-5 pb-4 pt-4 text-white">
                  <div className="flex items-start gap-3">
                    <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-emerald-400/15 text-[13px] font-semibold text-emerald-200" aria-hidden>{d ? initials(d.name) : ""}</span>
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-[12px] font-semibold text-emerald-300">Driver earnings{dateLabel ? `, ${dateLabel}` : ""}</p>
                      <h2 className="m-0 mt-0.5 truncate text-[18px] font-bold tracking-tight">{d ? titleCase(d.name) : "Loading driver"}</h2>
                      {d ? <p className="m-0 mt-1 truncate text-[12px] text-white/50">{[titleCase(vehicleLabel(d.vehicleType)), d.registrationNumber, d.phone].filter(Boolean).join(" · ")}</p> : null}
                    </div>
                    {d ? (
                      <Link href={recordHref("driver", d.id)} className="hidden h-8 flex-shrink-0 items-center rounded-md border border-solid border-white/15 px-3 text-[12.5px] font-medium text-white/80 no-underline hover:bg-white/10 hover:text-white sm:inline-flex">Driver file</Link>
                    ) : null}
                    <button type="button" onClick={closeDriverDetails} aria-label="Close"
                      className="inline-flex h-8 w-8 flex-shrink-0 cursor-pointer items-center justify-center rounded-md border border-solid border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
                  </div>
                  {s ? (
                    <dl className="m-0 mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-5">
                      {[
                        { l: "Trip fares", v: `TZS ${Math.round(s.grossRevenue).toLocaleString()}` },
                        { l: "NoLSAF commission", v: `TZS ${Math.round(s.commissionAmount).toLocaleString()}`, tone: "text-amber-300" },
                        { l: "Paid to driver", v: `TZS ${Math.round(s.netRevenue).toLocaleString()}` },
                        { l: "Paid trips", v: String(s.tripCount) },
                        { l: "Customer rating", v: s.averageCustomerRating != null ? `${Number(s.averageCustomerRating).toFixed(1)} / 5` : "Not rated" },
                      ].map((x) => (
                        <div key={x.l} className="min-w-0">
                          <dt className="text-[11.5px] text-white/50">{x.l}</dt>
                          <dd className={`m-0 mt-0.5 truncate text-[16px] font-semibold tabular-nums ${x.tone ?? "text-white"}`}>{x.v}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  {share != null ? (
                    <div className="mt-3">
                      <div className="flex h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden>
                        <span className="drv-seg h-full bg-amber-300" style={{ width: `${share}%` }} />
                        <span className="h-full bg-emerald-400/70" style={{ width: `${100 - share}%` }} />
                      </div>
                      <p className="m-0 mt-1 text-[11px] text-white/45">NoLSAF kept {share}% of this driver's fares, the driver {100 - share}%.</p>
                    </div>
                  ) : null}
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto bg-neutral-50 p-4 sm:p-5">
                  {detailsLoading ? (
                    <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-neutral-100" />)}</div>
                  ) : detailsError || !detailsData ? (
                    <p className="m-0 py-12 text-center text-[13px] font-semibold text-neutral-700">{detailsError || "This driver did not load"}</p>
                  ) : (
                    <div className="space-y-3">
                      {d ? (
                        <section className="grid gap-x-6 gap-y-2 rounded-lg border border-solid border-neutral-200 bg-white px-4 py-3 text-[12.5px] sm:grid-cols-4">
                          <div><p className="m-0 text-[11.5px] text-neutral-500">Paid by</p><p className="m-0 mt-0.5 text-neutral-900">{formatDriverPayout(d.payout)}</p></div>
                          <div><p className="m-0 text-[11.5px] text-neutral-500">Payment phone</p><p className="m-0 mt-0.5 text-neutral-900">{d.paymentPhone || "Not set"}</p></div>
                          <div><p className="m-0 text-[11.5px] text-neutral-500">Review</p><p className="m-0 mt-0.5 text-neutral-900">{d.kycStatus ? titleCase(d.kycStatus.replace(/_KYC$/, "").replace(/_/g, " ")) : "Not submitted"}</p></div>
                          <div><p className="m-0 text-[11.5px] text-neutral-500">Last paid</p><p className="m-0 mt-0.5 text-neutral-900">{s?.lastPaymentDate ? eatStamp(s.lastPaymentDate) : "Never"}</p></div>
                        </section>
                      ) : null}

                      <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
                        <header className="flex items-center gap-3 border-0 border-b border-solid border-neutral-100 px-4 py-2.5">
                          <h3 className="m-0 flex-1 text-[13.5px] font-semibold text-neutral-900">Paid trips</h3>
                          <span className="text-[12px] tabular-nums text-neutral-500">{sortedDetailTrips.length}</span>
                        </header>
                        {sortedDetailTrips.length === 0 ? (
                          <p className="m-0 px-4 py-8 text-center text-[12.5px] text-neutral-500">No paid trips in this period.</p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[900px] table-fixed border-collapse text-[12.5px] text-neutral-800">
                              <colgroup>
                                <col className="w-[118px]" />
                                <col className="w-[120px]" />
                                <col />
                                <col className="w-[104px]" />
                                <col className="w-[104px]" />
                                <col className="w-[110px]" />
                                <col className="w-[96px]" />
                              </colgroup>
                              <thead>
                                <tr>
                                  <TripSortTh k="paidAt" label="Paid On" />
                                  <TripSortTh k="tripCode" label="Trip Code" />
                                  <TripSortTh k="route" label="Route" />
                                  <TripSortTh k="grossRevenue" label="Fare" align="right" />
                                  <TripSortTh k="commissionAmount" label="Commission" align="right" />
                                  <TripSortTh k="netRevenue" label="Driver Got" align="right" />
                                  <TripSortTh k="customerRating" label="Rating" />
                                </tr>
                              </thead>
                              <tbody>
                                {pagedDetailTrips.map((t, i) => (
                                  <tr key={t.payoutId} className={i % 2 ? "bg-neutral-50/70" : "bg-white"}>
                                    <td className={`${REG_TD} whitespace-nowrap text-center tabular-nums`} title={eatStamp(t.paidAt)}>{t.paidAt ? eatDay(t.paidAt) : "-"}</td>
                                    <td className={`${REG_TD} truncate text-center font-mono text-[11.5px] text-neutral-600`} title={t.tripCode}>{t.tripCode ? t.tripCode.split("-").slice(0, 2).join("-") : "-"}</td>
                                    <td className={REG_TD} title={`${t.pickup} to ${t.dropoff}`}>
                                      <span className="flex min-w-0 items-center gap-1.5">
                                        <span className="h-2 w-2 flex-shrink-0 rounded-full bg-emerald-500" aria-hidden />
                                        <span className="min-w-0 truncate">{placeShort(t.pickup)}</span>
                                        <span className="flex-shrink-0 text-neutral-300">to</span>
                                        <span className="h-2 w-2 flex-shrink-0 rounded-[2px] bg-orange-500" aria-hidden />
                                        <span className="min-w-0 truncate">{placeShort(t.dropoff)}</span>
                                      </span>
                                    </td>
                                    <td className={`${REG_TD} text-right tabular-nums`}>{Math.round(t.grossRevenue).toLocaleString()}</td>
                                    <td className={`${REG_TD} text-right tabular-nums text-amber-700`}>{Math.round(t.commissionAmount).toLocaleString()}</td>
                                    <td className={`${REG_TD} text-right font-semibold tabular-nums text-neutral-950`}>{Math.round(t.netRevenue).toLocaleString()}</td>
                                    <td className={`${REG_TD} text-center`}>
                                      {t.customerRating != null ? (
                                        <span className="inline-flex items-center gap-1 tabular-nums"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />{Number(t.customerRating).toFixed(1)}</span>
                                      ) : <span className="text-neutral-400">None</span>}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        {tripDetailPages > 1 ? (
                          <div className="flex items-center justify-between gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 text-[12px] text-neutral-500">
                            <span>Page {tripDetailPage} of {tripDetailPages}</span>
                            <span className="flex gap-2">
                              <button type="button" onClick={() => setTripDetailPage((v) => Math.max(1, v - 1))} disabled={tripDetailPage === 1}
                                className="inline-flex h-7 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-2.5 text-[12px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
                              <button type="button" onClick={() => setTripDetailPage((v) => Math.min(tripDetailPages, v + 1))} disabled={tripDetailPage === tripDetailPages}
                                className="inline-flex h-7 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-2.5 text-[12px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40">Next</button>
                            </span>
                          </div>
                        ) : null}
                      </section>
                    </div>
                  )}
                </div>

                <footer className="flex flex-shrink-0 items-center justify-end gap-2 border-0 border-t border-solid border-neutral-200 bg-white px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:pb-3">
                  {d ? <Link href={recordHref("driver", d.id)} className="inline-flex h-9 items-center rounded-md border border-solid border-neutral-200 bg-white px-3.5 text-[13px] font-medium text-neutral-700 no-underline hover:bg-neutral-50 sm:hidden">Driver file</Link> : null}
                  <button type="button" onClick={closeDriverDetails} className="inline-flex h-9 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-4 text-[13px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50">Close</button>
                </footer>
              </div>
            </div>
          </div>
        );
      })() : null}
    </div>
  );
}
