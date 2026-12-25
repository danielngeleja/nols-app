"use client";

/** Stays and tours NoLSAF keeps out of every partner's collection: one gate in front, and what stands behind it. */
import { useCallback, useEffect, useState } from "react";
import { Ban, BedDouble, Building2, Link2, Loader2, MessageSquareText, Mountain, RefreshCw, ShieldCheck, Undo2, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import css from "./blocked.module.css";

type Kind = "STAY" | "TOUR" | "OPERATOR";
type StayBlock = { ref: string; title: string; place: string | null; reason: string; blockedAt: string };
type TourBlock = { key: string; wholeOperator: boolean; title: string; operator: string; reason: string; blockedAt: string };
type Blocked = { id: string; kind: Kind; title: string; where: string | null; reason: string; at: string; undo: () => Promise<unknown> };

const API = "/api/admin/sales/distribution";
const KIND: Record<Kind, { label: string; Icon: LucideIcon; link: string; plural: string }> = {
  STAY: { label: "Stay", Icon: BedDouble, link: "Paste the stay's link", plural: "Stays" },
  TOUR: { label: "Tour", Icon: Mountain, link: "Paste the tour's booking link", plural: "Tours" },
  OPERATOR: { label: "Whole operator", Icon: Building2, link: "Paste any tour of that operator", plural: "Operators" },
};
const KINDS = Object.keys(KIND) as Kind[];
const REASONS = ["Owner asked", "Guest complaints", "Wrong details", "Under review"];
/** What the pasted link really is. An operator's link with no tour in it blocks the whole operator, so the choice has to say so. */
function kindOf(link: string, chosen: Kind): Kind {
  if (/\/tour-packages\/operators\//i.test(link)) return /[?&]tour=[^&]/i.test(link) ? (chosen === "STAY" ? "TOUR" : chosen) : "OPERATOR";
  return /\/properties\//i.test(link) ? "STAY" : chosen;
}
const eatDate = (value: string) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });

export default function DistributionBlockedPage() {
  const [rows, setRows] = useState<Blocked[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [chosen, setChosen] = useState<Kind>("STAY");
  const [link, setLink] = useState("");
  const [reason, setReason] = useState("");
  const kind = kindOf(link, chosen);
  const [show, setShow] = useState<Kind | null>(null);

  const load = useCallback(async () => {
    try {
      const [stays, tours] = await Promise.all([apiClient.get<{ blocks: StayBlock[] }>(`${API}/blocks`), apiClient.get<{ blocks: TourBlock[] }>(`${API}/tour-blocks`)]);
      setRows([
        ...stays.data.blocks.map((b): Blocked => ({ id: b.ref, kind: "STAY", title: b.title, where: b.place, reason: b.reason, at: b.blockedAt, undo: () => apiClient.post(`${API}/blocks/${encodeURIComponent(b.ref)}/unblock`, {}) })),
        ...tours.data.blocks.map((b): Blocked => ({ id: b.key, kind: b.wholeOperator ? "OPERATOR" : "TOUR", title: b.title, where: b.wholeOperator ? null : b.operator, reason: b.reason, at: b.blockedAt, undo: () => apiClient.post(`${API}/tour-blocks/unblock`, { key: b.key }) })),
      ].sort((a, b) => b.at.localeCompare(a.at)));
      setFailed(false);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key); setError("");
    try { await work(); await load(); return true; }
    catch (cause: any) { setError(cause?.response?.data?.error || "That did not work. Nothing was changed."); return false; }
    finally { setBusy(""); }
  };
  const block = async () => {
    const done = await run("block", () => (kind === "STAY" ? apiClient.post(`${API}/blocks`, { property: link.trim(), reason: reason.trim() }) : apiClient.post(`${API}/tour-blocks`, { tour: link.trim(), wholeOperator: kind === "OPERATOR", reason: reason.trim() })));
    if (done) { setChosen(kind); setLink(""); setReason(""); setShow(null); }
  };

  const ready = link.trim().length >= 5 && reason.trim().length >= 5, count = (k: Kind) => (rows ?? []).filter((r) => r.kind === k).length;
  const shown = (rows ?? []).filter((r) => !show || r.kind === show);
  return (
    <div className={css.all}>
      <form className={css.gate} aria-label="Block something" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void block(); }}>
        <div className={css.kinds} role="group" aria-label="What to block">{KINDS.map((k) => { const { Icon, label } = KIND[k]; return <button key={k} type="button" aria-pressed={kind === k} onClick={() => setChosen(k)}><Icon aria-hidden />{label}</button>; })}</div>
        <div className={css.line} data-link={link.trim().length >= 5 || undefined} data-why={reason.trim().length >= 5 || undefined}>
          <label><Link2 aria-hidden /><input value={link} onChange={(e) => setLink(e.target.value)} placeholder={KIND[kind].link} aria-label={KIND[kind].link} /></label>
          <label><MessageSquareText aria-hidden /><input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Why" aria-label="Why it is blocked" /></label>
          <button type="submit" disabled={!ready || !!busy}>{busy === "block" ? <Loader2 className="animate-spin" aria-hidden /> : <Ban aria-hidden />}Block</button>
        </div>
        <p className={css.quick}>{REASONS.map((r) => <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</button>)}<span>It leaves every partner&apos;s link at once. Bookings already made stay.</span></p>
        {error ? <p role="alert" className={css.wrong}>{error}</p> : null}
      </form>

      {rows === null ? <section className={css.rest} role="status">{failed ? <><RefreshCw aria-hidden /><b>What is blocked did not load</b><button type="button" onClick={() => void load()}>Try again</button></> : <><Loader2 className="animate-spin" aria-hidden /><b>Looking</b></>}</section>
        : rows.length === 0 ? <section className={css.rest}><i aria-hidden><ShieldCheck /></i><b>Nothing is blocked</b><span>Every approved stay and tour can be shared</span></section>
        : <section className={css.behind} aria-label="What is blocked">
          <div className={css.tally} role="group" aria-label="Show"><button type="button" aria-pressed={!show} onClick={() => setShow(null)}><b>{rows.length}</b> blocked</button>{KINDS.filter((k) => count(k)).map((k) => <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(show === k ? null : k)}><b>{count(k)}</b> {KIND[k].plural}</button>)}</div>
          {failed ? <p role="alert" className={css.wrong}>The list did not refresh. <button type="button" onClick={() => void load()}>Try again</button></p> : null}
          <ul>{shown.map((r, i) => { const { Icon, label } = KIND[r.kind]; return <li key={r.id} style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}>
            <i aria-hidden><Icon /></i>
            <p><b>{r.title}</b><small>{r.where || label}</small></p>
            <p className={css.why}>{r.reason}<small>{eatDate(r.at)} EAT</small></p>
            <button type="button" disabled={!!busy} onClick={() => void run(r.id, r.undo)} aria-label={`Unblock ${r.title}`}>{busy === r.id ? <Loader2 className="animate-spin" aria-hidden /> : <Undo2 aria-hidden />}Unblock</button>
          </li>; })}</ul>
        </section>}
    </div>
  );
}
