"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Save, Trash2, TriangleAlert, X } from "lucide-react";
import api from "@/lib/apiClient";
import { parseMonths } from "@/lib/nolscopeEstimateReport";
import { useIsoCountries } from "@/lib/isoCountries";
import { MONTHS, day, dayTime, said, whyNot, type Field, type Row, type Table } from "./model";
import css from "./nolscope.module.css";

type Value = string | boolean | number[];
type Change = { action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; at: string; by: string | null };
const isNumber = (field: Field) => field.kind === "number" || field.kind === "money" || field.kind === "month";

function read(field: Field, row: Row | null, start?: Record<string, string>): Value {
  const value = row ? row[field.key] : start?.[field.key];
  if (field.kind === "months") return parseMonths(value);
  if (field.kind === "yes") return Boolean(value);
  if (value == null) return !row && field.kind === "pick" && field.must ? field.options![0] : "";
  return isNumber(field) ? String(Number(value)) : String(value);
}
const send = (field: Field, value: Value) => (Array.isArray(value) || typeof value === "boolean" ? value : value.trim() === "" ? null : isNumber(field) ? Number(value) : value.trim());
const show = (value: unknown) => (value == null || value === "" ? "nothing" : typeof value === "boolean" ? (value ? "yes" : "no") : Array.isArray(value) ? parseMonths(value).map((month) => MONTHS[month - 1]).join(", ") || "nothing" : typeof value === "object" ? "changed" : String(value));

