"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, Check, Layers, Loader2, RefreshCw, RotateCcw, Search, TriangleAlert, UserPlus, X } from "lucide-react";
import api from "@/lib/apiClient";
import { Pager } from "@/components/admin/reports/NoLSAFReportsFrame";
import PageProblem from "@/components/ui/PageProblem";
import { clock, iconOf, cash, on, sums, type View, type Work, type WorkPage } from "./model";
import css from "./action-center.module.css";

type Asked = { view: View; kind: string; q: string; page: number };
const VIEWS: Array<[View, string]> = [["open", "To do"], ["mine", "Mine"], ["closed", "Closed"]];
const EMPTY: Record<View, string> = { open: "Nothing waits for you", mine: "You have not taken anything", closed: "Nothing closed yet" };
const NOTE_MIN = 5;
const reason = (error: unknown) => (error as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "That did not work. Try again.";

export default function ActionCenterPage() {
  const [data, setData] = useState<WorkPage | null>(null);
  const [asked, setAsked] = useState<Asked>({ view: "open", kind: "", q: "", page: 1 });
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(true);
  const [acting, setActing] = useState<number | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const [review, setReview] = useState<Work | null>(null);
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const { view, kind, q, page } = asked;
      const answer = await api.get<WorkPage>("/api/admin/action-center", { params: { view, kind: kind || undefined, q: q || undefined, page } });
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
    const wait = window.setTimeout(() => setAsked((now) => (now.q === typed.trim() ? now : { ...now, q: typed.trim(), page: 1 })), 350);
    return () => window.clearTimeout(wait);
  }, [typed]);

  const act = async (work: Work, action: "CLAIM" | "UNASSIGN" | "RESOLVE" | "REOPEN", note?: string) => {
    if (!work.id) return;
    setActing(work.id);
    setWrong(null);
    try {
      await api.patch(`/api/admin/action-center/work-items/${work.id}`, { action, note });
      setReview(null);
      await load();
    } catch (error) {
      setWrong(reason(error));
    } finally {
      setActing(null);
    }
  };

  if (!data) {
    if (failed) return <PageProblem what="work list" cause={failed} onRetry={load} />;
    return <div className={css.page}><section className={`${css.card} ${css.first}`} role="status"><i className={css.scan} aria-hidden /><p>Reading what needs you</p></section></div>;
  }

  const pick = (next: Partial<Asked>) => setAsked((now) => ({ ...now, page: 1, ...next }));
  const money = sums(data.money), rail = [{ title: "", category: "", count: data.open, late: data.late }, ...data.kinds];
  return (
    <div className={css.page}>
      <section className={css.card} aria-busy={busy}>
        <header className={css.head}>
          <h1>Action Center</h1>
          <p className={css.pulse} data-late={data.late ? "" : undefined}><i aria-hidden /><b>{data.open}</b> to do{data.late > 0 && <><b>{data.late}</b> late</>}{money && <><b>{money}</b> waiting</>}</p>
          <Link href="/admin/observability">Platform problems</Link>
          <button type="button" onClick={() => void load()} disabled={busy} aria-label="Read again" title="Read again"><RefreshCw aria-hidden className={busy ? css.turning : undefined} /></button>
        </header>
        {(wrong || Boolean(failed)) && <p className={css.wrong} role="alert"><TriangleAlert aria-hidden />{wrong ?? `Could not read again. This is from ${on(data.checkedAt)}.`}</p>}

        <div className={css.desk}>
          <nav aria-label="What needs doing">
            <ul className={css.rail}>
              {rail.map(({ title, category, count, late }) => {
                const Icon = title ? iconOf(category) : Layers, chosen = asked.view === "open" && asked.kind === title;
                return (
                  <li key={title || "all"} data-late={late ? "" : undefined}>
                    <button type="button" aria-pressed={chosen} onClick={() => pick({ view: "open", kind: title })}><i aria-hidden><Icon /></i><span>{title || "Everything"}</span><b>{count}</b></button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className={css.list}>
            <header>
              <div className={css.views} role="group" aria-label="Which work">{VIEWS.map(([key, label]) => <button key={key} type="button" aria-pressed={asked.view === key} onClick={() => pick({ view: key, kind: "" })}>{label}{key === "mine" && data.mine > 0 && <em>{data.mine}</em>}</button>)}</div>
              <label><Search aria-hidden /><input type="search" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Person, code or place" aria-label="Search work" /></label>
            </header>
            {data.items.length === 0 ? <p className={css.empty}><Check aria-hidden />{asked.q ? "Nothing matches that search" : EMPTY[asked.view]}</p> : (
              <ul className={css.rows}>{data.items.map((work, i) => <Row key={`${work.id ?? work.href}-${i}`} work={work} closed={asked.view === "closed"} busy={acting === work.id && work.id !== null} act={act} onReview={() => { setWrong(null); setReview(work); }} />)}</ul>
            )}
            <Pager page={data.page} total={data.found} name="Work" onPage={(page) => pick({ page })} />
          </div>
        </div>
      </section>
      {review && <ReviewPopup work={review} wrong={wrong} busy={acting === review.id} onClose={() => setReview(null)} onDone={(note) => void act(review, "RESOLVE", note)} />}
    </div>
  );
}

function Row({ work, closed, busy, act, onReview }: { work: Work; closed: boolean; busy: boolean; act: (work: Work, action: "CLAIM" | "UNASSIGN" | "REOPEN") => Promise<void>; onReview: () => void }) {
  const due = closed ? null : clock(work.dueAt), initials = (work.owner ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return (
    <li data-late={work.late || undefined} aria-busy={busy}>
      <span className={css.when}>{closed ? <Check aria-hidden /> : due ? <><b>{due.number}</b>{due.word}</> : <b>Open</b>}</span>
      <div className={css.what}>
        <Link href={work.href}>{work.title}</Link>
        <p>{[work.subject, work.says].filter((one, i, all) => one && all.indexOf(one) === i).join(" · ")}</p>
        {closed && <p className={css.said}>{work.note}{work.closedAt && ` ${on(work.closedAt)}`}</p>}
      </div>
      {work.money && <b className={css.money}>{cash(work.money.amount, work.money.currency)}</b>}
      <div className={css.acts}>
        {closed ? work.byNote && <button type="button" disabled={busy} onClick={() => void act(work, "REOPEN")} title="Put it back on the list"><RotateCcw aria-hidden />Put back</button> : (
          <>
            {busy ? <Loader2 className={css.turning} aria-hidden /> : work.owner
              ? <button type="button" className={css.owner} data-mine={work.mine || undefined} onClick={() => void act(work, "UNASSIGN")} aria-label={`${work.mine ? "You have" : `${work.owner} has`} this. Let it go`} title={`${work.mine ? "You have this" : work.owner}. Press to let it go`}>{initials}</button>
              : work.id && <button type="button" className={css.take} onClick={() => void act(work, "CLAIM")} aria-label="Take this" title="Take this"><UserPlus aria-hidden /></button>}
            {work.byNote && work.id && <button type="button" disabled={busy} onClick={onReview}><Check aria-hidden />Reviewed</button>}
            <Link href={work.href}>{work.action}<ArrowRight aria-hidden /></Link>
          </>
        )}
      </div>
    </li>
  );
}

/** A booking check has nothing to finish on its own record, so a person says what they found. */
function ReviewPopup({ work, wrong, busy, onClose, onDone }: { work: Work; wrong: string | null; busy: boolean; onClose: () => void; onDone: (note: string) => void }) {
  const box = useRef<HTMLDialogElement>(null), [note, setNote] = useState("");
  useEffect(() => { box.current?.showModal(); }, []);
  const send = (event: FormEvent) => { event.preventDefault(); onDone(note.trim()); };
  return (
    <dialog ref={box} className={css.popup} aria-labelledby="review-title" onClose={onClose}>
      <header><i><Check aria-hidden /></i><div><h2 id="review-title">{work.title}</h2><p>{work.subject}</p></div><button type="button" onClick={() => box.current?.close()} aria-label="Close"><X aria-hidden /></button></header>
      <form onSubmit={send}>
        <label><span>What did you check?</span><textarea autoFocus rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} /></label>
        {wrong && <p className={css.wrong} role="alert"><TriangleAlert aria-hidden />{wrong}</p>}
        <footer><p>The booking itself does not change.</p><button type="submit" disabled={busy || note.trim().length < NOTE_MIN}>{busy && <Loader2 className={css.turning} aria-hidden />}Close it</button></footer>
      </form>
    </dialog>
  );
}
