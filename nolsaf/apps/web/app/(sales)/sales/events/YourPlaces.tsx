"use client";

import { useState } from "react";
import { BedDouble, Coins, HandHeart, Handshake, House, type LucideIcon } from "lucide-react";
import { shillings, type PartnerPlace, type PartnerProgramme } from "@/lib/programmes";
import css from "./your-places.module.css";

type Look = "done" | "now" | "wait" | "stop" | undefined;
type Stop = { label: string; Icon: LucideIcon; look: Look };
const FIRST = 6;

/** What the partner reads about one place, and whether it is their turn to call. */
function says(place: PartnerPlace, programme: PartnerProgramme): { words: string; tone: "good" | "call" | "moving" | "bad" | "quiet" } {
  const pays = programme.bonus && place.earns;
  if (place.bonus === "PAID") return { words: "Bonus paid", tone: "good" };
  if (place.bonus === "READY") return { words: "Bonus ready to withdraw", tone: "good" };
  if (place.bonus === "CHECKING") return { words: "NoLSAF is checking the bonus", tone: "moving" };
  if (place.bonus === "REFUSED") return { words: "No bonus for this place", tone: "bad" };
  if (place.stay === "DONE") return { words: pays ? "First stay is over, bonus is next" : "Hosted its first stay", tone: "good" };
  if (place.stay === "BOOKED") return { words: "First stay is booked", tone: "moving" };
  if (place.state === "JOINED") return programme.over ? { words: "No stay finished", tone: "quiet" } : { words: "Joined, waiting for a guest", tone: "good" };
  if (place.state === "DECLINED") return { words: "Said no", tone: "bad" };
  if (programme.joining === "OVER") return { words: "Did not join in time", tone: "quiet" };
  if (programme.joining === "OPEN") return { words: "Call them, they can join now", tone: "call" };
  if (place.state === "INTERESTED") return { words: "Wants to host", tone: "good" };
  return { words: "Call them, no answer yet", tone: "call" };
}

function stopsOf(place: PartnerPlace, programme: PartnerProgramme): Stop[] {
  const joined = place.state === "JOINED", yes = joined || place.state === "INTERESTED", no = place.state === "DECLINED", open = programme.joining === "OPEN";
  const stops: Stop[] = [
    { label: "Listed", Icon: House, look: "done" },
    { label: no ? "Said no" : yes ? "Said yes" : "Says yes", Icon: HandHeart, look: no ? "stop" : yes ? "done" : programme.joining === "NOT_YET" ? "now" : undefined },
    { label: joined ? "Joined" : "Joins", Icon: Handshake, look: joined ? "done" : !no && open ? "now" : undefined },
    { label: "First stay", Icon: BedDouble, look: place.stay === "DONE" ? "done" : place.stay === "BOOKED" ? "wait" : undefined },
  ];
  if (programme.bonus && place.earns) stops.push({ label: "Bonus", Icon: Coins, look: place.bonus === "REFUSED" ? "stop" : place.bonus === "PAID" || place.bonus === "READY" ? "done" : place.bonus === "CHECKING" ? "wait" : undefined });
  return stops;
}
const HEARD = { done: "done", now: "next", wait: "in progress", stop: "stopped" };

/** The partner's own places on their way to hosting: one line of stops for each. */
export default function YourPlaces({ programme }: { programme: PartnerProgramme }) {
  const [all, setAll] = useState(false), { places } = programme;
  if (!places.length) return null;
  const read = places.map((place) => ({ place, says: says(place, programme) })).sort((a, b) => Number(b.says.tone === "call") - Number(a.says.tone === "call"));
  const joined = places.filter((p) => p.state === "JOINED").length, hosted = places.filter((p) => p.stay === "DONE").length, calls = read.filter((r) => r.says.tone === "call").length;
  return (
    <section className={css.places} aria-label="Your places">
      <h3>Your places<span>{programme.over ? `${hosted} hosted` : `${joined} of ${places.length} joined`}{calls ? <b>{calls} to call</b> : null}</span></h3>
      <ul>
        {(all ? read : read.slice(0, FIRST)).map(({ place, says: said }, i) => (
          <li key={`${place.title}${i}`}>
            <div className={css.who}><b>{place.title}</b><small>{[place.region, place.km == null ? null : `${place.km} km`].filter(Boolean).join(", ")}</small><em data-tone={said.tone}>{said.words}</em></div>
            <ol>{stopsOf(place, programme).map(({ label, Icon, look }) => <li key={label} data-look={look}><i aria-hidden><Icon /></i><span>{label}{look ? <span className="sr-only">, {HEARD[look]}</span> : null}</span></li>)}</ol>
          </li>
        ))}
      </ul>
      {places.length > FIRST ? <button type="button" className={css.more} aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${places.length}`}</button> : null}
      {programme.bonus ? <p>{shillings(programme.bonus)} for each place you signed before it joined, once its first paid stay for the event is over and NoLSAF has checked it.</p> : null}
    </section>
  );
}
