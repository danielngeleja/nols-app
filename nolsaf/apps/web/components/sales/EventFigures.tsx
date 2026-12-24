import { BedDouble, CalendarCheck, Coins, Eye, Link2 } from "lucide-react";
import { eventMoney } from "@/lib/eventStays";
import css from "./event-figures.module.css";

export type Figures = { opened: number; viewed: number; booked: number; started: number; earned: Array<{ currency: string; amount: number }> };

/**
 * The road a guest takes from an event page to a paid stay and a partner's
 * money. With "own", each number is split by who brought the guests: NoLSAF
 * itself or its partners. The line
 * is filled as far as guests have really come; a light travels that part.
 */
export default function EventFigures({ figures, own, earning, mine }: { figures: Figures; own?: Figures; earning: boolean; mine?: boolean }) {
  const earned = figures.earned.map((e) => eventMoney(e.amount, e.currency)).join(" + ");
  const count = (n: number) => n.toLocaleString("en-US");
  const all = (key: "opened" | "viewed" | "booked" | "started") => figures[key] + (own?.[key] ?? 0);
  const steps = [
    { key: "opened" as const, label: own ? "Page opened" : "Link opened", Icon: own ? Eye : Link2, value: count(all("opened")), on: all("opened") > 0, note: "" },
    { key: "viewed" as const, label: "Stays viewed", Icon: BedDouble, value: count(all("viewed")), on: all("viewed") > 0, note: "" },
    { key: "booked" as const, label: "Booked and paid", Icon: CalendarCheck, value: count(all("booked")), on: all("booked") > 0, note: all("started") ? `${count(all("started"))} not paid yet` : "" },
    { key: null, label: mine ? "You earned" : "Partners earned", Icon: Coins, value: earned || (earning ? "TSh 0" : "Off"), on: Boolean(earned), note: earning || earned ? "" : "Earnings not switched on" },
  ];
  const reached = steps.reduce((last, step, i) => (step.on ? i : last), -1);
  return (
    <div className={css.box}>
      <ol className={css.road}>
        {steps.map(({ key, label, Icon, value, on, note }, i) => (
          <li key={label} data-on={on || undefined} data-passed={i < reached || undefined} data-next={i === reached + 1 || undefined}>
            <i aria-hidden><Icon /></i>
            <p><b>{value}{own && key && on ? <small aria-label={`${count(own[key])} from NoLSAF, ${count(figures[key])} from partners`}><u data-own>{count(own[key])}</u><u>{count(figures[key])}</u></small> : null}</b><span>{label}</span>{note ? <em>{note}</em> : null}</p>
          </li>
        ))}
      </ol>
      {own && reached >= 0 ? <p className={css.who} aria-hidden><u data-own>From NoLSAF</u><u>From partners</u></p> : null}
    </div>
  );
}
