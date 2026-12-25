"use client";

import Link from "next/link";
import { ArrowRight, Check, Coins, EyeOff, Link2Off, PauseCircle, RefreshCw, Users, type LucideIcon } from "lucide-react";
import { useDistribution } from "./DistributionWorkspace";
import Network from "./Network";
import Pulse from "./Pulse";
import Track from "./Track";
import { isQuiet, n, type Report } from "./model";
import css from "./distribution.module.css";

const ROOT = "/admin/sales/distribution";
type Need = { key: string; Icon: LucideIcon; value: number | null; hot?: boolean; title: string; href: string };

/** What waits for a person, most urgent first. */
function needsOf(report: Report, held: number | null): Need[] {
  const all = report.partners, count = (test: (p: Report["partners"][number]) => boolean) => all.filter(test).length;
  const quiet = count(isQuiet), paused = count((p) => p.collection === "PAUSED"), without = count((p) => p.collection === "NOT_SHARED");
  const list: Array<Need | false> = [
    !all.length && { key: "first", Icon: Users, value: null, title: "Add the first partner", href: "/admin/sales/partners" },
    !!held && { key: "held", Icon: Coins, value: held, hot: true, title: held === 1 ? "earning to review" : "earnings to review", href: `${ROOT}/earnings#held` },
    held === null && { key: "unknown", Icon: Coins, value: null, title: "Earnings not counted yet", href: `${ROOT}/earnings` },
    !!quiet && { key: "quiet", Icon: EyeOff, value: quiet, title: quiet === 1 ? "link nobody opened" : "links nobody opened", href: `${ROOT}/partners?show=quiet` },
    !!paused && { key: "paused", Icon: PauseCircle, value: paused, title: paused === 1 ? "link is paused" : "links are paused", href: `${ROOT}/partners?show=paused` },
    !!without && { key: "without", Icon: Link2Off, value: without, title: without === 1 ? "partner has no link" : "partners have no link", href: `${ROOT}/partners?show=none` },
    report.earning?.enabled === false && { key: "earning", Icon: Coins, value: null, title: "Earning is switched off", href: `${ROOT}/earnings` },
  ];
  return list.filter((need): need is Need => !!need);
}

/** The network at work: what waits, how guests flow through it, its pulse, and where each partner stands. */
export default function DistributionOverviewPage() {
  const { report, held, reload } = useDistribution();
  const { people, partners } = report, needs = needsOf(report, held);
  return (
    <div className={css.all}>
      <nav aria-label="Needs you" className={css.needs}>
        {needs.length ? <ul>{needs.map((need) => <li key={need.key} data-hot={need.hot || undefined}><Link href={need.href}><i aria-hidden><need.Icon /></i><span>{need.value === null ? null : <b>{n(need.value)} </b>}{need.title}</span><ArrowRight aria-hidden /></Link></li>)}</ul> : <p><i aria-hidden><Check /></i>Nothing waits for you</p>}
      </nav>
      {people?.network ? <Network key={report.days} people={people} sharing={partners.filter((p) => p.collection === "LIVE" && p.collectionOpens > 0).length} />
        : <section className={css.failed} role="status"><RefreshCw aria-hidden /><b>The visitors could not be counted</b><button type="button" onClick={() => void reload()}>Try again</button></section>}
      <div className={css.pair}>{people?.line.length ? <Pulse people={people} /> : null}<Track partners={partners} /></div>
    </div>
  );
}
