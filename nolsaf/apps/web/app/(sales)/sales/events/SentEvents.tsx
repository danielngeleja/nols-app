"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, BedDouble, Building2, CalendarDays, Check, ChevronDown, Globe, ImageIcon, MapPin, Newspaper, PencilLine, Search, Share2, Users, X, type LucideIcon } from "lucide-react";
import EventScene from "@/app/public/events/[slug]/EventScene";
import scene from "@/app/public/events/[slug]/story.module.css";
import { CROWDS, FROMS, applicationFrom, wordFor, type Application, type SentAnswers } from "@/lib/eventApplication";
import { kindOf, type EventKind } from "@/lib/eventScene";
import { eventDays } from "@/lib/eventStays";
import css from "./sent.module.css";

export type SentEvent = {
  key: string; slug: string; name: string; where: string; region: string | null; startsOn: string | null; endsOn: string | null; expected: string | null; over: boolean;
  status: "WAITING" | "PUBLISHED" | "DECLINED"; reason: string | null; sentAt: string; answers: SentAnswers | null;
};
const SCENES: Record<string, EventKind> = { RACE: "ROAD", MATCH: "STADIUM", CONFERENCE: "HALL", FESTIVAL: "STAGE" };
type Step = [string, LucideIcon, "ok" | "now" | "no" | ""];
const STEPS: Record<SentEvent["status"], Step[]> = {
  WAITING: [["Sent", Check, "ok"], ["NoLSAF checks", Search, "now"], ["Page ready", Globe, ""], ["You share", Share2, ""]],
  PUBLISHED: [["Sent", Check, "ok"], ["Checked", Check, "ok"], ["Page ready", Check, "ok"], ["You share", Share2, "now"]],
  DECLINED: [["Sent", Check, "ok"], ["Not published", X, "no"], ["Page ready", Globe, ""], ["You share", Share2, ""]],
};

function SentCard({ event, today, open, onOpen, onAgain }: { event: SentEvent; today: string; open: boolean; onOpen: () => void; onAgain: (form: Application) => void }) {
  const [answers, setAnswers] = useState(false);
  const { answers: a, status } = event, named = kindOf(event.name), kind = named === "GATHERING" ? SCENES[a?.kind ?? ""] ?? named : named;
  const sent = new Date(event.sentAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Africa/Dar_es_Salaam" });
  const says = status === "DECLINED" ? event.reason || "NoLSAF did not publish this event." : event.over ? "This event is already over." : status === "PUBLISHED" ? "Your page is live. Share it now." : `Sent on ${sent}. You will be told when it is decided.`;
  if (!open) {
    return <li><button type="button" className={css.fold} onClick={onOpen} aria-label={`Show ${event.name}`}><CalendarDays aria-hidden /><b>{event.name}</b><span data-state={status}>{{ WAITING: "NoLSAF checks", PUBLISHED: "Live", DECLINED: "Not published" }[status]}</span><ChevronDown aria-hidden /></button></li>;
  }
  return (
    <li className={css.card}>
      <div className={css.top}>
        <div className={scene.box}><div className={`${scene.story} ${css.scene}`} data-seen><EventScene kind={kind} region={event.region} today={today} startsOn={event.startsOn} endsOn={event.endsOn ?? event.startsOn} /></div></div>
        <div className={css.about}>
          <h3>{event.name}</h3>
          <p><span><MapPin aria-hidden />{event.where}</span><span><CalendarDays aria-hidden />{eventDays({ startsOn: event.startsOn, endsOn: event.endsOn ?? event.startsOn, expected: event.expected })}</span></p>
          <ol>{STEPS[status].map(([name, Icon, state]) => <li key={name} data-state={state} aria-current={state === "now" ? "step" : undefined}><i aria-hidden><Icon /></i>{name}</li>)}</ol>
        </div>
      </div>
      {a ? (
        <div className={css.answers} data-open={answers || undefined} id={`sent-${event.key}`} inert={!answers}><div><ul>
          <li><Building2 aria-hidden /><b>{a.organiser}</b><span>Organiser. We may call them.</span></li>
          <li>{a.proofKind === "NEWS" ? <Newspaper aria-hidden /> : <ImageIcon aria-hidden />}<b>{{ POSTER: "Poster added", LETTER: "Letter added" }[a.proofKind] ?? "News link added"}</b><span>Only NoLSAF sees it</span></li>
          <li><Users aria-hidden /><b>{wordFor(CROWDS, a.crowd)} people</b><span>From {wordFor(FROMS, a.guestsFrom).toLowerCase()}, {a.nights === 1 ? "1 night" : a.nights === 4 ? "4 nights or more" : `${a.nights} nights`}</span></li>
          <li><BedDouble aria-hidden /><b>{a.ownStaysNear || "None"} of your stays</b><span>Within 15 km when you sent it</span></li>
        </ul></div></div>
      ) : null}
      <footer>
        <p data-state={status}>{says}</p>
        <div>
          {a ? <button type="button" className={css.quiet} aria-expanded={answers} aria-controls={`sent-${event.key}`} onClick={() => setAnswers((now) => !now)}>{answers ? "Hide" : "What you sent"}</button> : null}
          {status === "PUBLISHED" ? <Link href={`/sales/events/${event.slug}`} className={css.go}>Share the page<ArrowRight aria-hidden /></Link>
            : event.over ? null
            : status === "DECLINED" ? a ? <button type="button" className={css.go} onClick={() => onAgain(applicationFrom(event, a))}><PencilLine aria-hidden />Correct and send again</button> : null
            : <Link href="/sales/leads/new" className={css.go}>Bring an owner near it<ArrowRight aria-hidden /></Link>}
        </div>
      </footer>
    </li>
  );
}

/** The events this partner sent to NoLSAF: one open, the others on one line each. */
export default function SentEvents({ events, today, onAgain }: { events: SentEvent[]; today: string; onAgain: (form: Application) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const shown = events.some((event) => event.key === picked) ? picked : events[0].key;
  return (
    <section className={css.sent}>
      <h2>Events you sent</h2>
      <ul>{events.map((event) => <SentCard key={event.key} event={event} today={today} open={event.key === shown} onOpen={() => setPicked(event.key)} onAgain={onAgain} />)}</ul>
    </section>
  );
}
