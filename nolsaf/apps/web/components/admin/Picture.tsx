"use client";

// A list of people in one picture: how many reached each step, what they split
// into, and when they joined. Every mark can filter a list or open one.

import { useState, type ReactNode } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import css from "./picture.module.css";

type Go = { on?: boolean; onPick?: () => void; href?: string };
export type Step = Go & { name: string; Icon: LucideIcon; count: number };
export type Slice = Go & { name: string; count: number; tone: "deep" | "orange" | "grey" | "blue" | "olive" };
export type Month = { from: string; to: string; count: number };

const H = 74, ROUND = 2 * Math.PI * 42;
const month = (iso: string, long = false) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { month: long ? "long" : "short", ...(long ? { year: "numeric" } : {}), timeZone: "UTC" });
const Mark = ({ on, onPick, href, children, ...rest }: Go & { children: ReactNode; "data-step"?: number }) => href ? <Link className={css.mark} href={href} {...rest}>{children}</Link> : <button type="button" className={css.mark} aria-pressed={Boolean(on)} onClick={onPick} {...rest}>{children}</button>;

export default function Picture({ label, steps, slices, unit, months, hrefOfMonth, onMonth, from, to }: { label: string; steps: Step[]; slices: Slice[]; unit: [string, string]; months: Month[]; hrefOfMonth?: (month: Month) => string; onMonth?: (month: Month) => void; from?: string; to?: string }) {
  const [over, setOver] = useState<string | null>(null);
  const all = steps[0]?.count ?? 0, whole = slices.reduce((sum, s) => sum + s.count, 0), high = (count: number) => (all && count ? Math.min(H, Math.max(3, (count / all) * H)) : 0);
  const busiest = Math.max(1, ...months.map((m) => m.count)), pointed = months.find((m) => m.from === over) ?? months.find((m) => m.from === from && m.to === to), year = months.reduce((sum, m) => sum + m.count, 0);
  return (
    <section className={css.picture} aria-label={label}>
      <div className={css.steps} role="group" aria-label="How far they have come">
        {steps.map(({ name, Icon, count, ...go }, i) => {
          const next = steps[i + 1]?.count;
          return (
            <Mark key={name} {...go} data-step={i}>
              <span className={css.plot} aria-hidden>
                <i style={{ height: high(count) }} />
                {next == null ? null : <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none"><path d={`M0 ${H - high(count)} C50 ${H - high(count)} 50 ${H - high(next)} 100 ${H - high(next)} V${H} H0Z`} /></svg>}
              </span>
              <span className={css.said}><b>{count.toLocaleString("en-US")}</b><small><Icon aria-hidden />{name}</small></span>
            </Mark>
          );
        })}
      </div>

      <div className={css.split}>
        <svg viewBox="0 0 100 100" role="img" aria-label={slices.map((s) => `${s.count} ${s.name.toLowerCase()}`).join(", ")}>
          <circle cx="50" cy="50" r="42" />
          {slices.map((s, i) => s.count ? <circle key={s.name} cx="50" cy="50" r="42" data-tone={s.tone} strokeDasharray={`${Math.max(1, (s.count / whole) * ROUND - (s.count === whole ? 0 : 3))} ${ROUND}`} strokeDashoffset={-(slices.slice(0, i).reduce((sum, x) => sum + x.count, 0) / whole) * ROUND} /> : null)}
          <text x="50" y="49">{whole.toLocaleString("en-US")}</text><text x="50" y="65">{unit[whole === 1 ? 0 : 1]}</text>
        </svg>
        <ul>{slices.map(({ name, count, tone, ...go }) => { const words = <><i data-tone={tone} aria-hidden /><b>{count.toLocaleString("en-US")}</b>{name}</>; return <li key={name}>{go.onPick || go.href ? <Mark {...go}>{words}</Mark> : <span className={css.mark}>{words}</span>}</li>; })}</ul>
      </div>

      <div className={css.joined}>
        <p aria-live="polite">{pointed ? <><b>{pointed.count}</b> joined in {month(pointed.from, true)}</> : <><b>{year.toLocaleString("en-US")}</b> joined in 12 months</>}</p>
        <div className={css.months} onMouseLeave={() => setOver(null)}>
          {months.map((m, i) => {
            const bar = <><span><i style={{ height: m.count ? `${Math.max(8, (m.count / busiest) * 100)}%` : 2 }} data-none={!m.count || undefined} /></span><small aria-hidden>{(months.length - 1 - i) % 3 ? "" : month(m.from)}</small></>;
            const said = { "aria-label": `${m.count} joined in ${month(m.from, true)}`, onMouseEnter: () => setOver(m.from), onFocus: () => setOver(m.from), onBlur: () => setOver(null) };
            return hrefOfMonth ? <Link key={m.from} className={css.mark} href={hrefOfMonth(m)} {...said}>{bar}</Link> : <button key={m.from} type="button" className={css.mark} aria-pressed={m.from === from && m.to === to} onClick={() => onMonth?.(m)} {...said}>{bar}</button>;
          })}
        </div>
      </div>
    </section>
  );
}
