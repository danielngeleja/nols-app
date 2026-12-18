"use client";

import { Fragment, useMemo, useState } from "react";
import { Check, Loader2, Plus, RotateCcw } from "lucide-react";
import { LockedCard, financeFetch, useFinanceData } from "../../expenses/_shared";
import { Card, Empty, fmt, monthName, ruleText, type MetricDef, type MilestoneRule, type Unit } from "../_ui";
import { GoalsBand } from "../_band";

/**
 * Milestones (docs/GOALS_AND_ROUTE.md section 6): named points on the route,
 * each with an evidence rule over sealed months. Met only by a seal, never
 * ticked, and once met it stays met. An active one can be retired with a
 * reason.
 */

type Milestone = {
  ref: string;
  name: string;
  rule: MilestoneRule;
  description: string;
  unit: Unit;
  status: "ACTIVE" | "MET" | "RETIRED";
  metMonth: string | null;
  metHash: string | null;
  evidence: Array<{ month: string; value: number | null }>;
  progress: string | null;
  retiredAt: string | null;
  retiredReason: string | null;
  createdAt: string;
};

const SHAPES = [
  { key: "AT_SEAL", label: "At a seal", help: "Met by the first seal where the figure reaches the level." },
  { key: "CONSECUTIVE", label: "Months in a row", help: "Met when the figure holds the level for a number of sealed months in a row." },
  { key: "PERIOD_SUM", label: "Over a period", help: "Met when the figure adds up to the level over a calendar quarter or year. Amounts and counts only." },
] as const;
const num = (s: string) => Number(s.replace(/,/g, ""));

