"use client";
import { useEffect, useRef, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpDown, BarChart3, Calendar, CheckCircle2, Clock, Eye, FileText, Route, Search, Wallet, X } from "lucide-react";
import DatePicker from "@/components/ui/DatePicker";
import apiClient from "@/lib/apiClient";
import { adminRefOrId, useAdminHref } from "@/lib/adminRecordRefs";
import Chart from "@/components/Chart";
import type { ChartData } from "chart.js";
import DriversHeader, { DRIVER_MOTION_CSS, DriverPanel, FigureBar, PAYOUT_TABS, Sparkline, initials, titleCase } from "@/components/admin/drivers/DriversHeader";

// Use same-origin for HTTP calls so Next.js rewrites proxy to the API
const api = apiClient;
function authify() {}

function isTripCodeLike(input: string) {
  const s = String(input ?? "").trim().toUpperCase();
  if (!s) return false;
  if (s.startsWith("TRP")) return true;
  return /^TRP[_\-: ]?[0-9A-Z]{5}[- ]?[0-9A-Z]{5}[- ]?[0-9A-Z]{5}[- ]?[0-9A-Z]{5}[- ]?[0-9A-Z]{6}$/.test(s);
}

type InvoiceRow = {
  id: number;
  payoutId?: number;
  invoiceId: number | null;
  invoiceNumber: string;
  receiptNumber: string | null;
  trip: {
    id: number;
    code: string;
    status: string;
    scheduledAt: string | null;
    pickup: string;
    dropoff: string;
    pickupCoordinate?: string | null;
    dropoffCoordinate?: string | null;
    vehicleType: string | null;
  } | null;
  driver: { id: number; name: string; email: string; phone: string | null } | null;
  amount: number;
  currency?: string;
  gross: number;
  commissionPercent: number;
  commissionAmount: number;
  status: string;
  paymentMethod?: string | null;
  paymentRef?: string | null;
  adminNotes?: string | null;
  requestedAt: string;
  issuedAt: string;
  createdAt: string;
};

type SortKey = "trip" | "invoiceNumber" | "driver" | "route" | "amount" | "gross" | "commissionPercent" | "requestedAt" | "issuedAt" | "status";
type SortDirection = "asc" | "desc";

/* Register table, same as Driver trips. */
const REG_TH = "whitespace-nowrap border border-solid border-neutral-200 bg-neutral-100 px-3 py-2.5 text-[13px] font-semibold text-neutral-700";
const REG_TD = "h-11 border border-solid border-neutral-200 px-3 py-1.5 align-middle";

/** A request still unreviewed after two days is flagged. */
const SLOW_REVIEW_MS = 48 * 60 * 60 * 1000;
const PERIOD_LABEL: Record<string, string> = { "7d": "Last 7 days", "30d": "Last 30 days", month: "This month", year: "This year" };
const PERIOD_SHORT: Record<string, string> = { "7d": "7 days", "30d": "30 days", month: "Month", year: "Year" };

