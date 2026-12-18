"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Loader2, MessageSquareText, RefreshCw, SlidersHorizontal } from "lucide-react";
import { LockedCard, financeFetch, useFinanceData } from "../../expenses/_shared";
import { Card, Empty, Recommendations, SeverityTag, fmtSignalFigure, monthName, type Signal } from "../_ui";
import { GoalsBand } from "../_band";

/**
 * Signals (docs/GOALS_AND_ROUTE.md section 8): risk warnings raised by
 * written rules, each with the figures that raised it. The month in progress
 * is provisional; the latest seal is what was on record. A signal cannot be
 * deleted: it can be acknowledged with a note, and it clears only when its
 * condition stops being true.
 */

type SignalsData = {
  month: string;
  provisional: Signal[];
  sealed: { month: string; evaluated: boolean; signals: Signal[] } | null;
  thresholds: Record<string, number>;
};
type ThresholdsData = {
  values: Record<string, number>;
  defaults: Record<string, number>;
  meta: Record<string, { label: string; unit: string; min: number; max: number }>;
  history: Array<{ by: string | null; at: string; before: Record<string, number> | null; after: Record<string, number> | null; reason: string | null }>;
};

const ghost = "inline-flex h-9 items-center gap-1.5 rounded-md border border-solid border-white/20 bg-transparent px-3.5 text-xs font-semibold text-white no-underline transition hover:bg-white/10 hover:no-underline";
const UNIT: Record<string, string> = { MONTHS: "months", DAYS: "days", PERCENT: "%", TZS: "TZS", COUNT: "", FACTOR: "x", DAY: "" };

