"use client";

/**
 * A sales partner reached work in a line NoLSAF has not switched on for them.
 * Shows what they sell now, what is missing, and asks NoLSAF in one tap.
 * Used in the listing's submit dialog and as a strip above the listing.
 */
import { useState } from "react";
import { Check, Clock3, Home, KeyRound, Loader2, Lock, MapPinned, Send } from "lucide-react";
import apiClient from "@/lib/apiClient";

export type SalesLine = "STAYS" | "LONG_STAY" | "TOURS";
export type SalesLineState = { held: SalesLine[]; requested: SalesLine[] };

export const LINE_LABEL: Record<SalesLine, string> = { STAYS: "Stays", LONG_STAY: "Long stays", TOURS: "Tours" };
const LINE_ICON = { STAYS: Home, LONG_STAY: KeyRound, TOURS: MapPinned } as const;
const ORDER: SalesLine[] = ["STAYS", "LONG_STAY", "TOURS"];

export function useLineRequest(line: SalesLine, initial: SalesLineState, onChange?: (next: SalesLineState) => void) {
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ask = async () => {
    setBusy(true);
    setError("");
    try {
      const { data } = await apiClient.post("/api/sales/lines/request", { line });
      setState(data.lines);
      onChange?.(data.lines);
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "The request did not reach NoLSAF. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return { state, held: state.held.includes(line), asked: state.requested.includes(line), busy, error, ask };
}

/** The partner's three lines: on, asked for, or off. */
export function LineTiles({ line, state }: { line: SalesLine; state: SalesLineState }) {
  return (
    <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0">
      {ORDER.map((key) => {
        const Icon = LINE_ICON[key];
        const on = state.held.includes(key);
        const asked = !on && state.requested.includes(key);
        const needed = key === line && !on;
        const Mark = on ? Check : asked ? Clock3 : Lock;
        return (
          <li key={key} className={`box-border flex flex-col items-center gap-1.5 rounded-lg border border-solid px-2 py-3 text-center ${on ? "border-[#02665e]/25 bg-[#02665e]/[0.06] text-[#02665e]" : needed ? "border-amber-300 bg-amber-50 text-amber-800" : "border-slate-200 bg-slate-50 text-slate-500"}`}>
            <Icon className="h-5 w-5" aria-hidden />
            <span className="text-[13px] font-semibold leading-tight">{LINE_LABEL[key]}</span>
            <span className="inline-flex items-center gap-1 text-[11.5px] font-medium"><Mark className="h-3 w-3" aria-hidden />{on ? "On" : asked ? "Asked" : "Off"}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** A quiet strip above the listing, so the partner can ask before the last step. */
export function LineRequestStrip({ line, state, onChange, offNote = "Fill this in now. You need it on to submit.", askedNote = "Keep filling this in. We will tell you when you can submit.", className = "mb-4" }: { line: SalesLine; state: SalesLineState; onChange: (next: SalesLineState) => void; offNote?: string; askedNote?: string; className?: string }) {
  const request = useLineRequest(line, state, onChange);
  if (request.held) return null;
  return (
    <div className={`${className} box-border flex flex-wrap items-center gap-3 rounded-lg border border-solid border-amber-200 bg-amber-50 px-4 py-3 text-amber-900`}>
      {request.asked ? <Clock3 className="h-5 w-5 shrink-0" aria-hidden /> : <Lock className="h-5 w-5 shrink-0" aria-hidden />}
      <div className="min-w-0 flex-1 text-sm">
        <strong className="block font-semibold">{request.asked ? `NoLSAF is checking your ${LINE_LABEL[line]} request` : `You do not have ${LINE_LABEL[line]} yet`}</strong>
        <span>{request.error || (request.asked ? askedNote : offNote)}</span>
      </div>
      {!request.asked ? (
        <button type="button" disabled={request.busy} onClick={request.ask} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3.5 text-sm font-semibold text-white hover:bg-[#02554e] disabled:opacity-60 [font-family:inherit]">
          {request.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}Ask NoLSAF
        </button>
      ) : null}
    </div>
  );
}
