import type { LucideIcon } from "lucide-react";
import { bookingSteps, fullMoney } from "@/lib/reportMoney";
import css from "./reports.module.css";

export type BookingKind = { key: string; name: string; Icon: LucideIcon; total: number | null; order: ReadonlyArray<{ key: string; label: string }>; byStatus: Record<string, number | null> };
export type Picked = { kind: string; step: string | null };

/** Every kind of booking on its own road, from new to finished. A kind opens its list; a step narrows it. */
export default function BookingRoads({ kinds, loading, picked, onPick }: { kinds: BookingKind[]; loading: boolean; picked: Picked; onPick: (next: Picked) => void }) {
  return (
    <section className={css.card} aria-label="Bookings by step" aria-busy={loading}>
      {kinds.map(({ key, name, Icon, total, order, byStatus }) => (
        <div key={key} className={css.road} data-none={total ? undefined : ""} data-open={picked.kind === key ? "" : undefined}>
          <button type="button" className={css.kind} aria-pressed={picked.kind === key} onClick={() => onPick({ kind: key, step: null })}><i aria-hidden><Icon /></i><b>{total === null ? (loading ? "..." : "Not read") : fullMoney(total)}</b><span>{name}</span></button>
          <ol className={css.steps}>
            {bookingSteps(order, byStatus).map((step) => {
              const on = picked.kind === key && picked.step === step.key;
              return <li key={step.key} data-zero={step.count ? undefined : ""} data-off={step.off ? "" : undefined}><button type="button" disabled={!step.count} aria-pressed={on} onClick={() => onPick({ kind: key, step: on ? null : step.key })}><b>{step.count}</b>{step.label}</button></li>;
            })}
          </ol>
        </div>
      ))}
    </section>
  );
}