export default function MilestonesPage() {
  const list = useFinanceData<{ measuredAt: string | null; items: Milestone[] }>("/api/admin/goals/milestones");
  const catalogue = useFinanceData<{ metrics: MetricDef[] }>("/api/admin/goals/catalogue");
  const [retiring, setRetiring] = useState<string | null>(null);

  if (list.locked) return <LockedCard what="Milestones" />;
  const items = list.data?.items ?? [];
  const met = items.filter((m) => m.status === "MET").sort((a, b) => (a.metMonth ?? "").localeCompare(b.metMonth ?? ""));
  const active = items.filter((m) => m.status === "ACTIVE");
  const retired = items.filter((m) => m.status === "RETIRED");
  const labelOf = (key: string) => catalogue.data?.metrics.find((m) => m.key === key)?.label ?? key;

  return (
    <div className="w-full min-w-0 space-y-4">
      <GoalsBand
        eyebrow="Route"
        title="Milestones"
        subtitle="Named points on the route. Each is met only by a seal whose figures prove it, never ticked by hand, and stays met."
        facts={[
          { label: "Met", value: list.data ? String(met.length) : "...", detail: met.length ? `latest ${met[met.length - 1].name}` : "none yet" },
          { label: "Ahead", value: list.data ? String(active.length) : "...", detail: "judged at every seal" },
          { label: "Read at", value: list.data ? (list.data.measuredAt ? monthName(list.data.measuredAt, true) : "No seal") : "...", detail: "progress is from the latest seal" },
        ]}
      />

      {list.error ? <p className="m-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{list.error}</p> : null}

      <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_25rem]">
        <Card title="The route" note="Met milestones in the order they were met, then the ones ahead.">
          {!list.data ? (
            <div className="space-y-2 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-md bg-slate-100" />)}</div>
          ) : met.length + active.length === 0 ? (
            <Empty title="No milestones yet" detail="Add the points that mark real progress, like covering costs for 3 months or 1,000 properties on sale." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] table-fixed border-collapse text-left text-[13px]">
                <colgroup>
                  <col className="w-14" />
                  <col />
                  <col className="w-[9rem]" />
                  <col className="w-[15rem]" />
                  <col className="w-[9.5rem]" />
                  <col className="w-[5.5rem]" />
                </colgroup>
                <thead>
                  <tr className="bg-slate-50 text-[11.5px] text-slate-500">
                    <th className={th + " pl-5"}><span className="sr-only">Step</span></th>
                    <th className={th}>Milestone</th>
                    <th className={th}>Met when</th>
                    <th className={th}>Evidence</th>
                    <th className={th}>Status</th>
                    <th className={th + " pr-5"}><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {[...met, ...active].map((m, i, all) => {
                    const isMet = m.status === "MET";
                    return (
                      <Fragment key={m.ref}>
                        <tr className="border-0 border-b border-solid border-slate-100 align-top transition-colors hover:bg-[#f7fbfa]">
                          <td className="relative py-3.5 pl-5 pr-2">
                            {i < all.length - 1 ? <span className={`absolute bottom-0 left-[1.95rem] top-[2.6rem] w-px ${isMet ? "bg-[#02665e]/40" : "bg-slate-200"}`} aria-hidden /> : null}
                            <span className={`relative grid h-6 w-6 place-items-center rounded-[4px] text-[11px] font-bold ${isMet ? "bg-[#02665e] text-white" : "border border-solid border-slate-300 bg-white text-slate-500"}`}>
                              {isMet ? <Check className="h-3.5 w-3.5" /> : i + 1}
                            </span>
                          </td>
                          <td className="min-w-0 px-3 py-3.5">
                            <p className="m-0 truncate font-semibold text-slate-900">{m.name}</p>
                            <p className="m-0 mt-0.5 text-[12px] leading-snug text-slate-500">{ruleText(m.rule, labelOf(m.rule.metric), m.unit)}</p>
                          </td>
                          <td className="px-3 py-3.5">
                            <p className="m-0 font-medium text-slate-800">{SHAPES.find((s) => s.key === m.rule.shape)?.label}</p>
                            <p className="m-0 mt-0.5 text-[11.5px] text-slate-500">{shapeDetail(m.rule)}</p>
                          </td>
                          <td className="min-w-0 px-3 py-3.5">
                            {m.evidence.length ? (
                              <ul className="m-0 flex list-none flex-wrap gap-1 p-0">
                                {m.evidence.slice(-4).map((e) => (
                                  <li key={e.month} className="inline-flex items-baseline gap-1 rounded-[4px] bg-slate-100 px-1.5 py-0.5 text-[11px] tabular-nums text-slate-700">
                                    <span className="text-slate-500">{monthName(e.month, true)}</span>
                                    <span className="font-semibold">{fmt(e.value, m.unit)}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : <p className="m-0 text-[12px] text-slate-400">No sealed figure yet</p>}
                            {!isMet && m.progress ? <p className="m-0 mt-1 text-[11.5px] text-slate-500">{m.progress}</p> : null}
                          </td>
                          <td className="px-3 py-3.5">
                            {isMet ? (
                              <>
                                <span className="inline-flex items-center gap-1 rounded-[4px] bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200">Met {monthName(m.metMonth!, true)}</span>
                                {m.metHash ? <p className="m-0 mt-1 truncate font-mono text-[10.5px] text-slate-400" title={m.metHash}>seal {m.metHash.slice(0, 10)}</p> : null}
                              </>
                            ) : (
                              <>
                                <span className="inline-flex items-center rounded-[4px] bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">Ahead</span>
                                <p className="m-0 mt-1 text-[11px] text-slate-400">judged at the next seal</p>
                              </>
                            )}
                          </td>
                          <td className="py-3.5 pl-3 pr-5 text-right">
                            {m.status === "ACTIVE" && retiring !== m.ref ? (
                              <button type="button" onClick={() => setRetiring(m.ref)} className="inline-flex h-7 items-center gap-1 rounded-md border border-solid border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600 hover:border-slate-300 hover:text-slate-900"><RotateCcw className="h-3 w-3" /> Retire</button>
                            ) : null}
                          </td>
                        </tr>
                        {retiring === m.ref ? (
                          <tr className="border-0 border-b border-solid border-slate-100 bg-rose-50/40">
                            <td />
                            <td colSpan={5} className="py-3 pl-3 pr-5">
                              <RetireForm milestone={m} onClose={() => setRetiring(null)} onDone={() => { setRetiring(null); list.reload(); }} />
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {retired.length ? (
            <details className="border-0 border-t border-solid border-slate-100 px-5 py-3">
              <summary className="cursor-pointer text-[12px] font-semibold text-slate-600">Retired ({retired.length})</summary>
              <ul className="m-0 mt-2 list-none space-y-1 p-0">
                {retired.map((m) => <li key={m.ref} className="text-[12px] text-slate-500"><span className="line-through">{m.name}</span>: {m.retiredReason}</li>)}
              </ul>
            </details>
          ) : null}
        </Card>

        <NewMilestone metrics={catalogue.data?.metrics ?? []} onSaved={list.reload} />
      </div>
    </div>
  );
}

const th = "border-0 border-b border-solid border-slate-200 px-3 py-2.5 font-semibold";
function shapeDetail(rule: MilestoneRule) {
  if (rule.shape === "CONSECUTIVE") return `${rule.months} sealed months in a row`;
  if (rule.shape === "PERIOD_SUM") return rule.period === "QUARTER" ? "summed over a quarter" : "summed over a year";
  return "the first seal that reaches it";
}

const input = "box-border h-10 w-full min-w-0 rounded-md border border-solid border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition-colors [font-family:inherit] placeholder:text-slate-400 hover:border-slate-400 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15";
const fieldLabel = "mb-1.5 block text-[12px] font-semibold text-slate-700";

/** A row of joined square options: one is chosen. */
function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ key: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex overflow-hidden rounded-md border border-solid border-slate-300" role="group" aria-label={label}>
      {options.map((o, i) => (
        <button
          key={o.key}
          type="button"
          onClick={() => onChange(o.key)}
          aria-pressed={value === o.key}
          className={`h-10 min-w-0 flex-1 border-0 px-2 text-[12px] font-semibold [font-family:inherit] transition-colors ${i ? "border-l border-solid border-slate-300" : ""} ${value === o.key ? "bg-[#02665e] text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function RetireForm({ milestone, onClose, onDone }: { milestone: Milestone; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await financeFetch(`/api/admin/goals/milestones/${milestone.ref}/retire`, { method: "POST", body: JSON.stringify({ reason }) });
      onDone();
    } catch (err: any) {
      setError(err?.message || "Not retired.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <span className={fieldLabel}>Retire {milestone.name}: why is it no longer tracked?</span>
      <div className="flex flex-wrap items-center gap-2">
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Replaced by a quarterly milestone" className={`${input} min-w-[14rem] flex-1`} />
        <button type="button" onClick={onClose} className="inline-flex h-10 items-center rounded-md border border-solid border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
        <button type="button" onClick={() => void save()} disabled={busy || reason.trim().length < 3} className="inline-flex h-10 items-center gap-1.5 rounded-md border-0 bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Retire</button>
      </div>
      {error ? <p className="m-0 mt-2 text-xs text-rose-700">{error}</p> : null}
    </div>
  );
}

function NewMilestone({ metrics, onSaved }: { metrics: MetricDef[]; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [shape, setShape] = useState<MilestoneRule["shape"]>("AT_SEAL");
  const [metric, setMetric] = useState("");
  const [op, setOp] = useState<"GTE" | "LTE">("GTE");
  const [value, setValue] = useState("");
  const [months, setMonths] = useState("3");
  const [period, setPeriod] = useState<"QUARTER" | "YEAR">("QUARTER");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const choices = useMemo(
    () => metrics.filter((m) => m.key !== "valuation" && (shape !== "PERIOD_SUM" || ((m.unit === "TZS" || m.unit === "COUNT") && m.key !== "revenueRunRate" && m.key !== "cash"))),
    [metrics, shape],
  );
  const def = choices.find((m) => m.key === metric) ?? null;
  const rule = { shape, metric, op, value: num(value), ...(shape === "CONSECUTIVE" ? { months: Number(months) } : {}), ...(shape === "PERIOD_SUM" ? { period } : {}) } as MilestoneRule;
  const ready = name.trim().length >= 3 && Boolean(def) && value !== "" && Number.isFinite(num(value));
  const unitHint = def ? (def.unit === "PERCENT" ? "%" : def.unit === "TZS" ? "TZS" : def.unit.toLowerCase()) : "";

  async function save() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await financeFetch("/api/admin/goals/milestones", { method: "POST", body: JSON.stringify({ name: name.trim(), rule }) });
      setName(""); setValue("");
      setDone("Added. The next seal judges it.");
      onSaved();
    } catch (err: any) {
      setError(err?.message || "Not saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Add a milestone" note="Recorded in the audit log with your name.">
      <div className="divide-y divide-slate-100">
        <div className="space-y-3 px-5 py-4">
          <label className="block">
            <span className={fieldLabel}>Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={160} placeholder="e.g. Covers its costs" className={input} />
          </label>
        </div>

        <div className="space-y-2 px-5 py-4">
          <span className={fieldLabel}>Met when</span>
          <Segmented value={shape} onChange={setShape} label="How the milestone is met" options={SHAPES.map((s) => ({ key: s.key, label: s.label }))} />
          <p className="m-0 text-[12px] leading-relaxed text-slate-500">{SHAPES.find((s) => s.key === shape)?.help}</p>
        </div>

        <div className="space-y-3 px-5 py-4">
          <label className="block">
            <span className={fieldLabel}>Metric</span>
            <select value={metric} onChange={(e) => setMetric(e.target.value)} className={input}>
              <option value="">Choose a metric</option>
              {choices.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </label>
          <div>
            <span className={fieldLabel}>Level</span>
            <div className="flex min-w-0">
              <div className="w-[9.5rem] shrink-0 [&>div]:rounded-r-none [&>div]:border-r-0">
                <Segmented value={op} onChange={setOp} label="Direction" options={[{ key: "GTE", label: "At least" }, { key: "LTE", label: "At most" }]} />
              </div>
              <div className="relative min-w-0 flex-1">
                <input value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.,-]/g, ""))} inputMode="decimal" placeholder="0" className={`${input} rounded-l-none pr-14 tabular-nums`} />
                {unitHint ? <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] font-semibold text-slate-400">{unitHint}</span> : null}
              </div>
            </div>
          </div>
          {shape === "CONSECUTIVE" ? (
            <label className="block">
              <span className={fieldLabel}>Months in a row</span>
              <input value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={`${input} tabular-nums`} />
            </label>
          ) : null}
          {shape === "PERIOD_SUM" ? (
            <div>
              <span className={fieldLabel}>Period</span>
              <Segmented value={period} onChange={setPeriod} label="Period" options={[{ key: "QUARTER", label: "Calendar quarter" }, { key: "YEAR", label: "Calendar year" }]} />
            </div>
          ) : null}
        </div>

        <div className="space-y-3 bg-slate-50/70 px-5 py-4">
          <p className={`m-0 rounded-md px-3 py-2.5 text-[12.5px] leading-snug ${def && ready ? "bg-[#f3f8f7] text-[#174f49]" : "bg-white text-slate-500 ring-1 ring-inset ring-slate-200"}`}>
            {def && ready ? <>Met when {ruleText(rule, def.label, def.unit)}.</> : "The rule reads here as one sentence once the name, metric and level are set."}
          </p>
          {error ? <p className="m-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p> : null}
          {done ? <p className="m-0 rounded-md border border-solid border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{done}</p> : null}
          <button type="button" onClick={() => void save()} disabled={!ready || busy} className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-[13px] font-semibold text-white hover:bg-[#014d47] disabled:cursor-not-allowed disabled:bg-[#02665e]/35">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add milestone
          </button>
        </div>
      </div>
    </Card>
  );
}
