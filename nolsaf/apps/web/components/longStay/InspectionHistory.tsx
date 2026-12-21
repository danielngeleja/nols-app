"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ClipboardCheck, RotateCw, Camera, ArrowUpRight } from "lucide-react";
import apiClient from "@/lib/apiClient";

export type Visit = {
  ref: string; attempt: number; parent: string | null; status: string; reason: string;
  createdAt: string; reviewedAt: string | null; validUntil: string | null;
  note: string | null; issues: { label: string; note: string | null }[];
  partner?: { code: string; name: string | null } | null; fee?: number | null;
  canCorrect: boolean; canRequest: boolean;
  corrections: { note: string; photos: string[]; createdAt: string }[];
};
const labels: Record<string,string> = { REQUESTED: "Awaiting assignment", INVITED: "Partner invited", ASSIGNED: "Visit pending",
  SUBMITTED: "Under review", PASSED: "Passed", FAILED: "Failed", CANCELLED: "Cancelled" };
const reasons: Record<string,string> = { REINSPECTION: "Reinspection", FIRST: "First inspection", YEARLY: "Annual inspection", AFTER_DISPUTE: "After dispute", RELISTED: "Relisted" };
const date = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Dar_es_Salaam" }) + " EAT";
const primary = "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3 text-xs font-semibold text-white hover:bg-[#014e47] disabled:cursor-default disabled:opacity-50";
const link = "inline-flex min-h-8 cursor-pointer items-center gap-1 border-0 bg-transparent px-0 text-xs font-semibold text-teal-800 hover:underline";
function message(e: unknown) {
  const msg = (e as {response?: {data?: {error?: string}}})?.response?.data?.error;
  return typeof msg === "string" ? msg : "Unable to save. Refresh the inspection and try again.";
}

function CorrectionForm({ visit, saved }: { visit: Visit; saved: () => void }) {
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    if (busy || note.trim().length < 5) return;
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.append("note", note.trim());
      files.forEach(file => body.append("photos", file));
      await apiClient.post("/api/owner/long-stay/inspections/" + encodeURIComponent(visit.ref) + "/corrections", body,
        { headers: { "Content-Type": "multipart/form-data" } });
      saved();
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }
  return <details open={!visit.corrections.length} className="mt-3 border-0 border-t border-solid border-neutral-200 pt-2">
    <summary className="cursor-pointer text-[13px] font-semibold text-teal-900">{visit.corrections.length ? "Add another update" : "Submit corrections"}</summary>
    <label className="mt-3 block text-xs font-semibold">What did you fix?
      <textarea value={note} disabled={busy} onChange={e => setNote(e.target.value)} rows={3} maxLength={1500}
        placeholder="Describe each repair and when it was completed."
        className="mt-1 block w-full resize-y rounded border border-solid border-slate-300 p-2 text-sm font-normal focus:outline-teal-700" />
    </label>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <label className={link}><Camera className="size-4" />{files.length ? "Change photos" : "Add photos"}
        <input type="file" className="sr-only" accept="image/jpeg,image/png" multiple disabled={busy} onChange={e => {
          const next = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = "";
          if (next.length > 4 || next.some(f => f.size > 4*1024*1024 || !["image/jpeg","image/png"].includes(f.type))) {
            setError("Choose up to four JPEG or PNG files, 4 MB each."); return;
          }
          setError(""); setFiles(next);
        }} />
      </label>
      <span className="flex-1 text-xs text-slate-500">Optional · 4 JPEG or PNG files, 4 MB each</span>
      <button type="button" disabled={busy || note.trim().length < 5} className={primary} onClick={send}>{busy ? "Sending…" : "Send to NoLSAF"}</button>
    </div>
    {files.map((f,i) => <button type="button" disabled={busy} key={i} className={link + " mr-3 break-all"} onClick={() => setFiles(files.filter((_,j) => i !== j))}>{f.name} ×</button>)}
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
  </details>;
}

