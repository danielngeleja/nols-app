"use client";

/**
 * A frozen booking, for the tenant and the landlord: what was reported (when
 * this side may know), this side's one chance to answer, and by when NoLSAF
 * aims to decide. The server decides who may answer and what is shown.
 */
import { useState } from "react";
import { CheckCircle2, Loader2, Lock } from "lucide-react";
import apiClient from "@/lib/apiClient";

export type DisputeView = {
  label: string | null;
  mine: boolean;
  canReply: boolean;
  replyBy: string | null;
  replied: { text: string; at: string } | null;
  decideBy: string;
};

const inEat = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("en-GB", { ...options, timeZone: "Africa/Dar_es_Salaam" });
const day = (iso: string) => inEat(iso, { weekday: "short", day: "numeric", month: "short" });

export default function DisputeCard({ dispute, url, onChanged }: { dispute: DisputeView; url: string; onChanged: () => Promise<void> | void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const now = Date.now();
  const late = now >= new Date(dispute.decideBy).getTime();
  const inTime = dispute.replyBy ? now < new Date(dispute.replyBy).getTime() : false;

  const send = async () => {
    setBusy(true);
    setError("");
    try {
      await apiClient.post(url, { text: text.trim() });
      await onChanged();
    } catch (requestError: any) {
      setError(requestError?.response?.data?.error || "Could not send your answer. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Problem under review" className="rounded-xl border border-solid border-amber-300 bg-amber-50/50 p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-900"><Lock className="size-4" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 text-[15px] font-bold text-slate-950">{dispute.label ?? "A problem is under review"}</h3>
          <p className="m-0 mt-0.5 text-[13px] text-slate-700">
            {dispute.mine ? "You reported this. " : ""}{late ? "NoLSAF is late with this decision and has been reminded." : `NoLSAF aims to decide by ${day(dispute.decideBy)}.`}
          </p>
        </div>
      </div>

      {dispute.canReply ? (
        <div className="mt-3">
          <label htmlFor="dispute-reply" className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px] font-semibold text-slate-900">Your side of it
            {dispute.replyBy ? <span className={`font-semibold ${inTime ? "text-amber-900" : "text-red-700"}`}>{inTime ? `Answer by ${inEat(dispute.replyBy, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} EAT` : "Answer now. NoLSAF can decide at any time."}</span> : null}
          </label>
          <textarea id="dispute-reply" value={text} onChange={(event) => setText(event.target.value)} maxLength={1000} rows={3} placeholder="Say what happened"
            className="mt-1.5 box-border min-h-20 w-full resize-y rounded-lg border border-solid border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#02665e] [font-family:inherit]" />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" disabled={busy || text.trim().length < 10} onClick={() => void send()}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border-0 bg-[#02665e] px-3.5 text-sm font-semibold text-white hover:bg-[#014e47] disabled:cursor-default disabled:opacity-50 [font-family:inherit]">
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}Send to NoLSAF
            </button>
            <p className="m-0 min-w-0 flex-1 basis-48 text-xs text-slate-700">Only NoLSAF reads it. You can answer once. Add photos as proof under Condition photos.</p>
          </div>
          {error ? <p role="alert" className="m-0 mt-2 text-[13px] font-medium text-red-700">{error}</p> : null}
        </div>
      ) : dispute.replied ? (
        <div className="mt-3 rounded-lg bg-white px-3 py-2.5">
          <p className="m-0 flex items-center gap-1.5 text-[13px] font-semibold text-[#02665e]"><CheckCircle2 className="size-4 shrink-0" aria-hidden />You answered on {day(dispute.replied.at)}</p>
          <p className="m-0 mt-1 whitespace-pre-wrap break-words text-[13px] text-slate-700">{dispute.replied.text}</p>
        </div>
      ) : null}
    </section>
  );
}
