import Image from "next/image";
import { BedDouble, Flag, Smartphone, Ticket } from "lucide-react";
import { logoOf, topBackers } from "@/lib/backers";
import { eventDays, eventMoney, type EventInfo, type EventProgramme } from "@/lib/eventStays";
import css from "./pass.module.css";

const places = (count: number) => (count ? `${count} ${count === 1 ? "place" : "places"} in the event` : "the first ones are joining");

/** The ticket half of a programme's page: what one payment gives, how far it is, and who makes it possible. */
export default function Pass({ programme, event }: { programme: EventProgramme; event: EventInfo }) {
  const { stage, soldOut, left, fee } = programme, sells = stage === "SELLING" && !soldOut;
  const day = [Flag, "The day", eventDays(event)] as const;
  const stops = sells ? [
    [BedDouble, "Choose your place", places(programme.places)], [Ticket, "Your race number", `${eventMoney(fee, "TZS")} each${left ? `, ${left} left` : ""}`], [Smartphone, "Tickets on your phone", "stay and entry, one payment"],
  ] as const : stage === "COMING" ? [
    [BedDouble, "Places to stay", places(programme.places)], [Ticket, "Entries open soon", "sold together with your bed"], day,
  ] as const : [
    [BedDouble, "Stays are open", "come and support"], [Ticket, soldOut ? "Entries sold out" : "Entries closed", soldOut ? "every number is taken" : "every runner has a number"], day,
  ] as const;
  const with_ = topBackers(programme.backers ?? []);
  return (
    <div className={css.pass}>
      <ol data-stage={sells ? "SELLING" : stage}>{stops.map(([Icon, title, note], n) => <li key={title} data-n={n}><i aria-hidden><Icon /></i><b>{title}</b><span>{note}</span></li>)}</ol>
      {with_.length ? <div className={css.with}><small>With</small><ul>{with_.map((b) => { const src = logoOf(b); return <li key={b.name}>{src ? <Image src={src} alt={b.name} width={120} height={44} sizes="120px" /> : <b>{b.name}</b>}</li>; })}</ul></div> : null}
    </div>
  );
}