export default function SignalsPage() {
  const data = useFinanceData<SignalsData>("/api/admin/goals/signals");
  const thresholds = useFinanceData<ThresholdsData>("/api/admin/goals/thresholds");
  const [acking, setAcking] = useState<string | null>(null);

  if (data.locked) return <LockedCard what="Signals" />;
  const d = data.data;
  const open = d?.provisional ?? [];
  const unacked = open.filter((s) => !s.ack);
  const worst = open[0]?.severity ?? null;

  return (
    <div className="w-full min-w-0 space-y-4">
      <GoalsBand
        eyebrow="Route"
        title="Signals"
        subtitle="Warnings raised by written rules, with the figures that raised them. None is typed in, and none can be deleted."
        actions={<button type="button" onClick={() => { data.reload(); thresholds.reload(); }} className={ghost}><RefreshCw className={`h-3.5 w-3.5 ${data.loading ? "animate-spin" : ""}`} /> Refresh</button>}
        facts={[
          { label: d ? `Raised in ${monthName(d.month, true)}` : "Raised now", value: d ? String(open.length) : "...", detail: "provisional until the month is sealed" },
          { label: "Not acknowledged", value: d ? String(unacked.length) : "...", detail: "need a note on what is being done", tone: unacked.length ? "text-amber-200" : "text-white" },
          { label: "Worst", value: d ? (worst ? worst.charAt(0) + worst.slice(1).toLowerCase() : "None") : "...", detail: "severity of the top signal", tone: worst === "CRITICAL" || worst === "HIGH" ? "text-rose-300" : "text-white" },
          { label: "Latest seal", value: d ? (d.sealed ? monthName(d.sealed.month, true) : "None") : "...", detail: d?.sealed ? `${d.sealed.signals.length} signal${d.sealed.signals.length === 1 ? "" : "s"} on record` : "seal a month to put signals on record" },
        ]}
      />

      {data.error ? <p className="m-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{data.error}</p> : null}

      <Card title={d ? `${monthName(d.month)}, so far` : "This month, so far"} note="Judged on the month still running, so a signal can still clear before the seal. Worst first.">
        {!d ? (
          <div className="space-y-2 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-md bg-slate-100" />)}</div>
        ) : open.length === 0 ? (
          <AllClear text="No rule is raised. Nothing to act on this month." />
        ) : (
          <>
            <div className="hidden grid-cols-[6.5rem_minmax(0,1fr)_18rem_12rem] gap-4 border-0 border-b border-solid border-slate-200 bg-slate-50 px-5 py-2.5 text-[11.5px] font-semibold text-slate-500 lg:grid">
              <span>Severity</span><span>Signal</span><span>Figures that raised it</span><span>Response</span>
            </div>
            <ul className="m-0 list-none p-0">
              {open.map((s) => (
                <SignalRow key={s.key} signal={s} acking={acking === s.key} onAck={() => setAcking(acking === s.key ? null : s.key)} onDone={() => { setAcking(null); data.reload(); }} />
              ))}
            </ul>
          </>
        )}
      </Card>

      {d?.sealed ? (
        <Card title={`On record at the ${monthName(d.sealed.month)} seal`} note="Frozen with the seal. This is what the pack prints.">
          {!d.sealed.evaluated ? (
            <Empty title="Sealed before signals existed" detail="This month was sealed before the signal rules were added, so no signals are on its record." />
          ) : d.sealed.signals.length === 0 ? (
            <AllClear text="No signal was raised by that month." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] table-fixed border-collapse text-left text-[13px]">
                <colgroup><col className="w-[7.5rem]" /><col /><col className="w-[40%]" /></colgroup>
                <thead>
                  <tr className="bg-slate-50 text-[11.5px] text-slate-500">
                    <th className={th + " pl-5"}>Severity</th>
                    <th className={th}>Signal</th>
                    <th className={th + " pr-5"}>Recommended</th>
                  </tr>
                </thead>
                <tbody>
                  {d.sealed.signals.map((s) => (
                    <tr key={s.key} className="border-0 border-b border-solid border-slate-100 align-top last:border-b-0">
                      <td className="py-3 pl-5 pr-3"><SeverityTag severity={s.severity} /></td>
                      <td className="min-w-0 px-3 py-3">
                        <p className="m-0 font-semibold text-slate-900">{s.title}</p>
                        <p className="m-0 mt-0.5 text-[12px] text-slate-500">{s.rule}</p>
                      </td>
                      <td className="min-w-0 py-3 pl-3 pr-5 text-[12px] text-slate-600">
                        {s.recommendations?.length ? <div className="-mt-3"><Recommendations items={s.recommendations} /></div> : <span className="text-slate-400">No rule applies</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      <ThresholdsCard data={thresholds} onSaved={() => { thresholds.reload(); data.reload(); }} />
    </div>
  );
}

function SignalRow({ signal: s, acking, onAck, onDone }: { signal: Signal; acking: boolean; onAck: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await financeFetch("/api/admin/goals/signals/ack", { method: "POST", body: JSON.stringify({ key: s.key, note }) });
      setNote("");
      onDone();
    } catch (err: any) {
      setError(err?.message || "Not saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="border-0 border-b border-solid border-slate-100 last:border-b-0">
      <div className="grid gap-3 px-5 py-4 lg:grid-cols-[6.5rem_minmax(0,1fr)_18rem_12rem] lg:gap-4">
        <div className="flex items-start lg:pt-0.5"><SeverityTag severity={s.severity} /></div>

        <div className="min-w-0">
          <p className="m-0 font-semibold leading-snug text-slate-900">{s.title}</p>
          <p className="m-0 mt-1 text-[12.5px] leading-relaxed text-slate-600">{s.detail}</p>
          <p className="m-0 mt-1.5 text-[11.5px] text-slate-400">{s.rule}{s.since ? ` · raised since ${monthName(s.since, true)}` : ""}</p>
        </div>

        <div className="min-w-0">
          {s.figures.length ? (
            <dl className="m-0 overflow-hidden rounded-md border border-solid border-slate-200">
              {s.figures.map((f, i) => (
                <div key={f.label} className={`flex items-baseline justify-between gap-3 px-3 py-1.5 ${i ? "border-0 border-t border-solid border-slate-100" : ""}`}>
                  <dt className="min-w-0 truncate text-[11.5px] text-slate-500">{f.label}</dt>
                  <dd className="m-0 shrink-0 text-[12.5px] font-semibold tabular-nums text-slate-900">{fmtSignalFigure(f)}</dd>
                </div>
              ))}
            </dl>
          ) : <p className="m-0 text-[12px] text-slate-400">No figures</p>}
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          {s.ack ? (
            <p className="m-0 inline-flex items-center gap-1.5 text-[12px] font-semibold text-sky-800"><MessageSquareText className="h-3.5 w-3.5" /> Acknowledged</p>
          ) : (
            <p className="m-0 inline-flex items-center gap-1.5 text-[12px] font-semibold text-amber-700"><span className="h-1.5 w-1.5 rounded-[1px] bg-amber-500" aria-hidden /> Needs a note</p>
          )}
          <div className="flex gap-1.5">
            {!s.ack ? (
              <button type="button" onClick={onAck} aria-expanded={acking} className={`inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-md border border-solid px-2 text-[12px] font-semibold [font-family:inherit] ${acking ? "border-[#02665e] bg-[#02665e]/[0.06] text-[#02665e]" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
                Note
              </button>
            ) : null}
            <Link href={s.href} className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-md bg-[#02665e] px-2 text-[12px] font-semibold text-white no-underline hover:bg-[#014d47] hover:no-underline">Act <ArrowRight className="h-3.5 w-3.5" /></Link>
          </div>
        </div>
      </div>

      {s.recommendations?.length || s.ack || acking ? (
        <div className="space-y-2 px-5 pb-4 lg:pl-[calc(1.25rem+6.5rem+1rem)]">
          {s.recommendations?.length ? <div className="-mt-3"><Recommendations items={s.recommendations} /></div> : null}
          {s.ack ? (
            <p className="m-0 flex items-start gap-2 rounded-md border border-solid border-sky-100 bg-sky-50/70 px-3 py-2 text-[12px] text-sky-900">
              <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span><b>{s.ack.by ?? "Admin"}</b>, {monthName(s.ack.month, true)}: {s.ack.note}</span>
            </p>
          ) : null}
          {acking ? (
            <div className="rounded-md border border-solid border-slate-200 bg-slate-50/70 p-3">
              <span className="mb-1.5 block text-[12px] font-semibold text-slate-700">What is being done about it</span>
              <div className="flex flex-wrap items-center gap-2">
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. Reviewing the two largest cost lines this week" className={`${input} min-w-[14rem] flex-1`} />
                <button type="button" onClick={onAck} className="inline-flex h-10 items-center rounded-md border border-solid border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
                <button type="button" onClick={() => void save()} disabled={busy || note.trim().length < 3} className={primaryBtn}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Save note</button>
              </div>
              {error ? <p className="m-0 mt-2 text-xs text-rose-700">{error}</p> : null}
              <p className="m-0 mt-2 text-[11.5px] text-slate-500">The note holds while the signal stays raised. If it clears and comes back, it needs a new note.</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function ThresholdsCard({ data, onSaved }: { data: ReturnType<typeof useFinanceData<ThresholdsData>>; onSaved: () => void }) {
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = data.data;
  const changed = t ? Object.entries(edit).filter(([k, v]) => v !== "" && Number(v) !== t.values[k]) : [];

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await financeFetch("/api/admin/goals/thresholds", { method: "POST", body: JSON.stringify({ values: Object.fromEntries(changed.map(([k, v]) => [k, Number(v)])), reason }) });
      setEdit({});
      setReason("");
      onSaved();
    } catch (err: any) {
      setError(err?.message || "Not saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Thresholds" note="Where each rule draws its line. Every change needs a reason and is kept in the audit log." action={<SlidersHorizontal className="h-4 w-4 text-slate-400" />}>
      {!t ? <div className="m-5 h-32 animate-pulse rounded-md bg-slate-100" /> : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-left text-[13px]">
              <colgroup><col /><col className="w-[13rem]" /><col className="w-[8rem]" /><col className="w-[10rem]" /></colgroup>
              <thead>
                <tr className="bg-slate-50 text-[11.5px] text-slate-500">
                  <th className={th + " pl-5"}>Rule</th>
                  <th className={th}>Line</th>
                  <th className={th + " text-right"}>Default</th>
                  <th className={th + " pr-5 text-right"}>Allowed</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(t.meta).map(([k, m]) => {
                  const current = edit[k] ?? String(t.values[k]);
                  const isChanged = edit[k] !== undefined && edit[k] !== "" && Number(edit[k]) !== t.values[k];
                  const custom = t.values[k] !== t.defaults[k];
                  return (
                    <tr key={k} className={`border-0 border-b border-solid border-slate-100 ${isChanged ? "bg-amber-50/50" : ""}`}>
                      <td className="min-w-0 py-2.5 pl-5 pr-3">
                        <p className="m-0 truncate font-medium text-slate-800">{m.label}</p>
                        {custom ? <p className="m-0 mt-0.5 text-[11px] text-slate-400">changed from the default</p> : null}
                      </td>
                      <td className="px-3 py-2">
                        <div className="relative">
                          <input
                            value={current}
                            onChange={(e) => setEdit((cur) => ({ ...cur, [k]: e.target.value.replace(/[^\d.]/g, "") }))}
                            inputMode="decimal"
                            aria-label={m.label}
                            className={`${input} h-9 pr-16 tabular-nums ${isChanged ? "border-amber-400" : ""}`}
                          />
                          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11.5px] font-semibold text-slate-400">{UNIT[m.unit] ?? ""}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">{t.defaults[k]}</td>
                      <td className="py-2.5 pl-3 pr-5 text-right tabular-nums text-slate-500">{m.min} to {m.max}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {changed.length ? (
            <div className="flex flex-wrap items-center gap-2 border-0 border-t border-solid border-slate-200 bg-slate-50/70 px-5 py-3">
              <span className="text-[12px] font-semibold text-amber-800">{changed.length} change{changed.length === 1 ? "" : "s"}</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why the change" className={`${input} min-w-[14rem] flex-1`} />
              <button type="button" onClick={() => setEdit({})} className="inline-flex h-10 items-center rounded-md border border-solid border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="button" onClick={() => void save()} disabled={busy || reason.trim().length < 3} className={primaryBtn}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Save</button>
            </div>
          ) : null}
          {error ? <p className="mx-5 my-3 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p> : null}

          {t.history.length ? (
            <details className="border-0 border-t border-solid border-slate-100">
              <summary className="cursor-pointer px-5 py-3 text-[12px] font-semibold text-slate-600">Change history ({t.history.length})</summary>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] table-fixed border-collapse text-left text-[12px]">
                  <colgroup><col className="w-[9rem]" /><col className="w-[10rem]" /><col /><col className="w-[30%]" /></colgroup>
                  <thead>
                    <tr className="bg-slate-50 text-[11.5px] text-slate-500">
                      <th className={th + " pl-5"}>When (EAT)</th><th className={th}>By</th><th className={th}>Change</th><th className={th + " pr-5"}>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.history.map((h, i) => {
                      const diff = Object.keys(h.after ?? {}).filter((k) => h.before?.[k] !== h.after?.[k]);
                      return (
                        <tr key={i} className="border-0 border-b border-solid border-slate-100 align-top last:border-b-0">
                          <td className="py-2.5 pl-5 pr-3 tabular-nums text-slate-600">{new Date(h.at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" })}</td>
                          <td className="px-3 py-2.5 font-medium text-slate-800">{h.by ?? "Admin"}</td>
                          <td className="px-3 py-2.5 text-slate-700">{diff.length ? diff.map((k) => <span key={k} className="block">{t.meta[k]?.label ?? k}: <span className="tabular-nums">{h.before?.[k]}</span> to <b className="tabular-nums">{h.after?.[k]}</b></span>) : "No change"}</td>
                          <td className="py-2.5 pl-3 pr-5 text-slate-500">{h.reason ?? ""}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </details>
          ) : null}
        </>
      )}
    </Card>
  );
}

const th = "border-0 border-b border-solid border-slate-200 px-3 py-2.5 font-semibold";
const input = "box-border h-10 w-full min-w-0 rounded-md border border-solid border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition-colors [font-family:inherit] placeholder:text-slate-400 hover:border-slate-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15";
const primaryBtn = "inline-flex h-10 items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-xs font-semibold text-white hover:bg-[#014d47] disabled:cursor-not-allowed disabled:opacity-50";

function AllClear({ text }: { text: string }) {
  return (
    <p className="m-0 flex items-center gap-2.5 px-5 py-5 text-[13px] text-emerald-800">
      <span className="grid h-7 w-7 place-items-center rounded-[4px] bg-emerald-50 ring-1 ring-inset ring-emerald-200"><CheckCircle2 className="h-4 w-4" /></span>
      {text}
    </p>
  );
}
