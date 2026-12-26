"use client";

import { ChevronDown } from "lucide-react";
import css from "./owner-payouts.module.css";

/** Grey lines while the page loads, in the shape of what is coming. */
export function Wait() {
  return <div className={css.wait} role="status" aria-label="Loading your payouts"><i /><i /><i /><i /></div>;
}

export function Filters<K extends string>({ items, on, onPick }: { items: Array<{ key: K; label: string; count: number }>; on: string; onPick: (key: K) => void }) {
  return (
    <div className={css.filters}>
      {items.map((item) => (
        <button key={item.key} type="button" aria-pressed={on === item.key} onClick={() => onPick(item.key)}>{item.label}<small>{item.count}</small></button>
      ))}
    </div>
  );
}

export function More({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  if (total <= shown) return null;
  return <button type="button" className={css.more} onClick={onMore}><ChevronDown aria-hidden /> Show more <small>{shown} of {total}</small></button>;
}
