import Image from "next/image";
import { BedDouble, Equal, Flag, Plus, Smartphone, Ticket } from "lucide-react";
import { logoOf, topBackers } from "@/lib/backers";
import { eventDays, eventMoney, type EventInfo, type EventProgramme } from "@/lib/eventStays";
import css from "./pass.module.css";

const places = (count: number) => (count ? `${count} ${count === 1 ? "place" : "places"}` : "joining now");

/** The ticket half of a programme's page: what one payment gives, how far it is, and who makes it possible. */
export default function Pass({ programme, event }: { programme: EventProgramme; event: EventInfo }) {
  const { stage, soldOut, fee } = programme, sells = stage === "SELLING" && !soldOut;
  const day = [Flag, "The day", eventDays(event)] as const;
  const stops = sells ? [
    [BedDouble, "Your bed", places(programme.places)], [Ticket, "Race number", eventMoney(fee, "TZS")], [Smartphone, "Your tickets", "on your phone"],
  ] as const : stage === "COMING" ? [
    [BedDouble, "Places to stay", places(programme.places)], [Ticket, "Entries soon", "with your bed"], day,
  ] as const : [
    [BedDouble, "Stays are open", "come and support"], [Ticket, soldOut ? "Entries sold out" : "Entries closed", soldOut ? "every number is taken" : "every runner has a number"], day,
  ] as const;
  const with_ = topBackers(programme.backers ?? []);
  return (
    <div className={css.pass}>
      <ol data-stage={sells ? "SELLING" : stage}>
        {stops.map(([Icon, title, note], n) => (
          <li key={title} data-n={n}>
            <i aria-hidden><Icon /></i><p><b>{title}</b><span>{note}</span></p>
            {n < 2 ? <em aria-hidden>{sells ? <u>{n ? <Equal /> : <Plus />}</u> : null}</em> : null}
          </li>
        ))}
      </ol>
      {with_.length ? <div className={css.with}><small>With</small><hr aria-hidden /><ul>{with_.map((b) => { const src = logoOf(b); return <li key={b.name}>{src ? <Image src={src} alt={b.name} width={120} height={44} sizes="120px" /> : <b>{b.name}</b>}</li>; })}</ul></div> : null}
    </div>
  );
}
