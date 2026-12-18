"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronRight, History, Loader2, Plus, RotateCcw, Target, X } from "lucide-react";
import { LockedCard, MonthField, eatTodayIso, fieldClass, financeFetch, sectionLabel, useFinanceData } from "../../expenses/_shared";
import { BasisTag, Card, Empty, GoalState, ProgressBar, RouteTag, fmt, monthName, type Forecast, type GoalLine, type GoalRoute, type MetricDef, type Unit } from "../_ui";
import { GoalsBand } from "../_band";

/**
 * Goals: each company goal, its tree, its target history and its value at
 * every seal. Targets are typed here; the actual is always read from a seal.
 */

type GoalRow = GoalLine & {
  why: string | null;
  owner: string | null;
  resultMonth: string | null;
  retiredAt: string | null;
  retiredReason: string | null;
  createdAt: string;
  versions: Array<{ target: number; deadlineMonth: string; reason: string; by: string | null; at: string }>;
  history: Array<{ month: string; value: number | null; basis: string; reconstructed?: boolean }>;
  route: GoalRoute | null;
  forecast: Forecast | null;
};

type AccuracyMetric = { metricKey: string; label: string; checked: number; inRange: number; inRangePercent: number | null; meanAbsErrorPercent: number | null; lines: Array<{ madeAt: string; month: string; low: number; likely: number; high: number; actual: number; inRange: boolean; errorPercent: number | null }> };
type Accuracy = {
  sealsWithForecasts: number;
  metrics: AccuracyMetric[];
  backtest?: { months: number; reconstructedMonths: number; points: number; metrics: AccuracyMetric[] };
};

