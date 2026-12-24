"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, Code2, Laptop } from "lucide-react";
import { calmWords, clock, count, failing, isOpen, jobSays, problemName, type PartHour, type PartKey, type PlatformHealth, type Problem } from "./model";
import css from "./platform.module.css";

/** One bar for each of the last 24 hours: slow in green, errors in orange on top. */
function Day({ hours, now }: { hours: PartHour[] | null; now: number }) {
  if (!hours) return <p className={css.quiet}>The last 24 hours could not be read.</p>;
  const most = Math.max(1, ...hours.map((hour) => hour.errors + hour.slow));
  const errors = hours.reduce((sum, hour) => sum + hour.errors, 0), slow = hours.reduce((sum, hour) => sum + hour.slow, 0);
  const said = `${errors ? count(errors, "error") : "No errors"}${slow ? `, ${slow.toLocaleString("en-GB")} slow` : ""}`;
  if (!errors && !slow) return <p className={css.quiet}>Nothing slow and no errors in the last 24 hours.</p>;
  return (
    <figure className={css.day}>
      <div role="img" aria-label={`Last 24 hours: ${said}`}>
        {hours.map((hour, index) => {
          const from = now - (24 - index) * 3_600_000;
          return (
            <span key={index} title={`${clock(from)} to ${clock(from + 3_600_000)}: ${count(hour.errors, "error")}, ${hour.slow} slow`}>
              {hour.errors > 0 && <i data-error style={{ height: `${Math.max(8, (hour.errors / most) * 100)}%` }} />}
              {hour.slow > 0 && <i style={{ height: `${Math.max(6, (hour.slow / most) * 100)}%` }} />}
            </span>
          );
        })}
      </div>
      <figcaption><span>24 hours ago</span><b>{said}</b><span>Now</span></figcaption>
    </figure>
  );
}

/** Started, who met it, last time, fixed: the story of one problem. */
function Road({ problem, onClose, onCode }: { problem: Problem; onClose: () => void; onCode: () => void }) {
  const job = problem.kind === "job", active = problem.state === "active" && !problem.local;
  const started = `${clock(problem.startedAt)}${problem.startKnown ? "" : " or before"}`;
  const code = problem.evidence && !job;
  return (
    <div className={css.story} data-quiet={!failing(problem) || undefined}>
      <ol className={css.road} data-job={job || undefined}>
        {job
          ? <li><b>{problem.startedAt ? clock(problem.startedAt) : "Not yet"}</b><span>Last time it worked</span></li>
          : <><li><b>{started}</b><span>It started</span></li><li><b>{count(problem.people, "person", "people")}</b><span>{count(problem.times, "failed try", "failed tries")}</span></li></>}
        <li data-now={active || undefined}><b>{job ? "Now" : clock(problem.lastAt)}</b><span>{job ? "Not working" : active ? "Still failing" : "Last failure"}</span></li>
        <li data-end>
          {job ? <><b>When it works</b><span>Closes by itself</span></> : <><button type="button" onClick={onClose}>Mark as fixed</button><span>Or closes by itself</span></>}
        </li>
      </ol>
      {job && problem.evidence?.message && <p className={css.reason}>{problem.evidence.message}</p>}
      {(problem.people > 0 || code) && (
        <p className={css.who}>
          {problem.visitors > 0 && <span>{count(problem.visitors, "visitor")}</span>}
          {problem.known.map((person) => <Link key={person.href} href={person.href}>{person.name}</Link>)}
          {problem.people - problem.visitors > problem.known.length && <span>and {problem.people - problem.visitors - problem.known.length} more</span>}
          {code && <button type="button" onClick={onCode}><Code2 aria-hidden />See the details</button>}
        </p>
      )}
    </div>
  );
}

export default function PartPanel({ part, health, onClose, onCode }: { part: PartKey; health: PlatformHealth; onClose: (problem: Problem) => void; onCode: (problem: Problem) => void }) {
  const all = health.problems.filter((problem) => problem.part === part && isOpen(problem));
  const open = all.filter((problem) => !problem.local), local = all.filter((problem) => problem.local);
  const [showLocal, setShowLocal] = useState(false);
  const jobs = health.jobs?.filter((job) => job.part === part) ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const shown = all.find((problem) => problem.key === chosen) ?? (chosen === "" ? null : open[0]);
  const row = (problem: Problem) => {
    const on = problem === shown;
    return (
      <article key={problem.key}>
        <h2>
          <button type="button" aria-expanded={on} onClick={() => setChosen(on ? "" : problem.key)}>
            <span>{problemName(problem)}</span>
            <small data-now={failing(problem) || undefined}>{problem.kind === "job" ? "Job not working" : failing(problem) ? "Failing now" : `${problem.local ? "Last seen" : "Quiet since"} ${clock(problem.lastAt)}`}</small>
            <ChevronDown aria-hidden />
          </button>
        </h2>
        {on && <Road problem={problem} onClose={() => onClose(problem)} onCode={() => onCode(problem)} />}
      </article>
    );
  };
  return (
    <section className={css.panel} data-bad={open.some(failing) || undefined} aria-live="polite">
      {open.length === 0 && <h2>{calmWords(part, health)}</h2>}
      {open.map(row)}
      {(part !== "apps" || open.length > 0 || Boolean(health.apps?.length)) && <Day hours={health.hours ? health.hours[part] : null} now={Date.parse(health.checkedAt)} />}
      {part === "apps" && health.apps && health.apps.length > 0 && (
        <ul className={css.jobs} aria-label="Versions in use in the last 7 days">
          {health.apps.map((item) => <li key={`${item.app}${item.version}`}><b>{item.app} {item.version}</b><span>{count(item.phones, "phone")} this week</span></li>)}
        </ul>
      )}
      {jobs.length > 0 && (
        <ul className={css.jobs}>
          {jobs.map((job) => <li key={job.key} data-bad={job.state === "failing" || job.state === "stopped" || undefined} data-off={job.state === "off" || job.state === "waiting" || undefined}><b>{job.label}</b><span>{jobSays(job)}</span></li>)}
        </ul>
      )}
      {local.length > 0 && (
        <div className={css.locals}>
          <button type="button" aria-expanded={showLocal} onClick={() => setShowLocal(!showLocal)}><Laptop aria-hidden /><span>{count(local.length, "error")} from localhost, not counted</span><ChevronDown aria-hidden /></button>
          {showLocal && local.map(row)}
        </div>
      )}
    </section>
  );
}
