"use client";

import { useState } from "react";
import { ExternalLink, FileCode2, Globe, Lightbulb, Plug, Smartphone, TriangleAlert, User, Users, type LucideIcon } from "lucide-react";
import { explain, shortFile } from "./explain";
import { clock, count, problemName, type Problem } from "./model";
import css from "./problem-details.module.css";

/** From the person to the place that broke, on one line, with the developer's facts one touch away. */
export default function ProblemDetails({ problem, onFixed }: { problem: Problem; onFixed: () => void }) {
  const [facts, setFacts] = useState(false);
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no");
  const evidence = problem.evidence;
  if (!evidence) return null;

  const { why, hint, broke } = explain(problem, problemName(problem));
  const frame = evidence.diagnostic?.primaryFrame ?? null;
  const where = frame ? `${frame.file}${frame.line ? `:${frame.line}` : ""}${frame.column ? `:${frame.column}` : ""}` : null;
  const steps: Array<{ Icon: LucideIcon; label: string; note: string | null; broken?: boolean }> = [
    { Icon: problem.people === 1 ? User : Users, label: count(problem.people, "person", "people"), note: evidence.device ? `${problem.people > 1 ? "Last on " : ""}${evidence.device}` : null },
    { Icon: problem.kind === "browser" ? Globe : problem.kind === "app" ? Smartphone : Plug, label: problemName(problem), note: problem.kind === "app" && evidence.release ? `Version ${evidence.release}` : `Last at ${clock(problem.lastAt)}` },
    // Inside an app bundle everything is "line 1": it says nothing until the code is mapped.
    ...(frame && (frame.mapped || !/bundle$/.test(frame.file)) ? [{ Icon: FileCode2, label: shortFile(frame.file), note: frame.line ? `Line ${frame.line}` : null }] : []),
    { Icon: TriangleAlert, label: broke, note: evidence.statusCode && broke !== `Error ${evidence.statusCode}` ? `Error ${evidence.statusCode}` : null, broken: true },
  ];
  const list = ([
    ["Message", evidence.message], ["Answer", evidence.statusCode], ["Code", evidence.code], ["Address", evidence.path ?? problem.route], ["File", where],
    ["Function", frame?.functionName], ["Request id", evidence.requestId], ["Release", evidence.release?.slice(0, 12)], ["Error mark", evidence.diagnostic?.fingerprint],
  ] as const).filter(([, value]) => value);

  const copy = async () => {
    const lines = [
      explain(problem, problemName(problem)).title, `${count(problem.times, "time")}, ${count(problem.people, "person", "people")}, last at ${clock(problem.lastAt)} EAT`,
      ...list.map(([label, value]) => `${label}: ${value}`), ...(evidence.stack ? ["", evidence.stack] : []),
    ];
    try { await navigator.clipboard.writeText(lines.join("\n")); setCopied("yes"); } catch { setCopied("failed"); setFacts(true); }
    window.setTimeout(() => setCopied("no"), 2500);
  };

  return (
    <div className={css.details}>
      {(why || problem.local) && <p className={css.why}>{problem.local && <em>Local</em>}{why}</p>}
      <ol className={css.path}>
        {steps.map(({ Icon, label, note, broken }, index) => <li key={index} data-broken={broken || undefined}><i><Icon aria-hidden /></i><b>{label}</b>{note && <span>{note}</span>}</li>)}
      </ol>
      {hint && <p className={css.hint}><Lightbulb aria-hidden />{hint}</p>}
      {frame?.codeContext?.length ? (
        <div className={css.code}>{frame.codeContext.map((line) => <p key={line.line} data-here={line.highlight || undefined}><span>{line.line}</span><code>{line.content || " "}</code></p>)}</div>
      ) : null}
      <div className={css.foot}>
        <button type="button" className={css.link} aria-expanded={facts} onClick={() => setFacts(!facts)}>{facts ? "Hide the technical facts" : "Technical facts"}</button>
        {frame?.sourceLink && <a href={frame.sourceLink} target="_blank" rel="noopener noreferrer">Open the code<ExternalLink aria-hidden /></a>}
        <span>
          <button type="button" onClick={() => void copy()} aria-live="polite">{copied === "yes" ? "Copied" : copied === "failed" ? "Copy it below" : "Copy for the developer"}</button>
          <button type="button" data-main onClick={onFixed}>Mark as fixed</button>
        </span>
      </div>
      {facts && (
        <dl className={css.facts}>
          {list.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          {evidence.stack && <div><dt>Stack</dt><dd><pre>{evidence.stack}</pre></dd></div>}
        </dl>
      )}
    </div>
  );
}
