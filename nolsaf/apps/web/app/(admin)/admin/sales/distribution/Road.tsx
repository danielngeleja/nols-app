import type { LucideIcon } from "lucide-react";
import { n } from "./model";
import css from "./road.module.css";

type Step = { Icon: LucideIcon; /** Null for a step that is a state and not a count. */ value: number | null; label: string; reached?: boolean };

/** Steps on one line that is filled as far as guests came. `off` leaves the past figures but rests the line. */
export default function Road({ steps, name, off = false }: { steps: Step[]; name: string; off?: boolean }) {
  return (
    <ol className={css.road} aria-label={name || undefined} data-off={off || undefined}>
      {steps.map(({ Icon, value, label, reached }, i) => (
        <li key={i} data-on={(reached ?? (value ?? 0) > 0) || undefined} title={label}>
          <span><Icon aria-hidden />{value === null ? <em className="sr-only">{label}</em> : <><b>{n(value)}</b><em>{label}</em></>}</span>
        </li>
      ))}
    </ol>
  );
}
