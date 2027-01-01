"use client";

// Guests who are being moved to another place, above the list of bookings.
// It opens by itself when something waits, and is one line when nothing does.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowRightLeft, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import apiClient from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import css from "./queue.module.css";

type Scope = "active" | "refusals" | "settlements" | "history";
type Row = { id: number; reference: string; guest: string | null; checkIn: string; fromTitle: string; updatedAt: string; status: string; offers: { title: string; status: string }[] };
type Results = { rows: Row[]; more: boolean; counts: Record<Scope, number> };
const TABS: Array<[Scope, string]> = [["active", "Moving now"], ["refusals", "Refusals to judge"], ["settlements", "Accounts to close"], ["history", "Finished"]];
const NEXT: Record<string, string> = { INVESTIGATING: "Find a place", SEARCHING: "Find a place", AWAITING_OWNER: "Call the owner", AWAITING_GUEST: "Call the guest", READY: "Ready to move", REFUND_REQUIRED: "Decide the refund", RELOCATED: "Moved", CLOSED: "Stopped" };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });

export default function RelocationQueue() {
  const [open, setOpen] = useState<boolean | null>(null);
  const [scope, setScope] = useState<Scope>("active");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Results | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const got = await apiClient.get<Results>("/api/admin/bookings/relocation-cases", { params: { scope, page }, signal });
      setData(got.data); setFailed(null); setOpen((now) => now ?? got.data.counts.active > 0);
    } catch (cause) { if (!signal?.aborted) setFailed(cause); }
  }, [scope, page]);
  useEffect(() => { const stop = new AbortController(); void load(stop.signal); return () => stop.abort(); }, [load]);

  if (failed && !data) return <PageProblem what="moved guests" title="The guests being moved did not open" cause={failed} onRetry={() => void load()} compact />;
  if (!data || !TABS.some(([key]) => data.counts[key])) return null;
  const { active, refusals, settlements } = data.counts, waits = active + refusals + settlements;
  return (
    <section className={css.queue} aria-label="Guests being moved">
      <button type="button" className={css.head} aria-expanded={Boolean(open)} onClick={() => setOpen(!open)}>
        <i aria-hidden><ArrowRightLeft /></i><b>Guests being moved</b>
        <span data-need={waits || undefined}>{waits ? [active && `${active} moving`, refusals && `${refusals} to judge`, settlements && `${settlements} to close`].filter(Boolean).join(", ") : "Nothing waits"}</span>
        <ChevronDown aria-hidden />
      </button>
      {open ? <>
        <div className={css.tabs} role="group" aria-label="Show">{TABS.map(([key, name]) => <button key={key} type="button" aria-pressed={scope === key} onClick={() => { setScope(key); setPage(0); }}>{name}<small data-need={(key !== "history" && data.counts[key] > 0) || undefined}>{data.counts[key]}</small></button>)}</div>
        {failed ? <p className={css.none} role="alert">This did not load. <button type="button" onClick={() => void load()}>Try again</button></p> : null}
        {data.rows.length ? <ul>{data.rows.map((row) => {
          const to = row.offers[0] && !["OWNER_DECLINED", "GUEST_DECLINED", "WITHDRAWN"].includes(row.offers[0].status) ? row.offers[0].title : null;
          const finished = row.status === "RELOCATED" || row.status === "CLOSED";
          return (
            <li key={row.id}><Link href={`/admin/bookings/${encodeURIComponent(row.reference)}`}>
              <span><b>{row.guest ?? "Guest not named"}</b><small>{finished ? `Closed ${day(row.updatedAt)}` : `Arrives ${day(row.checkIn)}`}</small></span>
              <span className={css.path}><span>{row.fromTitle}</span><ArrowRight aria-label="to" /><span data-none={!to || undefined}>{to ?? (finished ? "Not moved" : "Not chosen yet")}</span></span>
              <strong data-need={(scope !== "history" && (!finished || scope !== "active")) || undefined}>{scope === "refusals" ? "Judge the refusal" : scope === "settlements" ? "Close the accounts" : NEXT[row.status] ?? row.status.toLowerCase()}</strong>
              <ChevronRight aria-hidden />
            </Link></li>
          );
        })}</ul> : <p className={css.none}>Nothing here.</p>}
        {page > 0 || data.more ? <nav aria-label="Pages"><button type="button" aria-label="Previous page" disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft aria-hidden /></button><b>{page + 1}</b><button type="button" aria-label="Next page" disabled={!data.more} onClick={() => setPage(page + 1)}><ChevronRight aria-hidden /></button></nav> : null}
      </> : null}
    </section>
  );
}
