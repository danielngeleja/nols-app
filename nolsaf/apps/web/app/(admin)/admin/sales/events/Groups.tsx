import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { eventDays } from "@/lib/eventStays";
import type { GroupAsk } from "./model";
import css from "./needs.module.css";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const alone = (g: GroupAsk) => g.status === "PENDING" && !g.offers;
const people = (groups: GroupAsk[]) => groups.reduce((sum, g) => sum + g.people, 0);

function stateOf(g: GroupAsk) {
  if (g.status === "CONFIRMED" || g.status === "COMPLETED") return "Booked";
  if (g.status === "AWAITING_DEPOSIT") return "Waiting for the deposit";
  return g.offers ? plural(g.offers, "offer") : `No offer, asked ${!g.waited ? "today" : g.waited === 1 ? "yesterday" : `${g.waited} days ago`}`;
}

export const unanswered = (groups: GroupAsk[]) => groups.filter(alone).length;
export const groupsInWords = (groups: GroupAsk[]) => [plural(groups.length, "group"), plural(people(groups), "person", "people"), plural(groups.reduce((sum, g) => sum + g.rooms, 0), "room")].join(", ");

/** Every group that asked for this event, the ones nobody has answered first. */
export default function GroupRows({ groups }: { groups: GroupAsk[] }) {
  return (
    <ul className={css.groupRows}>
      {groups.map((g, i) => {
        const inside = <><b>{g.people}</b><span><strong>{g.type.charAt(0).toUpperCase() + g.type.slice(1).toLowerCase()}, {g.region}</strong><small>{[g.checkIn ? eventDays({ startsOn: g.checkIn, endsOn: g.checkOut ?? g.checkIn }) : "Dates open", plural(g.rooms, "room")].join(", ")}</small><em data-alone={alone(g) || undefined}>{stateOf(g)}</em></span></>;
        return <li key={g.ref ?? i}>{g.ref ? <Link href={`/admin/group-stays/bookings?bookingId=${encodeURIComponent(g.ref)}`}>{inside}<ArrowRight aria-hidden /></Link> : <div>{inside}</div>}</li>;
      })}
    </ul>
  );
}
