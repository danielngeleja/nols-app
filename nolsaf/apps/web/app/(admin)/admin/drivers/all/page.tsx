"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChevronLeft, ChevronRight, Search, Star, Users, WifiOff, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useAdminHref } from "@/lib/adminRecordRefs";
import DriversHeader, { DRIVER_MOTION_CSS, driverStage, initials, titleCase, vehicleLabel } from "@/components/admin/drivers/DriversHeader";

type DriverRow = {
  id: number;
  name: string;
  createdAt: string;
  region: string | null;
  operationArea: string | null;
  vehicleType: string | null;
  plateNumber: string | null;
  isVipDriver: boolean;
  suspendedAt: string | null;
  isDisabled: boolean;
  available: boolean | null;
  isAvailable: boolean | null;
  rating: number | null;
  kycStatus: string | null;
  needsKycFix?: boolean;
  kycResubmitted?: boolean;
  performance?: { totalTrips: number; completedTrips: number; canceledTrips: number; avgRating: number | null; lastTripAt: string | null };
};

type Pipeline = { notSubmitted: number; inReview: number; changesRequested: number; changesSent: number; approved: number; rejected: number; revoked: number };
type Summary = { totalDrivers?: number; pipeline?: Pipeline; trips?: { inProgress: number } };

type Filter = "" | "APPROVED_KYC" | "PENDING_KYC" | "REJECTED_KYC" | "REVOKED" | "UNAVAILABLE";

const PAGE_SIZE = 25;
const eatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }) : "";

