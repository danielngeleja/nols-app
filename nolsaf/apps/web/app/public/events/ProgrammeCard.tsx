import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BedDouble, MapPin, Ticket } from "lucide-react";
import { logoOf } from "@/lib/backers";
import { sunOf } from "@/lib/eventScene";
import { eventMoney, placesLine, shortDay } from "@/lib/eventStays";
import type { RoadEvent } from "./EventRoad";
import css from "./programme-card.module.css";

const part = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });

/** An event of a programme, as the one ticket it is: a line runs from the bed, through the entry, across the tear, to the day. */
export default function ProgrammeCard({ event, today }: { event: RoadEvent; today: string }) {
  const { stage, fee, places = 0, backers = [], sponsors } = event.programme!;
  const { state, days } = sunOf(today, event.startsOn, event.endsOn), from = event.startsOn, to = event.endsOn;
  const entry = stage === "SELLING" && fee ? ["open", eventMoney(fee, "TZS"), "Entry, in the same payment"] : stage === "COMING" ? ["soon", "Opens soon", "Entry to the event"] : ["shut", "Closed", "Entry to the event"];
  const makers = backers.length ? backers : sponsors.map((name) => ({ name, provider: null }));
  return (
    <Link href={`/public/events/${event.slug}`} className={css.card}>
      <div className={css.main}>
        <div className={css.top}>
          <div className={css.name}><h3>{event.name}</h3><p><MapPin aria-hidden />{placesLine(event.places)}</p></div>
          {makers.length ? <ul className={css.with} aria-label="With">{makers.slice(0, 2).map((m) => { const src = logoOf({ logo: null, provider: m.provider }); return <li key={m.name}>{src ? <Image src={src} alt={m.name} width={110} height={40} sizes="110px" /> : <b>{m.name}</b>}</li>; })}</ul> : null}
        </div>
        <ol className={css.line}>
          <li data-state={places ? "open" : "soon"}><i aria-hidden><BedDouble /></i><span><b>{places ? `${places} ${places === 1 ? "place" : "places"}` : "Joining now"}</b><small>{places ? "Agreed with the event" : "Places to stay"}</small></span></li>
          <li data-state={entry[0]}><i aria-hidden><Ticket /></i><span><b>{entry[1]}</b><small>{entry[2]}</small></span></li>
        </ol>
      </div>
      <div className={css.day}>
        {from ? <p><b>{part(from, { day: "numeric" })}</b><span>{part(from, { month: part(from, { month: "long" }).length > 8 ? "short" : "long" })}<small>{to && to !== from ? `to ${shortDay(to)}` : part(from, { weekday: "long" })}</small></span></p> : <p><span>Dates soon</span></p>}
        <div><em>{state === "ON" ? "On now" : days == null ? "" : days === 1 ? "Tomorrow" : `${days} days to go`}</em><i aria-hidden><ArrowRight /></i></div>
      </div>
    </Link>
  );
}