/** Forecast accuracy: what each seal forecast against what later seals recorded. */
function AccuracyCard() {
  const acc = useFinanceData<Accuracy>("/api/admin/goals/accuracy");
  if (acc.locked) return null;
  const metrics = acc.data?.metrics ?? [];
  const bt = acc.data?.backtest;
  return (
    <Card title="Forecast accuracy" note="Recorded: each seal stores its forecast for the next 3 months and is scored once those months are sealed. Backtest: the same method replayed on past months, available now.">
      {!acc.data ? <div className="m-5 h-20 animate-pulse rounded-md bg-slate-100" /> : (
        <div className="divide-y divide-slate-100">
          <div>
            <p className="m-0 flex items-center gap-2 px-5 pb-2 pt-4 text-[12.5px] font-semibold text-slate-800">Recorded at seals</p>
            {metrics.length === 0 ? (
              <p className="m-0 px-5 pb-4 text-[12.5px] text-slate-500">{acc.data.sealsWithForecasts ? "Forecasts are stored. They are scored once the months they cover are sealed." : "A seal stores forecasts once 4 months of history exist. The first scores follow a month after that."}</p>
            ) : <AccuracyTable metrics={metrics} made={(m) => `forecast at the ${monthName(m, true)} seal`} />}
          </div>
          <div>
            <p className="m-0 flex flex-wrap items-center gap-2 px-5 pb-2 pt-4 text-[12.5px] font-semibold text-slate-800">
              Backtest on history
              {bt ? <span className="font-normal text-slate-500">{bt.months} month{bt.months === 1 ? "" : "s"}{bt.reconstructedMonths ? `, ${bt.reconstructedMonths} reconstructed` : ""}</span> : null}
            </p>
            {!bt || bt.metrics.length === 0 ? (
              <p className="m-0 px-5 pb-4 text-[12.5px] text-slate-500">Needs at least 5 months of history. Rebuild past months in Months and packs to start it now.</p>
            ) : (
              <>
                <AccuracyTable metrics={bt.metrics} made={(m) => `as if forecast in ${monthName(m, true)}`} />
                <p className="m-0 px-5 pb-4 pt-2 text-[11.5px] text-slate-500">A test of the method on past figures, not forecasts made at the time. About 80% inside the range means the range is honest.</p>
              </>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function AccuracyTable({ metrics, made }: { metrics: AccuracyMetric[]; made: (month: string) => string }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] table-fixed border-collapse text-left text-[13px]">
        <colgroup><col /><col className="w-[7rem]" /><col className="w-[9rem]" /><col className="w-[9rem]" /></colgroup>
        <thead>
          <tr className="bg-slate-50 text-[11.5px] text-slate-500">
            <th className="border-0 border-y border-solid border-slate-200 py-2 pl-5 pr-3 font-semibold">Metric</th>
            <th className="border-0 border-y border-solid border-slate-200 px-3 py-2 text-right font-semibold">Checked</th>
            <th className="border-0 border-y border-solid border-slate-200 px-3 py-2 text-right font-semibold">Inside the range</th>
            <th className="border-0 border-y border-solid border-slate-200 py-2 pl-3 pr-5 text-right font-semibold">Average miss</th>
          </tr>
        </thead>
        <tbody>
          {metrics.map((m) => (
            <Fragment key={m.metricKey}>
              <tr onClick={() => setOpenKey(openKey === m.metricKey ? null : m.metricKey)} className="cursor-pointer border-0 border-b border-solid border-slate-100 hover:bg-[#f7fbfa]">
                <td className="py-2.5 pl-5 pr-3 font-semibold text-slate-900"><ChevronRight className={`mr-1 inline h-3.5 w-3.5 text-slate-400 transition-transform ${openKey === m.metricKey ? "rotate-90" : ""}`} />{m.label}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{m.checked}</td>
                <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${m.inRangePercent != null && m.inRangePercent >= 70 ? "text-emerald-700" : "text-amber-700"}`}>{m.inRangePercent == null ? "" : `${m.inRangePercent}%`}</td>
                <td className="py-2.5 pl-3 pr-5 text-right tabular-nums text-slate-700">{m.meanAbsErrorPercent == null ? "" : `${m.meanAbsErrorPercent}%`}</td>
              </tr>
              {openKey === m.metricKey ? m.lines.map((l, i) => (
                <tr key={`${m.metricKey}-${i}`} className="border-0 border-b border-solid border-slate-100 bg-slate-50/70 text-[11.5px] text-slate-600">
                  <td className="py-1.5 pl-10 pr-3">{monthName(l.month, true)}, {made(l.madeAt)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums" colSpan={2}>{Math.round(l.low).toLocaleString("en-US")} to {Math.round(l.high).toLocaleString("en-US")}, actual {Math.round(l.actual).toLocaleString("en-US")}</td>
                  <td className={`py-1.5 pl-3 pr-5 text-right font-semibold ${l.inRange ? "text-emerald-700" : "text-rose-700"}`}>{l.inRange ? "Inside" : "Outside"}{l.errorPercent != null ? `, ${l.errorPercent}% off` : ""}</td>
                </tr>
              )) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The forecast band month by month to the deadline, with the target marked. */
function ForecastBand({ goal, forecast }: { goal: GoalRow; forecast: Extract<Forecast, { ok: true }> }) {
  const pts = forecast.points;
  const max = Math.max(1, Math.abs(goal.target), ...pts.map((p) => Math.abs(p.high)));
  const tgt = Math.min(100, (Math.abs(goal.target) / max) * 100);
  return (
    <div className="relative mt-3" style={{ height: 120 }}>
      <span className="absolute inset-x-0 z-10 border-0 border-t border-dashed border-neutral-500" style={{ bottom: `${tgt}%` }} title={`Target ${fmt(goal.target, goal.unit, true)}`} aria-hidden />
      <div className="flex h-full items-end gap-1">
        {pts.map((p) => {
          const lo = (Math.max(0, p.low) / max) * 100;
          const hi = (Math.max(0, p.high) / max) * 100;
          const li = (Math.max(0, p.likely) / max) * 100;
          return (
            <div key={p.month} className="relative h-full min-w-0 flex-1" title={`${monthName(p.month)}: ${fmt(p.low, goal.unit)} to ${fmt(p.high, goal.unit)}, likely ${fmt(p.likely, goal.unit)}`}>
              <span className="absolute inset-x-0 rounded bg-emerald-100" style={{ bottom: `${lo}%`, height: `${Math.max(1, hi - lo)}%` }} />
              <span className="absolute inset-x-0 h-0.5 bg-[#02665e]" style={{ bottom: `${li}%` }} />
            </div>
          );
        })}
      </div>
      <p className="m-0 mt-1 flex justify-between text-[10px] text-neutral-500">
        <span>{monthName(pts[0].month, true)}</span>
        <span>{monthName(pts[pts.length - 1].month, true)}: {fmt(pts[pts.length - 1].low, goal.unit)} to {fmt(pts[pts.length - 1].high, goal.unit)}</span>
      </p>
    </div>
  );
}

const primary = "inline-flex h-9 items-center gap-1.5 rounded-md border-0 bg-white px-4 text-xs font-semibold text-[#024d47] transition hover:bg-emerald-50 disabled:opacity-50";
const darkButton = "inline-flex h-9 items-center gap-1.5 rounded-lg border-0 bg-[#0b2420] px-3.5 text-xs font-semibold text-white hover:bg-[#12342f] disabled:opacity-50";
const lightButton = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-solid border-neutral-300 bg-white px-3 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-40";

export default function GoalsPage() {
  const list = useFinanceData<{ measuredAt: string | null; goals: GoalRow[] }>("/api/admin/goals/goals");
  const catalogue = useFinanceData<{ metrics: MetricDef[] }>("/api/admin/goals/catalogue");
  const [creating, setCreating] = useState(false);
  const [openRef, setOpenRef] = useState<string | null>(null);
  const [showRetired, setShowRetired] = useState(false);

  // ?new=1 opens the form, ?goal=<ref> opens a goal (links from the Route page).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("new")) setCreating(true);
    if (q.get("goal")) setOpenRef(q.get("goal"));
  }, []);

  const goals = useMemo(() => (list.data?.goals ?? []).filter((g) => showRetired || g.status !== "RETIRED"), [list.data, showRetired]);
  const top = goals.filter((g) => !g.parentRef);
  const childrenOf = (ref: string) => goals.filter((g) => g.parentRef === ref);
  const open = (list.data?.goals ?? []).find((g) => g.ref === openRef) ?? null;
  const active = (list.data?.goals ?? []).filter((g) => g.status === "ACTIVE");

  if (list.locked || catalogue.locked) return <LockedCard what="Goals" />;

  return (
    <div className="w-full min-w-0 space-y-4">
      <GoalsBand
        eyebrow="Goals"
        title="Company goals"
        subtitle="One metric each, with a target and a deadline. The actual is read from the books at every seal and can never be typed."
        actions={<button type="button" onClick={() => setCreating(true)} disabled={!catalogue.data} className={primary}><Plus className="h-3.5 w-3.5" /> New goal</button>}
        facts={[
          { label: "Active goals", value: list.data ? String(active.length) : "...", detail: `${active.filter((g) => !g.parentRef).length} top-level` },
          { label: "At target now", value: list.data ? String(active.filter((g) => g.reached).length) : "...", detail: list.data?.measuredAt ? `at the ${monthName(list.data.measuredAt, true)} seal` : "no seal yet" },
          { label: "Met", value: list.data ? String((list.data.goals ?? []).filter((g) => g.status === "MET").length) : "...", detail: "settled by a seal" },
          { label: "Missed", value: list.data ? String((list.data.goals ?? []).filter((g) => g.status === "MISSED").length) : "...", detail: "settled by a seal", tone: "text-rose-200" },
        ]}
      />

      {active.filter((g) => !g.parentRef).length > 12 ? (
        <p className="m-0 rounded-xl border border-solid border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">There are more than 12 top-level goals. Fewer goals, each with its drivers under it, are easier to steer.</p>
      ) : null}

      <Card
        title="Goals and their drivers"
        note="A driver sits under the goal it moves. Open a goal for its targets and history."
        action={<label className="inline-flex items-center gap-2 text-xs text-neutral-600"><input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} /> Show retired</label>}
      >
        {list.loading && !list.data ? (
          <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-neutral-100" />)}</div>
        ) : top.length === 0 ? (
          <Empty title="No goals yet" detail="Start with the few that decide NoLSAF's route: revenue, net result, coverage, properties on sale. Add drivers under each." action={<button type="button" onClick={() => setCreating(true)} className={darkButton}><Plus className="h-3.5 w-3.5" /> New goal</button>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] table-fixed border-collapse text-left text-[13px]">
              <colgroup>
                <col />
                <col className="w-[8.5rem]" />
                <col className="w-[9.5rem]" />
                <col className="w-[9.5rem]" />
                <col className="w-[8.5rem]" />
                <col className="w-[11rem]" />
                <col className="w-10" />
              </colgroup>
              <thead>
                <tr className="bg-slate-50 text-[11.5px] text-slate-500">
                  <th className="border-0 border-b border-solid border-slate-200 py-2.5 pl-5 pr-3 font-semibold">Goal</th>
                  <th className="border-0 border-b border-solid border-slate-200 px-3 py-2.5 font-semibold">Route</th>
                  <th className="border-0 border-b border-solid border-slate-200 px-3 py-2.5 text-right font-semibold">Now</th>
                  <th className="border-0 border-b border-solid border-slate-200 px-3 py-2.5 text-right font-semibold">Target</th>
                  <th className="border-0 border-b border-solid border-slate-200 px-3 py-2.5 font-semibold">Deadline</th>
                  <th className="border-0 border-b border-solid border-slate-200 px-3 py-2.5 font-semibold">Progress</th>
                  <th className="border-0 border-b border-solid border-slate-200 py-2.5 pr-4"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {top.flatMap((g) => [g, ...childrenOf(g.ref)]).map((g) => {
                  const retired = g.status === "RETIRED";
                  const pct = g.progress == null ? null : Math.round(g.progress * 100);
                  return (
                    <tr key={g.ref} onClick={() => setOpenRef(g.ref)} className={`group cursor-pointer border-0 border-b border-solid border-slate-100 align-middle transition-colors last:border-b-0 hover:bg-[#f3f8f7] ${retired ? "opacity-60" : ""}`}>
                      <td className={`min-w-0 py-3 pr-3 ${g.parentRef ? "pl-11" : "pl-5"}`}>
                        <div className="flex min-w-0 items-center gap-2.5">
                          {g.parentRef ? (
                            <span className="h-3 w-3 shrink-0 border-0 border-b border-l border-solid border-slate-300" aria-hidden />
                          ) : (
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[4px] bg-[#02665e]/[0.08] text-[#02665e]"><Target className="h-3.5 w-3.5" /></span>
                          )}
                          <div className="min-w-0">
                            <p className={`m-0 truncate font-semibold ${retired ? "text-slate-500 line-through" : "text-slate-900 group-hover:text-[#02665e]"}`}>{g.title}</p>
                            <p className="m-0 mt-0.5 truncate text-[11.5px] text-slate-500">
                              {g.metricLabel}
                              {g.owner ? <span className="text-slate-400"> · {g.owner}</span> : null}
                              {g.parentRef ? <span className="text-slate-400"> · driver</span> : null}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">{g.status === "ACTIVE" ? <RouteTag route={g.route} /> : <GoalState goal={g} />}</td>
                      <td className="px-3 py-3 text-right">
                        <p className={`m-0 truncate font-semibold tabular-nums ${g.actual == null ? "text-slate-400" : "text-slate-900"}`}>{g.actual == null ? "No seal yet" : fmt(g.actual, g.unit)}</p>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <p className="m-0 truncate font-semibold tabular-nums text-slate-900">{fmt(g.target, g.unit)}</p>
                        <p className="m-0 mt-0.5 text-[11px] text-slate-500">{g.direction === "AT_MOST" ? "at most" : "at least"}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="m-0 font-medium text-slate-800">{monthName(g.deadlineMonth, true)}</p>
                        <p className="m-0 mt-0.5 text-[11px] text-slate-500">{g.status === "ACTIVE" ? `${g.monthsLeft} month${g.monthsLeft === 1 ? "" : "s"} left` : g.status === "RETIRED" ? "retired" : g.status === "MET" ? "met" : "missed"}</p>
                      </td>
                      <td className="px-3 py-3">
                        {pct == null ? (
                          <p className="m-0 text-[11.5px] text-slate-400">After the first seal</p>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="min-w-0 flex-1"><ProgressBar progress={g.progress} reached={g.reached} /></span>
                            <span className={`w-9 shrink-0 text-right text-[12px] font-semibold tabular-nums ${g.reached ? "text-emerald-700" : "text-slate-700"}`}>{pct}%</span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-right"><ChevronRight className="inline h-4 w-4 text-slate-300 transition-colors group-hover:text-[#02665e]" /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AccuracyCard />

      {creating && catalogue.data ? (
        <NewGoalDialog metrics={catalogue.data.metrics} parents={active.filter((g) => !g.parentRef)} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); list.reload(); }} />
      ) : null}
      {open ? <GoalDrawer goal={open} parentTitle={(list.data?.goals ?? []).find((r) => r.ref === open.parentRef)?.title ?? null} onClose={() => setOpenRef(null)} onChanged={list.reload} /> : null}
    </div>
  );
}

function Shell({ title, subtitle, onClose, busy, children, footer }: { title: string; subtitle: string; onClose: () => void; busy: boolean; children: React.ReactNode; footer: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={title} onClick={() => !busy && onClose()}>
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-md bg-white shadow-[0_24px_60px_-20px_rgba(2,40,36,0.45)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-start gap-3 bg-[#024d47] px-6 py-4 text-white">
          <div className="min-w-0 flex-1">
            <p className="m-0 flex items-center gap-2 text-[12px] text-white/70"><Target className="h-3.5 w-3.5" aria-hidden /> Goals and Route</p>
            <p className="m-0 mt-1 text-[19px] font-bold leading-tight tracking-tight">{title}</p>
            <p className="m-0 mt-1 max-w-xl text-[12.5px] leading-relaxed text-white/65">{subtitle}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-md border-0 bg-white/10 text-white hover:bg-white/15 disabled:opacity-40"><X className="h-4 w-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        <div className="flex shrink-0 items-center justify-end gap-2 border-0 border-t border-solid border-slate-200 bg-slate-50/70 px-6 py-3">{footer}</div>
      </div>
    </div>
  );
}

/** One part of a dialog form: what it is on the left, its fields on the right. */
function FormSection({ step, title, hint, children }: { step: number; title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3 border-0 border-b border-solid border-slate-100 px-6 py-5 last:border-b-0 sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-6">
      <div>
        <p className="m-0 flex items-center gap-2 text-[13px] font-semibold text-slate-900">
          <span className="grid h-5 w-5 shrink-0 place-items-center rounded-[4px] bg-[#02665e] text-[11px] font-bold text-white">{step}</span>
          {title}
        </p>
        <p className="m-0 mt-1.5 text-[12px] leading-relaxed text-slate-500">{hint}</p>
      </div>
      <div className="min-w-0 space-y-3">{children}</div>
    </section>
  );
}

const input = "box-border h-10 w-full min-w-0 rounded-md border border-solid border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition-colors [font-family:inherit] placeholder:text-slate-400 hover:border-slate-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15";
const fieldLabel = "mb-1.5 block text-[12px] font-semibold text-slate-700";
const optional = "font-normal text-slate-400";

const UNIT_HINT: Record<Unit, string> = { TZS: "TZS", PERCENT: "%", COUNT: "count", MONTHS: "months" };
const parseNumber = (s: string) => Number(s.replace(/,/g, ""));

function NewGoalDialog({ metrics, parents, onClose, onSaved }: { metrics: MetricDef[]; parents: GoalRow[]; onClose: () => void; onSaved: () => void }) {
  const choices = metrics.filter((m) => m.key !== "valuation");
  const groups = [...new Set(choices.map((m) => m.group))];
  const [metricKey, setMetricKey] = useState("");
  const [direction, setDirection] = useState<"AT_LEAST" | "AT_MOST">("AT_LEAST");
  const [title, setTitle] = useState("");
  const [why, setWhy] = useState("");
  const [target, setTarget] = useState("");
  const [deadline, setDeadline] = useState("");
  const [parentRef, setParentRef] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const def = choices.find((m) => m.key === metricKey) ?? null;
  const thisMonth = eatTodayIso().slice(0, 7);

  useEffect(() => { if (def) setDirection(def.better === "LOWER" ? "AT_MOST" : "AT_LEAST"); }, [def]);
  const ready = Boolean(def) && title.trim().length >= 3 && target.trim() !== "" && Number.isFinite(parseNumber(target)) && Boolean(deadline);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await financeFetch("/api/admin/goals/goals", { method: "POST", body: JSON.stringify({ metricKey, direction, title: title.trim(), why: why.trim() || null, target: parseNumber(target), deadlineMonth: deadline, parentRef: parentRef || null }) });
      onSaved();
    } catch (err: any) {
      setError(err?.message || "The goal was not saved.");
    } finally {
      setSaving(false);
    }
  }

  const targetOk = target.trim() !== "" && Number.isFinite(parseNumber(target));
  const pastDeadline = Boolean(deadline && deadline < thisMonth);
  const parent = parents.find((p) => p.ref === parentRef) ?? null;

  return (
    <Shell
      title="New goal"
      subtitle="Choose what is measured, then where it should be and by when. The starting point is read from the latest seal, never typed."
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <p className="m-0 mr-auto hidden text-[12px] text-slate-500 sm:block">{ready ? "Ready to save. It is recorded in the audit log." : "Fill parts 1 to 3 to save."}</p>
          <button type="button" onClick={onClose} disabled={saving} className="inline-flex h-9 items-center rounded-md border border-solid border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40">Cancel</button>
          <button type="button" onClick={() => void save()} disabled={!ready || saving || pastDeadline} className="inline-flex h-9 items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-xs font-semibold text-white hover:bg-[#014d47] disabled:cursor-not-allowed disabled:bg-[#02665e]/35">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Save goal
          </button>
        </>
      }
    >
      <FormSection step={1} title="What is measured" hint="One metric from the catalogue. Its value is always computed from the books.">
        <label className="block">
          <span className={fieldLabel}>Metric</span>
          <select value={metricKey} onChange={(e) => setMetricKey(e.target.value)} className={input}>
            <option value="">Choose a metric</option>
            {groups.map((g) => <optgroup key={g} label={g}>{choices.filter((m) => m.group === g).map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</optgroup>)}
          </select>
        </label>
        {def ? (
          <div className="rounded-md bg-[#f3f8f7] px-3 py-2.5 text-[12px] leading-relaxed text-[#174f49]">
            <span className="font-semibold">Computed as</span> {def.formula}. <span className="text-[#174f49]/70">Unit: {UNIT_HINT[def.unit]}, {def.better === "LOWER" ? "lower is better" : "higher is better"}.</span>
          </div>
        ) : null}
      </FormSection>

      <FormSection step={2} title="Where and by when" hint="The level to reach and the month it must be reached in. Changing it later keeps this version on record.">
        <div>
          <span className={fieldLabel}>Target</span>
          <div className="flex min-w-0">
            <div className="inline-flex shrink-0 overflow-hidden rounded-l-md border border-r-0 border-solid border-slate-300" role="group" aria-label="Direction">
              {(["AT_LEAST", "AT_MOST"] as const).map((d, i) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDirection(d)}
                  aria-pressed={direction === d}
                  className={`h-10 border-0 px-3 text-xs font-semibold [font-family:inherit] transition-colors ${i ? "border-l border-solid border-slate-300" : ""} ${direction === d ? "bg-[#02665e] text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
                >
                  {d === "AT_LEAST" ? "At least" : "At most"}
                </button>
              ))}
            </div>
            <div className="relative min-w-0 flex-1">
              <input value={target} onChange={(e) => setTarget(e.target.value.replace(/[^\d.,-]/g, ""))} inputMode="decimal" placeholder="0" className={`${input} rounded-l-none pr-16 tabular-nums`} />
              {def ? <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] font-semibold text-slate-400">{UNIT_HINT[def.unit]}</span> : null}
            </div>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:items-end">
          <div>
            <span className={fieldLabel}>Reached by</span>
            <MonthField value={deadline} onChange={setDeadline} ariaLabel="Deadline month" className="h-10 rounded-md border border-solid border-slate-300 bg-white" />
          </div>
          <p className={`m-0 rounded-md px-3 py-2.5 text-[12.5px] leading-snug ${pastDeadline ? "bg-rose-50 text-rose-800" : "bg-slate-50 text-slate-600"}`}>
            {pastDeadline
              ? "The deadline cannot be in the past."
              : def && targetOk && deadline
                ? <><span className="font-semibold text-slate-900">{def.label}</span> {direction === "AT_MOST" ? "at most" : "at least"} <span className="font-semibold tabular-nums text-slate-900">{fmt(parseNumber(target), def.unit, true)}</span> by <span className="font-semibold text-slate-900">{monthName(deadline)}</span>.</>
                : "The goal reads here as one sentence once the metric, target and month are set."}
          </p>
        </div>
      </FormSection>

      <FormSection step={3} title="Name and reason" hint="How the goal is shown on the route and in the monthly pack.">
        <label className="block">
          <span className={fieldLabel}>Goal name</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="e.g. Cover our costs every month" className={input} />
        </label>
        <label className="block">
          <span className={fieldLabel}>Why it matters <span className={optional}>(optional)</span></span>
          <input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} placeholder="One line the team will read at every review" className={input} />
        </label>
      </FormSection>

      <FormSection step={4} title="Place in the tree" hint="Optional. A driver sits under the company goal it moves.">
        <label className="block">
          <span className={fieldLabel}>Drives <span className={optional}>(optional)</span></span>
          <select value={parentRef} onChange={(e) => setParentRef(e.target.value)} className={input}>
            <option value="">Nothing: this is a company goal</option>
            {parents.map((p) => <option key={p.ref} value={p.ref}>{p.title}</option>)}
          </select>
        </label>
        {parent ? <p className="m-0 text-[12px] text-slate-500">Shown under <span className="font-semibold text-slate-700">{parent.title}</span>.</p> : null}
      </FormSection>

      {error ? <p className="mx-6 mb-5 mt-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p> : null}
    </Shell>
  );
}

const eatDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });

/** A titled block inside the goal panel. */
function PanelBlock({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2.5 flex items-center gap-2">
        <h3 className="m-0 text-[13px] font-semibold text-slate-900">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** The goal, opened: its figures, its record at each seal, its forecast and its target history. */
function GoalDrawer({ goal, parentTitle, onClose, onChanged }: { goal: GoalRow; parentTitle: string | null; onClose: () => void; onChanged: () => void }) {
  const [mode, setMode] = useState<"view" | "target" | "retire">("view");
  const [target, setTarget] = useState(String(goal.target));
  const [deadline, setDeadline] = useState(goal.deadlineMonth);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (mode === "target") await financeFetch(`/api/admin/goals/goals/${goal.ref}/target`, { method: "POST", body: JSON.stringify({ target: parseNumber(target), deadlineMonth: deadline, reason }) });
      else await financeFetch(`/api/admin/goals/goals/${goal.ref}/retire`, { method: "POST", body: JSON.stringify({ reason }) });
      setMode("view");
      setReason("");
      onChanged();
    } catch (err: any) {
      setError(err?.message || "Not saved.");
    } finally {
      setBusy(false);
    }
  }

  const points = goal.history.filter((h) => h.value != null) as Array<{ month: string; value: number; basis: string; reconstructed?: boolean }>;
  const max = Math.max(1, Math.abs(goal.target), ...points.map((p) => Math.abs(p.value)));
  const sealed = goal.forecast ? goal.forecast.months : points.length;
  const active = goal.status === "ACTIVE";
  const figures = [
    { label: "Now", value: fmt(goal.actual, goal.unit), detail: goal.actual == null ? "no sealed month yet" : `at the latest seal` },
    { label: goal.direction === "AT_MOST" ? "At most" : "Target", value: fmt(goal.target, goal.unit), detail: goal.direction === "AT_MOST" ? "stay at or below" : "reach at least" },
    { label: "Reached by", value: monthName(goal.deadlineMonth, true), detail: active ? `${goal.monthsLeft} month${goal.monthsLeft === 1 ? "" : "s"} left` : goal.status.toLowerCase() },
    { label: "Started from", value: goal.baseline == null ? "No seal" : fmt(goal.baseline, goal.unit), detail: goal.baseline == null ? "set before the first seal" : `${monthName(goal.baselineMonth!, true)} seal` },
  ];

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-3 sm:p-6" onClick={() => !busy && onClose()} role="dialog" aria-modal="true" aria-label={goal.title}>
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-md bg-white shadow-[0_24px_60px_-20px_rgba(2,40,36,0.45)]" onClick={(e) => e.stopPropagation()}>
        {/* Headline: who the goal is, then its four figures in a darker strip. */}
        <div className="shrink-0 bg-[#024d47] text-white">
          <div className="flex items-start gap-4 px-6 pb-4 pt-5">
            <div className="min-w-0 flex-1">
              <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-white/70">
                <Target className="h-3.5 w-3.5" aria-hidden />
                <span>{goal.metricLabel}</span>
                {goal.owner ? <span className="text-white/45">· owned by {goal.owner}</span> : null}
                {parentTitle ? <span className="text-white/45">· drives {parentTitle}</span> : null}
              </p>
              <h2 className="m-0 mt-1.5 text-[22px] font-bold leading-tight tracking-tight">{goal.title}</h2>
              {goal.why ? <p className="m-0 mt-1 max-w-2xl text-[13px] leading-relaxed text-white/65">{goal.why}</p> : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {active ? <RouteTag route={goal.route} /> : null}
              <GoalState goal={goal} />
              <button type="button" onClick={onClose} aria-label="Close" className="ml-1 grid h-8 w-8 place-items-center rounded-md border-0 bg-white/10 text-white hover:bg-white/15"><X className="h-4 w-4" /></button>
            </div>
          </div>
          <dl className="m-0 grid grid-cols-2 border-0 border-t border-solid border-white/10 bg-black/10 lg:grid-cols-4">
            {figures.map((f, i) => (
              <div key={f.label} className={`min-w-0 px-6 py-3 ${i % 2 === 1 ? "border-0 border-l border-solid border-white/10" : ""} ${i >= 2 ? "border-0 border-t border-solid border-white/10 lg:border-t-0" : ""} ${i === 2 ? "lg:border-0 lg:border-l lg:border-solid lg:border-white/10" : ""}`}>
                <dt className="truncate text-[11.5px] text-white/60">{f.label}</dt>
                <dd className="m-0 mt-0.5 truncate text-[19px] font-bold tabular-nums">{f.value}</dd>
                <dd className="m-0 mt-0.5 truncate text-[11.5px] text-white/50">{f.detail}</dd>
              </div>
            ))}
          </dl>
          <div className="flex items-center gap-3 bg-black/20 px-6 py-2.5">
            <span className="min-w-0 flex-1"><ProgressBar progress={goal.progress} reached={goal.reached} /></span>
            <span className="shrink-0 text-[12px] font-semibold tabular-nums text-white/80">{goal.progress == null ? "Progress shows after the first seal" : `${Math.round(goal.progress * 100)}% of the way`}</span>
          </div>
        </div>

        {/* Body: the record and forecast on the left, details and history on the right. */}
        <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-6 px-6 py-5">
            <PanelBlock title="At each seal" aside={points.length ? <BasisTag basis={goal.actualBasis} /> : null}>
              {points.length === 0 ? (
                <div className="flex h-[150px] flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50/60 px-6 text-center">
                  <p className="m-0 text-[13px] font-semibold text-slate-800">No month is sealed yet</p>
                  <p className="m-0 mt-1 max-w-sm text-[12px] text-slate-500">Each seal adds one frozen figure here. Seal the last closed month in Months and packs to draw the first bar.</p>
                </div>
              ) : (
                <div className="relative rounded-md border border-solid border-slate-200 px-4 pb-3 pt-4">
                  <span className="absolute inset-x-4 border-0 border-t border-dashed border-slate-400" style={{ bottom: `calc(${(Math.abs(goal.target) / max) * 118}px + 30px)` }} title={`Target ${fmt(goal.target, goal.unit, true)}`} aria-hidden />
                  <div className="flex items-end gap-2" style={{ height: 140 }}>
                    {points.map((p) => (
                      <div key={p.month} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${monthName(p.month)}: ${fmt(p.value, goal.unit, true)}${p.reconstructed ? " (reconstructed, not a seal)" : ""}`}>
                        <span className={`block rounded-t-[2px] ${p.value < 0 ? (p.reconstructed ? "bg-rose-200" : "bg-rose-300") : p.reconstructed ? "bg-[#02665e]/30" : "bg-[#02665e]"}`} style={{ height: `${Math.max(2, (Math.abs(p.value) / max) * 100)}%` }} />
                        <span className="mt-1 block truncate text-center text-[10.5px] text-slate-500">{monthName(p.month, true)}</span>
                      </div>
                    ))}
                  </div>
                  <p className="m-0 mt-2 text-[11px] text-slate-500">Dashed line: the target.{points.some((p) => p.reconstructed) ? " Pale bars: reconstructed months, rebuilt from the books, not seals." : ""}</p>
                </div>
              )}
            </PanelBlock>

            {active ? (
              <PanelBlock title="Forecast to the deadline">
                {!goal.forecast || !goal.forecast.ok ? (
                  <div className="rounded-md border border-solid border-slate-200 px-4 py-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="m-0 text-[13px] font-semibold text-slate-800">{sealed >= 4 ? "No forecast for this goal" : "Waiting for history"}</p>
                      <span className="text-[12px] tabular-nums text-slate-500">{Math.min(sealed, 4)} of 4 sealed months</span>
                    </div>
                    <div className="mt-2.5 grid grid-cols-4 gap-1" aria-hidden>
                      {[0, 1, 2, 3].map((i) => <span key={i} className={`h-1.5 rounded-[1px] ${i < sealed ? "bg-[#02665e]" : "bg-slate-200"}`} />)}
                    </div>
                    <p className="m-0 mt-2.5 text-[12px] leading-relaxed text-slate-500">
                      {sealed >= 4 ? (goal.forecast && !goal.forecast.ok ? `${goal.forecast.reason}.` : goal.route?.reason ?? "") : "A forecast with a low, likely and high range starts once 4 months are sealed. Until then the route status reads No forecast."}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-md border border-solid border-slate-200 px-4 py-4">
                    <ForecastBand goal={goal} forecast={goal.forecast} />
                    {goal.route?.neededGrowth != null && goal.forecast.method === "LOG" ? (
                      <dl className="m-0 mt-3 grid grid-cols-2 border-0 border-t border-solid border-slate-100 pt-3">
                        <div><dt className="text-[11.5px] text-slate-500">Monthly growth needed</dt><dd className="m-0 mt-0.5 text-[16px] font-bold tabular-nums text-slate-900">{goal.route.neededGrowth}%</dd></div>
                        <div className="border-0 border-l border-solid border-slate-100 pl-4"><dt className="text-[11.5px] text-slate-500">The trend shows</dt><dd className={`m-0 mt-0.5 text-[16px] font-bold tabular-nums ${goal.forecast.trendGrowth >= goal.route.neededGrowth ? "text-emerald-700" : "text-rose-700"}`}>{goal.forecast.trendGrowth}%</dd></div>
                      </dl>
                    ) : null}
                    <p className="m-0 mt-3 text-[11.5px] leading-relaxed text-slate-500">
                      {goal.forecast.method === "LOG" ? `Constant monthly growth fitted to ${goal.forecast.months} sealed months` : `Straight line fitted to ${goal.forecast.months} sealed months, because a value is at or below zero`}
                      {goal.forecast.seasonal ? ", with a seasonal factor per calendar month" : ""}. The band is the 10th to 90th percentile of past misses, widening with distance.
                    </p>
                  </div>
                )}
              </PanelBlock>
            ) : null}

            {goal.status === "RETIRED" ? <p className="m-0 rounded-md bg-slate-100 px-3 py-2.5 text-[12.5px] text-slate-700">Retired: {goal.retiredReason}</p> : null}
            {goal.status === "MET" || goal.status === "MISSED" ? <p className="m-0 rounded-md bg-slate-100 px-3 py-2.5 text-[12.5px] text-slate-700">{goal.status === "MET" ? "Met" : "Missed"} at the {monthName(goal.resultMonth!, true)} seal.</p> : null}
          </div>

          <aside className="min-w-0 space-y-6 border-0 border-t border-solid border-slate-100 bg-slate-50/60 px-6 py-5 lg:border-l lg:border-t-0">
            <PanelBlock title="Details">
              <dl className="m-0 space-y-2.5 text-[12.5px]">
                {[
                  ["Measured by", goal.metricLabel],
                  ["Direction", goal.direction === "AT_MOST" ? "At most, lower is better" : "At least, higher is better"],
                  ["Owner", goal.owner ?? "Not set"],
                  ["Place in the tree", parentTitle ? `Drives ${parentTitle}` : "Company goal"],
                  ["Created", eatDay(goal.createdAt)],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-baseline justify-between gap-3">
                    <dt className="shrink-0 text-slate-500">{k}</dt>
                    <dd className="m-0 min-w-0 truncate text-right font-medium text-slate-800">{v}</dd>
                  </div>
                ))}
              </dl>
            </PanelBlock>

            <PanelBlock title="Target history" aside={<History className="h-3.5 w-3.5 text-slate-400" aria-hidden />}>
              <ol className="m-0 list-none p-0">
                {[...goal.versions].reverse().map((v, i, all) => (
                  <li key={`${v.at}-${i}`} className="relative pb-3.5 pl-5 last:pb-0">
                    {i < all.length - 1 ? <span className="absolute bottom-0 left-[4px] top-3 w-px bg-slate-300" aria-hidden /> : null}
                    <span className={`absolute left-0 top-[5px] h-[9px] w-[9px] rounded-[2px] ${i === 0 ? "bg-[#02665e]" : "border border-solid border-slate-400 bg-white"}`} aria-hidden />
                    <p className="m-0 text-[12.5px] font-semibold tabular-nums text-slate-900">
                      {fmt(v.target, goal.unit)} by {monthName(v.deadlineMonth, true)}
                      {i === 0 ? <span className="ml-2 text-[11px] font-semibold text-[#02665e]">In force</span> : null}
                    </p>
                    <p className="m-0 mt-0.5 text-[11.5px] text-slate-500">{v.reason}</p>
                    <p className="m-0 mt-0.5 text-[11px] text-slate-400">{v.by ?? "Admin"} · {eatDay(v.at)}</p>
                  </li>
                ))}
              </ol>
            </PanelBlock>
          </aside>
        </div>

        {/* Footer: the actions, or the change being made. */}
        {active ? (
          <div className="shrink-0 border-0 border-t border-solid border-slate-200 bg-slate-50/70 px-6 py-3">
            {mode === "view" ? (
              <div className="flex items-center justify-end gap-2">
                <p className="m-0 mr-auto hidden text-[12px] text-slate-500 sm:block">Targets are versioned. A change keeps this version on record.</p>
                <button type="button" onClick={() => setMode("retire")} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-solid border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><RotateCcw className="h-3.5 w-3.5" /> Retire</button>
                <button type="button" onClick={() => setMode("target")} className="inline-flex h-9 items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-xs font-semibold text-white hover:bg-[#014d47]"><Target className="h-3.5 w-3.5" /> Change target</button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className={`grid items-end gap-3 ${mode === "target" ? "sm:grid-cols-[10rem_12rem_minmax(0,1fr)_auto]" : "sm:grid-cols-[minmax(0,1fr)_auto]"}`}>
                  {mode === "target" ? (
                    <>
                      <label className="block"><span className={fieldLabel}>New target</span><input value={target} onChange={(e) => setTarget(e.target.value.replace(/[^\d.,-]/g, ""))} inputMode="decimal" className={`${input} tabular-nums`} /></label>
                      <div><span className={fieldLabel}>Reached by</span><MonthField value={deadline} onChange={setDeadline} ariaLabel="Deadline month" className="h-10 rounded-md border border-solid border-slate-300 bg-white" /></div>
                    </>
                  ) : null}
                  <label className="block min-w-0">
                    <span className={fieldLabel}>{mode === "target" ? "Reason for the change" : "Reason to retire (it stays in the history)"}</span>
                    <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={mode === "target" ? "e.g. Board approved a faster plan" : "e.g. Replaced by the net margin goal"} className={input} />
                  </label>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => { setMode("view"); setError(null); }} disabled={busy} className="inline-flex h-10 items-center rounded-md border border-solid border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40">Cancel</button>
                    <button type="button" onClick={() => void submit()} disabled={busy || reason.trim().length < 3} className={`inline-flex h-10 items-center gap-1.5 rounded-md border-0 px-4 text-xs font-semibold text-white disabled:opacity-50 ${mode === "retire" ? "bg-rose-600 hover:bg-rose-700" : "bg-[#02665e] hover:bg-[#014d47]"}`}>
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}{mode === "target" ? "Save new target" : "Retire goal"}
                    </button>
                  </div>
                </div>
                {error ? <p className="m-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p> : null}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
