"use client";

import type { ReactNode } from "react";

/**
 * The page header for the Goals workspace, in the language of the trip cost
 * estimator's headline: a flat deep-green panel with small radii, the title
 * and its context on top, and the figures in a darker strip below, divided by
 * hairlines. The only motion is a short fade when a figure arrives. Same props
 * as the shared PageBand, so Expenses keeps its own band.
 */

export type BandFact = { label: string; value: string; detail?: string; tone?: string };

export function GoalsBand({ eyebrow, title, subtitle, actions, facts }: { eyebrow: string; title: string; subtitle: string; actions?: ReactNode; facts?: BandFact[] }) {
  const cols = facts && facts.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3";
  return (
    <section className="overflow-hidden rounded-md bg-[#024d47] text-white">
      <div className="flex flex-col gap-4 px-5 py-5 sm:px-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="m-0 flex items-center gap-2 text-[12.5px] text-white/70">
            <span className="h-1.5 w-1.5 shrink-0 rounded-[1px] bg-emerald-300" aria-hidden />
            {eyebrow}
          </p>
          <h1 className="m-0 mt-1.5 text-[26px] font-bold leading-tight tracking-tight text-white">{title}</h1>
          <p className="m-0 mt-1 max-w-2xl text-[13px] leading-relaxed text-white/65">{subtitle}</p>
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>

      {facts && facts.length > 0 && (
        <dl className={`m-0 grid grid-cols-2 border-0 border-t border-solid border-white/10 bg-black/10 ${cols}`}>
          {facts.map((fact, index) => (
            <div
              key={fact.label}
              className={`min-w-0 px-5 py-3.5 sm:px-6 ${index % 2 === 1 ? "border-0 border-l border-solid border-white/10" : ""} ${index >= 2 ? "border-0 border-t border-solid border-white/10 lg:border-t-0" : ""} ${index > 0 && index % 2 === 0 ? "lg:border-0 lg:border-l lg:border-solid lg:border-white/10" : ""}`}
            >
              <dt className="truncate text-[11.5px] text-white/60">{fact.label}</dt>
              <dd
                key={fact.value}
                className={`m-0 mt-1 truncate text-[22px] font-bold leading-tight tracking-tight tabular-nums transition-opacity duration-300 motion-safe:animate-[gbFade_.35s_ease-out] ${fact.value === "..." ? "opacity-40" : ""} ${fact.tone ?? "text-white"}`}
              >
                {fact.value}
              </dd>
              {fact.detail ? <dd className="m-0 mt-0.5 truncate text-[11.5px] text-white/55">{fact.detail}</dd> : null}
            </div>
          ))}
        </dl>
      )}
      <style>{"@keyframes gbFade { from { opacity: 0; } to { opacity: 1; } }"}</style>
    </section>
  );
}
