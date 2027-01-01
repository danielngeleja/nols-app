"use client";

import { HandHeart, Loader2, Megaphone, ShieldCheck, Ticket, Zap } from "lucide-react";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import Popup from "@/components/ui/Popup";
import { hostRank, keeps, nightWords, roomWords, shillings, type HostPlace, type OwnerProgramme } from "@/lib/programmes";
import Asks from "./Asks";
import css from "./give.module.css";

/** What a yes can bring and what it asks, read before it is sent. It shows what full rooms would pay, never a promise. */
export default function Benefits({ open, programme, place, rooms, percent, busy, error, onClose, onYes }: { open: boolean; programme: OwnerProgramme; place: HostPlace; rooms: number; percent: number | null; busy: boolean; error: string; onClose: () => void; onYes: () => void }) {
  const { price } = place, { nights, levels } = programme, most = price && nights ? keeps(price, percent ?? 0) * rooms * nights : null, rank = percent != null && levels.length > 1 ? hostRank(percent, levels) : null;
  return (
    <Popup open={open} busy={busy} onClose={onClose} title="What hosting can bring you" note={place.title} foot={<><button type="button" className={pay.ghost} disabled={busy} onClick={onClose}>Go back</button><button type="button" className={pay.go} disabled={busy} onClick={onYes}>{busy ? <Loader2 className={pay.spin} aria-hidden /> : <HandHeart aria-hidden />}Yes, host</button></>}>
      {most ? <div className={css.most}><p>If every room is booked</p><b>{shillings(most)}</b><small>{roomWords(rooms)} for {nightWords(nights!)}{percent == null ? ", before the percent you choose later" : `, after giving ${percent}%`}</small></div> : null}
      <ul className={css.good}>
        <li><i aria-hidden><Ticket /></i><p><b>Runners come to you</b>They book your room and their entry together.</p></li>
        <li><i aria-hidden><Megaphone /></i><p>{rank ? <><b>{rank.name}</b>{rank.brings}{rank.name === "Host" ? "." : ", while guests rate this place well."}</> : <><b>On the event page</b>Places that give the highest percent are shown first.</>}</p></li>
        <li><i aria-hidden><Zap /></i><p><b>Paid as fast as now</b>Your money is never kept back.</p></li>
      </ul>
      <h3 className={css.what}>What we ask from you</h3>
      <Asks programme={programme} rooms={rooms} />
      <p className={css.free}><ShieldCheck aria-hidden />Yes today is not final. You read everything first, then decide.</p>
      {error ? <p role="alert" className={css.wrong}>{error}</p> : null}
    </Popup>
  );
}
