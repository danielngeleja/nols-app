"use client";

import Link from "next/link";
import { ArrowRight, Flag } from "lucide-react";
import { money, n } from "@/components/sales/EventGraphs";
import { eventDays, placesLine } from "@/lib/eventStays";
import { useEvents } from "../EventsWorkspace";
import admin from "../events-admin.module.css";
import css from "./results.module.css";

/** Every finished event, the latest first. */
export default function EventResultsPage() {
  const { data } = useEvents();
  const over = data.events.filter((e) => e.state === "ENDED").sort((a, b) => (b.endsOn ?? "").localeCompare(a.endsOn ?? ""));
  if (!over.length) return <div className={admin.quiet}><i aria-hidden><Flag /></i><b>No event has finished yet</b><p className={css.soft}>The result of each event is here the day after it ends.</p></div>;
  return (
    <ul className={css.list}>{over.map((event) => {
      const sum = (key: "opened" | "viewed" | "booked") => (event.figures?.[key] ?? 0) + (event.own?.[key] ?? 0);
      return (
        <li key={event.key}><Link href={`/admin/sales/events/results/${event.key}`}>
          <i aria-hidden><Flag /></i>
          <span><b>{event.name}</b><small>{placesLine(event.places)}, {eventDays(event)}</small></span>
          <dl><div><dt>opened</dt><dd>{n(sum("opened"))}</dd></div><div><dt>viewed</dt><dd>{n(sum("viewed"))}</dd></div><div><dt>paid</dt><dd>{n(sum("booked"))}</dd></div>{data.earning ? <div data-money><dt>partners earned</dt><dd>{money(event.figures?.earned ?? []) || "TSh 0"}</dd></div> : null}</dl>
          <em>Result<ArrowRight aria-hidden /></em>
        </Link></li>
      );
    })}</ul>
  );
}
