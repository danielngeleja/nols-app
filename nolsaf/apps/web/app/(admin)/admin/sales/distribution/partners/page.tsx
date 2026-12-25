"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CalendarCheck, ChevronDown, CircleHelp, Compass, Download, Eye, Link2, Link2Off, Loader2, MousePointerClick, PauseCircle, PlayCircle, Plus, Search, Sparkles, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { plainCell } from "@/lib/csvText";
import { useDistribution } from "../DistributionWorkspace";
import PartnerPicksDialog from "../PartnerPicksDialog";
import PartnerToursDialog from "../PartnerToursDialog";
import Road from "../Road";
import { LINE_LABEL, STATE, initials, isQuiet, n, total, type PartnerRow } from "../model";
import css from "./partners.module.css";

type Filter = "ALL" | "SHARING" | "QUIET" | "PAUSED" | "OFF" | "NONE";
/** One way to part the partners, so the parts always add up to all of them. */
const standing = (row: PartnerRow): Exclude<Filter, "ALL"> => (row.collection === "PAUSED" ? "PAUSED" : row.collection === "OFF" ? "OFF" : row.collection === "NOT_SHARED" ? "NONE" : isQuiet(row) ? "QUIET" : "SHARING");
const PARTS: Array<[Exclude<Filter, "ALL">, string]> = [["SHARING", "Sharing"], ["QUIET", "Live, not opened"], ["PAUSED", "Paused"], ["OFF", "Switched off"], ["NONE", "No link yet"]];
const lookedAt = (row: PartnerRow) => row.propertyOpens + (row.tours?.opens ?? 0);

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

