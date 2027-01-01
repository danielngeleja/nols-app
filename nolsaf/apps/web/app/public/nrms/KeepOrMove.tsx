// The same five things happen in every hotel. Two lines show who does the work: the owner's
// hands when they keep their own system, or NRMS. Listing first and opening NRMS later is allowed.
import type { CSSProperties } from "react";
import { BedDouble, CalendarCheck, ChefHat, Hand, Minus, WalletCards, Warehouse, type LucideIcon } from "lucide-react";
import css from "./keep-or-move.module.css";

const DAY: Array<{ Icon: LucideIcon; when: string; keep: string; hand?: true; move: string }> = [
  { Icon: CalendarCheck, when: "A guest books on NoLSAF", keep: "You copy it into your system", hand: true, move: "Already on your calendar" },
  { Icon: BedDouble, when: "You sell a room yourself", keep: "You close the night on NoLSAF", hand: true, move: "The night closes by itself" },
  { Icon: ChefHat, when: "The guest eats", keep: "Stays as it is today", move: "Goes on the room bill" },
  { Icon: Warehouse, when: "The store goes down", keep: "Stays as it is today", move: "Counted with each dish" },
  { Icon: WalletCards, when: "The day ends", keep: "Stays as it is today", move: "All in one report" },
];

export default function KeepOrMove() {
  return (
    <div className={css.both}>
      <div className={css.lines} role="group" tabIndex={0} aria-label="One hotel day, two ways">
        <p className={css.name}><span><b>Keep yours</b><small>NoLSAF only brings guests</small></span></p>
        <p className={css.name} data-move><span><b>Move to NRMS</b><small>NoLSAF brings guests, and the work joins up</small></span></p>
        {DAY.map(({ Icon, when, keep, hand, move }, i) => (
          <div key={when} className={css.stop} style={{ "--i": i } as CSSProperties}>
            <h3>{when}</h3>
            <p data-hand={hand ?? false}><i>{hand ? <Hand size={21} aria-hidden /> : <Minus size={20} aria-hidden />}</i><span><u>Keep yours: </u>{keep}</span></p>
            <p data-move><i><Icon size={21} aria-hidden /></i><span><u>Move to NRMS: </u>{move}</span></p>
          </div>
        ))}
      </div>
      <p className={css.later}><b>You do not have to choose today.</b> Begin by keeping yours, and move when you are ready.</p>
    </div>
  );
}
