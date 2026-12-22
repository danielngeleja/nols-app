"use client";

import { useEffect, useState } from "react";
import { AlertCircle, ChevronDown, Loader2, PauseCircle, RefreshCcw, Settings2 } from "lucide-react";
import apiClient from "@/lib/apiClient";
import CollectionPreview from "./CollectionPreview";
import { contactsInNote } from "./noteContacts";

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

export default function DistributionSettings({ settings, url, heading, onChanged }: { settings: CollectionSettings; url: string; heading: string; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(settings.note);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ key: string; text: string } | null>(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  useEffect(() => { setNote(settings.note); }, [settings.note]);

  const save = async (key: string, body: Record<string, unknown>) => {
    setBusy(key); setError(null);
    try { await apiClient.patch("/api/sales/distribution/settings", body); onChanged(); }
    catch (cause: any) { setError({ key, text: cause?.response?.data?.error || "That did not save. Nothing was changed." }); }
    finally { setBusy(null); }
  };
  const rotate = async () => {
    setBusy("rotate"); setError(null);
    try { await apiClient.post("/api/sales/distribution/rotate", {}); setConfirmRotate(false); onChanged(); }
    catch (cause: any) { setError({ key: "rotate", text: cause?.response?.data?.error || "Could not make a new link." }); }
    finally { setBusy(null); }
  };
  const state = stateText[settings.state];
  const errorOf = (key: string) => error?.key === key ? <p role="alert" className="m-0 mt-2 text-xs font-medium text-rose-700">{error.text}</p> : null;
  const contacts = contactsInNote(note);
  // The preview follows the typing, but never shows a note that cannot be saved.
  const shownNote = contacts.length ? (contactsInNote(settings.note).length ? "" : settings.note) : note;
  const unsaved = note.trim() !== settings.note.trim();

  return <section aria-label="Collection settings" className="overflow-hidden rounded-lg border border-solid border-slate-200 bg-white shadow-sm">
    <div className="flex items-center gap-3 px-3 py-2.5">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="collection-settings" className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 text-left [font-family:inherit]">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-emerald-50 text-[#02665e]"><Settings2 className="h-4 w-4" aria-hidden /></span>
        <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><span className="text-xs font-bold text-slate-900">Collection settings</span><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${state.tone}`}>{state.label}</span></span>
          <span className="block truncate text-xs text-slate-600">{open ? "Guests see changes as soon as they are saved" : `Shared by ${settings.names[settings.nameStyle]}${settings.note ? ` · ${settings.note}` : ""}`}</span></span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      <span aria-hidden className="h-6 w-px shrink-0 bg-slate-200" />
      <button type="button" role="switch" aria-checked={settings.enabled} aria-label="Show my collection to guests" title={settings.enabled ? "Hide my collection from guests" : "Show my collection to guests"} disabled={busy === "enabled"} onClick={() => void save("enabled", { enabled: !settings.enabled })} className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full border-0 p-0 transition ${settings.enabled ? "bg-[#02665e]" : "bg-slate-400"} disabled:opacity-50`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${settings.enabled ? "left-[22px]" : "left-0.5"}`} /></button>
    </div>
    {error?.key === "enabled" ? <div className="px-3 pb-2.5">{errorOf("enabled")}</div> : null}
    {settings.state === "PAUSED" ? <p className="m-0 flex items-start gap-2 border-0 border-t border-solid border-rose-100 bg-rose-50 px-4 py-2.5 text-xs text-rose-800"><PauseCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />NoLSAF paused your collection{settings.pauseReason ? `: ${settings.pauseReason}` : "."} Guests see that it is unavailable. Your earnings are not affected.</p> : null}
    {open ? <div id="collection-settings" className="border-0 border-t border-solid border-slate-200">
      <div className="grid gap-x-8 gap-y-6 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
        <div className="flex min-w-0 flex-col gap-5">
          <div>
            <p id="collection-name" className="m-0 text-[13px] font-bold text-slate-900">Name guests see</p>
            <div role="group" aria-labelledby="collection-name" className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">{(["FULL", "FIRST"] as const).map((style) => { const on = settings.nameStyle === style; return <button key={style} type="button" aria-pressed={on} disabled={busy === "name"} onClick={() => !on && void save("name", { nameStyle: style })} className={`min-w-0 cursor-pointer rounded-md border-0 px-3 py-2 text-center [font-family:inherit] disabled:opacity-60 ${on ? "bg-white text-[#02665e] shadow-sm" : "bg-transparent text-slate-700 hover:text-slate-950"}`}><span className="block truncate text-[13px] font-bold" title={settings.names[style]}>{settings.names[style]}</span><span className="block text-[11px] text-slate-600">{style === "FULL" ? "Full name" : "First name only"}</span></button>; })}</div>
            {errorOf("name")}
          </div>
          <div className="flex flex-1 flex-col">
            <label htmlFor="collection-note" className="text-[13px] font-bold text-slate-900">Welcome note</label>
            <div className={`mt-2 flex flex-1 flex-col rounded-lg border border-solid bg-white ${contacts.length ? "border-rose-500" : "border-slate-300 focus-within:border-[#02665e]"}`}>
              <textarea id="collection-note" value={note} maxLength={280} rows={4} aria-invalid={contacts.length > 0} aria-describedby="collection-note-state" onChange={(e) => { setNote(e.target.value); if (error?.key === "note") setError(null); }} placeholder="For example: My favourite places to stay around Arusha, all checked in person." className="box-border block min-h-24 w-full flex-1 resize-none rounded-lg border-0 bg-transparent px-3.5 py-3 text-sm leading-6 text-slate-900 outline-none [font-family:inherit]" />
              <div className="flex flex-wrap items-center gap-2 border-0 border-t border-solid border-slate-100 py-2 pl-3.5 pr-2">
                <p id="collection-note-state" role="status" className={`m-0 flex min-w-0 flex-1 basis-44 items-start gap-1.5 text-xs ${contacts.length ? "font-semibold text-rose-700" : "text-slate-600"}`}>{contacts.length ? <><AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />Remove the {contacts.join(" and ")}. Guests book on NoLSAF.</> : `${note.length}/280 · No contacts or links`}</p>
                {unsaved ? <button type="button" disabled={busy === "note"} onClick={() => { setNote(settings.note); setError(null); }} className="h-8 cursor-pointer rounded-md border-0 bg-transparent px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 [font-family:inherit]">Undo</button> : null}
                <button type="button" disabled={busy === "note" || !unsaved || contacts.length > 0} onClick={() => void save("note", { note: note.trim() || null })} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3.5 text-xs font-bold text-white hover:bg-[#014e47] disabled:cursor-default disabled:bg-slate-100 disabled:text-slate-500 [font-family:inherit]">{busy === "note" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}{unsaved || !note.trim() ? "Save note" : "Saved"}</button>
              </div>
            </div>
            {errorOf("note")}
          </div>
        </div>
        <CollectionPreview name={settings.names[settings.nameStyle]} heading={heading} note={shownNote} open={settings.enabled && settings.state !== "PAUSED"} url={url} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-0 border-t border-solid border-slate-100 bg-slate-50 px-4 py-3 sm:px-5">
        <p className="m-0 min-w-0 flex-1 basis-60 text-xs text-slate-700">{confirmRotate ? <strong className="text-rose-700">Your current link and QR code will stop working.</strong> : "Link being misused? Replace it with a new one."}</p>
        {confirmRotate ? <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setConfirmRotate(false)} className="h-8 cursor-pointer rounded-md border border-solid border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 [font-family:inherit]">Keep current</button><button type="button" disabled={busy === "rotate"} onClick={() => void rotate()} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-rose-700 px-3 text-xs font-bold text-white disabled:opacity-50 [font-family:inherit]">{busy === "rotate" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Replace link</button></div>
          : <button type="button" onClick={() => setConfirmRotate(true)} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 [font-family:inherit]"><RefreshCcw className="h-3.5 w-3.5" aria-hidden />New link</button>}
        {error?.key === "rotate" ? <div className="basis-full">{errorOf("rotate")}</div> : null}
      </div>
    </div> : null}
  </section>;
}
