"use client";

/**
 * A Regional lead's view of their region's collection links: who is sharing,
 * what it brings, and who has a live link but no opens (someone to coach).
 * Read only: pausing a link stays with NoLSAF admins.
 */
import { useCallback, useEffect, useState } from "react";
import { Globe2, Loader2 } from "lucide-react";
import apiClient from "@/lib/apiClient";

type State = "LIVE" | "OFF" | "PAUSED" | "NOT_SHARED";
type Row = { name: string; agentCode: string; collection: State; collectionSize: number; collectionOpens: number; sessions: number; propertyOpens: number; starts: number; conversion: number | null };
type Report = { summary: { partners: number; liveCollections: number; sharingPartners: number; collectionOpens: number; propertyOpens: number; referredBookings: number; referredReservations: number }; partners: Row[] };

const STATE: Record<State, string> = { LIVE: "Live", OFF: "Switched off", PAUSED: "Paused by NoLSAF", NOT_SHARED: "Not set up" };
const n = (value: number) => Number(value || 0).toLocaleString("en-US");
const th = "px-3 py-2 text-[11px] font-semibold text-slate-500";

export default function RegionDistribution() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const res = await apiClient.get<Report>("/api/sales/region/distribution", { params: { days } }); setReport(res.data); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Could not load collection links."); }
    finally { setLoading(false); }
  }, [days]);
  useEffect(() => { void load(); }, [load]);
  const s = report?.summary;

  return <section className="mt-5 overflow-hidden rounded-lg border border-solid border-slate-200 bg-white">
    <div className="flex flex-wrap items-center justify-between gap-2 border-0 border-b border-solid border-slate-100 px-4 py-3">
      <h2 className="m-0 flex items-center gap-1.5 text-sm font-bold text-slate-900"><Globe2 className="h-4 w-4 text-[#02665e]" />Collection links</h2>
      <div className="inline-flex rounded-md border border-solid border-slate-200 p-0.5" role="group" aria-label="Reporting period">{([7, 30, 90] as const).map((value) => <button key={value} type="button" onClick={() => setDays(value)} aria-pressed={days === value} className={`h-7 rounded border-0 px-2 text-[11px] font-bold ${days === value ? "bg-[#02665e] text-white" : "bg-transparent text-slate-500 hover:text-slate-900"}`}>{value}d</button>)}</div>
    </div>
    {error ? <p role="alert" className="m-0 px-4 py-3 text-sm text-rose-700">{error}</p> : null}
    {loading && !report ? <div className="flex items-center gap-2 px-4 py-5 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading</div> : null}
    {report && s ? <>
      <div className="grid grid-cols-2 gap-px bg-slate-100 lg:grid-cols-4">{[
        { label: "Partners sharing", value: s.sharingPartners, note: `${n(s.liveCollections)} live links of ${n(s.partners)}` },
        { label: "Collection opens", value: s.collectionOpens, note: "Across the region" },
        { label: "Property opens", value: s.propertyOpens, note: "From collections" },
        { label: "Bookings and reservations", value: s.referredBookings + s.referredReservations, note: "Created from a link" },
      ].map((item) => <div key={item.label} className="bg-white px-4 py-3"><p className="m-0 text-[11px] text-slate-500">{item.label}</p><p className="m-0 mt-0.5 text-lg font-bold tabular-nums text-slate-950">{n(item.value)}</p><p className="m-0 text-[10px] text-slate-500">{item.note}</p></div>)}</div>
      {report.partners.length ? <div className="overflow-x-auto"><table className="w-full min-w-[640px] border-collapse text-left text-sm">
        <thead className="bg-slate-50"><tr><th className={th}>Partner</th><th className={th}>Link</th><th className={`${th} text-right`}>Stays</th><th className={`${th} text-right`}>Opens</th><th className={`${th} text-right`}>Property opens</th><th className={`${th} text-right`}>Bookings</th><th className={`${th} text-right`}>Conversion</th></tr></thead>
        <tbody>{report.partners.map((p) => <tr key={p.agentCode} className="border-0 border-t border-solid border-slate-100">
          <td className="px-3 py-2.5"><p className="m-0 font-semibold text-slate-900">{p.name}</p><p className="m-0 font-mono text-[11px] text-slate-500">{p.agentCode}</p></td>
          <td className="px-3 py-2.5 text-xs"><span className={p.collection === "LIVE" ? (p.collectionOpens ? "font-semibold text-emerald-700" : "font-semibold text-amber-700") : "text-slate-500"}>{p.collection === "LIVE" && !p.collectionOpens ? "Live, not shared yet" : STATE[p.collection]}</span></td>
          <td className="px-3 py-2.5 text-right tabular-nums">{n(p.collectionSize)}</td>
          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{n(p.collectionOpens)}</td>
          <td className="px-3 py-2.5 text-right tabular-nums">{n(p.propertyOpens)}</td>
          <td className="px-3 py-2.5 text-right tabular-nums">{n(p.starts)}</td>
          <td className="px-3 py-2.5 text-right tabular-nums">{p.conversion == null ? "–" : `${p.conversion}%`}</td>
        </tr>)}</tbody>
      </table></div> : <p className="m-0 px-4 py-6 text-sm text-slate-500">No partners in your region yet.</p>}
    </> : null}
  </section>;
}