export default function AdminAllDriversPage() {
  const recordHref = useAdminHref();
  const router = useRouter();

  const [items, setItems] = useState<DriverRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);

  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => { setPage(1); }, [search, filter]);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const r = await apiClient.get<{ items: DriverRow[]; total: number }>("/api/admin/drivers", {
        params: { page, pageSize: PAGE_SIZE, ...(search ? { q: search } : {}), ...(filter ? { status: filter } : {}) },
      });
      setItems(r.data?.items ?? []);
      setTotal(r.data?.total ?? 0);
    } catch {
      setItems([]);
      setTotal(0);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [page, search, filter]);
  useEffect(() => { void load(); }, [load]);

  const loadSummary = useCallback(async () => {
    try {
      const r = await apiClient.get<Summary>("/api/admin/drivers/summary");
      setSummary(r.data ?? {});
    } catch { /* figures are optional */ }
  }, []);
  useEffect(() => { void loadSummary(); }, [loadSummary]);

  const p = summary?.pipeline;
  const waiting = p ? p.inReview + p.changesSent : 0;
  const inReview = p ? p.inReview + p.changesSent + p.changesRequested : 0;
  const figures = [
    { label: "Drivers", value: summary?.totalDrivers ?? 0 },
    { label: "Approved", value: p?.approved ?? 0 },
    { label: "In review", value: inReview, warn: waiting > 0 },
    { label: "On the road", value: summary?.trips?.inProgress ?? 0, hint: "right now" },
  ];

  const chips: Array<{ key: Filter; label: string; count?: number; Icon?: typeof Users }> = [
    { key: "", label: "All", count: summary?.totalDrivers },
    { key: "APPROVED_KYC", label: "Approved", count: p?.approved },
    { key: "PENDING_KYC", label: "In review", count: p ? inReview : undefined },
    { key: "REJECTED_KYC", label: "Rejected", count: p?.rejected },
    { key: "REVOKED", label: "Revoked", count: p?.revoked },
    { key: "UNAVAILABLE", label: "Offline", Icon: WifiOff },
  ];

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const first = total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const last = Math.min(page * PAGE_SIZE, total);
  const open = (d: DriverRow) => router.push(recordHref("driver", d.id));

  return (
    <div className="drv w-full min-w-0 space-y-4">
      <style>{DRIVER_MOTION_CSS}</style>

      <DriversHeader
        title="All drivers"
        subtitle="Every driver in one list. Open a driver to see their full file."
        figures={figures}
        loading={!summary}
        onRefresh={() => { void load(); void loadSummary(); }}
        activeHref="/admin/drivers/all"
        waiting={waiting}
      />

      {/* Search and stage filter */}
      <div className="drv-rise flex flex-col gap-2 rounded-lg border border-solid border-neutral-200 bg-white p-2.5 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email or phone"
            aria-label="Search drivers"
            className="h-9 w-full rounded-md border border-solid border-neutral-200 bg-neutral-50 pl-9 pr-9 text-[13px] outline-none transition-colors focus:border-[#02665e] focus:bg-white"
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700">
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Filter by stage">
          {chips.map(({ key, label, count, Icon }) => {
            const on = filter === key;
            return (
              <button
                key={key || "all"}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setFilter(key)}
                className={`inline-flex h-9 flex-shrink-0 cursor-pointer items-center gap-1.5 rounded-md border-0 px-3 text-[12.5px] font-medium [font-family:inherit] transition-colors ${on ? "bg-[#0b2420] text-white" : "bg-transparent text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"}`}
              >
                {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden /> : null}
                {label}
                {typeof count === "number" ? (
                  <span className={`rounded px-1.5 text-[11px] tabular-nums ${on ? "bg-white/15 text-white" : "bg-neutral-100 text-neutral-500"}`}>{count}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {failed ? (
        <div className="flex items-center gap-3 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-800">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden />
          <span className="flex-1">The driver list did not load.</span>
          <button type="button" onClick={() => void load()} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-rose-800 underline">Retry</button>
        </div>
      ) : null}

      <section className="drv-rise overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
        {loading && items.length === 0 ? (
          <ul className="m-0 list-none divide-y divide-neutral-100 p-0" aria-label="Loading drivers">
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-3">
                <span className="h-9 w-9 animate-pulse rounded-md bg-neutral-100" />
                <span className="flex-1 space-y-1.5">
                  <span className="block h-3 w-40 animate-pulse rounded bg-neutral-100" />
                  <span className="block h-2.5 w-24 animate-pulse rounded bg-neutral-100" />
                </span>
              </li>
            ))}
          </ul>
        ) : items.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Users className="mx-auto h-8 w-8 text-neutral-300" aria-hidden />
            <p className="m-0 mt-2 text-[13px] font-semibold text-neutral-700">No drivers match</p>
            <p className="m-0 mt-0.5 text-[12px] text-neutral-500">Change the search or the filter.</p>
          </div>
        ) : (
          <>
            {/* Phones */}
            <ul className={`m-0 list-none divide-y divide-neutral-100 p-0 md:hidden ${loading ? "opacity-60" : ""}`}>
              {items.map((d) => {
                const st = driverStage({ ...d, revoked: Boolean(d.suspendedAt) });
                return (
                  <li key={d.id}>
                    <Link href={recordHref("driver", d.id)} className="flex items-center gap-3 px-4 py-3 no-underline hover:bg-neutral-50">
                      <Avatar name={d.name} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-medium text-neutral-900">{titleCase(d.name)}</span>
                          {d.isVipDriver ? <Vip /> : null}
                        </span>
                        <span className="block truncate text-[11.5px] text-neutral-500">
                          {[vehicleLabel(d.vehicleType), d.plateNumber, d.region ? titleCase(d.region) : null].filter(Boolean).join(", ") || "No details yet"}
                        </span>
                        <span className={`mt-1 inline-flex items-center gap-1.5 text-[11.5px] font-medium ${st.text}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} aria-hidden /> {st.label}
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 flex-shrink-0 text-neutral-300" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>

            {/* Tablet and up */}
            <div className={`hidden overflow-x-auto md:block ${loading ? "opacity-60" : ""}`}>
              <table className="min-w-full border-collapse text-[13px]">
                <thead>
                  <tr className="text-left">
                    <th className="border border-solid border-neutral-200 bg-neutral-100 px-4 py-2.5 text-[13px] font-semibold text-neutral-700">Driver</th>
                    <th className="border border-solid border-neutral-200 bg-neutral-100 px-4 py-2.5 text-[13px] font-semibold text-neutral-700">Area</th>
                    <th className="border border-solid border-neutral-200 bg-neutral-100 px-4 py-2.5 text-[13px] font-semibold text-neutral-700">Stage</th>
                    <th className="border border-solid border-neutral-200 bg-neutral-100 px-4 py-2.5 text-[13px] font-semibold text-neutral-700 text-right">Trips</th>
                    <th className="border border-solid border-neutral-200 bg-neutral-100 px-4 py-2.5 text-[13px] font-semibold text-neutral-700">Rating</th>
                    <th className="border border-solid border-neutral-200 bg-neutral-100 px-4 py-2.5 text-[13px] font-semibold text-neutral-700">Joined</th>
                    <th className="w-10 border border-solid border-neutral-200 bg-neutral-100 px-4 py-2.5 text-[13px] font-semibold text-neutral-700 px-2"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((d) => {
                    const st = driverStage({ ...d, revoked: Boolean(d.suspendedAt) });
                    const perf = d.performance;
                    const rating = perf?.avgRating ?? d.rating;
                    const offline = !d.suspendedAt && (d.available ?? d.isAvailable ?? true) === false;
                    return (
                      <tr
                        key={d.id}
                        onClick={() => open(d)}
                        className="group cursor-pointer transition-colors hover:bg-[#02665e]/[0.04]"
                      >
                        <td className="border border-solid border-neutral-200 align-middle max-w-[320px] px-4 py-2.5">
                          <Link href={recordHref("driver", d.id)} onClick={(e) => e.stopPropagation()} className="flex min-w-0 items-center gap-3 no-underline">
                            <Avatar name={d.name} />
                            <span className="min-w-0">
                              <span className="flex items-center gap-1.5">
                                <span className="truncate font-medium text-neutral-900 group-hover:text-[#02665e]">{titleCase(d.name)}</span>
                                {d.isVipDriver ? <Vip /> : null}
                              </span>
                              <span className="block truncate text-[11.5px] text-neutral-500">
                                {[vehicleLabel(d.vehicleType), d.plateNumber].filter(Boolean).join(", ") || "No vehicle yet"}
                              </span>
                            </span>
                          </Link>
                        </td>
                        <td className="border border-solid border-neutral-200 align-middle whitespace-nowrap px-4 py-2.5">
                          <span className="block text-neutral-800">{d.region ? titleCase(d.region) : <span className="text-neutral-400">Not set</span>}</span>
                          {d.operationArea ? <span className="block text-[11.5px] text-neutral-500">{titleCase(d.operationArea)}</span> : null}
                        </td>
                        <td className="border border-solid border-neutral-200 align-middle whitespace-nowrap px-4 py-2.5">
                          <span className={`inline-flex items-center gap-1.5 text-[12.5px] font-medium ${st.text}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} aria-hidden /> {st.label}
                          </span>
                          {offline ? <span className="mt-0.5 flex items-center gap-1 text-[11px] text-neutral-400"><WifiOff className="h-3 w-3" aria-hidden /> Offline</span> : null}
                        </td>
                        <td className="border border-solid border-neutral-200 align-middle whitespace-nowrap px-4 py-2.5 text-right">
                          <span className="block font-semibold tabular-nums text-neutral-900">{perf?.totalTrips ?? 0}</span>
                          {perf?.canceledTrips ? <span className="block text-[11px] tabular-nums text-orange-600">{perf.canceledTrips} cancelled</span> : null}
                        </td>
                        <td className="border border-solid border-neutral-200 align-middle whitespace-nowrap px-4 py-2.5">
                          {rating != null ? (
                            <span className="inline-flex items-center gap-1 text-neutral-800"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />{Number(rating).toFixed(1)}</span>
                          ) : <span className="text-neutral-400">No rating</span>}
                          {perf?.lastTripAt ? <span className="block text-[11px] text-neutral-500">Last trip {eatDate(perf.lastTripAt)}</span> : null}
                        </td>
                        <td className="border border-solid border-neutral-200 align-middle whitespace-nowrap px-4 py-2.5 text-neutral-600">{eatDate(d.createdAt)}</td>
                        <td className="border border-solid border-neutral-200 align-middle px-2 py-2.5 text-right">
                          <ChevronRight className="inline h-4 w-4 text-neutral-300 transition-transform group-hover:translate-x-0.5 group-hover:text-[#02665e]" aria-hidden />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="flex items-center justify-between gap-2 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 text-[12.5px] text-neutral-500">
          <span>{total ? <>Showing <b className="font-semibold text-neutral-900">{first}</b> to <b className="font-semibold text-neutral-900">{last}</b> of <b className="font-semibold text-neutral-900">{total}</b></> : "No drivers"}</span>
          {pages > 1 ? (
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => setPage((n) => Math.max(1, n - 1))} disabled={page === 1 || loading} aria-label="Previous page" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
              <span className="px-2 tabular-nums">{page} / {pages}</span>
              <button type="button" onClick={() => setPage((n) => Math.min(pages, n + 1))} disabled={page >= pages || loading} aria-label="Next page" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
            </span>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function Avatar({ name }: { name: string }) {
  return <span className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md bg-[#02665e]/10 text-[12px] font-semibold text-[#02665e]" aria-hidden>{initials(titleCase(name))}</span>;
}

function Vip() {
  return <span className="rounded bg-amber-50 px-1 text-[10px] font-semibold text-amber-800">VIP</span>;
}