/** One rate: change it, or say it is still right. Below, who changed it before. */
export default function RatePopup({ table, row, start, onClose, onSaved }: { table: Table; row: Row | null; start?: Record<string, string>; onClose: () => void; onSaved: () => unknown }) {
  const box = useRef<HTMLDialogElement>(null);
  const fields = table.fields.filter((field) => !row || !field.fresh);
  const first = useRef(Object.fromEntries(fields.map((field) => [field.key, read(field, row, start)])) as Record<string, Value>);
  const [values, setValues] = useState(first.current);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [changes, setChanges] = useState<Change[] | null>(null);
  const countries = useIsoCountries();
  useEffect(() => { box.current?.showModal(); }, []);
  useEffect(() => {
    if (!row) return;
    let here = true;
    api.get<{ logs: Change[] }>(`/api/admin/nolscope/audit/${table.entity}/${row.id}`).then((answer) => { if (here) setChanges(answer.data.logs); }, () => {});
    return () => { here = false; };
  }, [row, table.entity]);

  const set = (field: Field, value: Value) => setValues((now) => {
    const next = { ...now, [field.key]: value };
    // The usual price follows the middle of the range until it is typed by hand.
    if (field.key === "minCost" || field.key === "maxCost") {
      const low = Number(next.minCost), high = Number(next.maxCost);
      if (next.minCost !== "" && next.maxCost !== "" && high >= low) next.averageCost = String(Math.round((low + high) * 50) / 100);
    }
    return next;
  });
  const changed = fields.filter((field) => JSON.stringify(values[field.key]) !== JSON.stringify(first.current[field.key]));
  const missing = fields.find((field) => field.must && values[field.key] === "");

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setWrong(null);
    try { await work(); await onSaved(); box.current?.close(); } catch (error) { setWrong(whyNot(error)); setBusy(false); }
  };
  const save = () => {
    if (missing) return setWrong(`${missing.label} is needed.`);
    const ask = row ? changed : fields.filter((field) => values[field.key] !== "" && !(Array.isArray(values[field.key]) && !(values[field.key] as number[]).length));
    const body = Object.fromEntries(ask.map((field) => [field.key, send(field, values[field.key])]));
    void run(() => (row ? api.put(`/api/admin/nolscope/${table.path}/${row.id}`, body) : api.post(`/api/admin/nolscope/${table.path}`, body)));
  };

  const input = (field: Field) => {
    const value = values[field.key], id = `rate-${field.key}`;
    if (field.kind === "months") {
      const picked = value as number[];
      return <div key={field.key} className={css.wide} role="group" aria-label={field.label}><span>{field.label}</span><div className={css.pickMonths}>{MONTHS.map((name, i) => <button key={name} type="button" aria-pressed={picked.includes(i + 1)} onClick={() => set(field, picked.includes(i + 1) ? picked.filter((month) => month !== i + 1) : [...picked, i + 1].sort((a, b) => a - b))}>{name}</button>)}</div></div>;
    }
    if (field.kind === "yes") return <div key={field.key} className={css.yes}><span id={id}>{field.label}</span><button type="button" role="switch" aria-checked={value as boolean} aria-labelledby={id} className={css.switch} onClick={() => set(field, !value)}><i aria-hidden /></button></div>;
    const text = value as string;
    return (
      <label key={field.key} className={field.kind === "long" ? css.wide : undefined}>
        <span>{field.label}</span>
        {field.kind === "long" ? <textarea rows={2} value={text} onChange={(event) => set(field, event.target.value)} />
          : field.kind === "pick" || field.kind === "month" || field.kind === "country" ? (
            <select value={text} onChange={(event) => set(field, event.target.value)}>
              {field.kind === "country" && <><option value="">Choose</option>{countries.map((one) => <option key={one.code} value={one.code}>{one.name}</option>)}<option value="XX">Any other passport</option></>}
              {field.kind === "month" && <><option value="">None</option>{MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}</>}
              {field.kind === "pick" && <>{text && !field.options!.includes(text) && <option value={text}>{said(text)}</option>}{field.options!.map((one) => <option key={one} value={one}>{one ? said(one) : "None"}</option>)}</>}
            </select>
          ) : <span className={css.typed}>{field.kind === "money" && <i>$</i>}<input type={isNumber(field) ? "number" : "text"} step="any" inputMode={isNumber(field) ? "decimal" : undefined} value={text} onChange={(event) => set(field, event.target.value)} /></span>}
      </label>
    );
  };

  const history = (changes ?? []).map((one) => ({ ...one, lines: one.action.endsWith("_CREATE") ? [] : table.fields.concat({ key: "isActive", label: "Used in estimates" }).filter((field) => show(one.before?.[field.key]) !== show(one.after?.[field.key])) }));
  return (
    <dialog ref={box} className={`${css.popup} ${css.edit}`} aria-labelledby="rate-title" onClose={onClose}>
      <header><i><table.Icon aria-hidden /></i><div><h2 id="rate-title">{row ? table.name(row) : `Add a ${table.one}`}</h2><p>{row ? `${table.under(row)}. ${row[table.checked] ? `Checked ${day(row[table.checked])}` : "Never checked"}` : "Used from the next estimate on"}</p></div><button type="button" onClick={() => box.current?.close()} aria-label="Close"><X aria-hidden /></button></header>
      <form onSubmit={(event) => { event.preventDefault(); save(); }}>
        <div className={css.fields}>{fields.map(input)}</div>
        {wrong && <p className={css.old} role="alert"><TriangleAlert aria-hidden />{wrong}</p>}
        <footer>
          {row && table.remove && (sure
            ? <><button type="button" className={css.away} disabled={busy} onClick={() => void run(() => api.delete(`/api/admin/nolscope/${table.path}/${row.id}`))}><Trash2 aria-hidden />Remove for good</button><button type="button" onClick={() => setSure(false)}>Keep</button></>
            : <button type="button" className={css.away} onClick={() => setSure(true)}><Trash2 aria-hidden />Remove</button>)}
          {row && !changed.length
            ? <button type="button" data-main disabled={busy} onClick={() => void run(() => api.put(`/api/admin/nolscope/${table.path}/${row.id}`, {}))}>{busy ? <Loader2 aria-hidden /> : <Check aria-hidden />}Still right</button>
            : <button type="submit" data-main disabled={busy}>{busy ? <Loader2 aria-hidden /> : <Save aria-hidden />}{row ? `Save ${changed.length === 1 ? "1 change" : `${changed.length} changes`}` : "Add"}</button>}
        </footer>
      </form>
      {history.length > 0 && (
        <details className={css.past}>
          <summary>Changed {history.length === 1 ? "once" : `${history.length} times`}</summary>
          <ol>{history.map((one, i) => <li key={i}><p><b>{one.by ?? "NoLSAF"}</b><time>{dayTime(one.at)} EAT</time></p>{one.action.endsWith("_CREATE") ? <span>Added it</span> : one.lines.length ? one.lines.map((field) => <span key={field.key}>{field.label}: {show(one.before?.[field.key])} to <b>{show(one.after?.[field.key])}</b></span>) : <span>Checked, still right</span>}</li>)}</ol>
        </details>
      )}
    </dialog>
  );
}
