import { Building2, Hotel, House, MapPin } from "lucide-react";
import css from "./checking.module.css";

const HOMES = [Hotel, House, Building2, House, Hotel];

/** Rooms being looked for: a light goes round the venue, and the places it passes wake up. */
export default function Checking({ start, nights }: { start: string; nights: string }) {
  return (
    <div className={css.checking} role="status">
      <div className={css.map} aria-hidden>
        <i /><i /><i />
        <span className={css.light} />
        {HOMES.map((Home, n) => <span key={n} className={css.home}><Home /></span>)}
        <span className={css.pin}><MapPin /></span>
      </div>
      <b>Finding beds near {start}</b>
      <span className={css.nights}>{nights}</span>
    </div>
  );
}
