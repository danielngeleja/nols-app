"use client";

import { useState } from "react";
import { FileCheck2, Loader2, Plus } from "lucide-react";
import { DateField, LockedCard, eatTodayIso, fieldClass, financeFetch, sectionLabel, useFinanceData } from "../../expenses/_shared";
import { Card, Empty, fmt } from "../_ui";
import { GoalsBand } from "../_band";

/**
 * Declared facts: what the platform cannot see for itself (cash in the bank,
 * the valuation multiple range), entered with evidence. Never edited; a newer
 * declaration supersedes the last. Everything that uses one is labelled
 * "Declared".
 */

type Fact = { kind: "CASH" | "VALUATION_MULTIPLE"; value: number | null; low: number | null; high: number | null; asOf: string; evidence: string; reason: string; createdAt: string };
const KIND = {
  CASH: { label: "Cash in bank and wallets", help: "The total NoLSAF holds across bank accounts and mobile wallets on the date, from the statements. Runway is computed from it." },
  VALUATION_MULTIPLE: { label: "Valuation multiple range", help: "The revenue multiple range to value NoLSAF with, e.g. 5 to 10, from an adviser or comparable deals. Valuation is always shown as a range." },
} as const;
const darkButton = "inline-flex h-9 items-center gap-1.5 rounded-lg border-0 bg-[#0b2420] px-3.5 text-xs font-semibold text-white hover:bg-[#12342f] disabled:opacity-50";
const num = (s: string) => Number(s.replace(/,/g, ""));

export default function FactsPage() {
  const facts = useFinanceData<{ items: Fact[] }>("/api/admin/goals/facts");
  const [kind, setKind] = useState<Fact["kind"]>("CASH");
  const [value, setValue] = useState("");
  const [low, setLow] = useState("");
  const [high, setHigh] = useState("");
  const [asOf, setAsOf] = useState(eatTodayIso());
  const [evidence, setEvidence] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (facts.locked) return <LockedCard what="Declared facts" />;
  const latest = (k: Fact["kind"]) => facts.data?.items.find((f) => f.kind === k) ?? null;
  const ready = evidence.trim().length >= 3 && reason.trim().length >= 3 && Boolean(asOf) && (kind === "CASH" ? value !== "" && num(value) >= 0 : low !== "" && high !== "" && num(low) > 0 && num(high) >= num(low));

  async function save() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await financeFetch("/api/admin/goals/facts", { method: "POST", body: JSON.stringify(kind === "CASH" ? { kind, value: num(value), asOf, evidence, reason } : { kind, low: num(low), high: num(high), asOf, evidence, reason }) });
      setValue(""); setLow(""); setHigh(""); setEvidence(""); setReason("");
      setDone("Declared. It is used from the next figures read.");
      facts.reload();
    } catch (err: any) {
      setError(err?.message || "Not saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full min-w-0 space-y-4">
      <GoalsBand
        eyebrow="Record"
        title="Declared facts"
        subtitle="The few figures the books cannot see. Each one needs its evidence and is never edited: a newer declaration takes over."
        facts={[
          { label: "Cash", value: latest("CASH") ? fmt(latest("CASH")!.value, "TZS") : "Missing", detail: latest("CASH") ? `as of ${latest("CASH")!.asOf.slice(0, 10)}` : "runway cannot be computed", tone: latest("CASH") ? "text-white" : "text-rose-200" },
          { label: "Valuation multiple", value: latest("VALUATION_MULTIPLE") ? `${latest("VALUATION_MULTIPLE")!.low} to ${latest("VALUATION_MULTIPLE")!.high}x` : "Missing", detail: latest("VALUATION_MULTIPLE") ? `as of ${latest("VALUATION_MULTIPLE")!.asOf.slice(0, 10)}` : "no valuation range shown" },
        ]}
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <Card title="Declare a fact" note="Recorded in the audit log with your name.">
          <div className="space-y-4 p-5">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-neutral-100 p-0.5" role="group" aria-label="Kind of fact">
              {(Object.keys(KIND) as Array<Fact["kind"]>).map((k) => (
                <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k} className={`h-9 rounded-md border-0 px-2 text-xs font-semibold ${kind === k ? "bg-white text-neutral-900 shadow-sm" : "bg-transparent text-neutral-500"}`}>{k === "CASH" ? "Cash" : "Valuation multiple"}</button>
              ))}
            </div>
            <p className="m-0 text-xs leading-relaxed text-neutral-500">{KIND[kind].help}</p>
            {kind === "CASH" ? (
              <label className="block">
                <span className={sectionLabel}>Balance (TZS)</span>
                <input value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.,]/g, ""))} inputMode="decimal" placeholder="0" className={`${fieldClass} mt-2 tabular-nums`} />
                {value ? <span className="mt-1 block text-[11px] text-neutral-500">{fmt(num(value), "TZS", true)}</span> : null}
              </label>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className={sectionLabel}>Low</span><input value={low} onChange={(e) => setLow(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="5" className={`${fieldClass} mt-2 tabular-nums`} /></label>
                <label className="block"><span className={sectionLabel}>High</span><input value={high} onChange={(e) => setHigh(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="10" className={`${fieldClass} mt-2 tabular-nums`} /></label>
              </div>
            )}
            <div>
              <span className={sectionLabel}>True on</span>
              <DateField value={asOf} onChange={setAsOf} max={eatTodayIso()} ariaLabel="Date the fact is true on" className="mt-2 h-10 rounded-lg border border-solid border-neutral-300 bg-white" />
            </div>
            <label className="block">
              <span className={sectionLabel}>Evidence</span>
              <input value={evidence} onChange={(e) => setEvidence(e.target.value)} maxLength={200} placeholder={kind === "CASH" ? "e.g. CRDB and M-Pesa statements, 30 Nov" : "e.g. Adviser memo, Nov 2026"} className={`${fieldClass} mt-2`} />
            </label>
            <label className="block">
              <span className={sectionLabel}>Reason</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Month-end position" className={`${fieldClass} mt-2`} />
            </label>
            {error ? <p className="m-0 rounded-lg border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p> : null}
            {done ? <p className="m-0 rounded-lg border border-solid border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{done}</p> : null}
            <div className="flex justify-end">
              <button type="button" onClick={() => void save()} disabled={!ready || busy} className={darkButton}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Declare</button>
            </div>
          </div>
        </Card>

        <Card title="Every declaration" note="Newest first. The newest of each kind on or before a month's end is the one used.">
          {!facts.data ? <div className="space-y-3 p-5">{[0, 1].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-neutral-100" />)}</div> : facts.data.items.length === 0 ? (
            <Empty title="Nothing declared yet" detail="Declare the cash position so runway can be computed." />
          ) : (
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0">
              {facts.data.items.map((f, i) => (
                <li key={`${f.createdAt}-${i}`} className="flex items-start gap-3 px-5 py-3">
                  <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                  <div className="min-w-0 flex-1">
                    <p className="m-0 text-xs font-semibold text-neutral-900">{KIND[f.kind]?.label ?? f.kind}</p>
                    <p className="m-0 mt-0.5 text-[11px] text-neutral-500">True on {f.asOf.slice(0, 10)} · {f.evidence}</p>
                    <p className="m-0 mt-0.5 text-[11px] text-neutral-400">{f.reason}</p>
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-neutral-900">{f.kind === "CASH" ? fmt(f.value, "TZS") : `${f.low} to ${f.high}x`}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
