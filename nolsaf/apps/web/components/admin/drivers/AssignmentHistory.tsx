"use client";

/**
 * A driver's full trip-assignment history: trips they took, trips an admin
 * gave them, trips taken off them, and trips they cancelled. Used by the
 * assignment page and the driver file's popup.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRightLeft, CircleSlash, Hand, Radio, UserCheck, UserMinus, XCircle } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { titleCase } from "./DriversHeader";

export type AssignmentEvent = {
  at: string;
  kind: "took" | "offer" | "awarded" | "reassigned_to" | "moved_away" | "removed" | "cancelled";
  by: string | null;
  reason: string | null;
  trip: { tripCode: string | null; status: string; scheduledDate: string; from: string | null; to: string | null; amount: number; stillTheirs: boolean } | null;
};
export type AssignmentData = {
  events: AssignmentEvent[];
  counts: { tookThemselves: number; byAdmin: number; lost: number; cancelled: number };
  admins: number;
};

const EAT = "Africa/Dar_es_Salaam";
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("en-GB", { ...o, timeZone: EAT });

export const KIND: Record<AssignmentEvent["kind"], { title: string; Icon: typeof Hand; tone: string; group: Filter }> = {
  took: { title: "Took the trip", Icon: Hand, tone: "bg-emerald-50 text-emerald-700", group: "self" },
  offer: { title: "Accepted an auto-dispatch offer", Icon: Radio, tone: "bg-emerald-50 text-emerald-700", group: "self" },
  awarded: { title: "Assigned by an admin", Icon: UserCheck, tone: "bg-sky-50 text-sky-700", group: "admin" },
  reassigned_to: { title: "Given the trip from another driver", Icon: ArrowRightLeft, tone: "bg-sky-50 text-sky-700", group: "admin" },
  moved_away: { title: "Trip moved to another driver", Icon: ArrowRightLeft, tone: "bg-amber-50 text-amber-800", group: "lost" },
  removed: { title: "Removed from the trip", Icon: UserMinus, tone: "bg-amber-50 text-amber-800", group: "lost" },
  cancelled: { title: "Cancelled the trip", Icon: XCircle, tone: "bg-rose-50 text-rose-700", group: "cancelled" },
};

type Filter = "all" | "self" | "admin" | "lost" | "cancelled";

export function useAssignments(driverId: number) {
  const [data, setData] = useState<AssignmentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const r = await apiClient.get<AssignmentData>(`/api/admin/drivers/insights/${driverId}/assignments`);
      setData(r.data);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [driverId]);
  useEffect(() => { void load(); }, [load]);
  return { data, loading, failed, reload: load };
}

export default function AssignmentHistory({ data, loading, failed, onRetry, compact = false }: {
  data: AssignmentData | null; loading: boolean; failed: boolean; onRetry: () => void; compact?: boolean;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const c = data?.counts ?? { tookThemselves: 0, byAdmin: 0, lost: 0, cancelled: 0 };
  const chips: Array<{ key: Filter; label: string; n: number }> = [
    { key: "all", label: "All", n: data?.events.length ?? 0 },
    { key: "self", label: "Took themselves", n: c.tookThemselves },
    { key: "admin", label: "By an admin", n: c.byAdmin },
    { key: "lost", label: "Removed or moved", n: c.lost },
    { key: "cancelled", label: "Cancelled", n: c.cancelled },
  ];

  const groups = useMemo(() => {
    const list = (data?.events ?? []).filter((e) => filter === "all" || KIND[e.kind].group === filter);
    const out: Array<{ month: string; items: AssignmentEvent[] }> = [];
    for (const e of list) {
      const month = fmt(e.at, { month: "long", year: "numeric" });
      const last = out[out.length - 1];
      if (last && last.month === month) last.items.push(e);
      else out.push({ month, items: [e] });
    }
    return out;
  }, [data, filter]);

  if (failed) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-800">
        <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden />
        <span className="flex-1">The assignment history did not load.</span>
        <button type="button" onClick={onRetry} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-rose-800 underline [font-family:inherit]">Retry</button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {!compact ? null : (
        <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-solid border-neutral-200 bg-neutral-200 sm:grid-cols-4">
          {[
            { l: "Took themselves", v: c.tookThemselves, t: "text-emerald-700" },
            { l: "By an admin", v: c.byAdmin, t: "text-sky-700" },
            { l: "Removed or moved", v: c.lost, t: c.lost ? "text-amber-700" : "text-neutral-900" },
            { l: "Cancelled by them", v: c.cancelled, t: c.cancelled ? "text-rose-700" : "text-neutral-900" },
          ].map((x) => (
            <div key={x.l} className="bg-white px-3.5 py-3">
              <dt className="truncate text-[11.5px] text-neutral-500">{x.l}</dt>
              <dd className={`m-0 mt-0.5 text-[18px] font-semibold tabular-nums ${x.t}`}>{loading ? "-" : x.v}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="flex gap-1 overflow-x-auto rounded-lg border border-solid border-neutral-200 bg-white p-1.5" role="tablist" aria-label="Filter history">
        {chips.map((ch) => {
          const on = filter === ch.key;
          return (
            <button key={ch.key} type="button" role="tab" aria-selected={on} onClick={() => setFilter(ch.key)}
              className={`inline-flex h-8 flex-shrink-0 cursor-pointer items-center gap-1.5 rounded-md border-0 px-2.5 text-[12.5px] font-medium [font-family:inherit] transition-colors ${on ? "bg-[#0b2420] text-white" : "bg-transparent text-neutral-600 hover:bg-neutral-100"}`}>
              {ch.label}
              <span className={`rounded px-1.5 text-[11px] tabular-nums ${on ? "bg-white/15" : "bg-neutral-100 text-neutral-500"}`}>{ch.n}</span>
            </button>
          );
        })}
      </div>

      {loading && !data ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-neutral-100" />)}</div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-solid border-neutral-200 bg-white px-6 py-10 text-center">
          <CircleSlash className="h-6 w-6 text-neutral-300" aria-hidden />
          <p className="m-0 text-[13px] font-semibold text-neutral-700">{filter === "all" ? "No assignment history yet" : "Nothing in this filter"}</p>
          <p className="m-0 text-[12px] text-neutral-500">Trips this driver takes, is given or loses will show here.</p>
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.month} className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
            <p className="m-0 flex items-center justify-between border-0 border-b border-solid border-neutral-100 bg-neutral-50 px-4 py-1.5 text-[11.5px] font-semibold text-neutral-500">
              {g.month}<span className="tabular-nums">{g.items.length}</span>
            </p>
            <ol className="m-0 list-none divide-y divide-neutral-100 p-0">
              {g.items.map((e, i) => <Row key={`${e.at}-${i}`} e={e} />)}
            </ol>
          </section>
        ))
      )}
    </div>
  );
}

function Row({ e }: { e: AssignmentEvent }) {
  const k = KIND[e.kind];
  const t = e.trip;
  const who = e.by ? `by ${e.by}` : e.kind === "cancelled" || e.kind === "took" || e.kind === "offer" ? "in the driver app" : "";
  const tripState = !t ? null
    : String(t.status).toUpperCase() === "CANCELED" ? { l: "Trip cancelled", c: "text-rose-600" }
    : t.stillTheirs ? { l: String(t.status).toUpperCase() === "COMPLETED" ? "Completed by them" : "Still theirs", c: "text-emerald-700" }
    : { l: "With another driver now", c: "text-neutral-500" };
  return (
    <li className="flex gap-3 px-4 py-3">
      <span className={`mt-0.5 inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md ${k.tone}`} aria-hidden><k.Icon className="h-4 w-4" /></span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-[13px] font-medium text-neutral-900">{k.title}</span>
          <span className="text-[11.5px] text-neutral-500">{fmt(e.at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} EAT{who ? `, ${who}` : ""}</span>
        </span>
        {t ? (
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-neutral-600">
            {t.tripCode ? <span className="rounded bg-neutral-100 px-1.5 py-px font-mono text-[11px] text-neutral-700">{t.tripCode}</span> : null}
            <span className="min-w-0 truncate">{titleCase(t.from || "Pickup not recorded")} <span className="text-neutral-400">to</span> {titleCase(t.to || "drop-off not recorded")}</span>
            <span className="text-neutral-400">{fmt(t.scheduledDate, { day: "numeric", month: "short", year: "numeric" })}</span>
            {tripState ? <span className={`font-medium ${tripState.c}`}>{tripState.l}</span> : null}
          </span>
        ) : null}
        {e.reason ? <span className="mt-1.5 block rounded-md bg-neutral-50 px-2.5 py-1.5 text-[12.5px] leading-snug text-neutral-700">{e.reason}</span> : null}
      </span>
    </li>
  );
}
