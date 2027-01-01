"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, List, Loader2, Lock, RefreshCw, Search, Unplug, type LucideIcon } from "lucide-react";
import { problemKind, problemNote, type ProblemKind } from "@/lib/pageProblem";
import { noteAct } from "@/lib/visitSteps";
import css from "./page-problem.module.css";

type Action = { label: string; Icon: LucideIcon; href?: string; onClick?: () => unknown };

/** The shared shape: an action, a picture and an action on one line, then a few words. */
export function ProblemLine({ Icon, move = "still", left, right, title, note, compact, cut, busy }: {
  Icon: LucideIcon; move?: "still" | "look" | "nudge"; left?: Action; right?: Action; title: string; note?: ReactNode; compact?: boolean; cut?: boolean; busy?: boolean;
}) {
  const button = (action: Action, main: boolean) => {
    const inside = <><action.Icon aria-hidden /><span>{action.label}</span></>, look = `${css.button} ${main ? css.main : css.side}`;
    return action.href
      ? <Link href={action.href} className={look} aria-label={action.label}>{inside}</Link>
      : <button type="button" className={look} aria-label={action.label} disabled={main && busy} onClick={() => void action.onClick?.()}>{inside}</button>;
  };
  const Shown = busy ? Loader2 : Icon;
  return (
    <section className={`${css.problem} ${compact ? css.compact : ""}`} role={cut ? "alert" : "status"}>
      <div className={css.line}>
        {left && <>{button(left, false)}<i className={css.wire} aria-hidden /></>}
        <b className={`${css.picture} ${busy ? css.busy : css[move]}`}><Shown aria-hidden /></b>
        {right && <><i className={`${css.wire} ${cut ? (busy ? css.joined : css.cut) : ""}`} aria-hidden />{button(right, true)}</>}
      </div>
      <p className={css.title}>{busy ? "Connecting" : title}</p>
      {note && !busy && <p className={css.note}>{note}</p>}
    </section>
  );
}

/**
 * What a page shows when its record did not open. Give it the caught error and
 * it tells a missing record from a lost connection by itself.
 */
export default function PageProblem({ what, title, cause, note, kind, back, onRetry, compact }: {
  /** The record in one or two words, as in "No invoice here". */
  what: string;
  title?: string;
  cause?: unknown;
  note?: string | null;
  kind?: ProblemKind;
  back?: { href: string; label: string };
  /** Loads again. Without it the page reloads. */
  onRetry?: () => unknown;
  compact?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const is = kind ?? problemKind(cause), words = problemNote(cause, note);
  useEffect(() => { if (is !== "missing") noteAct("TROUBLE", "NOT_OPENED"); }, [is]);

  if (is === "missing") {
    const goBack = () => (window.history.length > 1 ? router.back() : back && router.push(back.href));
    return <ProblemLine Icon={Search} move="look" compact={compact} title={title ?? `No ${what} here`} note={words ?? "The link may be old."}
      left={back && { label: "Back", Icon: ArrowLeft, onClick: goBack }} right={back && { label: back.label, Icon: List, href: back.href }} />;
  }
  const again = async () => {
    setBusy(true);
    if (!onRetry) { window.location.reload(); return; }
    // Long enough to see the line join, so a quick failure does not look like a dead button.
    await Promise.allSettled([Promise.resolve().then(onRetry), new Promise((done) => setTimeout(done, 700))]);
    if (here.current) setBusy(false);
  };
  return <ProblemLine Icon={is === "closed" ? Lock : Unplug} move={is === "closed" ? "still" : "nudge"} cut busy={busy} compact={compact}
    title={title ?? (is === "closed" ? `This ${what} is not open to you` : `This ${what} did not open`)} note={words ?? (is === "closed" ? null : "Nothing is lost.")}
    left={back && { label: back.label, Icon: ArrowLeft, href: back.href }} right={{ label: "Try again", Icon: RefreshCw, onClick: again }} />;
}
