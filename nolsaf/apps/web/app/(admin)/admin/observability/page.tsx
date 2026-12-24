"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, Pause, Play } from "lucide-react";
import apiClient from "@/lib/apiClient";
import CenterModal from "@/components/security-centre/CenterModal";
import PageProblem from "@/components/ui/PageProblem";
import { explain } from "./explain";
import MoneyRow from "./MoneyRow";
import PartPanel from "./PartPanel";
import ProblemDetails from "./ProblemDetails";
import RequestLog from "./RequestLog";
import { PARTS, clock, count, headline, isOpen, partSays, problemName, speed, type PartKey, type PlatformHealth, type Problem } from "./model";
import css from "./platform.module.css";

const EVERY_MS = 15_000;

/**
 * The platform on one line. A problem hangs from the part it broke, with the
 * people who met it, until it is fixed. Replaces the old Impact Center too.
 */
export default function PlatformPage() {
  const [health, setHealth] = useState<PlatformHealth | null>(null);
  const [cause, setCause] = useState<unknown>(null);
  const [live, setLive] = useState(true);
  const [beat, setBeat] = useState(0);
  const [picked, setPicked] = useState<PartKey | null>(null);
  const [closing, setClosing] = useState<Problem | null>(null);
  const [details, setDetails] = useState<Problem | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const turn = ++asked.current;
    try {
      const { data } = await apiClient.get("/api/admin/observability/platform");
      if (turn === asked.current) { setHealth(data); setCause(null); }
    } catch (error) { if (turn === asked.current) setCause(error); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => { if (!document.hidden) { setBeat((n) => n + 1); void load(); } }, EVERY_MS);
    return () => window.clearInterval(timer);
  }, [live, load]);

  const askToClose = (problem: Problem) => { setDetails(null); setNote(""); setSaveFailed(false); setClosing(problem); };
  const close = async () => {
    if (!closing || saving) return;
    setSaving(true); setSaveFailed(false);
    try {
      await apiClient.post(`/api/admin/observability/problems/${closing.key}/close`, { note });
      setClosing(null);
      await load();
    } catch { setSaveFailed(true); } finally { setSaving(false); }
  };

  if (!health) return cause
    ? <PageProblem what="platform report" title="The platform report did not load" cause={cause} onRetry={load} />
    : <section className={css.page}><p className={css.wait} role="status" aria-label="Checking the platform"><i /></p></section>;

  const closed = health.problems.filter((problem) => !isOpen(problem));
  const part = picked ?? health.problems.find((problem) => isOpen(problem) && !problem.local)?.part ?? "api";
  const slowest = Math.max(1, ...health.slow.map((item) => item.averageMs));
  const lost = cause != null;
  return (
    <section className={css.page}>
      <header>
        <h1>{headline(health)}</h1>
        <p data-lost={lost || undefined}>{lost ? "Could not refresh, last checked" : "Checked"} {clock(health.checkedAt)} EAT
          <button type="button" aria-pressed={live} onClick={() => setLive(!live)} title={live ? "Pause" : "Follow live"} aria-label={live ? "Pause the live check" : "Follow live"}>{live ? <Pause aria-hidden /> : <Play aria-hidden />}</button>
        </p>
      </header>

      <div className={css.line} data-still={!live || lost || undefined}>
        <i aria-hidden />
        {PARTS.map(({ key, label, Icon }) => {
          const { state, words } = partSays(key, health);
          return <button key={key} type="button" aria-pressed={part === key} data-state={state} onClick={() => setPicked(key)}><u><Icon aria-hidden /></u><b>{label}</b><small>{words}</small></button>;
        })}
      </div>
      <PartPanel key={part} part={part} health={health} onCode={setDetails} onClose={askToClose} />
      <MoneyRow jobs={health.jobs} onPick={setPicked} />

      {(health.slow.length > 0 || closed.length > 0) && (
        <div className={css.low}>
          {health.slow.length > 0 && (
            <section>
              <h2>Slow, but working</h2>
              <ul className={css.slow}>{health.slow.map((item) => <li key={item.route} title={item.route}><span>{item.name ?? item.route}</span><b>{speed(item.averageMs)}</b><small>{count(item.times, "time")}</small><i><u style={{ width: `${(item.averageMs / slowest) * 100}%` }} /></i></li>)}</ul>
            </section>
          )}
          {closed.length > 0 && (
            <section>
              <h2>Closed in the last 24 hours</h2>
              <ul className={css.closed}>{closed.map((problem) => <li key={problem.key}><CircleCheck aria-hidden /><span>{problemName(problem)}<small>{count(problem.people, "person", "people")}, {problem.closedBy ? `closed by ${problem.closedBy}` : "closed by itself"} {clock(problem.closedAt)}{problem.closeNote ? `. ${problem.closeNote}` : ""}</small></span></li>)}</ul>
            </section>
          )}
        </div>
      )}
      <RequestLog beat={beat} />

      <CenterModal review open={closing != null} onClose={() => setClosing(null)} locked={saving} title={closing ? `Is "${problemName(closing)}" fixed?` : ""} footer={<div className={css.answer}><button type="button" disabled={saving} onClick={() => setClosing(null)}>Not yet</button><button type="button" data-main disabled={saving} onClick={() => void close()}>{saving ? "Saving" : "Yes, close it"}</button></div>}>
        <label className={css.note}>What fixed it <small>Optional, kept in the audit log</small><textarea value={note} maxLength={500} rows={3} onChange={(event) => setNote(event.target.value)} /></label>
        <p className={css.plain}>If it fails again, it opens again by itself.</p>
        {saveFailed && <p className={css.reason} role="alert">It was not saved. Try again.</p>}
      </CenterModal>
      <CenterModal review open={details != null} onClose={() => setDetails(null)} title={details ? explain(details, problemName(details)).title : ""}>
        {details && <ProblemDetails key={details.key} problem={details} onFixed={() => askToClose(details)} />}
      </CenterModal>
    </section>
  );
}
