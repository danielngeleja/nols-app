"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronRight, RefreshCw, Search, TriangleAlert, X } from "lucide-react";
import api from "@/lib/apiClient";
import { Pager } from "@/components/admin/reports/NoLSAFReportsFrame";
import PageProblem from "@/components/ui/PageProblem";
import BookingPopup from "./BookingPopup";
import { KINDS, KIND_KEYS, STEPS, bookedOn, checkedAt, standsAt, type CheckedBooking, type HealthPage, type Kind, type Step } from "./model";
import css from "./lifecycle-health.module.css";

type Asked = { kind: Kind | null; step: Step | null; only: boolean; q: string; page: number };
const EVERYTHING: Asked = { kind: null, step: null, only: false, q: "", page: 1 };
const count = (n: number) => n.toLocaleString("en-GB");

export default function LifecycleHealthPage() {
  const [data, setData] = useState<HealthPage | null>(null);
  const [asked, setAsked] = useState<Asked>(EVERYTHING);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState<unknown>(null);
  const [open, setOpen] = useState<CheckedBooking | null>(null);
  const turn = useRef(0);

  const load = useCallback(async (fresh = false) => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const { kind, step, only, q, page } = asked;
      const answer = await api.get<HealthPage>("/api/admin/lifecycle-health", { params: { kind: kind ?? undefined, step: step ?? undefined, only: only ? "problems" : undefined, q: q || undefined, page, fresh: fresh ? 1 : undefined } });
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

  if (!data) {
    if (failed) return <PageProblem what="booking check" cause={failed} onRetry={() => load(true)} />;
    return <div className={css.page}><section className={`${css.card} ${css.first}`} role="status"><i className={css.scan} aria-hidden /><p>Checking every booking</p></section></div>;
  }

  const here = asked.kind ? data.kinds[asked.kind] : { total: data.total, problems: data.problems };
  const pick = (next: Partial<Asked>) => setAsked((now) => ({ ...now, page: 1, ...next }));
  const step = STEPS.find((one) => one.key === asked.step);
  return (
    <div className={css.page}>
      <section className={css.card} aria-busy={busy}>
        <header className={css.head}>
          <h1>Lifecycle health</h1>
          <p>Checked {checkedAt(data.checkedAt)}</p>
          <button type="button" onClick={() => void load(true)} disabled={busy} aria-label="Check again" title="Check again"><RefreshCw aria-hidden className={busy ? css.turning : undefined} /></button>
        </header>
        {Boolean(failed) && <p className={css.old} role="alert"><TriangleAlert aria-hidden />Could not check again. This is from {checkedAt(data.checkedAt)}.</p>}

        <div className={css.heart}>
          <button type="button" className={css.verdict} data-bad={here.problems ? "" : undefined} disabled={!here.problems} aria-pressed={asked.only && !asked.step} onClick={() => pick({ only: !(asked.only && !asked.step), step: null })}>
            <i aria-hidden>{here.problems ? <TriangleAlert /> : <Check />}</i>
            <b aria-live="polite">{here.problems ? count(here.problems) : here.total ? "All agree" : "None yet"}</b>
            <span>{here.problems ? `of ${count(here.total)} need a look` : `${count(here.total)} bookings checked`}</span>
          </button>
          <div className={css.beat}>
            <svg viewBox="0 0 500 40" preserveAspectRatio="none" aria-hidden>
              {STEPS.slice(1).map(({ key }, i) => {
                const x = i * 100, line = `M${50 + x} 20 H${88 + x} L${92 + x} 15 L${96 + x} 20 L${100 + x} 4 L${105 + x} 35 L${109 + x} 20 H${150 + x}`;
                return <g key={key} data-bad={data.steps[key].problems ? "" : undefined}><path d={line} /><path d={line} pathLength={100} style={{ animationDelay: `${i * 0.55}s` }} /></g>;
              })}
            </svg>
            <ol>
              {STEPS.map(({ key, label, Icon }) => {
                const { done, problems } = data.steps[key], on = asked.step === key;
                return (
                  <li key={key} data-bad={problems ? "" : undefined}>
                    <button type="button" disabled={!problems} aria-pressed={on} aria-label={`${label}: ${done} done, ${problems} need a look`} onClick={() => pick({ step: on ? null : key, only: false })}>
                      <i aria-hidden><Icon />{problems > 0 && <em>{problems}</em>}</i><b>{label}</b><span>{count(done)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>

        <ul className={css.kinds}>
          {KIND_KEYS.map((key) => {
            const { name, Icon } = KINDS[key], { total, problems } = data.kinds[key], on = asked.kind === key;
            return <li key={key}><button type="button" data-none={total ? undefined : ""} aria-pressed={on} onClick={() => pick({ kind: on ? null : key, step: null })}><i aria-hidden><Icon /></i><b>{count(total)}</b><span>{name}</span>{problems > 0 && <em aria-label={`${problems} need a look`}>{problems}</em>}</button></li>;
          })}
        </ul>
        {data.capped.length > 0 && <p className={css.capped}>Only the newest 5,000 are checked for {data.capped.map((key) => KINDS[key].name.toLowerCase()).join(" and ")}.</p>}
      </section>

      <section className={`${css.card} ${css.list}`} aria-busy={busy}>
        <header>
          <h2>{asked.kind ? KINDS[asked.kind].name : "All bookings"}</h2>
          <p aria-live="polite">{count(data.found)}</p>
          {(asked.only || step) && <button type="button" className={css.narrow} onClick={() => pick({ only: false, step: null })}>{step ? `Problems at ${step.label.toLowerCase()}` : "Need a look"}<X aria-hidden /></button>}
          <label><Search aria-hidden /><input type="search" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Code, name or place" aria-label="Search bookings" /></label>
        </header>
        {data.items.length === 0
          ? <p className={css.empty}><Check aria-hidden />{asked.q ? "No booking matches that search" : asked.only || asked.step ? "Nothing needs a look here" : "No bookings here yet"}</p>
          : <ul>{data.items.map((booking, i) => <Row key={`${booking.kind}-${booking.code ?? booking.href}-${i}`} booking={booking} onOpen={() => setOpen(booking)} />)}</ul>}
        <Pager page={data.page} total={data.found} name="Bookings" onPage={(page) => pick({ page })} />
      </section>
      {open && <BookingPopup booking={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Row({ booking, onOpen }: { booking: CheckedBooking; onOpen: () => void }) {
  const { name, Icon } = KINDS[booking.kind], at = standsAt(booking), problem = booking.problems[0], more = booking.problems.length - 1;
  return (
    <li>
      <button type="button" onClick={onOpen}>
        <i className={css.kind} title={name} aria-hidden><Icon /></i>
        <span className={css.who}><b>{booking.title}</b><span>{[booking.who, bookedOn(booking.createdAt)].filter(Boolean).join(" · ")}</span></span>
        <span className={css.line} aria-label={STEPS.map(({ key, label }) => `${label}: ${booking.steps[key].says}`).join(", ")}>
          {STEPS.map(({ key }) => <span key={key} data-state={booking.steps[key].state} data-bad={booking.problems.some((one) => one.step === key) ? "" : undefined} data-at={key === at ? "" : undefined}><i />{key === at && <small>{booking.steps[key].says}</small>}</span>)}
        </span>
        <span className={css.says} data-bad={problem ? "" : undefined}>{problem ? <>{problem.says}{more > 0 && ` And ${more} more.`}</> : booking.next}</span>
        <ChevronRight aria-hidden />
      </button>
    </li>
  );
}
