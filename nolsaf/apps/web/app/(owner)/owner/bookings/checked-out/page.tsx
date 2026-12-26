"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Building2, ChevronLeft, ChevronRight, LogOut, Search, Star } from "lucide-react";
import apiClient from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import { detailsHref, leftWords, MONEY_WORDS, pageList, place, RATING_WORDS, type OwnerBooking } from "@/components/owner/bookingRow";
import { StaySteps, StayWire } from "@/components/owner/StayPath";
import { brief, easyName, monthName, plural, tzs } from "@/components/owner/lineDays";
import css from "@/components/owner/owner-bookings.module.css";
import out from "@/components/owner/check-out.module.css";

type Answer = { homes: string[]; total: number; page: number; pages: number; size: number; share: number; items: OwnerBooking[] };
type Months = { total: number; months: { month: string; stays: number; share: number }[] };

const EAT = "Africa/Dar_es_Salaam";
const monthOf = (at: string) => new Intl.DateTimeFormat("en-CA", { timeZone: EAT }).format(new Date(at)).slice(0, 7);

export default function CheckoutHistoryPage() {
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [home, setHome] = useState("");
  const [month, setMonth] = useState("");
  const [page, setPage] = useState(1);
  const [line, setLine] = useState<Months | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [busy, setBusy] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState<string | null>(null);
  const turn = useRef(0);
  const list = useRef<HTMLElement>(null);

  useEffect(() => {
    const wait = window.setTimeout(() => { setQ(typed.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(wait);
  }, [typed]);

  const load = useCallback(async (quiet = false) => {
    const mine = ++turn.current;
    if (!quiet) setBusy(true);
    // The months only help to choose; the list stands without them.
    void apiClient.get<Months>("/api/owner/bookings/months").then(({ data }) => setLine(data), () => {});
    try {
      const { data } = await apiClient.get<Answer>("/api/owner/bookings/list", { params: { stage: "checked-out", page, ...(q ? { q } : {}), ...(home ? { home } : {}), ...(month ? { month } : {}) } });
      if (mine !== turn.current) return;
      setAnswer(data);
      setProblem(null);
      setNow(Date.now());
    } catch (err) {
      if (mine === turn.current && !quiet) setProblem(err ?? true);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }, [page, q, home, month]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const back = () => { if (document.visibilityState === "visible") void load(true); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  const turnTo = (next: number) => { setPage(next); setOpen(null); list.current?.scrollIntoView({ block: "start" }); };
  const clear = () => { setTyped(""); setQ(""); setHome(""); setMonth(""); setPage(1); };
  const narrowed = Boolean(q || home || month);
  const items = answer?.items ?? [];

  return (
    <div className="w-full pb-6">
      <section className={css.card} aria-label="Check-out history">
        <header className={css.top}>
          <div>
            <h1>Check-out history</h1>
            <p>{line?.total ? `${plural(line.total, "finished stay", "finished stays")}. Touch a month to see only its stays.` : "Every finished stay, and what it brought you."}</p>
          </div>
          <Link href="/owner/bookings/check-out" className={`${out.ghost} ${out.top}`}><LogOut aria-hidden /> Departures</Link>
        </header>

        {line && line.total > 0 && (
          <div className={out.months} role="group" aria-label="Finished stays by month, your share in TZS">
            {line.months.map((m) => (
              <button key={m.month} type="button" data-some={m.stays > 0 || undefined} disabled={!m.stays} aria-pressed={month === m.month} aria-label={`${monthName(m.month, true)}, ${plural(m.stays, "stay", "stays")}, your share ${tzs(m.share)}`} onClick={() => { setMonth((old) => (old === m.month ? "" : m.month)); setPage(1); setOpen(null); }}>
                <strong>{m.stays ? brief(m.share) : "0"}</strong>
                <i />
                <b>{monthName(m.month)}</b>
                <span>{m.stays ? plural(m.stays, "stay", "stays") : "none"}</span>
              </button>
            ))}
          </div>
        )}

        {(narrowed || typed || (answer && answer.total > 0)) && (
          <div className={css.find} role="search" style={{ paddingTop: 14 }}>
            <label className={css.box}>
              <Search aria-hidden />
              <input type="search" value={typed} maxLength={80} onChange={(e) => setTyped(e.target.value)} aria-label="Search finished stays" placeholder="Guest, home or booking reference" />
            </label>
            {(answer?.homes.length ?? 0) > 1 && (
              <label className={`${css.box} ${css.homes}`}>
                <Building2 aria-hidden />
                <select value={home} aria-label="Home" onChange={(e) => { setHome(e.target.value); setPage(1); }}>
                  <option value="">All homes</option>
                  {answer?.homes.map((title) => <option key={title} value={title}>{easyName(title)}</option>)}
                </select>
              </label>
            )}
          </div>
        )}

        {problem ? (
          <div className={css.trouble}><PageProblem compact what="bookings" title="Your history did not open" cause={problem} onRetry={() => void load()} /></div>
        ) : !answer ? (
          <div className={css.wait} role="status" aria-label="Loading finished stays">{[0, 1, 2, 3].map((i) => <i key={i} />)}</div>
        ) : items.length === 0 ? (
          <div className={css.empty} role="status">
            {narrowed ? <><p>No finished stay here.</p><button type="button" onClick={clear}>Show all of them</button></>
              : <><p>No finished stays yet. A stay moves here once you check the guest out.</p><Link href="/owner/bookings/checked-in">See guests in the house</Link></>}
          </div>
        ) : (
          <section ref={list} className={`${css.list} ${busy ? css.old : ""}`} aria-busy={busy} aria-label="Finished stays">
            {items.map((b, i) => {
              const ended = monthOf(b.checkOut);
              const shown = open === b.bookingReference;
              return (
                <Fragment key={b.bookingReference}>
                  {(i === 0 || monthOf(items[i - 1].checkOut) !== ended) && <div className={css.day}>{monthName(ended, true)}</div>}
                  <div className={`${css.row} ${out.past}`}>
                    <div className={css.who}>
                      <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? null : b.bookingReference)}>{easyName(b.guestName)}</button>
                      <span>{place(b)}</span>
                    </div>
                    <StayWire booking={b} now={now} says={leftWords(b, now)} />
                    {b.left?.rating
                      ? <span className={out.rated} role="img" aria-label={`You rated this guest ${b.left.rating} of 5`} title={RATING_WORDS[b.left.rating]}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} data-on={n <= (b.left?.rating ?? 0) || undefined} aria-hidden />)}</span>
                      : <span className={out.none}>Not rated</span>}
                    <div className={css.share}>{b.share > 0 ? tzs(b.share) : <span className={css.none}>Not set</span>}<span className={out.money} data-state={b.payout.state}>{MONEY_WORDS[b.payout.state]}</span></div>
                  </div>
                  {shown && (
                    <div className={css.open}>
                      <StaySteps booking={b} now={now} />
                      {b.left?.note && <p className={out.said}>Your note: {b.left.note}</p>}
                      <div className={css.links}><Link href={detailsHref(b)}>All details</Link></div>
                    </div>
                  )}
                </Fragment>
              );
            })}
          </section>
        )}

        {answer && !problem && items.length > 0 && (
          <footer className={css.foot}>
            <p>
              <b>{plural(answer.total, "stay", "stays")}</b>{month ? ` in ${monthName(month, true)}` : ""}, your share <b>{tzs(answer.share)}</b>
              {narrowed && <> <button type="button" className={out.bare} onClick={clear}>Show all</button></>}
            </p>
            {answer.pages > 1 && (
              <nav className={css.pages} aria-label="Pages">
                <button type="button" aria-label="Page before" disabled={answer.page <= 1} onClick={() => turnTo(answer.page - 1)}><ChevronLeft aria-hidden /></button>
                {pageList(answer.page, answer.pages).map((p, i) => (p
                  ? <button key={p} type="button" aria-label={`Page ${p}`} aria-current={p === answer.page ? "page" : undefined} onClick={() => turnTo(p)}>{p}</button>
                  : <span key={`gap-${i}`} aria-hidden>...</span>))}
                <button type="button" aria-label="Next page" disabled={answer.page >= answer.pages} onClick={() => turnTo(answer.page + 1)}><ChevronRight aria-hidden /></button>
              </nav>
            )}
          </footer>
        )}
      </section>
    </div>
  );
}
