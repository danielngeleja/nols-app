"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarCheck2, Eye, History, Loader2, Lock, Printer, ShieldCheck, X } from "lucide-react";
import { LockedCard, MonthField, fieldClass, financeFetch, sectionLabel, useFinanceData } from "../../expenses/_shared";
import { BasisTag, Card, Empty, fmt, fmtValue, monthName, type MetricDef, type Snapshot } from "../_ui";
import { GoalsBand } from "../_band";

/**
 * Months: seal a closed month so its figures, goals and facts are frozen with
 * a hash, then print its pack. Months are sealed in order and never change.
 */

type Months = {
  seals: Array<{ month: string; hash: string; reason: string; sealedAt: string; revenue: number | null; net: number | null }>;
  next: { month: string; blocker: string | null };
};

const darkButton = "inline-flex h-9 items-center gap-1.5 rounded-lg border-0 bg-[#0b2420] px-3.5 text-xs font-semibold text-white no-underline hover:bg-[#12342f] hover:no-underline disabled:opacity-50";
const lightButton = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-solid border-neutral-300 bg-white px-3 text-xs font-semibold text-neutral-700 no-underline hover:bg-neutral-50 hover:no-underline disabled:opacity-40";

export default function MonthsPage() {
  const months = useFinanceData<Months>("/api/admin/goals/months");
  const catalogue = useFinanceData<{ metrics: MetricDef[] }>("/api/admin/goals/catalogue");
  const [preview, setPreview] = useState<string | null>(null);
  if (months.locked) return <LockedCard what="Months" />;
  const d = months.data;

  return (
    <div className="w-full min-w-0 space-y-4">
      <GoalsBand
        eyebrow="Record"
        title="Months and packs"
        subtitle="Sealing freezes a closed month: every figure with its basis, the goals in force and the facts used, under a SHA-256 hash. A sealed month never changes."
        facts={[
          { label: "Sealed months", value: d ? String(d.seals.length) : "...", detail: d?.seals[0] ? `latest ${monthName(d.seals[0].month, true)}` : "none yet" },
          { label: "Next to seal", value: d ? monthName(d.next.month, true) : "...", detail: d ? (d.next.blocker ? "not yet" : "ready now") : "" },
        ]}
      />

      {d ? (
        <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-solid border-neutral-200 bg-white px-5 py-4 shadow-sm">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${d.next.blocker ? "bg-neutral-100 text-neutral-500" : "bg-amber-100 text-amber-800"}`}><CalendarCheck2 className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="m-0 text-sm font-bold text-neutral-900">{monthName(d.next.month)}</p>
            <p className="m-0 mt-0.5 text-xs text-neutral-500">{d.next.blocker ?? "Ready to seal. Check the draft first: once sealed, nothing in it can change."}</p>
          </div>
          <button type="button" onClick={() => setPreview(d.next.month)} className={d.next.blocker ? lightButton : darkButton}><Eye className="h-3.5 w-3.5" /> {d.next.blocker ? "See the draft" : "Check and seal"}</button>
        </section>
      ) : null}

      <Card title="Sealed months" note="Newest first. The pack prints from the seal, so a reprint is the same document.">
        {!d ? <div className="space-y-3 p-5">{[0, 1].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-neutral-100" />)}</div> : d.seals.length === 0 ? (
          <Empty title="Nothing sealed yet" detail="Seal the last closed month to start NoLSAF's record. Goals are measured from seals." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead>
                <tr className="text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-400">
                  <th className="px-5 py-2.5 font-semibold">Month</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Revenue</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Net</th>
                  <th className="px-3 py-2.5 font-semibold">Sealed</th>
                  <th className="px-5 py-2.5 text-right font-semibold"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {d.seals.map((s) => (
                  <tr key={s.month} className="border-0 border-t border-solid border-neutral-100">
                    <td className="px-5 py-3">
                      <span className="flex items-center gap-2 font-semibold text-neutral-900"><Lock className="h-3.5 w-3.5 text-[#02665e]" /> {monthName(s.month)}</span>
                      <span className="mt-0.5 block font-mono text-[10px] text-neutral-400" title={s.hash}>{s.hash.slice(0, 16)}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-neutral-800">{fmt(s.revenue, "TZS")}</td>
                    <td className={`whitespace-nowrap px-3 py-3 text-right tabular-nums ${s.net != null && s.net < 0 ? "text-rose-700" : "text-neutral-800"}`}>{fmt(s.net, "TZS")}</td>
                    <td className="px-3 py-3 text-xs text-neutral-600">
                      {new Date(s.sealedAt).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT
                      <span className="block truncate text-[11px] text-neutral-400">{s.reason}</span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-right">
                      <button type="button" onClick={() => setPreview(s.month)} className={`${lightButton} mr-1.5`}><Eye className="h-3.5 w-3.5" /> View</button>
                      <Link href={`/admin/goals/pack/${s.month}`} target="_blank" className={darkButton}><Printer className="h-3.5 w-3.5" /> Pack</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ReconstructionCard onBuilt={months.reload} />

      {preview ? <MonthDialog month={preview} metrics={catalogue.data?.metrics ?? []} onClose={() => setPreview(null)} onSealed={() => { setPreview(null); months.reload(); }} /> : null}
    </div>
  );
}

function MonthDialog({ month, metrics, onClose, onSealed }: { month: string; metrics: MetricDef[]; onClose: () => void; onSealed: () => void }) {
  const view = useFinanceData<{ sealed: boolean; blocker?: string | null; hash?: string; snapshot: Snapshot }>(`/api/admin/goals/months/${month}`);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = view.data?.snapshot;
  const groups = [...new Set(metrics.map((m) => m.group))];

  async function seal() {
    setBusy(true);
    setError(null);
    try {
      await financeFetch(`/api/admin/goals/months/${month}/seal`, { method: "POST", body: JSON.stringify({ reason }) });
      onSealed();
    } catch (err: any) {
      setError(err?.message || "The month was not sealed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={monthName(month)} onClick={() => !busy && onClose()}>
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-start gap-3 border-0 border-b border-solid border-neutral-200 px-5 py-4">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#0b2420] text-emerald-300">{view.data?.sealed ? <Lock className="h-4 w-4" /> : <CalendarCheck2 className="h-4 w-4" />}</span>
          <div className="min-w-0 flex-1">
            <p className="m-0 text-sm font-bold text-neutral-900">{monthName(month)} {view.data ? (view.data.sealed ? "(sealed)" : "(draft)") : ""}</p>
            <p className="m-0 mt-0.5 text-xs text-neutral-500">{view.data?.sealed ? `Hash ${view.data.hash?.slice(0, 24)}...` : "Computed from the books just now. These are the figures a seal would freeze."}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border-0 bg-transparent text-neutral-500 hover:bg-neutral-100 disabled:opacity-40"><X className="h-4 w-4" /></button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {view.loading || !s ? (
            <p className="m-0 flex items-center gap-2 py-10 text-sm text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" /> {view.error ?? "Reading the books for the month..."}</p>
          ) : (
            <>
              {s.figures.quality.length ? (
                <ul className="m-0 list-none space-y-1.5 rounded-xl border border-solid border-amber-200 bg-amber-50/70 p-3">
                  {s.figures.quality.map((q) => <li key={q.key} className="flex items-start gap-2 text-xs text-amber-900"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{q.detail}</li>)}
                </ul>
              ) : null}

              {groups.map((g) => (
                <section key={g}>
                  <p className={sectionLabel}>{g}</p>
                  <dl className="m-0 mt-2 divide-y divide-neutral-100 rounded-xl border border-solid border-neutral-200">
                    {metrics.filter((m) => m.group === g).map((m) => {
                      const v = s.figures.values[m.key];
                      return (
                        <div key={m.key} className="flex items-center gap-3 px-3 py-2">
                          <dt className="min-w-0 flex-1 truncate text-xs text-neutral-700" title={m.formula}>{m.label}</dt>
                          {v ? <BasisTag basis={v.basis} /> : null}
                          <dd className="m-0 w-44 shrink-0 text-right text-xs font-semibold tabular-nums text-neutral-900">{fmtValue(v, m.unit, true)}</dd>
                        </div>
                      );
                    })}
                  </dl>
                </section>
              ))}

              {s.restatements.length ? (
                <section>
                  <p className={sectionLabel}>Restatements of {monthName(s.restatements[0].month)}</p>
                  <p className="m-0 mt-1 text-xs text-neutral-500">Changes recorded after that month was sealed. Its seal stays as it was; the difference is reported here.</p>
                  <ul className="m-0 mt-2 list-none divide-y divide-neutral-100 rounded-xl border border-solid border-neutral-200 p-0">
                    {s.restatements.map((r) => (
                      <li key={r.key} className="flex items-center gap-3 px-3 py-2 text-xs">
                        <span className="min-w-0 flex-1 text-neutral-700">{r.label}</span>
                        <span className="tabular-nums text-neutral-500">{fmt(r.sealed, "TZS", true)} to {fmt(r.now, "TZS", true)}</span>
                        <b className={`w-28 text-right tabular-nums ${r.difference < 0 ? "text-rose-700" : "text-emerald-700"}`}>{r.difference > 0 ? "+" : ""}{fmt(r.difference, "TZS", true)}</b>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {s.goals.length ? (
                <section>
                  <p className={sectionLabel}>Goals in force</p>
                  <ul className="m-0 mt-2 list-none divide-y divide-neutral-100 rounded-xl border border-solid border-neutral-200 p-0">
                    {s.goals.map((g) => (
                      <li key={g.ref} className="flex items-center gap-3 px-3 py-2 text-xs">
                        <span className="min-w-0 flex-1 truncate text-neutral-800">{g.title}</span>
                        <span className="tabular-nums text-neutral-500">{fmt(g.actual, g.unit)} of {fmt(g.target, g.unit)}</span>
                        {g.deadlineMonth === month ? <b className={g.reached ? "text-emerald-700" : "text-rose-700"}>{g.reached ? "Met" : "Missed"} on seal</b> : null}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </>
          )}
        </div>

        {view.data && !view.data.sealed ? (
          <div className="shrink-0 space-y-2 border-0 border-t border-solid border-neutral-200 px-5 py-3">
            {view.data.blocker ? (
              <p className="m-0 text-xs text-neutral-600">{view.data.blocker}</p>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <label className="block min-w-0 flex-1">
                  <span className={sectionLabel}>Reason</span>
                  <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Month closed, statements and bills recorded" className={`${fieldClass} mt-2`} />
                </label>
                <button type="button" onClick={() => void seal()} disabled={busy || reason.trim().length < 3} className={darkButton}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />} Seal {monthName(month, true)}</button>
              </div>
            )}
            {error ? <p className="m-0 rounded-lg border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

type Reconstructions = {
  window: { latest: string; earliest: string };
  maxMonths: number;
  firstSeal: string | null;
  items: Array<{ month: string; hash: string; reason: string; builtAt: string; builtBy: string | null; superseded: boolean; revenue: number | null; net: number | null; bookings: number | null }>;
};

/**
 * Reconstructed history: past months rebuilt from today's books so forecasts,
 * trends and the accuracy backtest can start now. Only months before the first
 * real seal; built once; always labelled; never a seal.
 */
function ReconstructionCard({ onBuilt }: { onBuilt: () => void }) {
  const data = useFinanceData<Reconstructions>("/api/admin/goals/reconstructions");
  const [from, setFrom] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (data.locked) return null;
  const d = data.data;
  const built = new Set((d?.items ?? []).map((i) => i.month));
  const count = (() => {
    if (!d || !from || from > d.window.latest || from < d.window.earliest) return 0;
    let n = 0;
    for (let m = from; m <= d.window.latest; ) {
      if (!built.has(m)) n += 1;
      const [y, mo] = m.split("-").map(Number);
      m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
    }
    return n;
  })();
  const outOfRange = Boolean(d && from && (from > d.window.latest || from < d.window.earliest));

  async function build() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await financeFetch<{ built: number; from: string; to: string }>("/api/admin/goals/reconstructions", { method: "POST", body: JSON.stringify({ from, reason }) });
      setDone(`Rebuilt ${res.built} month${res.built === 1 ? "" : "s"}, ${monthName(res.from, true)} to ${monthName(res.to, true)}.`);
      setFrom("");
      setReason("");
      data.reload();
      onBuilt();
    } catch (err: any) {
      setError(err?.message || "The months were not rebuilt.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Reconstructed history" note="Past months rebuilt from today's books, so forecasts and the accuracy backtest can start without waiting for four seals. They are never seals." action={<History className="h-4 w-4 text-slate-400" />}>
      {!d ? <div className="m-5 h-20 animate-pulse rounded-md bg-slate-100" /> : (
        <div className="divide-y divide-slate-100">
          <div className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
            <ul className="m-0 list-none space-y-1.5 p-0 text-[12.5px] leading-relaxed text-slate-600">
              <li><b className="text-slate-800">Only before the first real seal.</b> {d.firstSeal ? `The first seal is ${monthName(d.firstSeal)}, so months up to ${monthName(d.window.latest)} can be rebuilt.` : `With no seal yet, ${monthName(d.window.latest)} is the latest; last month is kept for the first real seal.`}</li>
              <li><b className="text-slate-800">Used for</b> forecasts, route status, trends and the backtest. <b className="text-slate-800">Never for</b> milestones, goal baselines or settling a goal.</li>
              <li><b className="text-slate-800">Today-only counts are left blank</b> (properties on sale, partner-onboarded), because today&apos;s count is not that month&apos;s.</li>
              <li><b className="text-slate-800">Built once</b> with a hash and recorded in the audit log, like a seal. Up to {d.maxMonths} months back, to {monthName(d.window.earliest)}.</li>
            </ul>
            <div className="rounded-md border border-solid border-slate-200 bg-slate-50/60 p-4">
              <div className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
                <div>
                  <span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Rebuild from</span>
                  <MonthField value={from} onChange={setFrom} max={d.window.latest} ariaLabel="First month to rebuild" className="h-10 rounded-md border border-solid border-slate-300 bg-white" />
                </div>
                <label className="block min-w-0">
                  <span className="mb-1.5 block text-[12px] font-semibold text-slate-700">Reason</span>
                  <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Start forecasts at launch" className={fieldClass} />
                </label>
              </div>
              <p className={`m-0 mt-3 text-[12px] ${outOfRange ? "text-rose-700" : "text-slate-600"}`}>
                {outOfRange
                  ? `Pick a month from ${monthName(d.window.earliest, true)} to ${monthName(d.window.latest, true)}.`
                  : from
                    ? count ? `Rebuilds ${count} month${count === 1 ? "" : "s"}, ${monthName(from, true)} to ${monthName(d.window.latest, true)}. Months already rebuilt are kept as they are.` : "Every month in that range is already rebuilt."
                    : "Pick the first month the platform had real activity."}
              </p>
              {error ? <p className="m-0 mt-2 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p> : null}
              {done ? <p className="m-0 mt-2 rounded-md border border-solid border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{done}</p> : null}
              <button type="button" onClick={() => void build()} disabled={busy || !count || reason.trim().length < 3} className="mt-3 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white hover:bg-[#014d47] disabled:cursor-not-allowed disabled:bg-[#02665e]/35">
                {busy ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Rebuilding, this reads every month...</> : <><History className="h-3.5 w-3.5" /> Rebuild {count || ""} month{count === 1 ? "" : "s"}</>}
              </button>
            </div>
          </div>

          {d.items.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] table-fixed border-collapse text-left text-[13px]">
                <colgroup><col className="w-[11rem]" /><col /><col /><col className="w-[7rem]" /><col className="w-[14rem]" /></colgroup>
                <thead>
                  <tr className="bg-slate-50 text-[11.5px] text-slate-500">
                    <th className="border-0 border-y border-solid border-slate-200 py-2.5 pl-5 pr-3 font-semibold">Month</th>
                    <th className="border-0 border-y border-solid border-slate-200 px-3 py-2.5 text-right font-semibold">Revenue</th>
                    <th className="border-0 border-y border-solid border-slate-200 px-3 py-2.5 text-right font-semibold">Net</th>
                    <th className="border-0 border-y border-solid border-slate-200 px-3 py-2.5 text-right font-semibold">Bookings</th>
                    <th className="border-0 border-y border-solid border-slate-200 py-2.5 pl-3 pr-5 font-semibold">Rebuilt</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((r) => (
                    <tr key={r.month} className={`border-0 border-b border-solid border-slate-100 ${r.superseded ? "opacity-50" : ""}`}>
                      <td className="py-2.5 pl-5 pr-3">
                        <p className="m-0 flex items-center gap-2 font-semibold text-slate-900">{monthName(r.month)}</p>
                        <p className="m-0 mt-0.5 text-[11px] text-slate-500">{r.superseded ? "Ignored: a real seal covers it" : <span className="inline-flex items-center rounded-[4px] bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-600">Reconstructed</span>}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-800">{fmt(r.revenue, "TZS")}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${r.net != null && r.net < 0 ? "text-rose-700" : "text-slate-800"}`}>{fmt(r.net, "TZS")}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-800">{fmt(r.bookings, "COUNT")}</td>
                      <td className="py-2.5 pl-3 pr-5 text-[12px] text-slate-600">
                        {new Date(r.builtAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" })}{r.builtBy ? `, ${r.builtBy}` : ""}
                        <span className="block truncate font-mono text-[10.5px] text-slate-400" title={r.hash}>{r.hash.slice(0, 16)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
