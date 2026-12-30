"use client";

import type { LucideIcon } from "lucide-react";
import css from "./owner-payouts.module.css";

export type Stop<K extends string> = { key: K; label: string; Icon: LucideIcon; amount: number; count: number; held?: boolean; strong?: boolean; tone?: "bad" | "moving" | "idle" };

/** The owner's money as stops on one line. Touch a stop to read what stands there. */
export default function MoneyLine<K extends string>({ stops, open, onOpen, label }: {
  stops: Stop<K>[]; open: K | null; onOpen: (key: K | null) => void; label: string;
}) {
  return (
    <div className={css.road} data-many={stops.length > 5 || undefined} data-empty={!stops.some((stop) => stop.count > 0) || undefined} role="group" aria-label={label} style={{ "--stops": stops.length } as React.CSSProperties}>
      <i className={css.rail} aria-hidden />
      {stops.map((stop) => (
        <button key={stop.key} type="button" className={css.stop} aria-pressed={open === stop.key} disabled={!stop.count}
          data-on={stop.count > 0 || undefined} data-held={(stop.held && stop.count > 0) || undefined} data-strong={(stop.strong && stop.count > 0) || undefined} data-tone={stop.count > 0 ? stop.tone : undefined}
          onClick={() => onOpen(open === stop.key ? null : stop.key)}>
          <i aria-hidden><stop.Icon /></i>
          <b>{Math.round(stop.amount).toLocaleString("en-US")}</b>
          <span>{stop.label}</span>
        </button>
      ))}
    </div>
  );
}
