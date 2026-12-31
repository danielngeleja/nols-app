"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { Check, Copy, Loader2, Plus, QrCode, ScanLine } from "lucide-react";
import { Dot, Note } from "@/components/admin/sales/SalesCard";
import SalesDialog, { dialogField, dialogLabel, dialogPrimary } from "@/components/sales/SalesDialog";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import apiClient from "@/lib/apiClient";
import { useFinanceRetry } from "@/lib/useFinanceRetry";
import { n } from "./model";
import css from "./programmes.module.css";
import run from "./run.module.css";

type Desk = { ref: string; name: string; used: number; clashes: number; seenAt: string | null; open: boolean };
type DayFigures = { sold: number; used: number; usedToday: number; toCome: number; from: string | null; last: string | null; fromWords: string | null; collecting: boolean; desks: Desk[] };
const message = (cause: any) => cause?.response?.data?.error || "That did not work. Please try again.";
const LIVE = 5 * 60_000;
const seen = (at: string | null) => (at ? new Date(at).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " EAT" : "");

/** A desk is one link on one phone. It is shown here once and never again. */
function OpenDesk({ url, onClose, onMade }: { url: string; onClose: () => void; onMade: () => void }) {
  const [name, setName] = useState(""), [made, setMade] = useState<{ link: string; qr: string } | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [copied, setCopied] = useState(false), { keep } = useFinanceRetry();
  const send = async () => {
    setBusy(true); setError("");
    try { setMade((await apiClient.post<{ link: string; qr: string }>(`${url}/desks`, { name: name.trim() })).data); onMade(); } catch (cause) { if (!keep(cause, () => void send())) setError(message(cause)); }
    setBusy(false);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(made!.link); setCopied(true); setTimeout(() => setCopied(false), 2200); } catch { setError("Copying is blocked here. Scan the QR instead."); } };
  return (
    <SalesDialog title={made ? `${name.trim()} is open` : "Open a desk"} note={made ? "This link is shown only now" : "Where runners collect their numbers"} onClose={onClose}
      footer={made ? <button type="button" className={dialogPrimary} onClick={() => void copy()}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Copied" : "Copy the link"}</button> : <button type="button" className={dialogPrimary} disabled={busy || name.trim().length < 2} onClick={() => void send()}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Open the desk</button>}>
      {error ? <p role="alert" className="m-0 mb-3 rounded-md bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{error}</p> : null}
      {made ? <div className={run.key}><Image src={made.qr} alt="QR of the desk link" width={184} height={184} unoptimized /><p>Scan it with the phone that will read the tickets. Whoever has this link can scan, so give it to one person.</p></div>
        : <label className={dialogLabel}>Name of the desk<input data-field-focus="" value={name} maxLength={60} placeholder="Desk 1, Jamhuri Stadium" onChange={(e) => setName(e.target.value)} className={`${dialogField} h-10`} /></label>}
    </SalesDialog>
  );
}

/** Event day: how many came for their number, and who is scanning. */
export default function Day({ url, selling }: { url: string; selling: boolean }) {
  const [day, setDay] = useState<DayFigures | null>(null), [error, setError] = useState(""), [adding, setAdding] = useState(false), [closing, setClosing] = useState<Desk | null>(null), [busy, setBusy] = useState(false), [now, setNow] = useState(0);
  const load = useCallback(() => apiClient.get<DayFigures>(`${url}/day`).then(({ data }) => { setDay(data); setNow(Date.now()); setError(""); }).catch((cause) => setError(message(cause))), [url]);
  useEffect(() => { void load(); }, [load]);
  const busyDay = Boolean(day?.collecting);
  useEffect(() => {
    if (!busyDay) return;
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    return () => clearInterval(timer);
  }, [busyDay, load]);
  const close = async () => {
    if (!closing) return;
    setBusy(true);
    try { await apiClient.post(`${url}/desks/${closing.ref}/close`, {}); setClosing(null); await load(); } catch (cause) { setClosing(null); setError(message(cause)); }
    setBusy(false);
  };
  if (!day) return error ? <Note bad text={error} /> : null;
  if (!day.from) return null;
  const started = day.used > 0 || day.collecting;
  return (
    <section className={run.day}>
      <header>
        <i aria-hidden><ScanLine /></i>
        <p><b>{started ? `${n(day.used)} of ${n(day.sold)} numbers collected` : `Numbers are given out from ${day.fromWords}`}</b>{started ? `${n(day.toCome)} still to come${day.collecting ? `, ${n(day.usedToday)} today` : ""}` : "Open a desk before then to try it with a ticket"}</p>
        {selling ? <button type="button" className={pay.ghost} onClick={() => setAdding(true)}><Plus aria-hidden />Open a desk</button> : null}
      </header>
      <Note bad text={error} onClose={() => setError("")} />
      {started ? <div className={run.fill} aria-hidden><i style={{ width: `${day.sold ? (day.used / day.sold) * 100 : 0}%` }} /></div> : null}
      {day.desks.length ? <ul>{day.desks.map((d) => {
        const live = d.open && d.seenAt && now - Date.parse(d.seenAt) < LIVE;
        return (
          <li key={d.ref} data-shut={!d.open || undefined}>
            <i aria-hidden><QrCode /></i>
            <p><b>{d.name}</b><Dot tone={live ? "good" : d.open ? "held" : undefined}>{!d.open ? "Closed" : live ? "Scanning now" : d.seenAt ? `Last seen ${seen(d.seenAt)}` : "Not opened yet"}</Dot>{d.clashes ? <small>{n(d.clashes)} scanned twice without signal</small> : null}</p>
            <strong>{n(d.used)}</strong>
            {d.open ? <button type="button" className={css.link} data-bad="" onClick={() => setClosing(d)}>Close</button> : <span />}
          </li>
        );
      })}</ul> : null}
      {adding ? <OpenDesk url={url} onClose={() => setAdding(false)} onMade={() => void load()} /> : null}
      {closing ? <SalesDialog title={`Close ${closing.name}`} onClose={() => setClosing(null)} footer={<button type="button" className={dialogPrimary} disabled={busy} onClick={() => void close()}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Close the desk</button>}><p className="m-0 text-sm leading-6 text-neutral-700">Its link stops working at once. Scans it has not sent yet are lost, so check that its phone has signal first.</p></SalesDialog> : null}
    </section>
  );
}
