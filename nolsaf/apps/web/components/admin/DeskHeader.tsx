"use client";

// The top of an admin desk: its name, where to go next, and the main figures on
// one line, each leading into the next. A stop can also filter the list below.
// Orange waits for an admin.

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, RefreshCw, type LucideIcon } from "lucide-react";
import DeskFlow, { type FlowRider, type FlowStop } from "./DeskFlow";
import css from "./desk-header.module.css";

export type { FlowRider, FlowStop };
export type DeskFact = {  colour: "green" | "olive" | "blue" | "clay" | "stone"; Icon: LucideIcon; name: string; value: string; detail: string; need?: boolean };
type Props = {
  title: string; facts?: DeskFact[]; updated?: string; shown?: boolean; busy: boolean; onShow?: () => void; onRefresh: () => void; children?: ReactNode;
  links?: Array<{ href: string; label: string }>; foot?: ReactNode;
  /** The figures as one smooth line, in place of the coloured steps. */
  flow?: FlowStop[]; riders?: FlowRider[];
  /** A desk's own picture of its figures. */
  scene?: ReactNode;
};

export default function DeskHeader({ title, facts = [], updated, shown, busy, onShow, onRefresh, children, links = [], foot, flow, riders, scene }: Props) {
  return (
    <header className={css.head}>
      <div className={`${css.top} ${css.plain}`}>
        <h1>{title}</h1>
        {children}
        {links.length ? <nav className={css.links} aria-label="Related pages">{links.map(({ href, label }) => <Link key={href} href={href}>{label}</Link>)}</nav> : null}
        {updated ? <span>{updated}</span> : null}
        {onShow ? <button type="button" className={css.statement} aria-pressed={shown} onClick={onShow}>{shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}{shown ? "Hide amounts" : "Show amounts"}</button> : null}
        {/* Not "Refresh": globals.css paints a button with that label white. */}
        <button type="button" className={css.back} aria-label="Read the figures again" title="Refresh" disabled={busy} onClick={onRefresh}><RefreshCw className={busy ? css.turn : undefined} aria-hidden /></button>
      </div>
      {flow ? <DeskFlow label={`${title} figures`} stops={flow} riders={riders} /> : null}
      {scene}
      {facts.length ? <ul className={`${css.path} ${css.figures}`} aria-label={`${title} figures`}>
        {facts.map(({ colour, Icon, name, value, detail, need }) => (
          <li key={name} data-colour={colour} data-state={need ? "need" : "done"}>
            <i aria-hidden><Icon /></i>
            <span><small>{name}</small><b>{value}</b><small title={detail}>{detail}</small></span>
          </li>
        ))}
      </ul> : null}
      {foot ? <div className={css.foot}>{foot}</div> : null}
    </header>
  );
}

/** Counts on the title line that filter the list below. */
export const DeskTabs = ({ label, tabs }: { label: string; tabs: Array<{ name: string; count: string; on: boolean; need?: boolean; onPick: () => void }> }) => (
  <div className={css.tabs} role="group" aria-label={label}>{tabs.map(({ name, count, on, need, onPick }) => <button key={name} type="button" aria-pressed={on} data-need={need || undefined} onClick={onPick}><b>{count}</b>{name}</button>)}</div>
);

export type SplitPart = { name: string; count: number; tone: "deep" | "olive" | "blue" | "grey" | "orange" };
/** One thin line of what a total is made of, each part named beside it. */
export const DeskSplit = ({ parts }: { parts: SplitPart[] }) => (
  <div className={css.split}>
    <div aria-hidden>{parts.map((part) => part.count ? <i key={part.name} data-tone={part.tone} style={{ flexGrow: part.count }} /> : null)}</div>
    {parts.map((part) => <span key={part.name}><i data-tone={part.tone} aria-hidden /><b>{part.count}</b>{part.name}</span>)}
  </div>
);

/** What to do next, as a link or a button. */
export const DeskNext = ({ href, onPick, children }: { href?: string; onPick?: () => void; children: ReactNode }) => href
  ? <Link href={href} className={css.next}>{children}<ArrowRight aria-hidden /></Link>
  : <button type="button" className={css.next} onClick={onPick}>{children}<ArrowRight aria-hidden /></button>;
