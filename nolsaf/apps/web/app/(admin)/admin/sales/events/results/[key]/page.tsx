"use client";

/**
 * The result of one finished event: the figures that matter, what to do next
 * time, then guests, cities, timing and owners. The printed copy is sealed with
 * the server's own figures.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowDown, ArrowRight, ArrowUp, BedDouble, CalendarCheck, ChevronLeft, ClipboardCheck, Eye, Handshake, HousePlus, Lightbulb, Loader2, Moon, Percent, Printer, RefreshCw, Repeat, Users, Wallet } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { Compare, Flow, Visits, many, money, n } from "@/components/sales/EventGraphs";
import graphs from "@/components/sales/event-graphs.module.css";
import { eventDays, eventMoney } from "@/lib/eventStays";
import { LEAD, change, lessonInWords, longDay, valueChange, type EventReport } from "@/lib/eventReport";
import { useEvents } from "../../EventsWorkspace";
import { printEventReport } from "../printEventReport";
import css from "../results.module.css";

const part = (some: number, all: number) => `${Math.min(100, (some / Math.max(1, all)) * 100)}%`;

export default function EventResultPage() {
  const key = String(useParams<{ key: string }>()?.key ?? "");
  const { repeat, repeating } = useEvents();
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ ask: string; report: EventReport | null; error: string } | null>(null);
  const [printing, setPrinting] = useState(false);
  const [problem, setProblem] = useState("");
  const ask = `${key}:${attempt}`, waiting = answer?.ask !== ask, report = waiting ? null : answer!.report;
  useEffect(() => {
    let live = true;
    apiClient.get<EventReport>(`/api/admin/sales/events/${encodeURIComponent(key)}/report`)
      .then(({ data }) => { if (live) setAnswer({ ask, report: data, error: "" }); })
      .catch((cause: any) => { if (live) setAnswer({ ask, report: null, error: cause?.response?.data?.error || "The result did not load" }); });
    return () => { live = false; };
  }, [ask, key]);

  const back = <Link href="/admin/sales/events/results" className={css.back}><ChevronLeft aria-hidden />Results</Link>;
  if (!report) return <div className={graphs.all}>{back}<section className={`${graphs.card} ${graphs.state}`} role={waiting ? "status" : "alert"}>{waiting ? <><Loader2 className="animate-spin" aria-hidden /><b>Adding up the event</b></> : <><RefreshCw aria-hidden /><b>{answer!.error}</b><button type="button" onClick={() => setAttempt(attempt + 1)}>Try again</button></>}</section></div>;

  const { event, insights, cities, lead, groups, before, commission } = report, s = insights.steps, o = insights.owners;
  const lessons = report.lessons.map(lessonInWords).filter((l) => l !== null), most = Math.max(1, ...Object.values(lead));
  const head = [
    { label: "Paid stays", figure: n(insights.paidStays), Icon: CalendarCheck, move: change(insights.paidStays, before?.paid) },
    { label: "Nights", figure: n(insights.nights), Icon: Moon, move: change(insights.nights, before?.nights) },
    { label: "Paid by guests", figure: money(insights.value) || "TSh 0", Icon: Wallet, move: valueChange(insights.value, before?.value) },
    { label: "NoLSAF commission", figure: eventMoney(commission, "TZS"), Icon: Percent, move: null },
  ];
  const print = async () => {
    setPrinting(true); setProblem("");
    const failed = await printEventReport(report);
    setProblem(failed ?? ""); setPrinting(false);
  };

  return (
    <div className={graphs.all}>
      {back}
      <section className={css.top} aria-label="The result in short">
        <header>
          <div><h2>{event.name}</h2><p>{eventDays(event)}. {report.settled ? "Money is final" : `Refunds and late payments may still change it until ${longDay(report.settlesOn)}`}</p></div>
          <div className={css.do}>
            <button type="button" disabled={Boolean(repeating)} onClick={() => repeat(event.key)}>{repeating === event.key ? <Loader2 className="animate-spin" aria-hidden /> : <Repeat aria-hidden />}Plan the next</button>
            <button type="button" data-main disabled={printing} onClick={() => void print()}>{printing ? <Loader2 className="animate-spin" aria-hidden /> : <Printer aria-hidden />}Print</button>
          </div>
        </header>
        <dl className={css.head}>{head.map(({ label, figure, Icon, move }) => (
          <div key={label}><dt><Icon aria-hidden />{label}</dt><dd>{figure}</dd>{move ? <p data-up={move.up || undefined}>{move.text === "Same" ? null : move.up ? <ArrowUp aria-label="Up" /> : <ArrowDown aria-label="Down" />}{move.text}</p> : null}</div>
        ))}</dl>
        {before ? <p className={css.versus}>Compared with {before.name}</p> : null}
        {problem ? <p role="alert" className={css.problem}>{problem}</p> : null}
      </section>

      {lessons.length ? (
        <section className={graphs.card} aria-label="Next time">
          <header><h2>Next time</h2></header>
          <ol className={css.lessons}>{lessons.map((l) => <li key={l.saw}><i aria-hidden><Lightbulb /></i><span>{l.saw}</span><ArrowRight aria-hidden /><b>{l.next}</b></li>)}</ol>
        </section>
      ) : null}

      <div className={graphs.cards}>
        <section className={`${graphs.card} ${graphs.wide}`} aria-label="From the first look to a paid stay">
          <header><h2>From the first look to a paid stay</h2>{insights.earned.length ? <p className={graphs.totals}><span><b>{money(insights.earned)}</b> earned by partners</span></p> : null}</header>
          <Flow name="Guests at each step" steps={[
            { label: "Visited", value: s.visited, Icon: Eye }, { label: "Viewed", value: s.viewed, Icon: BedDouble, lost: s.visited > s.viewed ? `${n(s.visited - s.viewed)} left` : "" },
            { label: "Booked", value: s.booked, Icon: CalendarCheck, lost: s.viewed > s.booked ? `${n(s.viewed - s.booked)} left` : "" },
            { label: "Paid", value: s.paid, Icon: Wallet, lost: [s.waiting ? `${n(s.waiting)} never paid` : "", s.cancelled ? `${n(s.cancelled)} cancelled` : ""].filter(Boolean).join(", ") },
          ]} />
        </section>
        <section className={graphs.card} aria-label="City by city">
          <header><h2>City by city</h2><p className={css.key}><span><i data-guests />Had guests</span><span><i />Ready</span><span><i data-goal />Goal</span></p></header>
          {cities.length ? <ul className={css.cities}>{cities.map((c) => {
            const all = Math.max(c.wanted, c.ready);
            return <li key={`${c.region}${c.venue}`}><p><b>{c.region}</b><span><strong>{n(c.hosted)}</strong> of {many(c.ready, "place")} had guests</span></p><i aria-hidden><u style={{ width: part(c.ready, all) }} /><u data-guests style={{ width: part(c.hosted, all) }} /><s style={{ left: part(c.wanted, all) }} /></i><small>{many(c.stays, "paid stay")} on event nights, {n(c.fromPage)} from this page. Goal {n(c.wanted)}</small></li>;
          })}</ul> : <p className={graphs.none}>No city where NoLSAF books stays</p>}
        </section>
        <section className={graphs.card} aria-label="When guests booked">
          <header><h2>When guests booked</h2><p className={graphs.totals}><span>Paid stays, by time before the event</span></p></header>
          <ol className={css.lead}>{LEAD.map(([id, label]) => <li key={id}><b>{n(lead[id])}</b><i aria-hidden style={{ height: `${(lead[id] / most) * 100}%` }} data-none={!lead[id] || undefined} /><span>{label}</span></li>)}</ol>
        </section>
        <Visits data={insights} over />
        <Compare data={insights} hide={["events"]} />
        <section className={`${graphs.card} ${groups.requests ? "" : graphs.wide}`} aria-label="Owners the event brought">
          <header><h2>Owners the event brought</h2></header>
          <Flow name="Owners at each step" steps={[{ label: "Opened", value: o.opened, Icon: Eye }, { label: "Started", value: o.started, Icon: Handshake }, { label: "Checked", value: o.checked, Icon: ClipboardCheck }, { label: "Joined", value: o.joined, Icon: HousePlus }]} />
          <p className={graphs.near}><HousePlus aria-hidden /><span><b>{many(o.newPlaces, "new place")}</b> near the venues while the page was open</span></p>
        </section>
        {groups.requests ? (
          <section className={graphs.card} aria-label="Groups">
            <header><h2>Groups</h2><p className={graphs.totals}><span><b>{n(groups.people)}</b> people</span></p></header>
            <Flow name="Groups at each step" steps={[{ label: "Asked", value: groups.requests, Icon: Users }, { label: "Answered", value: groups.answered, Icon: Handshake }, { label: "Confirmed", value: groups.confirmed, Icon: CalendarCheck }]} />
          </section>
        ) : null}
      </div>
    </div>
  );
}
