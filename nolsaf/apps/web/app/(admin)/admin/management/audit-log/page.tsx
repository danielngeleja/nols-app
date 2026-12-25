"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight, Check, Circle, Download, Eye, Headset, Loader2, RefreshCw, Search, ShieldCheck, TriangleAlert, X } from "lucide-react";
import api from "@/lib/apiClient";
import { activityHref, sayActivity } from "@/lib/adminActivity";
import { Pager } from "@/components/admin/reports/NoLSAFReportsFrame";
import PageProblem from "@/components/ui/PageProblem";
import { AREAS, PERIODS, clock, dayKey, full, said, type Book, type Entry } from "./model";
import css from "./audit-log.module.css";

type Asked = { period: string; area: string; who: string; day: string; q: string; page: number };
const MARK = { good: Check, stop: X, print: Eye, plain: Circle };
const params = ({ page, ...rest }: Asked) => ({ ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value)), page });

export default function AuditLogPage() {
  const [book, setBook] = useState<Book | null>(null);
  const [asked, setAsked] = useState<Asked>({ period: "month", area: "", who: "", day: "", q: "", page: 1 });
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState<unknown>(null);
  const [taking, setTaking] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [open, setOpen] = useState<Entry | null>(null);
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const answer = await api.get<Book>("/api/admin/audits", { params: params(asked) });
      if (mine !== turn.current) return;
      setBook(answer.data);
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
    const wait = window.setTimeout(() => setAsked((now) => (now.q === typed.trim() ? now : { ...now, q: typed.trim(), page: 1 })), 350);
    return () => window.clearTimeout(wait);
  }, [typed]);

  const take = async () => {
    setTaking(true);
    setWrong(null);
    try {
      const answer = await api.get("/api/admin/audits/export.csv", { params: params(asked), responseType: "blob" }), url = URL.createObjectURL(answer.data as Blob), link = document.createElement("a");
      link.href = url;
      link.download = `nolsaf-audit-log-${dayKey(new Date())}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setWrong("The file was not made. Try again.");
    } finally {
      setTaking(false);
    }
  };

  if (!book) {
    if (failed) return <PageProblem what="audit log" cause={failed} onRetry={load} />;
    return <div className={css.page}><section className={`${css.card} ${css.first}`} role="status"><i className={css.scan} aria-hidden /><p>Reading the audit log</p></section></div>;
  }

  const pick = (next: Partial<Asked>) => setAsked((now) => ({ ...now, page: 1, ...next }));
  const total = Object.values(book.areas).reduce((sum, count) => sum + count, 0), today = dayKey(new Date());
  return (
    <div className={css.page}>
      <section className={css.card} aria-busy={busy}>
        <header className={css.head}>
          <h1>Audit log</h1>
          <p><b>{total.toLocaleString("en-GB")}</b> {total === 1 ? "action" : "actions"} by <b>{book.people.length}</b> {book.people.length === 1 ? "person" : "people"} <span>EAT</span></p>
          <div className={css.periods} role="group" aria-label="Period">{PERIODS.map(([key, label]) => <button key={key} type="button" aria-pressed={asked.period === key} onClick={() => pick({ period: key, day: "", who: "" })}>{label}</button>)}</div>
          <button type="button" className={css.icon} onClick={() => void load()} disabled={busy} aria-label="Read again" title="Read again"><RefreshCw aria-hidden className={busy ? css.turning : undefined} /></button>
        </header>
        {(wrong || Boolean(failed)) && <p className={css.wrong} role="alert"><TriangleAlert aria-hidden />{wrong ?? "Could not read again. This is the last answer."}</p>}
        {book.capped && <p className={css.wrong}><TriangleAlert aria-hidden />This period holds more than can be read at once. Older actions are left out, so choose a shorter one.</p>}

        <Days book={book} chosen={asked.day} onPick={(day) => pick({ day: day === asked.day ? "" : day })} />

        <div className={css.desk}>
          <nav aria-label="What was touched">
            <ul className={css.rail}>
              {AREAS.map(([key, label, Icon]) => (
                <li key={key || "all"}><button type="button" aria-pressed={asked.area === key} onClick={() => pick({ area: key })}><i aria-hidden><Icon /></i><span>{label}</span><b>{(key ? book.areas[key] ?? 0 : total).toLocaleString("en-GB")}</b></button></li>
              ))}
            </ul>
          </nav>

          <div className={css.list}>
            <header>
              <select value={asked.who} onChange={(event) => pick({ who: event.target.value })} aria-label="Who did it"><option value="">Everyone</option>{book.people.map((one) => <option key={one.ref} value={one.ref}>{one.name} ({one.count})</option>)}</select>
              <label><Search aria-hidden /><input type="search" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Name, action or detail" aria-label="Search the log" /></label>
              {asked.day && <button type="button" className={css.day} onClick={() => pick({ day: "" })} aria-label={`Stop showing only ${said(asked.day)}`}>{said(asked.day, true)}<X aria-hidden /></button>}
              <button type="button" className={css.take} onClick={() => void take()} disabled={taking || !book.found}>{taking ? <Loader2 className={css.turning} aria-hidden /> : <Download aria-hidden />}Export {book.found.toLocaleString("en-GB")}</button>
            </header>
            {book.items.length === 0 ? <p className={css.empty}>{asked.q || asked.who || asked.area || asked.day ? "Nothing matches" : "Nothing was done in this period"}</p> : (
              <ol className={css.thread}>{book.items.map((item, i) => <Line key={`${item.at}-${i}`} item={item} day={i === 0 || dayKey(book.items[i - 1].at) !== dayKey(item.at) ? (dayKey(item.at) === today ? "Today" : said(dayKey(item.at), true)) : ""} onOpen={() => setOpen(item)} />)}</ol>
            )}
            <Pager page={book.page} total={book.found} name="Audit log" onPage={(page) => pick({ page })} />
          </div>
        </div>
      </section>
      {open && <EntryPopup item={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Every day or month of the period on one line. A press shows only that one. */
function Days({ book, chosen, onPick }: { book: Book; chosen: string; onPick: (key: string) => void }) {
  const [over, setOver] = useState<string | null>(null), most = Math.max(1, ...book.bars.map((bar) => bar.count)), shown = book.bars.find((bar) => bar.key === (over ?? chosen)), busiest = book.bars.reduce((top, bar) => (bar.count > top.count ? bar : top), book.bars[0]);
  if (!book.bars.length) return null;
  const told = shown ?? busiest;
  return (
    <div className={css.days}>
      <p aria-live="polite">{!shown && told.count > 0 && <span>Busiest</span>}<b>{said(told.key)}</b> {told.count} {told.count === 1 ? "action" : "actions"}</p>
      <div className={css.bars} role="group" aria-label={book.byMonth ? "Actions each month" : "Actions each day"} onMouseLeave={() => setOver(null)}>
        {book.bars.map((bar) => (
          <button key={bar.key} type="button" disabled={!bar.count} aria-pressed={chosen === bar.key} data-dim={(chosen && chosen !== bar.key) || undefined} aria-label={`${said(bar.key)}, ${bar.count}`} onMouseEnter={() => setOver(bar.key)} onFocus={() => setOver(bar.key)} onBlur={() => setOver(null)} onClick={() => onPick(bar.key)}>
            <i style={{ "--tall": bar.count / most } as CSSProperties} />
          </button>
        ))}
      </div>
      <p className={css.ends} aria-hidden><span>{said(book.bars[0].key, true)}</span><span>{said(book.bars[book.bars.length - 1].key, true)}</span></p>
    </div>
  );
}

function Line({ item, day, onOpen }: { item: Entry; day: string; onOpen: () => void }) {
  const told = sayActivity(item), Icon = MARK[told.tone], first = item.facts.find((fact) => fact.was != null) ?? item.facts[0];
  return (
    <li>
      <button type="button" onClick={onOpen}>
        <span className={css.date}>{day}</span>
        <i data-tone={told.tone}><Icon aria-hidden /></i>
        <span className={css.said}>
          <span>{told.who} {told.did}{told.name && <> <b>{told.name}</b></>}{item.support && <Headset aria-label="In a support session" />}</span>
          {first && <small>{first.label}: {first.was != null && <>{first.was} <ArrowRight aria-label="to" /> </>}{first.now ?? "nothing"}{item.facts.length > 1 && ` and ${item.facts.length - 1} more`}</small>}
        </span>
        <time dateTime={item.at} title={full(item.at)}>{clock(item.at)}</time>
      </button>
    </li>
  );
}

function EntryPopup({ item, onClose }: { item: Entry; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), told = sayActivity(item), Icon = MARK[told.tone], href = activityHref(item);
  useEffect(() => { box.current?.showModal(); }, []);
  const seal = item.held ? "Kept on legal hold" : item.keptUntil ? `Kept until ${new Date(item.keptUntil).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" })}` : null;
  return (
    <dialog ref={box} className={css.popup} aria-labelledby="entry-title" onClose={onClose} onClick={(event) => { if (event.target === box.current) box.current?.close(); }}>
      <header><i data-tone={told.tone}><Icon aria-hidden /></i><div><h2 id="entry-title">{told.who} {told.did} {told.name}</h2><p>{full(item.at)}</p></div><button type="button" onClick={() => box.current?.close()} aria-label="Close"><X aria-hidden /></button></header>
      {item.support && <p className={css.support}><Headset aria-hidden />Done inside this account, in a support session</p>}
      {item.facts.length ? (
        <dl>{item.facts.map((fact) => <div key={fact.label} data-changed={fact.was != null || undefined}><dt>{fact.label}</dt><dd>{fact.was != null && <><s>{fact.was}</s><ArrowRight aria-label="became" /></>}<b>{fact.now ?? "Nothing"}</b></dd></div>)}</dl>
      ) : <p className={css.quiet}>No more was written with this action.</p>}
      <footer>
        <p>{[item.device, item.ip, seal].filter(Boolean).join(" · ")}{item.sealed && <span title="Part of the chain that shows if a record is changed"><ShieldCheck aria-hidden />Sealed</span>}</p>
        {href && <Link href={href}>Open record<ArrowRight aria-hidden /></Link>}
      </footer>
    </dialog>
  );
}
