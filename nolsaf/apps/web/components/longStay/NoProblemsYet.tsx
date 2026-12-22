"use client";

/** Problems page with nothing reported: pick the booking straight away, or see what a report does. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, BadgeCheck, KeyRound, LifeBuoy, LockKeyhole, MessageCircleWarning, Phone, Siren } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { quiet, teal } from "./LongStayHomes";

type Booking = { ref: string; status: string; homeTitle: string | null; otherPartyName: string | null };
const LANES = [
  { Icon: Siren, tone: "bg-rose-50 text-rose-700", title: "Danger or illegal use", result: "NoLSAF is alerted at once", emergency: true },
  { Icon: LockKeyhole, tone: "bg-amber-50 text-amber-700", title: "No-show or unpaid balance", result: "The booking is held until NoLSAF decides", emergency: false },
  { Icon: MessageCircleWarning, tone: "bg-sky-50 text-sky-700", title: "Late rent, damage or broken rules", result: "NoLSAF follows up with both of you", emergency: false },
];

export default function NoProblemsYet<T extends Booking>({ reportable, choose, pick }: { reportable: string[]; choose: (booking: T) => void; pick: () => void }) {
  const [items, setItems] = useState<T[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    apiClient.get<{ items: T[] }>("/api/owner/long-stay/tenancies", { params: { scope: "open" }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setItems(data.items.filter((item) => reportable.includes(item.status))); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [reportable]);
  return (
    <div className="border-0 border-t border-solid border-slate-200">
      <div className="flex flex-wrap items-center gap-3 px-4 py-5 @lg:px-5">
        <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-[#e9f4f0] text-[#02665e]"><BadgeCheck className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="m-0 text-base font-semibold text-slate-950">No problems reported</h2>
          <p className="m-0 mt-0.5 text-[13px] text-slate-600">{items?.length ? "Something wrong? Choose the booking." : items ? "You can report one once a tenant has paid for a booking." : failed ? "Your bookings could not be loaded." : "Checking your bookings"}</p>
        </div>
        {failed ? <button type="button" onClick={pick} className={quiet}>Choose a booking</button> : null}
        <Link href="/owner/support" className={items?.length ? quiet : teal}><LifeBuoy className="size-4" aria-hidden />Contact support</Link>
      </div>
      {items?.length ? (
        <ul className="m-0 list-none px-4 pb-4 @lg:px-5">
          {items.slice(0, 5).map((item) => (
            <li key={item.ref} className="flex flex-wrap items-center gap-3 border-0 border-t border-solid border-slate-100 py-3">
              <span className="grid size-9 place-items-center rounded-lg bg-slate-100 text-slate-700"><KeyRound className="size-4" aria-hidden /></span>
              <span className="min-w-0 flex-1 basis-40"><strong className="block text-sm text-slate-950">{item.homeTitle || "Long stay"}</strong><span className="text-[13px] text-slate-600">{item.otherPartyName || item.ref}</span></span>
              <button type="button" onClick={() => choose(item)} className={quiet}>Report a problem<ArrowRight className="size-4" aria-hidden /></button>
            </li>
          ))}
          {items.length > 5 ? <li><button type="button" onClick={pick} className={quiet}>See all {items.length} bookings</button></li> : null}
        </ul>
      ) : null}
      <div className="grid gap-px bg-slate-200 pt-px @3xl:grid-cols-3">
        {LANES.map(({ Icon, tone, title, result, emergency }) => (
          <div key={title} className="flex items-start gap-3 bg-white px-4 py-4 @lg:px-5">
            <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${tone}`}><Icon className="size-5" aria-hidden /></span>
            <div className="min-w-0"><p className="m-0 text-sm font-semibold text-slate-950">{title}</p>
              <p className="m-0 mt-1 flex items-start gap-1.5 text-[13px] leading-snug text-slate-600"><ArrowRight className="mt-0.5 size-3.5 shrink-0" aria-hidden />{result}</p>
              {emergency ? <a href="tel:112" className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-bold text-rose-700"><Phone className="size-3.5" aria-hidden />Call 112 first</a> : null}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
