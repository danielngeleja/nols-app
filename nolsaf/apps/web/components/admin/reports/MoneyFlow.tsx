"use client";

import { useState } from "react";
import { abroadSays, fullMoney, incomeOf, paidBy, SOURCES, type Abroad, type Money, type SourceKey } from "@/lib/reportMoney";
import { SOURCE_ICONS } from "./sourceIcons";
import css from "./reports.module.css";

const ROW = 38, HEIGHT = ROW * SOURCES.length;

/**
 * Every source NoLSAF earns from has its own line. They join into one line that
 * drives the engine, and the engine pushes it all into NoLSAF income. A thicker
 * line earned more; a dotted one earned nothing. Touching a source follows it.
 */
export default function MoneyFlow({ money, abroad = [] }: { money: Money; abroad?: Abroad[] }) {
  const [picked, setPicked] = useState<SourceKey | null>(null);
  const most = Math.max(...SOURCES.map(({ key }) => money.income[key]), 1);
  const middle = HEIGHT / 2;
  const lines = SOURCES.map(({ key }, index) => {
    const from = ROW * (index + 0.5), value = money.income[key];
    return { key, on: value > 0, width: value > 0 ? 2.5 + (value / most) * 7.5 : 1.5, d: `M0 ${from}C40 ${from} 38 ${middle} 76 ${middle}H100` };
  });
  const running = lines.some((line) => line.on);
  const source = SOURCES.find(({ key }) => key === picked);
  const paid = source ? money.paid[source.key] : paidBy(money), kept = source ? money.income[source.key] : incomeOf(money), note = abroadSays(abroad);

  return (
    <>
      <div className={css.flow} style={{ height: HEIGHT }}>
        <ul>
          {SOURCES.map(({ key, label }) => {
            const Icon = SOURCE_ICONS[key];
            return (
              <li key={key}>
                <button type="button" aria-pressed={picked === key} data-dry={money.income[key] > 0 ? undefined : ""} onClick={() => setPicked(picked === key ? null : key)}>
                  <i aria-hidden><Icon /></i><span>{label}</span><b>{fullMoney(money.income[key])}</b>
                </button>
              </li>
            );
          })}
        </ul>
        {/* The height is fixed in pixels, so the drawing can never stretch away from its rows. */}
        <svg viewBox={`0 0 100 ${HEIGHT}`} preserveAspectRatio="none" height={HEIGHT} style={{ height: HEIGHT }} aria-hidden data-picked={picked ?? undefined}>
          {lines.map((line) => <path key={line.key} d={line.d} className={line.on ? css.pipe : css.dry} style={{ strokeWidth: line.width }} data-on={picked === line.key || undefined} />)}
          {lines.map((line, index) => line.on && <path key={line.key} d={line.d} className={css.power} style={{ strokeWidth: Math.max(2, line.width * 0.4), animationDelay: `${index * -0.37}s` }} data-on={picked === line.key || undefined} />)}
          {running && <><path d={`M74 ${middle}H101`} className={css.shaft} /><path d={`M75 ${middle}H101`} className={css.drive} /></>}
        </svg>
        <svg viewBox="0 0 64 64" className={css.engine} data-on={running || undefined} aria-hidden>
          <circle cx="32" cy="32" r="30" />
          <g>{Array.from({ length: 10 }, (_, blade) => <path key={blade} d="M32 27C35 21 40 16 38 8C33 9 28 16 29 26Z" transform={`rotate(${blade * 36} 32 32)`} />)}</g>
          <circle cx="32" cy="32" r="6.5" />
        </svg>
        <i className={css.thrust} data-on={running || undefined} aria-hidden />
        <div className={css.sum} aria-live="polite">
          <span>{source ? `Earned from ${source.key === "plans" ? source.label : source.label.toLowerCase()}` : "NoLSAF income"}</span>
          <b>TSh {fullMoney(kept)}</b>
          <em aria-hidden><i style={{ width: `${paid > 0 ? Math.min(100, (kept / paid) * 100) : 0}%` }} /></em>
          <p>Customers paid <b>{fullMoney(paid)}</b></p>
          <p>Partners get <b>{fullMoney(Math.max(0, paid - kept))}</b></p>
        </div>
      </div>
      {note && <p className={css.calm}>{note}</p>}
    </>
  );
}
