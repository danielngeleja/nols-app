"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlarmClock, ChevronRight, ScrollText } from "lucide-react";
import SalesCard, { Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import apiClient from "@/lib/apiClient";
import { Medal, MoneyBar } from "../Value";
import { RANK, type AllReports } from "../deals";
import { inWords, n, tsh } from "../model";
import { PROGRAMMES, keepProgramme } from "../parts";
import shared from "../programmes.module.css";
import css from "./reports.module.css";

/** Every programme together: sponsor money, ranks, what is late, and what the community received. */
export default function ProgrammeReports() {
  const [data, setData] = useState<AllReports | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(""), router = useRouter();
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setData((await apiClient.get<AllReports>("/api/admin/sales/programme-reports")).data); } catch (cause: any) { setError(cause?.response?.data?.error || "The reports did not open. Please try again."); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const open = (key: string, part: string) => { keepProgramme(key); router.push(`${PROGRAMMES}/${part}`); };
  const most = Math.max(1, ...(data?.ranks.map((r) => r.promised) ?? []));
  return (
    <SalesCard title="Reports" says="All programmes together" onRefresh={() => void load()} loading={loading}>
      <Note bad text={error} onClose={() => setError("")} />
      {!data ? (loading ? <Waiting label="Adding up the programmes" /> : null) : !data.programmes.length ? <div className={shared.none}><i aria-hidden><ScrollText size={20} /></i><b>Nothing to report yet</b><span>Figures show here once a sponsor&apos;s money is written or tickets open.</span></div> : <>
        <SalesLead label="Received from sponsors" big={tsh(data.money.received)} says={`of ${tsh(data.money.promised)} promised${data.money.goods ? `. Goods worth ${tsh(data.money.goods)} are not counted` : ""}`} />
        <div className={css.bar}><MoneyBar {...data.money} /></div>
        <div className={css.two}>
          <section><h2>By rank</h2><ul className={css.ranks}>{data.ranks.map((r) => <li key={r.rank} data-none={!r.sponsors || undefined}><Medal rank={r.rank} /><p><b>{RANK[r.rank].label}</b><small>{n(r.sponsors)} {r.sponsors === 1 ? "sponsor" : "sponsors"}</small></p><span aria-hidden><i style={{ width: `${(r.promised / most) * 100}%` }}><em style={{ width: `${r.promised ? (r.received / r.promised) * 100 : 0}%` }} /></i></span><strong>{r.promised ? tsh(r.promised) : ""}</strong></li>)}</ul></section>
          <section><h2>Late now{data.late.length ? <b>{tsh(data.money.late)}</b> : null}</h2>{data.late.length ? <ul className={css.late}>{data.late.slice(0, 8).map((l, i) => <li key={i}><button type="button" onClick={() => open(l.key, "sponsors")}><i aria-hidden><AlarmClock /></i><span><b>{l.sponsor}</b><small>{l.label}, {l.programme}</small></span><strong>{tsh(l.amount)}<small>since {inWords(l.dueOn)}</small></strong></button></li>)}</ul> : <p className={shared.empty}>No payment is late.</p>}</section>
        </div>
        <section className={css.all}>
          <h2>Each programme<span>{tsh(data.community.given)} given to the community, of {tsh(data.community.due)}</span></h2>
          <ul>{data.programmes.map((p) => <li key={p.key}><button type="button" onClick={() => open(p.key, "sponsors")}>
            <span><b>{p.title}</b><small>{p.dates}, {n(p.sponsors)} {p.sponsors === 1 ? "sponsor" : "sponsors"}</small></span>
            <span data-name="Received"><b>{tsh(p.received)}</b><small data-warm={p.late ? "" : undefined}>{p.late ? `${tsh(p.late)} late` : `of ${tsh(p.promised)}`}</small></span>
            <span data-name="NoLSAF earned"><b>{tsh(p.income)}</b><small>from this event</small></span>
            <span data-name="Community"><b>{tsh(p.given)}</b><small>of {tsh(p.due)}, at {p.percent}%</small></span>
            <ChevronRight aria-hidden />
          </button></li>)}</ul>
        </section>
      </>}
    </SalesCard>
  );
}
