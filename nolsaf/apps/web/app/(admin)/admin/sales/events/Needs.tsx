"use client";

import { useState } from "react";
import { BedDouble, CalendarClock, Check, FileText, Lightbulb, Users } from "lucide-react";
import type { Need } from "./model";
import css from "./needs.module.css";

const SHOWN = 4;
const inDays = (n: number | null) => (n == null ? "" : n > 1 ? `in ${n.toLocaleString("en-US")} days` : n === 1 ? "tomorrow" : "on now");
const ago = (n: number | null) => (!n ? "today" : n === 1 ? "yesterday" : `${n} days ago`);

/** What to say, what to do about it, and how far the ring has run. */
function say(need: Need) {
  const part = need.days == null ? 0.4 : Math.min(1, Math.max(0.08, 1 - need.days / 365));
  switch (need.kind) {
    case "NO_STAYS": return { title: `${need.region} has no stays`, note: `${need.name}, ${inDays(need.days)}`, act: "Find owners", Icon: BedDouble, value: null, part, heat: 2 };
    case "FULL": return { title: `${need.region} is full`, note: `${need.name}, ${inDays(need.days)}`, act: "Find owners", Icon: BedDouble, value: "0", part: 1, heat: 2 };
    case "FILLING": return { title: `${need.region} is filling up`, note: `${need.name}, ${need.free} of ${need.rooms} rooms left`, act: "Ask for more rooms", Icon: BedDouble, value: String(need.free), part: 1 - (need.free ?? 0) / Math.max(1, need.rooms ?? 1), heat: 1 };
    case "GROUPS": return { title: need.groups === 1 ? `A group of ${need.people} has no offer` : `${need.groups} groups have no offer`, note: `${need.name}, ${need.groups === 1 ? "" : `${need.people?.toLocaleString("en-US")} people, first `}asked ${ago(need.waited)}`, act: need.groups === 1 ? "See the group" : "See the groups", Icon: Users, value: null, part: Math.min(1, 0.3 + (need.waited ?? 0) / 10), heat: 2 };
    case "NO_DATE": return { title: `${need.name} has no date`, note: `Last looked at ${ago(need.waited)}`, act: "Set date", Icon: CalendarClock, value: null, part, heat: 1 };
    case "NO_PAGE": return { title: `${need.name} has no page yet`, note: `It starts ${inDays(need.days)}`, act: "Start page", Icon: FileText, value: null, part, heat: 1 };
    case "DRAFT": return { title: `${need.name} is still a draft`, note: `It starts ${inDays(need.days)}`, act: "Finish it", Icon: FileText, value: null, part, heat: 1 };
    default: return { title: `A partner suggested ${need.name}`, note: `Sent ${ago(need.waited)}`, act: "Review", Icon: Lightbulb, value: null, part: Math.min(1, 0.2 + (need.waited ?? 0) / 10), heat: 0 };
  }
}

/** What the events need from an admin, joined by one line, most urgent first. */
export default function Needs({ needs, onOpen, onOwners, onGroups }: { onGroups: (event: string) => void; needs: Need[]; onOpen: (event: string) => void; onOwners: (event: string, place: string) => void }) {
  const [all, setAll] = useState(false);
  return (
    <section aria-label="Needs you" className={css.needs}>
      <header><h2>Needs you</h2>{needs.length ? <b>{needs.length}</b> : <span><Check aria-hidden />Nothing now</span>}</header>
      {needs.length ? (
        <ol>
          {(all ? needs : needs.slice(0, SHOWN)).map((need, i) => {
            const { title, note, act, Icon, value, part, heat } = say(need);
            return (
              <li key={`${need.kind}${need.event}${need.place}`} data-heat={heat} style={{ "--part": `${Math.round(part * 100)}%`, animationDelay: `${Math.min(i, 5) * 60}ms` } as React.CSSProperties}>
                <i aria-hidden><span>{value ?? <Icon />}</span></i>
                <p><b>{title}</b><small>{note}</small></p>
                <button type="button" data-main={i === 0 || undefined} onClick={() => (need.kind === "GROUPS" ? onGroups(need.event) : need.place ? onOwners(need.event, need.place) : onOpen(need.event))}>{act}</button>
              </li>
            );
          })}
        </ol>
      ) : null}
      {needs.length > SHOWN ? <button type="button" className={css.more} aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${needs.length - SHOWN} more`}</button> : null}
    </section>
  );
}
