"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, Check, ChevronRight, Plus, Search, TriangleAlert } from "lucide-react";
import api from "@/lib/apiClient";
import { Pager } from "@/components/admin/reports/NoLSAFReportsFrame";
import PageProblem from "@/components/ui/PageProblem";
import type { Opening } from "./NolScopeDesk";
import RatePopup from "./RatePopup";
import { OLD_AFTER_DAYS, TABLES, day, daysSince, table, whyNot, type Row, type TableKey, type Usage } from "./model";
import css from "./nolscope.module.css";

const PER_PAGE = 10;
type Lists = Partial<Record<TableKey, Row[]>>;

export default function RatesDesk({ opening, onOpen, usage }: { opening: Opening; onOpen: (key: TableKey) => void; usage: Usage | null }) {
  const [lists, setLists] = useState<Lists>({});
  const [failed, setFailed] = useState<Partial<Record<TableKey, unknown>>>({});
  const [q, setQ] = useState("");
  const [only, setOnly] = useState(Boolean(opening.old));
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<{ row: Row | null; start?: Record<string, string> } | null>(opening.start ? { row: null, start: opening.start } : null);
  const [turning, setTurning] = useState<number | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const here = table(opening.key)!, rows = lists[here.key];

  const load = useCallback(async (key: TableKey) => {
    const one = table(key)!;
    try {
      const answer = await api.get<Record<string, Row[]>>(`/api/admin/nolscope/${one.path}`);
      setLists((now) => ({ ...now, [key]: answer.data[one.list] ?? [] }));
      setFailed((now) => ({ ...now, [key]: undefined }));
    } catch (error) { setFailed((now) => ({ ...now, [key]: error })); }
  }, []);
  useEffect(() => { for (const one of TABLES) void load(one.key); }, [load]);

  const isOld = (row: Row, key: TableKey = here.key) => (key === "charges" && row.adultForeignerFee == null) || key !== "sites" && key !== "rules" && row.isActive !== false && (daysSince(row[table(key)!.checked]) ?? (key === "charges" ? Infinity : 0)) >= OLD_AFTER_DAYS;
  const asked = useMemo(() => {
    const list = here.key === "places" ? usage?.places : here.key === "visas" ? usage?.countries : null;
    return list ? new Map(list.map((one) => [one.code, one.count])) : null;
  }, [here.key, usage]);
  const askedFor = (row: Row) => asked?.get(here.key === "places" ? row.destinationCode : row.nationality) ?? 0;

  const words = q.trim().toLowerCase();
  const found = (rows ?? []).filter((row) => (!only || isOld(row)) && (!words || `${here.name(row)} ${here.under(row)}`.toLowerCase().includes(words)));
  if (asked) found.sort((a, b) => askedFor(b) - askedFor(a));
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE)), at = Math.min(page, pages), olds = (rows ?? []).filter((row) => isOld(row)).length;

  const go = (key: TableKey) => { setQ(""); setOnly(false); setPage(1); setSaid(null); onOpen(key); };
  const flip = async (row: Row) => {
    setTurning(row.id);
    setSaid(null);
    try { await api.put(`/api/admin/nolscope/${here.path}/${row.id}`, { isActive: !row.isActive }); await load(here.key); } catch (error) { setSaid(whyNot(error)); } finally { setTurning(null); }
  };

  return (
    <>
      <nav className={`${css.card} ${css.tables}`} aria-label="Rate lists">
        {TABLES.map(({ key, label, Icon }) => {
          const list = lists[key], much = (list ?? []).filter((row) => isOld(row, key)).length;
          return <button key={key} type="button" aria-current={key === here.key ? "true" : undefined} onClick={() => go(key)}><i><Icon aria-hidden /></i><b>{list ? list.length : failed[key] ? "?" : "..."}</b><span>{label}</span>{much > 0 && <em title={`${much} not checked for 6 months`}>{much}</em>}</button>;
        })}
      </nav>
      <section className={`${css.card} ${css.list} ${css.rates}`}>
        <header>
          <h2>{here.label}</h2>
          {(olds > 0 || only) && <button type="button" className={css.oldest} aria-pressed={only} onClick={() => { setOnly(!only); setPage(1); }}><CalendarClock aria-hidden />{olds} to check</button>}
          <label><Search aria-hidden /><input type="search" value={q} onChange={(event) => { setQ(event.target.value); setPage(1); }} placeholder="Find" aria-label={`Find in ${here.label}`} /></label>
          {here.add && <button type="button" className={css.add} onClick={() => setEdit({ row: null })}><Plus aria-hidden />Add</button>}
        </header>
        {said && <p className={css.old} role="alert"><TriangleAlert aria-hidden />{said}</p>}
        {!rows ? (failed[here.key] ? <PageProblem compact what="list" cause={failed[here.key]} onRetry={() => load(here.key)} /> : <p className={css.wait} role="status"><i className={css.scan} aria-hidden />Opening the list</p>)
          : !found.length ? <p className={css.empty}><Check aria-hidden />{only ? "Everything here was checked in the last 6 months." : words ? "Nothing with that name." : "Nothing here yet."}</p>
          : (
            <ul>
              {found.slice((at - 1) * PER_PAGE, at * PER_PAGE).map((row) => (
                <li key={row.id} data-off={row.isActive === false || undefined}>
                  <button type="button" onClick={() => setEdit({ row })}>
                    <span className={css.who}><b>{here.name(row)}</b><small>{here.under(row)}</small></span>
                    {here.facts.map(([label, text]) => <span key={label} className={css.fact}><b>{text(row)}</b><small>{label}</small></span>)}
                    <span className={css.fact}>{asked ? <><b>{askedFor(row) || "Not yet"}</b><small>Asked for</small></> : null}</span>
                    <span className={css.fact} data-old={isOld(row) || undefined}><b>{row[here.checked] ? day(row[here.checked]) : "Never"}</b><small>Checked</small></span>
                    <ChevronRight aria-hidden />
                  </button>
                  {"isActive" in row && <button type="button" role="switch" aria-checked={row.isActive} disabled={turning === row.id} className={css.switch} onClick={() => void flip(row)} aria-label={`Use ${here.name(row)} in estimates`} title={row.isActive ? "Used in estimates" : "Left out of estimates"}><i aria-hidden /></button>}
                </li>
              ))}
            </ul>
          )}
        <Pager page={at} total={found.length} name={here.label} onPage={setPage} />
      </section>
      {edit && <RatePopup table={here} row={edit.row} start={edit.start} onClose={() => setEdit(null)} onSaved={() => load(here.key)} />}
    </>
  );
}
