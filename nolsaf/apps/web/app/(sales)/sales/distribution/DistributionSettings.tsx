"use client";

import { useEffect, useState } from "react";
import { Loader2, PauseCircle, RefreshCcw, Settings2 } from "lucide-react";
import apiClient from "@/lib/apiClient";

export type CollectionSettings = {
  state: "LIVE" | "OFF" | "PAUSED" | "NOT_SHARED";
  pauseReason: string | null;
  enabled: boolean;
  nameStyle: "FULL" | "FIRST";
  note: string;
  names: { FULL: string; FIRST: string };
  maxPinned: number;
  picks: number;
  maxPicks: number;
  /** NoLSAF picks earned in the period, TZS. */
  picksEarnedTzs?: number;
  referral: { enabled: boolean; lines?: { STAYS: boolean; LONG_STAY: boolean; TOURS: boolean }; rate: number | null; monthlyCap: number };
};

const stateText: Record<CollectionSettings["state"], { label: string; tone: string }> = {
  LIVE: { label: "Live", tone: "bg-emerald-50 text-emerald-800" },
  OFF: { label: "Switched off", tone: "bg-slate-100 text-slate-700" },
  PAUSED: { label: "Paused by NoLSAF", tone: "bg-rose-50 text-rose-800" },
  NOT_SHARED: { label: "Not set up", tone: "bg-slate-100 text-slate-700" },
};

export default function DistributionSettings({ settings, onChanged }: { settings: CollectionSettings; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(settings.note);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirmRotate, setConfirmRotate] = useState(false);
  useEffect(() => { setNote(settings.note); }, [settings.note]);

  const save = async (key: string, body: Record<string, unknown>) => {
    setBusy(key); setError("");
    try { await apiClient.patch("/api/sales/distribution/settings", body); onChanged(); }
    catch (cause: any) { setError(cause?.response?.data?.error || "That did not save. Nothing was changed."); }
    finally { setBusy(null); }
  };
  const rotate = async () => {
    setBusy("rotate"); setError("");
    try { await apiClient.post("/api/sales/distribution/rotate", {}); setConfirmRotate(false); onChanged(); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Could not make a new link."); }
    finally { setBusy(null); }
  };
  const state = stateText[settings.state];

  return <section className="rounded-lg border border-solid border-slate-200 bg-white">
    <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 border-0 bg-transparent px-4 py-3 text-left sm:px-5">
      <span className="flex min-w-0 items-center gap-2.5"><Settings2 className="h-4 w-4 shrink-0 text-[#02665e]" /><span className="text-sm font-bold text-slate-950">Collection settings</span><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${state.tone}`}>{state.label}</span></span>
      <span className="text-xs font-semibold text-[#02665e]">{open ? "Close" : "Edit"}</span>
    </button>
    {settings.state === "PAUSED" ? <p className="m-0 flex items-start gap-2 border-0 border-t border-solid border-rose-100 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 sm:px-5"><PauseCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />NoLSAF paused your collection{settings.pauseReason ? `: ${settings.pauseReason}` : "."} Guests see that it is unavailable. Your earnings are not affected.</p> : null}
    {open ? <div className="space-y-4 border-0 border-t border-solid border-slate-100 px-4 py-4 sm:px-5">
      {error ? <p role="alert" className="m-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="m-0 text-xs font-bold text-slate-900">Public collection</p><p className="m-0 mt-0.5 text-[11px] text-slate-500">When off, your link shows guests that it is unavailable.</p></div>
        <button type="button" role="switch" aria-checked={settings.enabled} disabled={busy === "enabled"} onClick={() => void save("enabled", { enabled: !settings.enabled })} className={`relative h-6 w-11 shrink-0 rounded-full border-0 transition ${settings.enabled ? "bg-[#02665e]" : "bg-slate-300"} disabled:opacity-50`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${settings.enabled ? "left-[22px]" : "left-0.5"}`} /><span className="sr-only">Public collection</span></button>
      </div>
      <fieldset className="m-0 border-0 p-0"><legend className="p-0 text-xs font-bold text-slate-900">Name guests see</legend><div className="mt-2 flex flex-wrap gap-2">{(["FULL", "FIRST"] as const).map((style) => <button key={style} type="button" aria-pressed={settings.nameStyle === style} disabled={busy === "name"} onClick={() => settings.nameStyle !== style && void save("name", { nameStyle: style })} className={`rounded-md border border-solid px-3 py-1.5 text-xs font-semibold ${settings.nameStyle === style ? "border-[#02665e] bg-emerald-50 text-[#02665e]" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>{style === "FULL" ? "Full name" : "First name"}: {settings.names[style]}</button>)}</div></fieldset>
      <div><label htmlFor="collection-note" className="block text-xs font-bold text-slate-900">Welcome note</label><p className="m-0 mt-0.5 text-[11px] text-slate-500">Shown at the top of your collection. No phone numbers, emails, handles or links: guests book on NoLSAF.</p>
        <textarea id="collection-note" value={note} maxLength={280} rows={2} onChange={(e) => setNote(e.target.value)} placeholder="For example: My favourite places to stay around Arusha, all checked in person." className="mt-2 box-border w-full resize-y rounded-md border border-solid border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#02665e]" />
        <div className="mt-1.5 flex items-center justify-between"><span className="text-[10px] text-slate-400">{note.length}/280</span><button type="button" disabled={busy === "note" || note.trim() === settings.note.trim()} onClick={() => void save("note", { note: note.trim() || null })} className="inline-flex h-8 items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3 text-xs font-bold text-white disabled:opacity-40">{busy === "note" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Save note</button></div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-0 border-t border-solid border-slate-100 pt-3">
        <div><p className="m-0 text-xs font-bold text-slate-900">New link</p><p className="m-0 mt-0.5 text-[11px] text-slate-500">Your current link and QR code stop working. Use this if a link is being misused.</p></div>
        {confirmRotate ? <div className="flex gap-2"><button type="button" onClick={() => setConfirmRotate(false)} className="h-8 rounded-md border border-solid border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700">Keep current</button><button type="button" disabled={busy === "rotate"} onClick={() => void rotate()} className="inline-flex h-8 items-center gap-1.5 rounded-md border-0 bg-rose-600 px-3 text-xs font-bold text-white disabled:opacity-50">{busy === "rotate" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Replace link</button></div>
          : <button type="button" onClick={() => setConfirmRotate(true)} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-solid border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><RefreshCcw className="h-3.5 w-3.5" />Get a new link</button>}
      </div>
    </div> : null}
  </section>;
}
