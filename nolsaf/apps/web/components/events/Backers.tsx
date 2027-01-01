import Image from "next/image";
import { BedDouble, Check, HeartHandshake, Percent } from "lucide-react";
import { logoOf, type Backer, type Giving } from "@/lib/backers";
import css from "./backers.module.css";

const Logo = ({ b, size }: { b: Backer; size: number }) => { const src = logoOf(b); return src ? <Image src={src} alt={b.name} width={size * 2} height={size} sizes={`${size * 2}px`} /> : <b>{b.name}</b>; };

/** The companies behind an event, each as large as its rank, and what goes to the community. */
export default function Backers({ backers, giving }: { backers: Backer[]; giving: Giving | null }) {
  const small = (b: Backer) => b.rank === "SUPPORTER", shown = backers.filter((b) => !small(b)), names = backers.filter(small);
  if (!backers.length && !giving) return null;
  return (
    <section className={css.with} aria-label="Sponsors and community">
      {shown.length ? <><h2>Made possible by</h2><ul>{shown.map((b) => <li key={b.name} data-rank={b.rank ?? "PARTNER"}><span><Logo b={b} size={b.rank === "PLATINUM" || !b.rank ? 72 : b.rank === "GOLD" ? 56 : 40} /></span>{logoOf(b) ? <small>{b.name}</small> : null}</li>)}</ul></> : null}
      {names.length ? <p className={css.also}>{shown.length ? "Also " : "Supported by "}{names.map((b) => b.name).join(", ")}</p> : null}
      {giving ? (
        <div className={css.giving} data-given={giving.given.length ? "" : undefined}>
          <p className={css.share}>{giving.percent ? <><strong>{giving.percent}%</strong><span><b>For the community</b>of what NoLSAF earns here</span></> : <span><b>Given to the community</b></span>}</p>
          {giving.percent ? (
            <ol aria-label="How it reaches them">
              <li><i aria-hidden><BedDouble /></i><b>You book</b><span>a stay for this event</span></li>
              <li><i aria-hidden><Percent /></i><b>We set aside</b><span>{giving.percent}% of our part</span></li>
              <li><i aria-hidden><HeartHandshake /></i><b>They receive</b><span>and it is shown here</span></li>
            </ol>
          ) : null}
          {giving.given.length ? <ul>{giving.given.map((g, i) => <li key={i}><Check aria-hidden /><b>TSh {Math.round(g.amount).toLocaleString("en-US")}</b><span>{g.purpose}, {g.organisation}</span></li>)}</ul> : null}
        </div>
      ) : null}
    </section>
  );
}

/** The highest sponsors, small, on a ticket. */
export const TicketBackers = ({ backers }: { backers: Backer[] }) => (backers.length ? <div className={css.strip}><small>With</small>{backers.map((b) => <span key={b.name}><Logo b={b} size={30} /></span>)}</div> : null);
