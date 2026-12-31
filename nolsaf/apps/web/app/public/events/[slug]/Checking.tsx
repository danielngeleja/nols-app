import { BedDouble, MapPin } from "lucide-react";
import css from "./checking.module.css";

/** Rooms being looked for: a light runs from the venue to the beds, over cards shaped like the ones about to come. */
export default function Checking({ start, nights, torn }: { start: string; nights: string; /** Cards of a programme carry a stub. */ torn: boolean }) {
  return (
    <div className={css.checking} role="status">
      <p className={css.way}><i aria-hidden><MapPin /></i><span><b>Finding beds near {start}</b>{nights}</span><em aria-hidden /><i aria-hidden><BedDouble /></i></p>
      <ul aria-hidden>{[62, 46, 54].map((wide) => <li key={wide} data-torn={torn || undefined}><s /><span><s style={{ width: `${wide}%` }} /><s /><s /></span><span><s /><s /></span></li>)}</ul>
    </div>
  );
}

/** The chosen stay beside the list, before there is one. */
export function CheckingSide() {
  return <div className={css.side} aria-hidden><s /><s /><s /><s /></div>;
}