/** Every partner's link as a road, furthest first, with a protective pause for a misused one. */
function Partners() {
  const { report, reload } = useDistribution();
  const asked = useSearchParams().get("show")?.toUpperCase();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>(PARTS.some(([key]) => key === asked) ? (asked as Filter) : "ALL");
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState<PartnerRow | null>(null);
  const [viewingPicks, setViewingPicks] = useState<PartnerRow | null>(null);
  const [viewingTours, setViewingTours] = useState<PartnerRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState("");

  const rows = useMemo(() => report.partners.filter((row) => {
    if (filter !== "ALL" && standing(row) !== filter) return false;
    const q = query.trim().toLowerCase();
    return !q || `${row.name} ${row.agentCode} ${row.region || ""}`.toLowerCase().includes(q);
  }), [report, filter, query]);

  const all = report.partners;
  const counts = useMemo(() => { const out: Record<Exclude<Filter, "ALL">, number> = { SHARING: 0, QUIET: 0, PAUSED: 0, OFF: 0, NONE: 0 }; for (const row of report.partners) out[standing(row)]++; return out; }, [report]);

  const pause = async (reason: string) => {
    if (!asking) return;
    setBusy(asking.agentCode); setDialogError("");
    try { await apiClient.post(`/api/admin/sales/distribution/${encodeURIComponent(asking.agentCode)}/pause`, { reason }); setAsking(null); await reload(); }
    catch (cause: any) { setDialogError(cause?.response?.data?.error || "That did not work. Nothing was changed."); }
    finally { setBusy(null); }
  };
  const resume = async (row: PartnerRow) => {
    setBusy(row.agentCode); setError("");
    try { await apiClient.post(`/api/admin/sales/distribution/${encodeURIComponent(row.agentCode)}/resume`, {}); await reload(); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Could not resume that collection."); }
    finally { setBusy(null); }
  };

  const exportCsv = () => {
    const head = ["Name", "ID number", "Region", "Lines", "Collection", "Stays in collection", "Collection opens", "Browser sessions", "Property opens", "Bookings", "Completed", "Confirmed", "Unfinished", "Cancelled", "Long stay reservations", "Tours in collection", "Tour opens", "Tour bookings", "Tours completed", "Conversion %", "Pause reason"];
    const body = report.partners.map((r) => [r.name, r.agentCode, r.region || "", (r.lines || []).map((l) => LINE_LABEL[l]).join(" + "), STATE[r.collection].label, r.collectionSize, r.collectionOpens, r.sessions, r.propertyOpens, total(r.bookings), r.bookings.completed, r.bookings.confirmed, r.bookings.unfinished, r.bookings.cancelled, total(r.reservations), r.tours?.inCollection ?? 0, r.tours?.opens ?? 0, r.tours ? total(r.tours.bookings) : 0, r.tours?.bookings.completed ?? 0, r.conversion ?? "", r.pauseReason || ""]);
    const csv = [head, ...body].map((r) => r.map((v) => `"${plainCell(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `NoLSAF-sales-distribution-${report.days}d.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return <>
    {error ? <p role="alert" className="m-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p> : null}
    <section className={css.partners} aria-label="Partners">
      <div className={css.bar}>
        <div className={css.parts} role="group" aria-label="Show partners by state">
          <button type="button" aria-pressed={filter === "ALL"} onClick={() => setFilter("ALL")}><b>{n(all.length)}</b> All</button>
          {PARTS.filter(([key]) => counts[key] || key === filter || ["SHARING", "QUIET", "NONE"].includes(key)).map(([key, label]) => <button key={key} type="button" data-is={key} aria-pressed={filter === key} onClick={() => setFilter(filter === key ? "ALL" : key)}><i aria-hidden /><b>{n(counts[key])}</b> {label}</button>)}
        </div>
        <div className={css.tools}>
          <label><Search aria-hidden /><span className="sr-only">Find a partner</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, ID number or region" /></label>
          <button type="button" onClick={exportCsv} disabled={!all.length} aria-label="Download as CSV" title="Download as CSV"><Download aria-hidden /></button>
        </div>
      </div>
      <div className={css.share} aria-hidden>{PARTS.map(([key]) => (counts[key] ? <i key={key} data-is={key} data-dim={(filter !== "ALL" && filter !== key) || undefined} style={{ flexGrow: counts[key] }} /> : null))}</div>

      {rows.length ? <ol className={css.rows}>{rows.map((r, i) => {
        const booked = total(r.bookings), stays = total(r.reservations), tours = r.tours ? total(r.tours.bookings) : 0, unfolded = open === r.agentCode, live = r.collection === "LIVE";
        const done = r.bookings.completed + r.reservations.closed + (r.tours?.bookings.completed ?? 0), cancelled = r.bookings.cancelled + r.reservations.cancelled + (r.tours?.bookings.cancelled ?? 0);
        return <li key={r.agentCode} data-is={standing(r)} data-open={unfolded || undefined} style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}>
          <button type="button" className={css.who} aria-expanded={unfolded} onClick={() => setOpen(unfolded ? null : r.agentCode)}>
            <i aria-hidden>{initials(r.name)}</i><span><b>{r.name}</b><small>{live ? r.region || "No region" : STATE[r.collection].label}</small></span><ChevronDown aria-hidden />
          </button>
          <Road off={!live} name={`How far ${r.name}'s link has come`} steps={[
            { Icon: live ? Link2 : Link2Off, value: null, label: live ? "Live" : STATE[r.collection].label, reached: live },
            { Icon: MousePointerClick, value: r.collectionOpens, label: "opened" }, { Icon: Eye, value: lookedAt(r), label: "looked" }, { Icon: CalendarCheck, value: r.starts, label: "booked" },
          ]} />
          <div className={css.acts}>
            <button type="button" onClick={() => setViewingPicks(r)} aria-label={`Picks of ${r.name}`} title="Picks"><Sparkles aria-hidden /></button>
            {r.lines?.includes("TOURS") || (r.tours?.inCollection || 0) > 0 ? <button type="button" onClick={() => setViewingTours(r)} aria-label={`Tours of ${r.name}`} title="Tours"><Compass aria-hidden /></button> : null}
            {r.collection === "PAUSED" ? <button type="button" disabled={busy === r.agentCode} onClick={() => void resume(r)} aria-label={`Resume ${r.name}'s link`} title="Resume the link">{busy === r.agentCode ? <Loader2 className="animate-spin" aria-hidden /> : <PlayCircle aria-hidden />}</button>
              : r.collection !== "NOT_SHARED" ? <button type="button" data-stop disabled={busy === r.agentCode} onClick={() => { setDialogError(""); setAsking(r); }} aria-label={`Pause ${r.name}'s link`} title="Pause the link"><PauseCircle aria-hidden /></button> : null}
          </div>
          {unfolded ? <div className={css.more}>
            {r.pauseReason ? <p><PauseCircle aria-hidden />{r.pauseReason}</p> : null}
            <dl>
              <div><dt>In the link</dt><dd><b>{n(r.collectionSize)}</b> stays{r.tours?.inCollection ? <>, <b>{n(r.tours.inCollection)}</b> tours</> : null}</dd></div>
              <div><dt>Visitors</dt><dd><b>{n(r.sessions)}</b>{r.conversion == null ? null : <>, <b>{r.conversion}%</b> booked</>}</dd></div>
              <div><dt>Booked</dt><dd><b>{n(booked)}</b> stays, <b>{n(stays)}</b> long stays, <b>{n(tours)}</b> tours</dd></div>
              <div><dt>Became</dt><dd><b>{n(done)}</b> finished, <b>{n(cancelled)}</b> cancelled</dd></div>
              <div><dt>Sells</dt><dd>{(r.lines ?? []).map((l) => LINE_LABEL[l]).join(", ") || "Not set"}</dd></div>
              <div><dt>ID number</dt><dd>{r.agentCode}</dd></div>
            </dl>
          </div> : null}
        </li>;
      })}</ol> : <div className={css.empty}>
        <ol aria-hidden>{[0, 1, 2].map((i) => <li key={i}><i /><u /><Road off name="" steps={[{ Icon: Link2, value: null, label: "" }, { Icon: MousePointerClick, value: 0, label: "" }, { Icon: Eye, value: 0, label: "" }, { Icon: CalendarCheck, value: 0, label: "" }]} /></li>)}</ol>
        {all.length ? <p><b>No partner matches</b><button type="button" onClick={() => { setFilter("ALL"); setQuery(""); }}>Show all</button></p> : <p><b>Each partner&apos;s road starts here</b><Link href="/admin/sales/partners"><Plus aria-hidden />First partner</Link></p>}
      </div>}
      <details className={css.how}><summary><CircleHelp aria-hidden />How this is counted</summary><p>No visitor identity is stored. Opening again within 30 minutes, a partner&apos;s own signed-in visits and link previews are not counted. Booked covers stays, long stays and tours, against new visitors.</p></details>
    </section>

    {viewingPicks ? <PartnerPicksDialog partner={viewingPicks} onClose={() => setViewingPicks(null)} /> : null}
    {viewingTours ? <PartnerToursDialog partner={viewingTours} onClose={() => { setViewingTours(null); void reload(); }} /> : null}
    {asking ? <PauseDialog row={asking} busy={busy === asking.agentCode} error={dialogError} onCancel={() => setAsking(null)} onConfirm={(reason) => void pause(reason)} /> : null}
  </>;
}

export default function DistributionPartnersPage() {
  return <Suspense fallback={null}><Partners /></Suspense>;
}
