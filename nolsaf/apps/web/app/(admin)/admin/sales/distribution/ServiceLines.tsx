"use client";

import { useState } from "react";
import { BedDouble, Check, Compass, Home, Loader2, X } from "lucide-react";
import apiClient from "@/lib/apiClient";

export type LineKey = "STAYS" | "LONG_STAY" | "TOURS";
export type LineRow = { line: LineKey; label: string; partners: number; opens: number; starts: number; completed: number; earnedTzs: number | null };
export type Earning = { enabled: boolean; lines: Record<LineKey, boolean> };

const ICON = { STAYS: BedDouble, LONG_STAY: Home, TOURS: Compass } as const;
/** What "booked" and "done" mean on each line. */
const STEPS: Record<LineKey, [string, string]> = { STAYS: ["Booked", "Stayed"], LONG_STAY: ["Reserved", "Moved in"], TOURS: ["Booked", "Done"] };
const n = (value: number) => Number(value || 0).toLocaleString("en-US");
const short = (value: number) => (value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : value >= 10_000 ? `${Math.round(value / 1000)}k` : n(Math.round(value)));

/** The three lines side by side, each with its own earning switch. */
export default function ServiceLines({ lines, earning, onChanged }: { lines: LineRow[]; earning: Earning | null; onChanged: () => void }) {
  const [changing, setChanging] = useState<LineKey | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const lineOn = (line: LineKey) => earning?.lines?.[line] !== false;
  const save = async (line: LineKey) => {
    setBusy(true); setError("");
    try {
      await apiClient.put("/api/admin/sales/distribution/referrals/settings", { lines: { [line]: !lineOn(line) }, reason: reason.trim() });
      setChanging(null); setReason("");
      onChanged();
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  return <section aria-label="Service lines">
    <div className="mb-2 flex items-center justify-between">
      <h2 className="m-0 text-sm font-bold text-neutral-900">Service lines</h2>
      {earning && !earning.enabled ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800" title="Switch earning on under Collection referrals">Earning paused for all</span> : null}
    </div>
    <div className="grid gap-3 md:grid-cols-3">
      {lines.map((row) => {
        const Icon = ICON[row.line];
        const on = lineOn(row.line);
        const live = Boolean(earning?.enabled) && on;
        const steps: Array<[string, number]> = [["Opens", row.opens], [STEPS[row.line][0], row.starts], [STEPS[row.line][1], row.completed]];
        return <div key={row.line} className={`min-w-0 rounded-lg border border-solid bg-white p-4 transition ${on ? "border-neutral-200" : "border-dashed border-neutral-300 opacity-70"}`}>
          <div className="flex items-center gap-2.5">
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${live ? "bg-[#02665e] text-white" : "bg-neutral-100 text-neutral-500"}`}><Icon className="h-[18px] w-[18px]" /></span>
            <div className="min-w-0 flex-1">
              <p className="m-0 text-sm font-bold text-neutral-900">{row.label}</p>
              <p className="m-0 text-[11px] text-neutral-500">{n(row.partners)} partners</p>
            </div>
            <button
              type="button" role="switch" aria-checked={on} aria-label={`${row.label} earning`}
              title={on ? "Earning on for this line" : "Earning off for this line"}
              onClick={() => { setChanging(changing === row.line ? null : row.line); setReason(""); setError(""); }}
              className={`relative h-5 w-9 shrink-0 cursor-pointer rounded-full border-0 p-0 transition ${on ? "bg-[#02665e]" : "bg-neutral-300"}`}
            ><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} /></button>
          </div>

          <div className="mt-4 flex items-center">
            {steps.map(([label, value], i) => <div key={label} className="flex min-w-0 flex-1 items-center">
              <div className="min-w-0 text-center">
                <p className={`m-0 text-lg font-bold tabular-nums leading-6 ${value ? "text-neutral-950" : "text-neutral-300"}`}>{short(value)}</p>
                <p className="m-0 text-[10px] font-medium text-neutral-500">{label}</p>
              </div>
              {i < steps.length - 1 ? <span aria-hidden className={`mx-1.5 h-px min-w-3 flex-1 ${steps[i + 1][1] ? "bg-[#02665e]" : "border-0 border-t border-dashed border-neutral-300"}`} /> : null}
            </div>)}
          </div>

          <div className="mt-4 flex items-center justify-between rounded-md bg-neutral-50 px-3 py-2">
            <span className="text-[11px] text-neutral-500">Earned</span>
            <span className={`text-sm font-bold tabular-nums ${live ? "text-[#02665e]" : "text-neutral-500"}`}>{row.earnedTzs == null ? "–" : `TSh ${short(row.earnedTzs)}`}</span>
          </div>

          {changing === row.line ? <div className="mt-3 flex items-center gap-1.5">
            <input autoFocus value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && reason.trim().length >= 5) void save(row.line); if (e.key === "Escape") setChanging(null); }}
              placeholder={on ? "Reason to stop" : "Reason to start"} aria-label="Reason"
              className="h-8 min-w-0 flex-1 rounded-md border border-solid border-neutral-200 px-2.5 text-xs outline-none [font-family:inherit] focus:border-[#02665e]" />
            <button type="button" aria-label="Confirm" disabled={busy || reason.trim().length < 5} onClick={() => void save(row.line)} className={`grid h-8 w-8 place-items-center rounded-md border-0 text-white disabled:opacity-40 ${on ? "bg-rose-600" : "bg-[#02665e]"}`}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}</button>
            <button type="button" aria-label="Cancel" onClick={() => setChanging(null)} className="grid h-8 w-8 place-items-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-500"><X className="h-3.5 w-3.5" /></button>
          </div> : null}
          {changing === row.line && error ? <p role="alert" className="m-0 mt-1.5 text-[11px] text-rose-700">{error}</p> : null}
        </div>;
      })}
    </div>
  </section>;
}
