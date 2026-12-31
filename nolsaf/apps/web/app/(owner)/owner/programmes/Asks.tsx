import { BedDouble, Tag, Wallet } from "lucide-react";
import { nightWords, roomWords, type OwnerProgramme } from "@/lib/programmes";
import css from "./give.module.css";

/** What hosting asks of an owner, one plain thing on each line. */
export default function Asks({ programme, rooms }: { programme: OwnerProgramme; rooms?: number }) {
  const { nights, routeMonths } = programme, paying = programme.sponsors.filter((s) => s.role !== "TITLE").map((s) => s.name);
  const after = `${routeMonths} ${routeMonths === 1 ? "month" : "months"}`;
  return (
    <ul className={css.asks}>
      <li><BedDouble aria-hidden /><p><b>Keep {rooms ? roomWords(rooms) : "the rooms"} free</b>for event guests{nights ? `, for ${nightWords(nights)}` : ""}</p></li>
      <li><Tag aria-hidden /><p><b>Do not raise your price</b>on those nights</p></li>
      {routeMonths ? <li><Wallet aria-hidden /><p><b>{paying.length ? `Be paid through ${paying.join(" or ")}` : "Be paid through one bank or wallet"}</b><span>All money from this place comes to your own account{paying.length ? " there" : ". We tell you which bank or wallet before you decide"}. {after} after the event, you are paid as you are today.</span></p></li> : null}
    </ul>
  );
}
