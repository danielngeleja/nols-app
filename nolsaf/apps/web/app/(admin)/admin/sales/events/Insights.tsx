"use client";

/**
 * What the events brought, in pictures: the road from the first look to a paid
 * stay and who was lost on the way, visits over time, where people came from,
 * and the owners each campaign brought.
 */
import { useEffect, useState, type ReactNode } from "react";
import { BedDouble, CalendarCheck, Eye, ClipboardCheck, Handshake, HousePlus, Loader2, MapPin, RefreshCw, Wallet } from "lucide-react";
import apiClient from "@/lib/apiClient";
import type { InsightData } from "@/lib/eventGraphs";
import { Compare, Flow, PERIODS, Visits, many, money, n } from "@/components/sales/EventGraphs";
import { useEvents } from "./EventsWorkspace";
import css from "@/components/sales/event-graphs.module.css";

export default function Insights({ children }: { children?: ReactNode }) {
  const { data: { events } } = useEvents();
  const [days, setDays] = useState<number>(30);
  const [event, setEvent] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ ask: string; data: InsightData | null } | null>(null);
  const [last, setLast] = useState<InsightData | null>(null);
  const ask = `${days}:${event}:${attempt}`, waiting = answer?.ask !== ask, failed = !waiting && !answer?.data;
  useEffect(() => {
    let live = true;
    apiClient.get<InsightData>("/api/admin/sales/events/insights", { params: { days, ...(event ? { event } : {}) } })
      .then(({ data }) => { if (live) { setAnswer({ ask, data }); setLast(data); } })
      .catch(() => { if (live) setAnswer({ ask, data: null }); });
    return () => { live = false; };
  }, [ask, days, event]);

  const shown = events.filter((e) => ["LIVE", "ENDED", "OFF"].includes(e.state));
  const data = failed ? null : last, s = data?.steps, o = data?.owners;
  const owed = s ? [s.waiting ? `${n(s.waiting)} not paid yet` : "", s.cancelled ? `${n(s.cancelled)} cancelled` : ""].filter(Boolean).join(", ") : "";
  return (
    <div className={css.all}>
      <div className={css.filters}>
        <div role="group" aria-label="Period">{PERIODS.map(([value, label]) => <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)}>{label}</button>)}</div>
        <select value={event} onChange={(e) => setEvent(e.target.value)} aria-label="Event"><option value="">All events</option>{shown.map((e) => <option key={e.key} value={e.key}>{e.name}</option>)}</select>
        {waiting && last ? <Loader2 className="h-4 w-4 animate-spin text-[#02665e]" aria-label="Loading" /> : null}
      </div>
      <div className={css.cards} data-waiting={(waiting && last !== null) || undefined}>
        {s && data ? (
          <section className={`${css.card} ${css.wide}`} aria-label="From the first look to a paid stay">
            <header><h2>From the first look to a paid stay</h2>
              <p className={css.totals}><span><b>{money(data.value) || "TSh 0"}</b> paid by guests</span><span><b>{n(data.nights)}</b> {data.nights === 1 ? "night" : "nights"}</span><span><b>{money(data.earned) || "TSh 0"}</b> earned by partners</span></p></header>
            <Flow name="Guests at each step" steps={[
              { label: "Visited", value: s.visited, Icon: Eye },
              { label: "Viewed", value: s.viewed, Icon: BedDouble, lost: s.visited > s.viewed ? `${n(s.visited - s.viewed)} left` : "" },
              { label: "Booked", value: s.booked, Icon: CalendarCheck, lost: s.viewed > s.booked ? `${n(s.viewed - s.booked)} left` : "" },
              { label: "Paid", value: s.paid, Icon: Wallet, lost: owed },
            ]} />
            {data.cut ? <p className={css.note}>Only the newest visits are counted here. Choose a shorter period to see all of them.</p> : null}
          </section>
        ) : (
          <section className={`${css.card} ${css.wide} ${css.state}`} role="status">{failed ? <><RefreshCw aria-hidden /><b>The figures did not load</b><button type="button" onClick={() => setAttempt(attempt + 1)}>Try again</button></> : <><Loader2 className="animate-spin" aria-hidden /><b>Counting</b></>}</section>
        )}
        {data ? <Visits data={data} /> : null}
        {children}
        {data ? <Compare data={data} hide={event ? ["events"] : []} /> : null}
        {o ? (
          <section className={css.card} aria-label="Owners the events brought">
            <header><h2>Owners the events brought</h2></header>
            <Flow name="Owners at each step" steps={[
              { label: "Owner page", value: o.opened, Icon: Eye }, { label: "Started", value: o.started, Icon: Handshake },
              { label: "Checked", value: o.checked, Icon: ClipboardCheck }, { label: "Joined", value: o.joined, Icon: HousePlus },
            ]} />
            {o.started ? <p className={css.near}><Handshake aria-hidden /><span><b>{n(o.asked)}</b> asked for a visit, <b>{n(o.started - o.asked)}</b> listed by themselves</span></p> : null}
            <p className={css.near}><MapPin aria-hidden /><span><b>{many(o.newPlaces, "new place")}</b> from {many(o.newOwners, "owner")} near live events since their pages opened{o.invited ? `. ${many(o.invited, "owner")} invited by you` : ""}</span></p>
          </section>
        ) : null}
      </div>
    </div>
  );
}