export function InspectionHistory({ visits, selected, onView, onSaved }: {
  visits: Visit[]; selected?: string; onView?: (ref: string) => void; onSaved?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latest = visits.find(v => v.status !== "CANCELLED") ?? visits[0];
  const current = visits.find(v => v.ref === selected) ?? latest;
  if (!current) return null;
  const origin = visits.find(v => v.ref === current.parent);
  async function request(ref: string) {
    if (busy || !onView) return;
    setBusy(true); setError("");
    try {
      const { data } = await apiClient.post<{ref: string}>("/api/admin/long-stay/inspections/" + encodeURIComponent(ref) + "/reinspect", {});
      onView(data.ref);
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }
  return <section aria-label="Inspection history" className="border-0 border-t border-solid border-neutral-200 bg-white px-4 py-3 text-[13px] text-slate-800">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="inline-flex items-center gap-2"><ClipboardCheck className="size-4 text-teal-700" />Inspection history · {visits.length}</strong>
      {onView && current.canRequest && <button type="button" className={primary} disabled={busy} onClick={() => request(current.ref)}>
        <RotateCw className="size-3.5" />{busy ? "Opening…" : "Request reinspection"}
      </button>}
      {onView && current.ref !== latest.ref && <button type="button" className={link} onClick={() => onView(latest.ref)}>Latest visit · {labels[latest.status]} <ArrowUpRight className="size-4" /></button>}
    </div>
    {error && <p className="text-xs text-red-700" role="alert">{error}</p>}
    {current.canRequest && <p className="mb-0 mt-1 text-xs leading-5 text-slate-600">Open a new visit, then invite the previous partner or choose another. The original report and fee stay on this visit.</p>}
    <ol className="mb-0 mt-2 list-none p-0">
      {visits.map(v => {
        const parent = visits.find(p => p.ref === v.parent);
        const focused = v.ref === current.ref;
        return <li key={v.ref} className="relative ml-1 border-0 border-l border-solid border-slate-200 pl-4 last:border-transparent">
          <span className={"absolute -left-[5px] top-3 size-2.5 rounded-full ring-2 ring-white " + (v.status === "FAILED" ? "bg-rose-500" : v.status === "PASSED" ? "bg-emerald-600" : "bg-slate-400")} />
          <details open={focused || v === origin || v.canCorrect || undefined} className="group/visit">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 py-2">
              <span className="font-semibold">#{v.attempt} · {reasons[v.reason] ?? "Inspection"}</span>
              <span className={v.status === "FAILED" ? "text-rose-700" : "text-teal-800"}>{labels[v.status] ?? v.status}</span>
              {v.corrections.length > 0 && <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold text-teal-800">Corrections submitted</span>}
              <time className="ml-auto text-xs tabular-nums text-slate-500">{date(v.reviewedAt || v.createdAt)}</time>
              <ChevronDown className="size-4 group-open/visit:rotate-180" />
            </summary>
            <div className="pb-3 text-xs leading-5">
              <div className="flex flex-wrap items-center gap-x-4 text-slate-600">
                {parent && <span>Follow-up to #{parent.attempt}</span>}
                {v.partner && <span>{v.partner.name} · {v.partner.code}</span>}
                {v.fee != null && <span>Partner fee · TZS {v.fee.toLocaleString("en-US")}</span>}
                {v.validUntil && <span>Valid through {v.validUntil.slice(0,10)}</span>}
                {onView && !focused && <button type="button" className={link} onClick={() => onView(v.ref)}>View visit <ArrowUpRight className="size-3" /></button>}
              </div>
              {v.note && <p className="my-1 whitespace-pre-wrap break-words"><strong>NoLSAF · </strong>{v.note}</p>}
              {v.issues.map(issue => <p key={issue.label} className="my-1 break-words border-0 border-l-2 border-solid border-rose-200 pl-2"><strong>{issue.label}</strong>{issue.note && " · " + issue.note}</p>)}
              {v.corrections.map((c,i) => <div key={i} className="mt-2 rounded bg-[#f1f8f6] px-3 py-2">
                <strong className="text-teal-900">Owner update · {date(c.createdAt)}</strong>
                <p className="my-0.5 whitespace-pre-wrap break-words">{c.note}</p>
                {c.photos.map((url,j) => <a key={j} className={link + " mr-4"} href={url} target="_blank" rel="noreferrer">Photo {j+1} <ArrowUpRight className="size-3" /></a>)}
              </div>)}
              {v.canCorrect && onSaved && <CorrectionForm visit={v} saved={onSaved} />}
            </div>
          </details>
        </li>;
      })}
    </ol>
  </section>;
}


type HomeVisit = Pick<Visit,"ref"|"status"|"reason"> & {title: string; district: string | null; corrected: boolean; hasFailure: boolean};
export function OwnerInspections() {
  const [items, setItems] = useState<HomeVisit[]>([]);
  const [selected, setSelected] = useState("");
  const [history, setHistory] = useState<Visit[] | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError(false);
    apiClient.get<{items: HomeVisit[]}>("/api/owner/long-stay/inspections", { signal }).then(({data}) => {
      if (!signal.aborted) setItems(data.items);
    }).catch(() => { if (!signal.aborted) setError(true); });
    return () => controller.abort();
  }, [version]);
  useEffect(() => {
    setHistory(null);
    if (!selected) return;
    const controller = new AbortController();
    const { signal } = controller;
    apiClient.get<{history: Visit[]}>("/api/owner/long-stay/inspections/" + encodeURIComponent(selected), { signal }).then(({data}) => {
      if (!signal.aborted) setHistory(data.history);
    }).catch(() => { if (!signal.aborted) setError(true); });
    return () => controller.abort();
  }, [version, selected]);
  const pending = items.filter(v => v.status === "FAILED" || ((v.reason === "REINSPECTION" || v.hasFailure) && !["PASSED","CANCELLED"].includes(v.status)));
  if (!items.length && !error) return null;
  return <section aria-label="Property inspections" className="mx-3 mt-3 border border-solid border-slate-200 text-[13px] @lg:mx-5">
    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-1">
      <strong className="inline-flex items-center gap-2"><ClipboardCheck className="size-4 text-teal-700" />Inspections {pending.length > 0 && "· " + pending.length + " follow-up" + (pending.length === 1 ? "" : "s")}</strong>
      <div className="flex items-center gap-3">
      <button type="button" aria-label="Refresh inspection history" title="Refresh inspection history" className={link}
        onClick={() => { setSaved(false); setVersion(n => n+1); }}><RotateCw className="size-3.5" /></button>
      <button type="button" aria-expanded={all} className={link} onClick={() => { setSelected(""); setAll(!all); }}>{all ? "Show follow-ups only" : "All inspection histories (" + items.length + ")"}</button>
      </div>
    </div>
    {error && <p role="alert" className="mx-3 my-1">Could not load inspections. <button type="button" className={link} onClick={() => setVersion(v => v + 1)}>Retry</button></p>}
    {(all ? items : pending).map(v => <div key={v.ref} className="border-0 border-t border-solid border-slate-100">
      <button type="button" aria-expanded={selected === v.ref} className="flex w-full cursor-pointer flex-wrap items-center gap-2 border-0 bg-white px-3 py-2.5 text-left hover:bg-teal-50" onClick={() => {
        setSaved(false); setError(false); setHistory(null); setSelected(selected === v.ref ? "" : v.ref);
      }}>
        <strong>{v.title}</strong><span className="text-xs text-slate-500">{v.district}</span>
        <span className={"ml-auto text-xs font-semibold " + (v.status === "FAILED" && !v.corrected ? "text-amber-800" : "text-teal-800")}>
          {v.status === "FAILED" ? v.corrected ? "Corrections submitted" : "Review & submit corrections" : labels[v.status]}
        </span><ChevronDown className={"size-4 " + (selected === v.ref ? "rotate-180" : "")} />
      </button>
      {selected === v.ref && <>
        {saved && <p role="status" className="m-0 bg-teal-50 px-3 py-2 text-xs text-teal-900">Corrections sent to NoLSAF. A new visit must pass before the failed inspection is resolved.</p>}
        {history ? <InspectionHistory visits={history} onSaved={() => { setSaved(true); setVersion(n => n+1); }} /> :
          !error && <p role="status" className="px-3 text-xs">Loading inspection history…</p>}
      </>}
    </div>)}
  </section>;
}
