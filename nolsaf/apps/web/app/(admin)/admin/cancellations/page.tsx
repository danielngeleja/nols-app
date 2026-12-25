"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BedDouble, Check, ChevronRight, Mountain, RefreshCw, Search, TriangleAlert, X } from "lucide-react";
import api from "@/lib/apiClient";
import { Pager } from "@/components/admin/reports/NoLSAFReportsFrame";
import PageProblem from "@/components/ui/PageProblem";
import { ENDS, ROAD, cash, isLate, nameOf, since, type Desk, type Row, type Service, type Step } from "./model";
import { Waiting } from "./parts";
import css from "./cancellations.module.css";

type Asked = { service: Service; step: Step | null; q: string; page: number };
const SERVICES: Array<[Service, string]> = [["all", "All"], ["stays", "Stays"], ["tours", "Tours"]];

export default function CancellationsPage() {
  const [data, setData] = useState<Desk | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState<unknown>(null);
  const turn = useRef(0);

  // Older links open this page on tours.
  useEffect(() => {
    const service = new URLSearchParams(window.location.search).get("service");
    setAsked({ service: service === "tours" || service === "stays" ? service : "all", step: null, q: "", page: 1 });
  }, []);
  const load = useCallback(async () => {
    if (!asked) return;
    const mine = ++turn.current;
    setBusy(true);
    try {
      const { service, step, q, page } = asked;
      const answer = await api.get<Desk>("/api/admin/cancellations", { params: { service, step: step ?? undefined, q: q || undefined, page } });
      if (mine !== turn.current) return;
      setData(answer.data);
      setFailed(null);
    } catch (error) {
      if (mine === turn.current) setFailed(error);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }, [asked]);
  useEffect(() => { void load(); }, [load]);
  // Search runs after a short pause, not on every key.
  useEffect(() => {
    const wait = window.setTimeout(() => setAsked((now) => (!now || now.q === typed.trim() ? now : { ...now, q: typed.trim(), page: 1 })), 350);
    return () => window.clearTimeout(wait);
  }, [typed]);

  if (!data || !asked) return failed ? <PageProblem what="cancellations" title="The cancellations did not open" cause={failed} onRetry={load} /> : <Waiting text="Reading the cancellations" />;

  const pick = (next: Partial<Asked>) => setAsked((now) => now && { ...now, page: 1, ...next });
  const service = (next: Service) => { pick({ service: next, step: null }); window.history.replaceState(null, "", next === "all" ? window.location.pathname : `?service=${next}`); };
  const owed = Object.entries(data.owed).map(([currency, amount]) => cash(amount, currency)).join(" + ");
  const node = ({ key, label, Icon }: (typeof ROAD)[number]) => {
    const count = data.steps[key], on = asked.step === key;
    return <li key={key} data-none={count ? undefined : ""} data-owed={key === "refund" && count ? "" : undefined}><button type="button" disabled={!count && !on} aria-pressed={on} onClick={() => pick({ step: on ? null : key })}><i aria-hidden><Icon /></i><b>{count}</b><span>{label}</span>{key === "refund" && owed && <small>{owed}</small>}</button></li>;
  };
  return (
    <div className={css.page}>
      <section className={css.card} aria-busy={busy}>
        <header className={css.head}>
          <h1>Cancellations</h1>
          <div className={css.pick} role="group" aria-label="Which bookings">{SERVICES.map(([key, label]) => <button key={key} type="button" aria-pressed={asked.service === key} onClick={() => service(key)}>{label}<em>{key === "all" ? data.services.stays + data.services.tours : data.services[key]}</em></button>)}</div>
          <button type="button" onClick={() => void load()} disabled={busy} aria-label="Read again" title="Read again"><RefreshCw aria-hidden className={busy ? css.turning : undefined} /></button>
        </header>
        {Boolean(failed) && <p className={css.wrong} role="alert"><TriangleAlert aria-hidden />Could not read again. This is what we had before.</p>}
        <div className={css.road}><ol>{ROAD.map(node)}</ol><ul>{ENDS.map(node)}</ul></div>
      </section>

      <section className={`${css.card} ${css.list}`} aria-busy={busy}>
        <header>
          <h2>{asked.step ? nameOf(asked.step) : "Every request"}</h2><p aria-live="polite">{data.found}</p>
          {asked.step && <button type="button" onClick={() => pick({ step: null })}>Show all<X aria-hidden /></button>}
          <label><Search aria-hidden /><input type="search" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Code, guest or place" aria-label="Search cancellations" /></label>
        </header>
        {data.items.length === 0 ? <p className={css.empty}><Check aria-hidden />{asked.q ? "Nothing matches that search" : asked.step ? "Nothing here" : "Nobody has asked to cancel"}</p> : <ul>{data.items.map((row) => <Line key={row.href} row={row} />)}</ul>}
        <Pager page={data.page} total={data.found} name="Cancellations" onPage={(page) => pick({ page })} />
      </section>
    </div>
  );
}

function Line({ row }: { row: Row }) {
  const over = !ROAD.slice(0, 4).some(({ key }) => key === row.step), late = isLate(row.step, row.movedAt), at = ROAD.findIndex(({ key }) => key === row.step), Icon = row.service === "tours" ? Mountain : BedDouble;
  return (
    <li>
      <Link href={row.href} data-late={late || undefined} data-over={over || undefined}>
        <i className={css.kind} title={row.service === "tours" ? "Tour" : "Stay"} aria-hidden><Icon /></i>
        <span className={css.who}><b>{row.title}</b><span>{[row.who, row.code].filter(Boolean).join(" · ")}</span></span>
        <span className={css.where}><span className={css.dots} data-stopped={at < 0 || undefined} aria-hidden>{ROAD.filter(({ key }) => key !== "guest").map(({ key }) => <i key={key} data-on={at >= ROAD.findIndex((one) => one.key === key) || undefined} />)}</span><b>{nameOf(row.step)}</b></span>
        <span className={css.much}>{row.money != null ? <b>{cash(row.money, row.currency)}</b> : row.percent != null && <b>{row.percent}% back</b>}</span>
        <span className={css.wait}><b>{since(row.movedAt)}</b>{over ? "ago" : late ? "late" : "waiting"}</span>
        <ChevronRight aria-hidden />
      </Link>
    </li>
  );
}
