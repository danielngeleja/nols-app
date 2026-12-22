"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { ErrorNote, Loading, btn } from "@/components/events/admin/ui";
import { apiError } from "./securityApi";

const timestamp = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "short", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
});

export type RecordLink = { kind: "payment" | "inbox" | "disbursement"; id: number };
type History = RecordLink & {
  title: string; status: string; context: string; amount: string;
  entries: Array<{ at: string; title: string; detail: string; focus: boolean }>;
};

export default function TransactionHistory({ incident, target, back }: { incident: string; target: RecordLink; back: () => void }) {
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setHistory(null);
    setError("");
    apiClient.get<History>("/api/admin/security/incidents/" + encodeURIComponent(incident) + "/transaction", { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (data.id !== target.id || data.kind !== target.kind) {
          setError("The linked record changed. Reopen the incident to see the latest evidence.");
          return;
        }
        setHistory(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(apiError(err, "Transaction history could not load."));
      });
    return () => controller.abort();
  }, [incident, target.kind, target.id, version]);
  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <button type="button" className={btn} onClick={back}><ArrowLeft size={15} />Back to incident</button>
      <button type="button" className={btn} disabled={!error && !history} onClick={() => setVersion(v => v + 1)}><RefreshCw size={14} />Refresh</button>
    </div>
    {error ? <ErrorNote>{error}</ErrorNote> : !history ? <Loading>Loading transaction history</Loading> :
      <section className="overflow-hidden rounded-md border border-solid border-neutral-200 text-[13px]">
        <header className="border-0 border-b border-solid border-neutral-200 bg-neutral-50 px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-1">
            <h3 className="m-0 text-base font-bold text-neutral-900">{history.title}</h3>
            <strong className="text-base tabular-nums">{history.amount}</strong>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="break-words text-neutral-600">{history.context.replaceAll("_", " ")}</span>
            <strong className="text-neutral-900">{history.status.replaceAll("_", " ")}</strong>
          </div>
        </header>
        <div className="p-4">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-1">
            <strong>Transaction history ({history.entries.length})</strong>
            <span className="text-xs text-neutral-500">Newest first · Tanzania time</span>
          </div>
          <ol className="m-0 list-none p-0">
            {history.entries.map((row, i) => <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
              {i < history.entries.length - 1 && <span aria-hidden className="absolute bottom-0 left-[5px] top-2 w-px bg-neutral-200" />}
              <span aria-hidden className={"relative mt-1 h-[11px] w-[11px] shrink-0 rounded-full border-2 border-solid " + (row.focus ? "border-teal-700 bg-teal-700" : "border-neutral-300 bg-white")} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
                  <strong className={row.focus ? "text-teal-800" : "text-neutral-800"}>{row.title.replaceAll("_", " ")}</strong>
                  <time dateTime={row.at} className="text-xs tabular-nums text-neutral-500">{timestamp.format(new Date(row.at))} EAT</time>
                </div>
                {row.detail && <p className="m-0 mt-0.5 break-words text-xs leading-5 text-neutral-600">{row.detail.replaceAll("_", " ")}</p>}
              </div>
            </li>)}
          </ol>
        </div>
        <p className="m-0 bg-neutral-50 px-4 py-2.5 text-xs leading-5 text-neutral-600">Only recorded milestones are shown. A security finding does not confirm that money moved.</p>
      </section>}
  </div>;
}
