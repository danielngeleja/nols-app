"use client";

/**
 * Light heading for a Sales queue: the stages the work passes through on one
 * line, each with its count, and beside them the ones that left the line. The
 * stages are the page's tabs, so a count is said once and touched where it is read.
 */
import type { ComponentType, SVGProps } from "react";
import { RefreshCw } from "lucide-react";
import css from "./stage-road.module.css";

export type RoadStop<K extends string> = { key: K; label: string; Icon: ComponentType<SVGProps<SVGSVGElement>>; count?: number; /** Something on it is late or waits for an admin. */ warn?: string | boolean };

export default function StageRoad<K extends string>({ title, stops, aside = [], active, onPick, onRefresh, loading }: {
  title: string; stops: Array<RoadStop<K>>; aside?: Array<RoadStop<K>>; active: K; onPick: (key: K) => void; onRefresh: () => void; loading?: boolean;
}) {
  const stop = ({ key, label, Icon, count, warn }: RoadStop<K>) => (
    <button key={key} type="button" aria-pressed={active === key} data-warn={warn ? "" : undefined} data-some={count ? "" : undefined} onClick={() => onPick(key)}>
      <i aria-hidden><Icon /></i>{count === undefined ? null : <b>{count.toLocaleString("en-US")}</b>}<span>{label}{typeof warn === "string" ? <em>{warn}</em> : null}</span>
    </button>
  );
  return (
    <div className={css.road}>
      <h1 className="sr-only">{title}</h1>
      <div className={css.line} role="group" aria-label={title}>{stops.map(stop)}</div>
      <div className={css.aside}>
        {aside.map(stop)}
        <button type="button" className={css.again} onClick={onRefresh} disabled={loading} aria-label={`Refresh ${title.toLowerCase()}`} title="Refresh"><RefreshCw className={loading ? "animate-spin" : ""} aria-hidden /></button>
      </div>
    </div>
  );
}