const EAT_TZ = "Africa/Dar_es_Salaam";
const eatStamp = (iso: string | null | undefined) => {
  const d = new Date(String(iso ?? ""));
  return Number.isFinite(d.getTime()) ? `${d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT_TZ })} EAT` : "Not recorded";
};
const eatShort = (iso: string | null | undefined) => {
  const d = new Date(String(iso ?? ""));
  return Number.isFinite(d.getTime()) ? d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: EAT_TZ }) : "-";
};
const ageLabel = (ms: number) => {
  const m = Math.max(1, Math.round(ms / 60000));
  return m < 60 ? `${m}m` : m < 48 * 60 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

/** First part of an address, or the coordinate when there is none. */
function placeShort(address?: string | null, coordinate?: string | null) {
  const a = String(address ?? "").trim();
  if (!a || a === "N/A") return coordinate || "Not recorded";
  const first = a.split(/s+-s+|,/)[0]?.trim() || a;
  return first.split(/s+/).map((w) => (w.length > 3 && w === w.toUpperCase() ? w.charAt(0) + w.slice(1).toLowerCase() : w)).join(" ");
}

function payoutTone(status: string) {
  switch (String(status || "").toUpperCase()) {
    case "VERIFIED": return { label: "Verified", text: "text-teal-700", dot: "bg-teal-500" };
    case "APPROVED":
    case "PROCESSING": return { label: "Approved", text: "text-sky-700", dot: "bg-sky-500" };
    case "PAID": return { label: "Paid out", text: "text-emerald-700", dot: "bg-emerald-500" };
    case "REJECTED": return { label: "Rejected", text: "text-rose-700", dot: "bg-rose-500" };
    default: return { label: "Requested", text: "text-amber-700", dot: "bg-amber-400" };
  }
}

type Counts = { all: number; PENDING: number; VERIFIED: number; APPROVED: number; PAID: number };

type InvoiceStats = {
  date: string;
  count: number;
  paid: number;
  amount: number;
};

type InvoiceStatsResponse = {
  stats: InvoiceStats[];
  period: string;
  startDate: string;
  endDate: string;
};

type TripLookupBooking = {
  id: number;
  tripCode: string | null;
  scheduledAt: string;
  vehicleType: string | null;
  amount: number;
  currency: string;
  status: string | null;
  paymentStatus: string | null;
  paymentRef: string | null;
  pickup: string | null;
  dropoff: string | null;
  driver: { id: number; name: string; email: string; phone: string | null } | null;
};

type TripLookupResponse = { booking: TripLookupBooking };

export default function AdminDriversInvoicesPage() {
  useAdminHref();
  const router = useRouter();
  const [counts, setCounts] = useState<Counts | null>(null);
  const [countsLoading, setCountsLoading] = useState(true);
  const [status, setStatus] = useState<string>("PENDING");
  const [date, setDate] = useState<string | string[]>("");
  const [q, setQ] = useState("");
  const [list, setList] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 30;
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({ key: "requestedAt", direction: "desc" });

  const [tripLookupLoading, setTripLookupLoading] = useState(false);
  const [tripLookupError, setTripLookupError] = useState<string | null>(null);
  const [tripLookupResult, setTripLookupResult] = useState<TripLookupBooking | null>(null);
  const lastLookupTermRef = useRef<string>("");
  
  // Histogram state
  const [histogramPeriod, setHistogramPeriod] = useState<string>("30d");
  const [histogramData, setHistogramData] = useState<InvoiceStatsResponse | null>(null);
  const [histogramLoading, setHistogramLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params: any = {
        page,
        pageSize,
      };
      if (status) params.status = status;
      if (date) {
        if (Array.isArray(date)) {
          params.start = date[0];
          params.end = date[1];
        } else {
          params.date = date;
        }
      }
      if (q) params.q = q;

      const r = await api.get<{ items: InvoiceRow[]; total: number }>("/api/admin/drivers/invoices", { params });
      setList(r.data?.items ?? []);
      setTotal(r.data?.total ?? 0);
    } catch (err) {
      console.error("Failed to load invoices", err);
      setList([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, status, date, q]);

  const toggleSort = useCallback((key: SortKey) => {
    setSort((current) => ({
      key,
      direction: current.key === key && current.direction === "asc" ? "desc" : "asc",
    }));
  }, []);

  const lookupTripCode = useCallback(
    async (code: string) => {
      const term = String(code ?? "").trim();
      if (!isTripCodeLike(term)) {
        setTripLookupError(null);
        setTripLookupResult(null);
        return;
      }

      const key = term.replace(/\s+/g, " ").trim().toUpperCase();
      if (lastLookupTermRef.current === key) return;
      lastLookupTermRef.current = key;

      setTripLookupLoading(true);
      setTripLookupError(null);
      try {
        const r = await api.get<TripLookupResponse>("/api/admin/drivers/trips/lookup-by-code", {
          params: { tripCode: term },
        });
        setTripLookupResult(r.data?.booking ?? null);
        if (!r.data?.booking) setTripLookupError("Not found");
      } catch (err: any) {
        const status = err?.response?.status;
        if (status === 404) {
          setTripLookupResult(null);
          setTripLookupError("Not found");
        } else if (status === 400) {
          setTripLookupResult(null);
          setTripLookupError("Invalid trip code");
        } else if (status === 429) {
          setTripLookupResult(null);
          setTripLookupError("Too many lookups. Please wait and try again.");
        } else {
          console.error("Trip code lookup failed", err);
          setTripLookupResult(null);
          setTripLookupError("Lookup failed");
        }
      } finally {
        setTripLookupLoading(false);
      }
    },
    []
  );

  // Auto-detect: when a valid TRP code is typed/pasted, lookup automatically (debounced)
  useEffect(() => {
    const term = String(q ?? "").trim();
    if (!isTripCodeLike(term)) {
      lastLookupTermRef.current = "";
      setTripLookupLoading(false);
      setTripLookupError(null);
      setTripLookupResult(null);
      return;
    }

    const t = window.setTimeout(() => {
      void lookupTripCode(term);
    }, 350);

    return () => window.clearTimeout(t);
  }, [q, lookupTripCode]);

  const loadHistogram = useCallback(async () => {
    setHistogramLoading(true);
    try {
      const r = await api.get<InvoiceStatsResponse>("/api/admin/drivers/invoices/stats", {
        params: { period: histogramPeriod },
      });
      setHistogramData(r.data);
    } catch (err) {
      console.error("Failed to load invoice statistics", err);
      setHistogramData(null);
    } finally {
      setHistogramLoading(false);
    }
  }, [histogramPeriod]);

  useEffect(() => {
    authify();
    load();
  }, [load]);

  useEffect(() => {
    authify();
    loadHistogram();
  }, [loadHistogram]);

  // Stage counts come from the API, not from the page on screen.
  const loadCounts = useCallback(async () => {
    setCountsLoading(true);
    try {
      const one = (status?: string) => api.get<{ total: number }>("/api/admin/drivers/invoices", { params: { page: 1, pageSize: 1, ...(status ? { status } : {}) } }).then((r) => Number(r.data?.total ?? 0)).catch(() => 0);
      const [all, PENDING, VERIFIED, APPROVED, PAID] = await Promise.all([one(), one("PENDING"), one("VERIFIED"), one("APPROVED"), one("PAID")]);
      setCounts({ all, PENDING, VERIFIED, APPROVED, PAID });
    } finally {
      setCountsLoading(false);
    }
  }, []);

  useEffect(() => { void loadCounts(); }, [loadCounts]);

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

  const histogramChartData = useMemo<ChartData<"bar">>(() => {
    const stats = histogramData?.stats ?? [];
    return {
      labels: stats.map((s) => new Date(s.date).toLocaleDateString("en-GB", histogramPeriod === "year" ? { month: "short" } : { day: "numeric", month: "short" })),
      datasets: [
        { label: "Requested", data: stats.map((s) => s.count), backgroundColor: "rgba(2,102,94,0.75)", borderRadius: 3, maxBarThickness: 18 },
        { label: "Paid out", data: stats.map((s) => s.paid), backgroundColor: "rgba(110,231,183,0.9)", borderRadius: 3, maxBarThickness: 18 },
      ],
    };
  }, [histogramData, histogramPeriod]);

  const sortedList = useMemo(() => {
    const valueFor = (invoice: InvoiceRow) => {
      switch (sort.key) {
        case "trip":
          return invoice.trip?.code || invoice.trip?.id || "";
        case "invoiceNumber":
          return invoice.invoiceNumber || `INV-${invoice.id}`;
        case "driver":
          return invoice.driver?.name || invoice.driver?.email || "";
        case "route":
          return `${invoice.trip?.pickup || ""} ${invoice.trip?.dropoff || ""}`;
        case "amount":
          return Number(invoice.amount ?? 0);
        case "gross":
          return Number(invoice.gross ?? 0);
        case "commissionPercent":
          return Number(invoice.commissionPercent ?? 0);
        case "requestedAt":
          return new Date(invoice.requestedAt).getTime() || 0;
        case "issuedAt":
          return new Date(invoice.issuedAt).getTime() || 0;
        case "status":
          return invoice.status || "";
        default:
          return "";
      }
    };

    return [...list].sort((a, b) => {
      const av = valueFor(a);
      const bv = valueFor(b);
      if (typeof av === "number" && typeof bv === "number") {
        return sort.direction === "asc" ? av - bv : bv - av;
      }
      return sort.direction === "asc"
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });
  }, [list, sort]);

  const SortTh = ({ column, label, align = "center" }: { column: SortKey; label: string; align?: "left" | "center" | "right" }) => {
    const on = sort.key === column;
    return (
      <th scope="col" className={`${REG_TH} ${align === "left" ? "text-left" : align === "right" ? "text-right" : "text-center"}`} aria-sort={on ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}>
        <button type="button" onClick={() => toggleSort(column)}
          className={`inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[13px] font-semibold [font-family:inherit] ${on ? "text-[#02665e]" : "text-neutral-700 hover:text-neutral-950"} ${align === "right" ? "w-full justify-end" : align === "center" ? "w-full justify-center" : ""}`}>
          {label}
          {on ? (sort.direction === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />) : <ArrowUpDown className="h-3.5 w-3.5 text-neutral-400" />}
        </button>
      </th>
    );
  };

  const reviewHref = (invoice: InvoiceRow) => `/admin/drivers/invoices/review?id=${adminRefOrId("transport-payout", invoice.id)}`;
  const tripLabel = (invoice: InvoiceRow) => invoice.trip?.code || "No trip code";

  const statusTabs: Array<{ v: string; l: string }> = [
    { v: "PENDING", l: "Requested" },
    { v: "VERIFIED", l: "Verified" },
    { v: "APPROVED", l: "Approved" },
    { v: "PAID", l: "Paid out" },
    { v: "", l: "All" },
  ];

  const waitingReview = (counts?.PENDING ?? 0) + (counts?.VERIFIED ?? 0);
  const spark = (histogramData?.stats ?? []).map((s) => s.count);
  const requestedSum = (histogramData?.stats ?? []).reduce((n, s) => n + Number(s.amount || 0), 0);
  const paidShare = counts && counts.all > 0 ? Math.round(((counts.PAID ?? 0) / counts.all) * 100) : 0;
  const stages = [
    { v: "PENDING", l: "Requested", hint: "Driver asked to be paid", n: counts?.PENDING ?? 0, tone: "bg-amber-400", text: "text-amber-700" },
    { v: "VERIFIED", l: "Verified", hint: "Trip checked", n: counts?.VERIFIED ?? 0, tone: "bg-teal-500", text: "text-teal-700" },
    { v: "APPROVED", l: "Approved", hint: "Waiting to be sent", n: counts?.APPROVED ?? 0, tone: "bg-sky-500", text: "text-sky-700" },
    { v: "PAID", l: "Paid out", hint: "Money sent", n: counts?.PAID ?? 0, tone: "bg-emerald-500", text: "text-emerald-700" },
  ];
  const stageMax = Math.max(1, ...stages.map((s) => s.n));

  return (
    <div className="drv w-full min-w-0 space-y-4">
      <style>{DRIVER_MOTION_CSS}</style>

      <DriversHeader
        kicker="Driver payouts"
        title="Payout requests"
        subtitle="Drivers ask to be paid after a completed trip. Check the trip, approve, then pay."
        tabs={PAYOUT_TABS}
        activeHref="/admin/drivers/invoices"
        loading={countsLoading}
        onRefresh={() => { void load(); void loadCounts(); void loadHistogram(); }}
        figures={[
          {
            label: "Waiting for review",
            icon: <Clock className={`h-3.5 w-3.5 ${waitingReview > 0 ? "text-amber-300" : "text-emerald-300/80"}`} aria-hidden />,
            value: waitingReview,
            warn: waitingReview > 0,
            hint: waitingReview > 0 ? `${counts?.PENDING ?? 0} new, ${counts?.VERIFIED ?? 0} verified` : "Nothing waiting",
          },
          {
            label: "Approved, not sent",
            icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: counts?.APPROVED ?? 0,
            hint: (counts?.APPROVED ?? 0) > 0 ? "Ready to pay" : "All sent",
          },
          {
            label: "Paid out",
            icon: <Wallet className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: counts?.PAID ?? 0,
            visual: <FigureBar pct={paidShare} />,
            hint: `${paidShare}% of all requests`,
          },
          {
            label: "Requests",
            icon: <BarChart3 className="h-3.5 w-3.5 text-emerald-300/80" aria-hidden />,
            value: spark.reduce((n, v) => n + v, 0),
            visual: spark.length > 1 ? <Sparkline values={spark} /> : undefined,
            hint: requestedSum > 0 ? `TZS ${Math.round(requestedSum).toLocaleString()} in ${PERIOD_LABEL[histogramPeriod]?.toLowerCase() ?? "this period"}` : PERIOD_LABEL[histogramPeriod],
          },
        ]}
      />

      {/* Payout flow */}
      <section className="drv-rise grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Payout stages">
        {stages.map((s, i) => {
          const on = status === s.v;
          return (
            <button key={s.v} type="button" onClick={() => { setStatus(s.v); setPage(1); }} aria-pressed={on}
              className={`relative cursor-pointer rounded-lg border border-solid bg-white px-3.5 py-3 text-left [font-family:inherit] transition-colors ${on ? "border-[#02665e] ring-1 ring-[#02665e]" : "border-neutral-200 hover:border-neutral-300"}`}>
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[12.5px] font-semibold text-neutral-800">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-neutral-100 text-[11px] font-bold text-neutral-500">{i + 1}</span>{s.l}
                </span>
                <span className={`text-[20px] font-bold tabular-nums leading-none ${s.n > 0 && i < 3 ? s.text : "text-neutral-900"}`}>{countsLoading ? "-" : s.n.toLocaleString()}</span>
              </span>
              <span className="mt-2.5 block h-1.5 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
                <span className={`drv-seg block h-full rounded-full ${s.tone}`} style={{ width: `${(s.n / stageMax) * 100}%` }} />
              </span>
              <span className="mt-1.5 block text-[11.5px] text-neutral-500">{s.hint}</span>
            </button>
          );
        })}
      </section>

      <section className="drv-rise min-w-0 overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
        {/* Toolbar */}
        <div className="flex flex-col gap-2.5 px-4 pb-1 pt-3.5 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input ref={searchRef} type="text" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setPage(1); if (isTripCodeLike(q)) void lookupTripCode(q); void load(); } }}
              placeholder="Search driver, payout number or paste a trip code" aria-label="Search payout requests"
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

        {/* Trip code check */}
        {isTripCodeLike(q) ? (
          <div className="mx-4 mt-2.5 rounded-md border border-solid border-sky-200 bg-sky-50/60 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Route className="h-4 w-4 flex-shrink-0 text-sky-700" aria-hidden />
              <p className="m-0 min-w-0 flex-1 text-[12.5px] text-sky-900">
                {tripLookupLoading ? "Checking that trip code..." : tripLookupResult ? "Trip found. Compare it with the payout request." : tripLookupError ? tripLookupError : "Trip code spotted. Check it against the trip records."}
              </p>
              {!tripLookupResult ? (
                <button type="button" onClick={() => void lookupTripCode(q)} disabled={tripLookupLoading}
                  className="inline-flex h-7 cursor-pointer items-center rounded border border-solid border-sky-300 bg-white px-2.5 text-[12px] font-medium text-sky-800 [font-family:inherit] hover:bg-sky-50 disabled:opacity-50">Check trip</button>
              ) : null}
            </div>
            {tripLookupResult ? (
              <dl className="m-0 mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-0 border-t border-solid border-sky-200 pt-2.5 text-[12.5px] sm:grid-cols-4">
                <div><dt className="text-[11.5px] text-neutral-500">Pickup time</dt><dd className="m-0 text-neutral-900">{eatStamp(tripLookupResult.scheduledAt)}</dd></div>
                <div><dt className="text-[11.5px] text-neutral-500">Fare</dt><dd className="m-0 font-semibold tabular-nums text-neutral-900">{tripLookupResult.currency || "TZS"} {Number(tripLookupResult.amount ?? 0).toLocaleString()}</dd></div>
                <div><dt className="text-[11.5px] text-neutral-500">Trip and payment</dt><dd className="m-0 text-neutral-900">{titleCase(String(tripLookupResult.status ?? "").replace(/_/g, " ")) || "Unknown"}, {titleCase(String(tripLookupResult.paymentStatus ?? "").replace(/_/g, " ")) || "not paid"}</dd></div>
                <div><dt className="text-[11.5px] text-neutral-500">Driver</dt><dd className="m-0 truncate text-neutral-900">{tripLookupResult.driver?.name ? titleCase(tripLookupResult.driver.name) : "Unassigned"}</dd></div>
                <div className="col-span-2 sm:col-span-4"><dt className="text-[11.5px] text-neutral-500">Route</dt><dd className="m-0 truncate text-neutral-900">{tripLookupResult.pickup || "Pickup not recorded"} to {tripLookupResult.dropoff || "drop-off not recorded"}</dd></div>
              </dl>
            ) : null}
          </div>
        ) : null}

        {/* Status tabs */}
        <nav className="mt-1 flex gap-5 overflow-x-auto border-0 border-b border-solid border-neutral-200 px-4" role="tablist" aria-label="Payout status">
          {statusTabs.map((t) => {
            const on = status === t.v;
            const n = t.v ? counts?.[t.v as keyof Counts] : counts?.all;
            return (
              <button key={t.v || "all"} type="button" role="tab" aria-selected={on} onClick={() => { setStatus(t.v); setPage(1); }}
                className={`-mb-px inline-flex flex-shrink-0 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid bg-transparent py-3 text-[13px] font-medium [font-family:inherit] transition-colors ${on ? "border-[#02665e] text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}>
                {t.l}
                {typeof n === "number" ? <span className={`text-[12px] tabular-nums ${on ? "text-[#02665e]" : "text-neutral-400"}`}>{n.toLocaleString()}</span> : null}
              </button>
            );
          })}
        </nav>

        {loading && list.length === 0 ? (
          <div className="space-y-px py-2">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="mx-4 my-3 h-9 animate-pulse rounded bg-neutral-100" />)}</div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <FileText className="h-7 w-7 text-neutral-300" aria-hidden />
            <p className="m-0 text-[13px] font-semibold text-neutral-700">{status === "PENDING" ? "No payout request is waiting" : "No payout requests match"}</p>
            <p className="m-0 text-[12px] text-neutral-500">{status === "PENDING" ? "New requests show here when a driver asks to be paid." : "Try another stage, date or search."}</p>
          </div>
        ) : (
          <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[1240px] table-fixed border-collapse text-[13px] text-neutral-800">
                <colgroup>
                  <col className="w-[60px]" />
                  <col className="w-[160px]" />
                  <col className="w-[124px]" />
                  <col className="w-[132px]" />
                  <col className="w-[176px]" />
                  <col />
                  <col className="w-[118px]" />
                  <col className="w-[104px]" />
                  <col className="w-[130px]" />
                  <col className="w-[120px]" />
                  <col className="w-[104px]" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={`${REG_TH} text-center leading-tight`}>S/N</th>
                    <SortTh column="requestedAt" label="Requested" />
                    <SortTh column="invoiceNumber" label="Payout No" />
                    <SortTh column="trip" label="Trip Code" />
                    <SortTh column="driver" label="Driver" />
                    <SortTh column="route" label="Route" />
                    <SortTh column="gross" label="Trip Fare" align="right" />
                    <SortTh column="commissionPercent" label="NoLSAF" />
                    <SortTh column="amount" label="Driver Gets" align="right" />
                    <SortTh column="status" label="Status" />
                    <th scope="col" className={`${REG_TH} text-center`}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedList.map((invoice, idx) => {
                    const st = payoutTone(invoice.status);
                    const waiting = ["PENDING", "VERIFIED"].includes(String(invoice.status).toUpperCase());
                    const ageMs = Date.now() - new Date(invoice.requestedAt).getTime();
                    const slow = waiting && Number.isFinite(ageMs) && ageMs > SLOW_REVIEW_MS;
                    const from = placeShort(invoice.trip?.pickup, invoice.trip?.pickupCoordinate);
                    const to = placeShort(invoice.trip?.dropoff, invoice.trip?.dropoffCoordinate);
                    return (
                      <tr key={invoice.id} onDoubleClick={() => router.push(reviewHref(invoice))} title="Double-click to review"
                        className={`cursor-pointer transition-colors hover:bg-[#02665e]/[0.05] ${slow ? "bg-amber-50/50" : idx % 2 ? "bg-neutral-50/70" : "bg-white"}`}>
                        <td className={`${REG_TD} text-center tabular-nums text-neutral-500`}>{((page - 1) * pageSize + idx + 1).toLocaleString()}</td>
                        <td className={`${REG_TD} whitespace-nowrap text-center`} title={eatStamp(invoice.requestedAt)}>
                          <span className="inline-flex items-baseline gap-1.5">
                            <span className="tabular-nums text-neutral-900">{eatShort(invoice.requestedAt)}</span>
                            {waiting && Number.isFinite(ageMs) ? <span className={`text-[11px] font-medium ${slow ? "text-amber-700" : "text-neutral-400"}`}>{ageLabel(ageMs)}</span> : null}
                          </span>
                        </td>
                        <td className={`${REG_TD} truncate text-center font-mono text-[12px] text-neutral-700`} title={invoice.invoiceNumber}>{invoice.invoiceNumber || "-"}</td>
                        <td className={`${REG_TD} truncate text-center font-mono text-[12px] text-neutral-600`} title={tripLabel(invoice)}>{invoice.trip?.code ? invoice.trip.code.split("-").slice(0, 2).join("-") : "-"}</td>
                        <td className={REG_TD}>
                          {invoice.driver ? (
                            <span className="flex min-w-0 items-center gap-2" title={invoice.driver.phone ? `${titleCase(invoice.driver.name)}, ${invoice.driver.phone}` : invoice.driver.email}>
                              <span className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-[#02665e]/10 text-[10px] font-semibold text-[#02665e]" aria-hidden>{initials(invoice.driver.name)}</span>
                              <span className="truncate text-neutral-900">{titleCase(invoice.driver.name)}</span>
                            </span>
                          ) : <span className="text-neutral-400">Unassigned</span>}
                        </td>
                        <td className={REG_TD} title={`${invoice.trip?.pickup || ""} to ${invoice.trip?.dropoff || ""}`}>
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="h-2 w-2 flex-shrink-0 rounded-full bg-emerald-500" aria-hidden />
                            <span className="min-w-0 truncate text-neutral-900">{from}</span>
                            <span className="flex-shrink-0 text-neutral-300">to</span>
                            <span className="h-2 w-2 flex-shrink-0 rounded-[2px] bg-orange-500" aria-hidden />
                            <span className="min-w-0 truncate text-neutral-900">{to}</span>
                          </span>
                        </td>
                        <td className={`${REG_TD} whitespace-nowrap text-right tabular-nums text-neutral-700`}>{Number(invoice.gross ?? 0).toLocaleString()}</td>
                        <td className={`${REG_TD} whitespace-nowrap text-center tabular-nums text-neutral-600`} title={`${Number(invoice.commissionAmount ?? 0).toLocaleString()} ${invoice.currency || "TZS"}`}>{Number(invoice.commissionPercent ?? 0).toLocaleString()}%</td>
                        <td className={`${REG_TD} whitespace-nowrap text-right`}>
                          <span className="font-semibold tabular-nums text-neutral-950">{Number(invoice.amount ?? 0).toLocaleString()}</span>
                          <span className="ml-1 text-[11px] text-neutral-400">{invoice.currency || "TZS"}</span>
                        </td>
                        <td className={`${REG_TD} text-center`}>
                          <span className={`inline-flex items-center gap-1.5 text-[12.5px] font-semibold ${st.text}`}><span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} aria-hidden />{st.label}</span>
                        </td>
                        <td className={`${REG_TD} whitespace-nowrap text-center`}>
                          <Link href={reviewHref(invoice)}
                            className={`inline-flex h-7 items-center gap-1 rounded px-2.5 text-[12px] font-semibold text-white no-underline ${waiting ? "bg-[#02665e] hover:bg-[#015049]" : "bg-sky-500 hover:bg-sky-600"}`}>
                            <Eye className="h-3.5 w-3.5" aria-hidden />{waiting ? "Review" : "Open"}
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Phone list */}
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0 md:hidden">
              {sortedList.map((invoice) => {
                const st = payoutTone(invoice.status);
                const waiting = ["PENDING", "VERIFIED"].includes(String(invoice.status).toUpperCase());
                return (
                  <li key={invoice.id}>
                    <Link href={reviewHref(invoice)} className="block px-4 py-3.5 text-[13px] no-underline">
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-neutral-900">{invoice.driver?.name ? titleCase(invoice.driver.name) : "Unassigned"}</span>
                          <span className="block truncate text-[12px] text-neutral-500">{placeShort(invoice.trip?.pickup, invoice.trip?.pickupCoordinate)} to {placeShort(invoice.trip?.dropoff, invoice.trip?.dropoffCoordinate)}</span>
                          <span className="block text-[11.5px] text-neutral-400">{eatStamp(invoice.requestedAt)}</span>
                        </span>
                        <span className="flex-shrink-0 text-right">
                          <span className="block font-semibold tabular-nums text-neutral-950">{invoice.currency || "TZS"} {Number(invoice.amount ?? 0).toLocaleString()}</span>
                          <span className={`inline-flex items-center gap-1 text-[12px] font-semibold ${st.text}`}><span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} aria-hidden />{st.label}</span>
                          {waiting ? <span className="mt-1 block text-[12px] font-semibold text-[#02665e]">Review</span> : null}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>

            {pages > 1 ? (
              <div className="flex flex-col items-center justify-between gap-3 border-0 border-t border-solid border-neutral-200 px-4 py-3 sm:flex-row">
                <p className="m-0 text-[12.5px] text-neutral-500">{((page - 1) * pageSize + 1).toLocaleString()} to {Math.min(page * pageSize, total).toLocaleString()} of {total.toLocaleString()} requests</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}
                    className="inline-flex h-8 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
                  <button type="button" onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page === pages}
                    className="inline-flex h-8 cursor-pointer items-center rounded-md border border-solid border-neutral-200 bg-white px-3 text-[12.5px] font-medium text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40">Next</button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* Requests over time */}
      <DriverPanel title="Requests over time" meta={PERIOD_LABEL[histogramPeriod]}
        action={
          <div className="inline-flex h-8 items-center rounded-md border border-solid border-neutral-200 bg-neutral-50 p-0.5" role="group" aria-label="Period">
            {(["7d", "30d", "month", "year"] as const).map((p) => (
              <button key={p} type="button" aria-pressed={histogramPeriod === p} onClick={() => setHistogramPeriod(p)}
                className={`h-full cursor-pointer rounded border-0 px-2.5 text-[12px] font-medium [font-family:inherit] ${histogramPeriod === p ? "bg-white text-neutral-900 shadow-sm" : "bg-transparent text-neutral-500 hover:text-neutral-800"}`}>
                {PERIOD_SHORT[p]}
              </button>
            ))}
          </div>
        }>
        <div className="px-4 py-4">
          {histogramLoading && !histogramData ? (
            <div className="h-56 animate-pulse rounded bg-neutral-100" />
          ) : histogramData && histogramData.stats.length > 0 ? (
            <div className="h-56 w-full">
              <Chart type="bar" data={histogramChartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: { display: true, position: "top", align: "end", labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 12 } } },
                    tooltip: {
                      callbacks: {
                        label: (context: any) => {
                          const label = context.dataset.label || "";
                          const value = context.parsed.y || 0;
                          const amount = histogramData.stats[context.dataIndex]?.amount || 0;
                          return label === "Requested" ? `${label}: ${value} (TZS ${Number(amount).toLocaleString()})` : `${label}: ${value}`;
                        },
                      },
                    },
                  },
                  scales: {
                    y: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 } }, grid: { color: "rgba(0,0,0,0.06)" } },
                    x: { grid: { display: false }, ticks: { font: { size: 11 }, maxRotation: 0, autoSkip: true } },
                  },
                }} />
            </div>
          ) : (
            <p className="m-0 py-10 text-center text-[12.5px] text-neutral-500">No payout requests in this period.</p>
          )}
        </div>
      </DriverPanel>
    </div>
  );
}
