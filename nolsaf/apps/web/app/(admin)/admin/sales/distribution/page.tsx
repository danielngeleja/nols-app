"use client";

/**
 * Admin distribution monitor: every Sales Partner's public collection link in
 * one place. Network totals, channels, regions, daily activity and a ranked
 * partner table, with a protective pause for a misused collection.
 * Figures are anonymous and reporting only (docs/SALES_DISTRIBUTION.md).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Globe2, Loader2, Lock, PauseCircle, PlayCircle, RefreshCw, Search, Sparkles, X } from "lucide-react";
import PartnerPicksDialog from "./PartnerPicksDialog";
import apiClient from "@/lib/apiClient";
import DistributionSources, { type DistributionSource } from "@/app/(sales)/sales/distribution/DistributionSources";
import ReferralReview from "./ReferralReview";

type Outcomes = { completed: number; confirmed: number; unfinished: number; cancelled: number };
type Reservations = { requested: number; active: number; closed: number; cancelled: number };
type State = "LIVE" | "OFF" | "PAUSED" | "NOT_SHARED";
type PartnerRow = { name: string; agentCode: string; region: string | null; collection: State; pauseReason: string | null; collectionSize: number; collectionOpens: number; sessions: number; propertyOpens: number; bookings: Outcomes; reservations: Reservations; starts: number; conversion: number | null };
type RegionRow = { region: string; partners: number; sharing: number; collectionOpens: number; propertyOpens: number; starts: number };
type Day = { day: string; collectionOpens: number; propertyOpens: number; bookings: number; reservations: number };
type Report = {
  days: number;
  summary: Outcomes & { partners: number; liveCollections: number; paused: number; sharingPartners: number; collectionOpens: number; visitorSessions: number; propertyOpens: number; referredBookings: number; referredReservations: number; tenancy: Reservations };
  trend: Day[]; sources: DistributionSource[]; regions: RegionRow[]; partners: PartnerRow[];
};

const n = (value: number) => Number(value || 0).toLocaleString("en-US");
const total = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
const STATE: Record<State, { label: string; tone: string }> = {
  LIVE: { label: "Live", tone: "bg-emerald-50 text-emerald-800" },
  OFF: { label: "Off by partner", tone: "bg-slate-100 text-slate-600" },
  PAUSED: { label: "Paused", tone: "bg-rose-50 text-rose-700" },
  NOT_SHARED: { label: "Not set up", tone: "bg-slate-100 text-slate-500" },
};
const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function PauseDialog({ row, busy, error, onCancel, onConfirm }: { row: PartnerRow; busy: boolean; error: string; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return <div className="fixed inset-0 z-[10001] grid place-items-center bg-neutral-950/45 p-4" role="dialog" aria-modal="true" aria-labelledby="pause-title">
    <div className="w-full max-w-md rounded-lg border border-solid border-neutral-200 bg-white p-5 shadow-xl">
      <div className="flex items-start justify-between gap-3"><h2 id="pause-title" className="m-0 text-base font-bold text-neutral-900">Pause {row.name}&apos;s collection</h2><button type="button" onClick={onCancel} aria-label="Close" className="grid h-7 w-7 place-items-center rounded-md border-0 bg-transparent text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button></div>
      <p className="m-0 mt-2 text-xs leading-5 text-neutral-600">The link shows guests that it is unavailable straight away. Earnings, attributions and past figures are not touched. The partner is told and sees the reason.</p>
      <label htmlFor="pause-reason" className="mt-4 block text-xs font-bold text-neutral-800">Reason</label>
      <textarea id="pause-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={300} placeholder="For example: collection shared with misleading pricing claims." className="mt-1.5 box-border w-full rounded-md border border-solid border-neutral-200 px-3 py-2 text-xs outline-none focus:border-[#02665e]" />
      {error ? <p role="alert" className="m-0 mt-2 text-xs text-rose-700">{error}</p> : null}
      <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={onCancel} className="h-9 rounded-md border border-solid border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700">Cancel</button><button type="button" disabled={busy || reason.trim().length < 5} onClick={() => onConfirm(reason.trim())} className="inline-flex h-9 items-center gap-1.5 rounded-md border-0 bg-rose-600 px-3 text-xs font-bold text-white disabled:opacity-40">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PauseCircle className="h-3.5 w-3.5" />}Pause collection</button></div>
    </div>
  </div>;
}

export default function AdminSalesDistributionPage() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"ALL" | "SHARING" | "QUIET" | "PAUSED">("ALL");
  const [asking, setAsking] = useState<PartnerRow | null>(null);
  const [viewingPicks, setViewingPicks] = useState<PartnerRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const res = await apiClient.get<Report>("/api/admin/sales/distribution", { params: { days } }); setReport(res.data); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Could not load distribution."); }
    finally { setLoading(false); }
  }, [days]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => (report?.partners || []).filter((row) => {
    if (filter === "SHARING" && row.collectionOpens === 0) return false;
    if (filter === "QUIET" && (row.collectionOpens > 0 || row.collection !== "LIVE")) return false;
    if (filter === "PAUSED" && row.collection !== "PAUSED") return false;
    const q = query.trim().toLowerCase();
    return !q || `${row.name} ${row.agentCode} ${row.region || ""}`.toLowerCase().includes(q);
  }), [report, filter, query]);

  const pause = async (reason: string) => {
    if (!asking) return;
    setBusy(asking.agentCode); setDialogError("");
    try { await apiClient.post(`/api/admin/sales/distribution/${encodeURIComponent(asking.agentCode)}/pause`, { reason }); setAsking(null); await load(); }
    catch (cause: any) { setDialogError(cause?.response?.data?.error || "That did not work. Nothing was changed."); }
    finally { setBusy(null); }
  };
  const resume = async (row: PartnerRow) => {
    setBusy(row.agentCode);
    try { await apiClient.post(`/api/admin/sales/distribution/${encodeURIComponent(row.agentCode)}/resume`, {}); await load(); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Could not resume that collection."); }
    finally { setBusy(null); }
  };

  const exportCsv = () => {
    if (!report) return;
    const head = ["Name", "ID number", "Region", "Collection", "Stays in collection", "Collection opens", "Browser sessions", "Property opens", "Bookings", "Completed", "Confirmed", "Unfinished", "Cancelled", "Long stay reservations", "Conversion %", "Pause reason"];
    const body = report.partners.map((r) => [r.name, r.agentCode, r.region || "", STATE[r.collection].label, r.collectionSize, r.collectionOpens, r.sessions, r.propertyOpens, total(r.bookings), r.bookings.completed, r.bookings.confirmed, r.bookings.unfinished, r.bookings.cancelled, total(r.reservations), r.conversion ?? "", r.pauseReason || ""]);
    const csv = [head, ...body].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `NoLSAF-sales-distribution-${report.days}d.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const s = report?.summary;
  const starts = s ? s.referredBookings + s.referredReservations : 0;
  const activeDays = (report?.trend || []).filter((d) => d.collectionOpens || d.propertyOpens || d.bookings || d.reservations);
  const peak = Math.max(1, ...(report?.trend || []).map((d) => d.collectionOpens + d.propertyOpens));

  return <div className="w-full min-w-0 space-y-5">
    <header className="rounded-lg border border-solid border-[#12342f] bg-[#0b2420] px-5 py-4 text-white">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <p className="m-0 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-300/80">Sales<span className="inline-flex items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium normal-case tracking-normal text-white/70"><Lock className="h-3 w-3" /> Admin only</span></p>
          <h1 className="m-0 mt-1 text-xl font-bold tracking-tight text-white">Distribution</h1>
          <p className="m-0 mt-0.5 text-[13px] text-white/60">Every partner&apos;s collection link: who shares, where guests come from, and what it turns into. Days in EAT.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 md:shrink-0 md:flex-nowrap">
          <div className="inline-flex h-9 items-stretch overflow-hidden rounded-md border border-solid border-white/15 bg-white/[0.04]" role="group" aria-label="Reporting period">
            {([7, 30, 90] as const).map((value) => <button key={value} type="button" onClick={() => setDays(value)} aria-pressed={days === value} className={`border-0 px-3 text-xs font-semibold [font-family:inherit] ${days === value ? "bg-white/15 text-white" : "bg-transparent text-white/65 hover:text-white"}`}>{value} days</button>)}
          </div>
          <div className="inline-flex h-9 items-stretch overflow-hidden rounded-md border border-solid border-white/15 bg-white/[0.04]">
            <button type="button" onClick={exportCsv} disabled={!report?.partners.length} className="inline-flex items-center gap-1.5 border-0 bg-transparent px-3 text-xs font-semibold text-white/85 [font-family:inherit] hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:text-white/35"><Download className="h-3.5 w-3.5" /> Export CSV</button>
            <button type="button" onClick={() => void load()} disabled={loading} className="grid w-9 place-items-center border-0 border-l border-solid border-white/10 bg-transparent text-white/80 hover:bg-white/10 hover:text-white" aria-label="Refresh" title="Refresh"><RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /></button>
          </div>
        </div>
      </div>
    </header>

    {error ? <p role="alert" className="m-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p> : null}
    {loading && !report ? <div className="flex items-center gap-2 p-5 text-sm text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading</div> : null}

    {report && s ? <>
      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-solid border-neutral-200 bg-neutral-200 md:grid-cols-3 xl:grid-cols-6" aria-label="Network totals">
        {[
          { label: "Live collections", value: s.liveCollections, note: `of ${n(s.partners)} partners${s.paused ? `, ${n(s.paused)} paused` : ""}` },
          { label: "Partners sharing", value: s.sharingPartners, note: "At least one open this period" },
          { label: "Collection opens", value: s.collectionOpens, note: `${n(s.visitorSessions)} new browser sessions` },
          { label: "Property opens", value: s.propertyOpens, note: "From a collection" },
          { label: "Stay bookings", value: s.referredBookings, note: `${n(s.completed)} completed, ${n(s.confirmed)} confirmed` },
          { label: "Long stay reservations", value: s.referredReservations, note: `${n(s.tenancy.active)} active` },
        ].map((item) => <div key={item.label} className="min-w-0 bg-white px-4 py-3"><p className="m-0 text-[11px] font-medium text-neutral-500">{item.label}</p><p className="m-0 mt-0.5 text-xl font-bold tabular-nums text-neutral-950">{n(item.value)}</p><p className="m-0 mt-0.5 text-[10px] leading-4 text-neutral-500">{item.note}</p></div>)}
      </section>

      <ReferralReview />

      <section className="rounded-lg border border-solid border-neutral-200 bg-white p-4">
        <h2 className="m-0 text-sm font-bold text-neutral-900">From link to stay</h2>
        <p className="m-0 mt-0.5 text-xs text-neutral-500">Each step as a share of new browser sessions in the period.</p>
        <div className="mt-3 space-y-2">{[
          { label: "Browser sessions", value: s.visitorSessions },
          { label: "Property opens", value: s.propertyOpens },
          { label: "Bookings and reservations", value: starts },
          { label: "Completed or active", value: s.completed + s.confirmed + s.tenancy.active + s.tenancy.closed },
        ].map((step) => <div key={step.label} className="grid grid-cols-[150px_minmax(0,1fr)_90px] items-center gap-3 text-xs"><span className="text-neutral-600">{step.label}</span><span className="h-2 overflow-hidden rounded-full bg-neutral-100"><span className="block h-full rounded-full bg-[#02665e]" style={{ width: `${s.visitorSessions ? Math.min(100, step.value / s.visitorSessions * 100) : 0}%` }} /></span><span className="text-right font-bold tabular-nums text-neutral-900">{n(step.value)}{s.visitorSessions && step.label !== "Browser sessions" ? <span className="ml-1 font-normal text-neutral-400">{Math.round(step.value / s.visitorSessions * 100)}%</span> : null}</span></div>)}</div>
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <DistributionSources rows={report.sources} />
        <section className="rounded-lg border border-solid border-neutral-200 bg-white p-4">
          <h2 className="m-0 text-sm font-bold text-neutral-900">Daily activity</h2>
          <p className="m-0 mt-0.5 text-xs text-neutral-500">Collection and property opens per EAT day. Amber marks a day with bookings or reservations.</p>
          {activeDays.length ? <div className="mt-4 flex h-36 items-end gap-[2px]" aria-label="Daily opens">{report.trend.map((d) => { const value = d.collectionOpens + d.propertyOpens; const startsToday = d.bookings + d.reservations; return <div key={d.day} title={`${dayLabel(d.day)}: ${value} opens, ${startsToday} bookings or reservations`} className="flex min-w-0 flex-1 flex-col items-stretch justify-end"><span className={`block rounded-t-sm ${startsToday ? "bg-amber-500" : "bg-[#0d8776]"}`} style={{ height: `${value ? Math.max(3, value / peak * 100) : 0}%` }} /></div>; })}</div> : <p className="m-0 mt-4 rounded-md bg-neutral-50 px-3 py-4 text-xs text-neutral-500">No link activity in this period yet.</p>}
          {activeDays.length ? <div className="mt-1 flex justify-between text-[10px] text-neutral-400"><span>{dayLabel(report.trend[0].day)}</span><span>{dayLabel(report.trend[report.trend.length - 1].day)}</span></div> : null}
        </section>
      </div>

      {report.regions.length ? <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
        <h2 className="m-0 border-0 border-b border-solid border-neutral-100 px-4 py-3 text-sm font-bold text-neutral-900">By region</h2>
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] border-collapse text-left text-xs">
          <thead className="bg-neutral-50 text-[10px] font-bold uppercase tracking-wide text-neutral-500"><tr><th className="px-3 py-2.5">Region</th><th className="px-3 py-2.5 text-right">Partners</th><th className="px-3 py-2.5 text-right">Sharing</th><th className="px-3 py-2.5 text-right">Collection opens</th><th className="px-3 py-2.5 text-right">Property opens</th><th className="px-3 py-2.5 text-right">Bookings and reservations</th></tr></thead>
          <tbody>{report.regions.map((r) => <tr key={r.region} className="border-0 border-t border-solid border-neutral-100"><td className="px-3 py-2.5 font-semibold text-neutral-900">{r.region}</td><td className="px-3 py-2.5 text-right tabular-nums">{n(r.partners)}</td><td className="px-3 py-2.5 text-right tabular-nums">{n(r.sharing)}</td><td className="px-3 py-2.5 text-right tabular-nums">{n(r.collectionOpens)}</td><td className="px-3 py-2.5 text-right tabular-nums">{n(r.propertyOpens)}</td><td className="px-3 py-2.5 text-right font-bold tabular-nums text-neutral-900">{n(r.starts)}</td></tr>)}</tbody>
        </table></div>
      </section> : null}

      <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-0 border-b border-solid border-neutral-100 px-4 py-3">
          <h2 className="m-0 flex items-center gap-1.5 text-sm font-bold text-neutral-900"><Globe2 className="h-4 w-4" /> Partners</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-solid border-neutral-200 p-0.5" role="group" aria-label="Filter partners">{([["ALL", "All"], ["SHARING", "Sharing"], ["QUIET", "Live, no opens"], ["PAUSED", "Paused"]] as const).map(([value, label]) => <button key={value} type="button" onClick={() => setFilter(value)} aria-pressed={filter === value} className={`h-7 rounded border-0 px-2.5 text-[11px] font-semibold ${filter === value ? "bg-[#0b2420] text-white" : "bg-transparent text-neutral-600 hover:text-neutral-900"}`}>{label}</button>)}</div>
            <label className="relative"><Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" /><span className="sr-only">Find a partner</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, ID number or region" className="h-8 w-52 rounded-md border border-solid border-neutral-200 pl-8 pr-2 text-xs outline-none focus:border-[#02665e]" /></label>
          </div>
        </div>
        {rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[980px] border-collapse text-left text-xs">
          <thead className="bg-neutral-50 text-[10px] font-bold uppercase tracking-wide text-neutral-500"><tr><th className="px-3 py-2.5">Partner</th><th className="px-3 py-2.5">Collection</th><th className="px-3 py-2.5 text-right">Stays</th><th className="px-3 py-2.5 text-right">Opens</th><th className="px-3 py-2.5 text-right">Sessions</th><th className="px-3 py-2.5 text-right">Property opens</th><th className="px-3 py-2.5 text-right">Bookings</th><th className="px-3 py-2.5 text-right">Long stay</th><th className="px-3 py-2.5 text-right">Conversion</th><th className="px-3 py-2.5" /></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.agentCode} className="border-0 border-t border-solid border-neutral-100 align-top">
            <td className="px-3 py-2.5"><p className="m-0 font-semibold text-neutral-900">{r.name}</p><p className="m-0 text-neutral-500"><span className="font-mono">{r.agentCode}</span> · {r.region || "No region"}</p></td>
            <td className="px-3 py-2.5"><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${STATE[r.collection].tone}`}>{STATE[r.collection].label}</span>{r.pauseReason ? <p className="m-0 mt-1 max-w-[220px] text-[11px] text-rose-700">{r.pauseReason}</p> : null}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{n(r.collectionSize)}</td>
            <td className="px-3 py-2.5 text-right font-bold tabular-nums text-neutral-900">{n(r.collectionOpens)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{n(r.sessions)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{n(r.propertyOpens)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums"><span className="font-bold text-neutral-900">{n(total(r.bookings))}</span>{total(r.bookings) ? <span className="block text-[10px] text-neutral-500">{r.bookings.completed} done, {r.bookings.confirmed} confirmed</span> : null}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{n(total(r.reservations))}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{r.conversion == null ? "–" : `${r.conversion}%`}</td>
            <td className="px-3 py-2.5 text-right"><div className="inline-flex gap-1.5">
              <button type="button" onClick={() => setViewingPicks(r)} className="inline-flex h-7 items-center gap-1 rounded-md border border-solid border-neutral-200 bg-white px-2 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50"><Sparkles className="h-3.5 w-3.5" />Picks</button>
              {r.collection === "PAUSED"
              ? <button type="button" disabled={busy === r.agentCode} onClick={() => void resume(r)} className="inline-flex h-7 items-center gap-1 rounded-md border border-solid border-neutral-200 bg-white px-2 text-[11px] font-semibold text-neutral-700 disabled:opacity-50"><PlayCircle className="h-3.5 w-3.5" />Resume</button>
              : r.collection !== "NOT_SHARED" ? <button type="button" disabled={busy === r.agentCode} onClick={() => { setDialogError(""); setAsking(r); }} className="inline-flex h-7 items-center gap-1 rounded-md border border-solid border-rose-200 bg-white px-2 text-[11px] font-semibold text-rose-700 disabled:opacity-50"><PauseCircle className="h-3.5 w-3.5" />Pause</button> : null}
            </div></td>
          </tr>)}</tbody>
        </table></div> : <p className="m-0 p-5 text-sm text-neutral-500">{report.partners.length ? "No partners match." : "No partners yet."}</p>}
        <p className="m-0 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 text-[11px] leading-4 text-neutral-500">Anonymous figures: no visitor identity is stored. Reopens within 30 minutes, partners&apos; own signed-in visits and link previews are not counted. Conversion is bookings and reservations per new browser session.</p>
      </section>
    </> : null}

    {viewingPicks ? <PartnerPicksDialog partner={viewingPicks} onClose={() => setViewingPicks(null)} /> : null}
    {asking ? <PauseDialog row={asking} busy={busy === asking.agentCode} error={dialogError} onCancel={() => setAsking(null)} onConfirm={(reason) => void pause(reason)} /> : null}
  </div>;
}
