import { BedDouble, Compass } from "lucide-react";
import s from "./ticket-loader.module.css";

/** Put on the page that replaces the ticket, so it fades in instead of jumping. */
export const ticketArrive = s.arrive;

/** What the guest already chose, shown as a ticket while the rest of the booking loads. */
export default function TicketLoader({ kind, main, sub }: { kind: "stay" | "tour"; main?: string; sub?: string }) {
  const Icon = kind === "stay" ? BedDouble : Compass;
  return (
    <div className={s.page} role="status">
      <span className={s.sr}>Opening your booking</span>
      <div className={s.ticket} aria-hidden>
        <svg className={s.edge}><rect width="100%" height="100%" rx="10" pathLength={100} /><rect width="100%" height="100%" rx="10" pathLength={100} className={s.light} /></svg>
        <span className={s.icon}><Icon /></span>
        <div className={s.body}>
          <i style={{ width: "72%", height: 13 }} /><i style={{ width: "46%", height: 9 }} />
          {main ? <p><b>{main}</b>{sub ? <span>{sub}</span> : null}</p> : <i style={{ width: "58%", height: 12, marginTop: 8 }} />}
        </div>
        <div className={s.total}><span>Total</span><i style={{ width: 64, height: 14 }} /></div>
      </div>
      <p className={s.slow}>Still opening. Your choices are kept.</p>
    </div>
  );
}
