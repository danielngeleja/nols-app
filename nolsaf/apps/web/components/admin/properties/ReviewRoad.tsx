/** Steps or sums that follow each other, as stops on one line. */
import type { CSSProperties, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import css from "./review-road.module.css";

export type RoadStop = { key: string; Icon: LucideIcon; big: string; says?: ReactNode; /** strong is where it ends well, plain is only a fact, none is a fact with nothing in it. */ tone?: "good" | "strong" | "plain" | "none" | "held" | "bad" };

export default function ReviewRoad({ label, stops }: { label: string; stops: RoadStop[] }) {
  return (
    <ol className={css.road} aria-label={label} style={{ "--stops": stops.length } as CSSProperties}>
      {stops.map(({ key, Icon, big, says, tone }) => <li key={key} data-tone={tone ?? ""} data-done={tone && tone !== "held" && tone !== "bad" ? "" : undefined}><i aria-hidden><Icon /></i><b>{big}</b>{says ? <span>{says}</span> : null}</li>)}
    </ol>
  );
}
