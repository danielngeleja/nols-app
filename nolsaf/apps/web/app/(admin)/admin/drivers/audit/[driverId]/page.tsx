"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, RefreshCw } from "lucide-react";
import apiClient from "@/lib/apiClient";
import AdminRecordGate from "@/components/admin/AdminRecordGate";
import { useAdminHref } from "@/lib/adminRecordRefs";
import { titleCase } from "@/components/admin/drivers/DriversHeader";
import { KIND, useAssignments, type AssignmentEvent } from "@/components/admin/drivers/AssignmentHistory";

type Filter = "all" | "self" | "admin" | "lost" | "cancelled";
const EAT = "Africa/Dar_es_Salaam";
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("en-GB", { ...o, timeZone: EAT });

export default function DriverAssignmentPage({ params }: { params: Promise<{ driverId: string }> }) {
  const { driverId } = use(params);
  return (
    <AdminRecordGate kind="driver" param={driverId} backHref="/admin/drivers/all">
      {(id) => <DriverAssignments id={id} />}
    </AdminRecordGate>
  );
}

function DriverAssignments({ id }: { id: number }) {
  const recordHref = useAdminHref();
  const { data, loading, failed, reload } = useAssignments(id);
  const [name, setName] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    let live = true;
    apiClient.get(`/api/admin/drivers/${id}`)
      .then((r) => { if (live) setName(titleCase(r.data?.driver?.name || "")); })
      .catch(() => { /* history still shows without the name */ });
    return () => { live = false; };
  }, [id]);

  const c = data?.counts ?? { tookThemselves: 0, byAdmin: 0, lost: 0, cancelled: 0 };
  const total = data?.events.length ?? 0;
  const tabs: Array<{ key: Filter; label: string; n: number }> = [
    { key: "all", label: "All", n: total },
    { key: "self", label: "Took themselves", n: c.tookThemselves },
    { key: "admin", label: "By an admin", n: c.byAdmin },
    { key: "lost", label: "Removed or moved", n: c.lost },
    { key: "cancelled", label: "Cancelled", n: c.cancelled },
  ];
  const rows = useMemo(() => (data?.events ?? []).filter((e) => filter === "all" || KIND[e.kind].group === filter), [data, filter]);

  return (
    <div className="asg w-full min-w-0 space-y-4">
      <style>{`.asg, .asg * { box-sizing: border-box; }`}</style>

      {/* Title row */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <Link href={recordHref("driver", id)} className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-neutral-500 no-underline hover:text-[#02665e]">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> {name || "Driver"}
          </Link>
          <h1 className="m-0 mt-1 text-[20px] font-bold tracking-tight text-neutral-900">Assignment history</h1>
          <p className="m-0 mt-0.5 text-[13px] text-neutral-500">
            {loading && !data ? "Loading" : total === 0 ? "No trip has been assigned to, taken by or removed from this driver yet." :
              `${total} event${total === 1 ? "" : "s"}${data?.admins ? `, ${data.admins} admin${data.admins === 1 ? "" : "s"} involved` : ""}.`}
          </p>
        </div>
        <button type="button" onClick={() => void reload()} disabled={loading} aria-label="Refresh"
          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-500 transition-colors hover:bg-neutral-50 hover:text-neutral-800 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {failed ? (
        <div className="flex items-center gap-3 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-800">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden />
          <span className="flex-1">The assignment history did not load.</span>
          <button type="button" onClick={() => void reload()} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-rose-800 underline [font-family:inherit]">Retry</button>
        </div>
      ) : null}

      <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
        {/* Filters */}
        <nav className="flex gap-5 overflow-x-auto border-0 border-b border-solid border-neutral-200 px-4" role="tablist" aria-label="Filter history">
          {tabs.map((t) => {
            const on = filter === t.key;
            return (
              <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => setFilter(t.key)}
                className={`-mb-px inline-flex flex-shrink-0 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid bg-transparent py-3 text-[13px] font-medium [font-family:inherit] transition-colors ${on ? "border-[#02665e] text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}>
                {t.label}
                <span className={`tabular-nums text-[12px] ${on ? "text-[#02665e]" : "text-neutral-400"}`}>{t.n}</span>
              </button>
            );
          })}
        </nav>

        {loading && !data ? (
          <div className="space-y-px">{[0, 1, 2].map((i) => <div key={i} className="mx-4 my-3 h-8 animate-pulse rounded bg-neutral-100" />)}</div>
        ) : rows.length === 0 ? (
          <p className="m-0 px-4 py-10 text-center text-[13px] text-neutral-500">{filter === "all" ? "Nothing recorded yet." : "Nothing in this filter."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-[13px]">
              <thead>
                <tr className="text-left text-[12px] text-neutral-500">
                  <th className="px-4 py-2.5 font-medium">When</th>
                  <th className="px-4 py-2.5 font-medium">What happened</th>
                  <th className="px-4 py-2.5 font-medium">Trip</th>
                  <th className="px-4 py-2.5 font-medium">By</th>
                  <th className="px-4 py-2.5 font-medium">Trip now</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e, i) => <Row key={`${e.at}-${i}`} e={e} />)}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Row({ e }: { e: AssignmentEvent }) {
  const k = KIND[e.kind];
  const t = e.trip;
  const dot = { self: "bg-emerald-500", admin: "bg-sky-500", lost: "bg-amber-400", cancelled: "bg-rose-500", all: "bg-neutral-300" }[k.group];
  const now = !t ? "" : String(t.status).toUpperCase() === "CANCELED" ? "Cancelled"
    : t.stillTheirs ? (String(t.status).toUpperCase() === "COMPLETED" ? "Completed by them" : "Still theirs") : "Another driver";
  const nowTone = now === "Cancelled" ? "text-rose-600" : now === "Another driver" ? "text-neutral-500" : "text-emerald-700";
  return (
    <tr className="border-0 border-t border-solid border-neutral-100 align-top transition-colors hover:bg-neutral-50/70">
      <td className="whitespace-nowrap px-4 py-3 text-neutral-600">
        <span className="block text-neutral-900">{fmt(e.at, { day: "numeric", month: "short", year: "numeric" })}</span>
        <span className="block text-[12px] text-neutral-400">{fmt(e.at, { hour: "2-digit", minute: "2-digit", hour12: false })} EAT</span>
      </td>
      <td className="px-4 py-3">
        <span className="flex items-center gap-2 font-medium text-neutral-900"><span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${dot}`} aria-hidden />{k.title}</span>
        {e.reason ? <span className="mt-0.5 block pl-3.5 text-[12.5px] text-neutral-500">{e.reason}</span> : null}
      </td>
      <td className="px-4 py-3">
        {t ? (
          <>
            <span className="block text-neutral-900">{titleCase(t.from || "Pickup not recorded")} <span className="text-neutral-400">to</span> {titleCase(t.to || "drop-off not recorded")}</span>
            <span className="block text-[12px] text-neutral-400">
              {t.tripCode ? <span className="font-mono">{t.tripCode}</span> : null}{t.tripCode ? ", " : ""}{fmt(t.scheduledDate, { day: "numeric", month: "short", year: "numeric" })}
            </span>
          </>
        ) : <span className="text-neutral-400">Trip no longer on record</span>}
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-neutral-700">{e.by || <span className="text-neutral-500">Driver app</span>}</td>
      <td className={`whitespace-nowrap px-4 py-3 font-medium ${nowTone}`}>{now}</td>
    </tr>
  );
}
