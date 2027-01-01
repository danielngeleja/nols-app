/** A home someone asked us to find, drawn the same in the visitor's chat, on the team's desk and for the partner who looks for it. */
import type { ReactNode } from "react";
import { Armchair, ArrowUpRight, BedDouble, Building2, CalendarDays, House, MapPin, NotebookPen, Wallet } from "lucide-react";
import type { HomeAsk } from "@/lib/homeRequest";
import css from "./home-request-card.module.css";

const ICONS: Record<string, typeof House> = { Near: MapPin, Kind: Building2, Bedrooms: BedDouble, Stay: CalendarDays, Furniture: Armchair, Budget: Wallet, Note: NotebookPen };

export default function HomeRequestCard({ ask, onMap, children }: { ask: HomeAsk; /** Shows the way to the exact point, for the team. */ onMap?: boolean; /** What happens with it, joined under the request. */ children?: ReactNode }) {
  return (
    <section className={css.card} aria-label="Home request">
      <header><i aria-hidden><House /></i><b>Find a home for me</b></header>
      <dl data-on={children ? "" : undefined}>
        {ask.facts.map(({ name, value }) => {
          const Icon = ICONS[name] ?? House, [place, ...around] = name === "Near" ? value.split(", ") : [value];
          return (
            <div key={name} data-name={name}>
              <dt><Icon aria-hidden /><span className="sr-only">{name}</span></dt>
              <dd>{place}{name === "Bedrooms" ? (value === "1" ? " bedroom" : " bedrooms") : ""}{around.length ? <small>{around.join(", ")}</small> : null}</dd>
              {name === "Near" && onMap && ask.map ? <dd><a href={ask.map} target="_blank" rel="noopener noreferrer" aria-label="Open the map">Map<ArrowUpRight aria-hidden /></a></dd> : null}
            </div>
          );
        })}
      </dl>
      {children}
    </section>
  );
}
