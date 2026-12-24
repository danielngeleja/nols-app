"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Users } from "lucide-react";
import { eventDays } from "@/lib/eventStays";
import { DaysLeft, Quiet, useEvents } from "../EventsWorkspace";
import GroupRows, { groupsInWords, unanswered } from "../Groups";
import css from "../events-admin.module.css";

/** Group requests by event, the ones with someone still waiting first. One event is open at a time. */
export default function EventGroupsPage() {
  const { data, coverage } = useEvents();
  const [chosen, setChosen] = useState<string | null>(null);
  // "See the group" on the overview names the event to open.
  useEffect(() => { const key = window.location.hash.slice(1); if (key) setChosen(decodeURIComponent(key)); }, []);
  if (!coverage || coverage === "failed") return <Quiet title="" />;
  const rows = data.events.filter((e) => coverage.groups[e.key]?.length).map((event) => ({ event, groups: coverage.groups[event.key], waiting: unanswered(coverage.groups[event.key]) }))
    .sort((a, b) => b.waiting - a.waiting || (a.event.startsOn ?? "9999").localeCompare(b.event.startsOn ?? "9999"));
  if (!rows.length) return <Quiet icon={<Users />} title="No group has asked for an event yet" />;
  const open = chosen ?? rows[0].event.key;
  return (
    <ul className={css.folds}>
      {rows.map(({ event, groups, waiting }) => (
        <li key={event.key}>
          <button type="button" aria-expanded={open === event.key} onClick={() => setChosen(open === event.key ? "" : event.key)}>
            <DaysLeft startsOn={event.startsOn} />
            <span><b>{event.name}</b><small>{eventDays(event)}, {groupsInWords(groups)}</small></span>
            {waiting ? <em>{waiting} without an offer</em> : null}<ChevronDown aria-hidden />
          </button>
          {open === event.key ? <div><GroupRows groups={groups} /></div> : null}
        </li>
      ))}
    </ul>
  );
}
