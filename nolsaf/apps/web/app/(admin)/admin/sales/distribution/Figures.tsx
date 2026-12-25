import { CircleCheck, Coins, Link2, MousePointerClick } from "lucide-react";
import { n, type Report } from "./model";
import css from "./distribution.module.css";

/** The network in four figures, on one open line above every Distribution page that counts days. */
export default function Figures({ report, waiting }: { report: Report; waiting: boolean }) {
  const s = report.summary, earned = (report.lines ?? []).reduce((sum, line) => sum + (line.earnedTzs || 0), 0);
  const figures = [
    { Icon: Link2, value: n(s.liveCollections), of: `of ${n(s.partners)}`, label: "live links" },
    { Icon: MousePointerClick, value: n(s.collectionOpens), label: s.collectionOpens === 1 ? "time opened" : "times opened" },
    { Icon: CircleCheck, value: n(s.completed + s.tenancy.closed + (s.tour?.completed ?? 0)), label: "finished" },
    { Icon: Coins, value: n(earned), unit: "TSh", label: "partners earned" },
  ];
  return (
    <ul className={css.figures} data-waiting={waiting || undefined} aria-label={`Figures for the last ${report.days} days`}>
      {figures.map(({ Icon, value, of, unit, label }) => <li key={label}><i aria-hidden><Icon /></i><p>{unit ? <small>{unit} </small> : null}<b>{value}</b>{of ? <small> {of}</small> : null}<span>{label}</span></p></li>)}
    </ul>
  );
}
