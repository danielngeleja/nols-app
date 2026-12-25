"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Compass, RefreshCw, TriangleAlert, Wallet } from "lucide-react";
import api from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import RatesDesk from "./RatesDesk";
import UsageView, { type Narrow } from "./UsageView";
import { PERIODS, dayTime, table, type TableKey, type Usage } from "./model";
import css from "./nolscope.module.css";

/** What the rates open on: a list, and a new record already half filled in. */
export type Opening = { key: TableKey; start?: Record<string, string>; old?: boolean };

export default function NolScopeDesk({ opens }: { opens: string | null }) {
  const [rates, setRates] = useState<Opening | null>(() => { const found = table(opens); return found ? { key: found.key } : null; });
  const [data, setData] = useState<Usage | null>(null);
  const [days, setDays] = useState(90);
  const [narrow, setNarrow] = useState<Narrow>({ country: null, place: null });
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState<unknown>(null);
  const turn = useRef(0);

  const load = useCallback(async (fresh = false) => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const answer = await api.get<Usage>("/api/admin/nolscope/usage", { params: { days, country: narrow.country ?? undefined, place: narrow.place ?? undefined, page, fresh: fresh ? 1 : undefined } });
      if (mine !== turn.current) return;
      setData(answer.data);
      setFailed(null);
    } catch (error) {
      if (mine === turn.current) setFailed(error);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }, [days, narrow, page]);
  useEffect(() => { void load(); }, [load]);

  // The address remembers the open list, so a reload or a shared link comes back to it.
  const open = (next: Opening | null) => {
    setRates(next);
    window.history.replaceState(null, "", next ? `?rates=${next.key}` : window.location.pathname);
  };
  const choose = (next: Partial<Narrow>) => { setPage(1); setNarrow((now) => ({ ...now, ...next })); };

  return (
    <div className={css.page}>
      <header className={css.head}>
        <h1>NoLScope</h1>
        <nav aria-label="NoLScope">
          <button type="button" aria-current={rates ? undefined : "page"} onClick={() => open(null)}><Compass aria-hidden />Travellers</button>
          <button type="button" aria-current={rates ? "page" : undefined} onClick={() => open(rates ?? { key: "places" })}><Wallet aria-hidden />Rates</button>
        </nav>
        {!rates && (
          <div className={css.when} role="group" aria-label="Period">
            {PERIODS.map(([value, label]) => <button key={value} type="button" aria-pressed={days === value} onClick={() => { setPage(1); setDays(value); }}>{label}</button>)}
          </div>
        )}
        {!rates && data && <button type="button" className={css.again} data-on={busy || undefined} disabled={busy} onClick={() => void load(true)} aria-label="Read again" title={`Read ${dayTime(data.checkedAt)} EAT`}><RefreshCw aria-hidden /></button>}
      </header>
      {rates ? <RatesDesk opening={rates} onOpen={(key) => open({ key })} usage={data} />
        : !data ? (failed ? <PageProblem what="NoLScope use" cause={failed} onRetry={() => load(true)} /> : <section className={`${css.card} ${css.first}`} role="status"><i className={css.scan} aria-hidden /><p>Reading every estimate</p></section>)
        : <>
            {failed ? <p className={css.old} role="alert"><TriangleAlert aria-hidden />Not read again. These are the figures from {dayTime(data.checkedAt)} EAT.</p> : null}
            <UsageView data={data} busy={busy} narrow={narrow} onNarrow={choose} onPage={setPage} onRates={open} />
          </>}
    </div>
  );
}
