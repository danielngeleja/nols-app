"use client";

/** Names joined by one line. Choosing a name fills it, and the line between two chosen names fills too. */
import { X } from "lucide-react";
import css from "./stay-finder.module.css";

export type LineName = { key: string; name: string; on: boolean; onPick: () => void; says?: string; off?: boolean; /** Touching it takes it away. */ leaves?: boolean };

export default function NameLine({ label, names }: { label: string; names: LineName[] }) {
  return (
    <div className={css.line} role="group" aria-label={label}>
      {names.map(({ key, name, on, onPick, says, off, leaves }, index) => (
        <span key={key} className={css.stop} data-lit={on && names[index + 1]?.on ? "" : undefined}>
          <button type="button" data-on={on ? "" : undefined} aria-pressed={leaves ? undefined : on} aria-label={says} disabled={off} onClick={onPick}>{name}{leaves ? <X aria-hidden /> : null}</button>
        </span>
      ))}
    </div>
  );
}
