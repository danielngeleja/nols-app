import { Banknote, BedDouble, Check, KeyRound, Loader2, TriangleAlert, UserCheck, X, type LucideIcon } from "lucide-react";
import { STOPS, type Stop } from "@/lib/codeQueue";
import css from "./road.module.css";

const ICONS: LucideIcon[] = [Banknote, BedDouble, KeyRound, UserCheck];

/** Money, room, code, guest: a line that breaks where the guest is stuck. */
export default function Road({ stop, look = "stuck", named }: { stop: Stop; look?: "stuck" | "busy" | "closed"; named?: boolean }) {
  const Here = look === "busy" ? Loader2 : look === "closed" ? X : TriangleAlert;
  return (
    <span className={css.road} role="img" aria-label={stop === 4 ? "The guest has the code" : `Stopped at ${STOPS[stop].toLowerCase()}`}>
      {STOPS.map((name, i) => (
        <span key={name} data-is={i < stop ? "done" : i === stop ? look : "next"}>
          <i>{i < stop ? <Check /> : i === stop ? <Here /> : null}</i>{named ? <small>{name}</small> : null}
        </span>
      ))}
    </span>
  );
}
export const RoadNames = () => <span className={css.names} aria-hidden>{STOPS.map((name, i) => { const Icon = ICONS[i]; return <span key={name}><Icon />{name}</span>; })}</span>;
