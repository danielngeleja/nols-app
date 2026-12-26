import { CalendarPlus, CreditCard, KeyRound, Landmark, LogOut, PauseCircle, X, type LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { progress, shortDay, steps, type OwnerBooking, type Step } from "./bookingRow";
import css from "./owner-bookings.module.css";

const STEP_ICON: Record<Step["key"], LucideIcon> = { booked: CalendarPlus, paid: CreditCard, code: KeyRound, left: LogOut, money: Landmark, cancelled: X };

/** A stay from arrival to departure, filled as far as it has come. */
export function StayWire({ booking: b, now, says }: { booking: OwnerBooking; now: number; says?: string }) {
  const { part, words } = progress(b, now);
  const inside = b.group === "staying" || b.group === "leaving" || b.group === "left";
  return (
    <div className={`${css.stay} ${css[b.group]}`}>
      <div className={css.dates}><span>{shortDay(b.checkIn, now)}</span><span>{shortDay(b.checkOut, now)}</span></div>
      <div className={css.wire} aria-hidden>
        {part > 0 && <i style={{ width: `calc((100% - 10px) * ${part})` }} />}
        <u data-in={inside || undefined} style={{ left: 0 }} />
        <u data-in={b.group === "left" || undefined} data-off={part < 1 || undefined} style={{ right: 0 }} />
        {part > 0 && part < 1 && <u data-in style={{ left: `calc((100% - 10px) * ${part})` }} />}
      </div>
      <div className={css.words}>{says ?? words}</div>
    </div>
  );
}

/** From the booking to the owner's pocket. */
export function StaySteps({ booking: b, now }: { booking: OwnerBooking; now: number }) {
  const line = steps(b, now);
  return (
    <ol className={css.steps} style={{ "--steps": line.length } as CSSProperties}>
      {line.map((s) => {
        const hold = s.key === "money" && b.payout.state === "hold";
        const Icon = hold ? PauseCircle : STEP_ICON[s.key];
        return (
          <li key={s.key} data-done={s.done || undefined} data-tone={hold ? "hold" : undefined}>
            <i><Icon aria-hidden /></i>{s.label}{s.note && <small>{s.note}</small>}
          </li>
        );
      })}
    </ol>
  );
}
