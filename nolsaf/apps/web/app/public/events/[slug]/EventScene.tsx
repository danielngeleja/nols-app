import { useEffect, useState, type CSSProperties } from "react";
import { HEAT, daysLeft, landOf, runsOut, sunOf, type EventKind } from "@/lib/eventScene";
import { shortDay } from "@/lib/eventStays";
import { Ground, Heart, WAY } from "./sceneParts";
import css from "./story.module.css";

/** A real clock, on East Africa Time. Its hands are set once the page is open and then run by themselves. */
/** `part`: how much of its rim is left, once the event is running out. */
function Clock({ part, color }: { part: number | null; color: string }) {
  const [second, setSecond] = useState<number | null>(null);
  useEffect(() => { setSecond(Math.floor(Date.now() / 1000 + 3 * 3600) % 43_200); }, []);
  // Ten past ten until then, as a clock in a shop window.
  const at = second ?? 36_600;
  const hand = (turn: number) => ({ animationDuration: `${turn}s`, animationDelay: `-${at % turn}s` });
  return (
    <g strokeLinecap="round" key={at}>
      <circle r="27" fill="#fff" stroke={part == null ? color : "#cfe2dc"} strokeWidth="4" />
      {part == null ? null : <circle className={css.runs} r="27" fill="none" stroke={color} strokeWidth="5" pathLength={100} strokeDasharray={`${part * 100} 100`} transform="rotate(-90)" />}
      <path d="M0 -21V-18M0 21V18M21 0H18M-21 0H-18" stroke="#02665e" strokeWidth="2.5" />
      {[30, 60, 120, 150, 210, 240, 300, 330].map((turn) => <circle key={turn} cy="-20" r="1.1" fill="#7fbfb0" transform={`rotate(${turn})`} />)}
      <path className={css.hand} style={hand(43_200)} d="M0 2V-10" stroke="#063f3a" strokeWidth="3.5" />
      <path className={css.hand} style={hand(3600)} d="M0 3V-15.5" stroke="#063f3a" strokeWidth="2.5" />
      <path className={css.hand} style={hand(60)} d="M0 5V-17" stroke="#19a68c" strokeWidth="1.4" />
      <circle r="2.6" fill="#02665e" />
    </g>
  );
}

// The clock's way over the land, from its first light to the event.
const FROM = [24, 188], BEND = [104, 44], TO = [340, 46];
const along = (t: number) => [0, 1].map((i) => (1 - t) ** 2 * FROM[i] + 2 * t * (1 - t) * BEND[i] + t * t * TO[i]);

/** The place, what happens there, and a clock that climbs to its day like the sun, with the days left under it. */
export default function EventScene({ kind, region, today, startsOn, endsOn }: { kind: EventKind; region: string | null; today: string; startsOn: string | null; endsOn: string | null }) {
  const sun = sunOf(today, startsOn, endsOn);
  const [x, y] = along(sun.at);
  // Near its day the clock takes the day's place, and its way ends at the clock.
  const close = TO[0] - x < 64, mid = [0, 1].map((i) => FROM[i] + (BEND[i] - FROM[i]) * sun.at);
  const ends = close && sun.state !== "ON" && sun.state !== "OVER";
  const inSun = sun.state === "ON" ? daysLeft(today, startsOn, endsOn) ?? "Now" : sun.days != null ? `${sun.days} ${sun.days === 1 ? "day" : "days"}` : null;
  const ending = runsOut(today, startsOn, endsOn), color = HEAT[ending?.heat ?? 0];
  const wide = (inSun?.length ?? 0) > 8 ? 84 : 66;
  return (
    <svg viewBox="0 0 460 262" preserveAspectRatio="xMaxYMax meet" aria-hidden focusable="false" data-kind={kind}>
      <path className={css.arc} d={ends ? `M${FROM} Q${mid} ${[x, y]}` : `M${FROM} Q${BEND} ${TO}`} fill="none" stroke="#7fbfb0" strokeWidth="1.5" strokeDasharray="2 6" strokeLinecap="round" />
      {sun.state === "OVER" || sun.state === "ON" ? null : <g className={css.day}>{close ? null : <circle cx={TO[0]} cy={TO[1]} r="5" fill="#fff" stroke="#02665e" strokeWidth="2.5" />}<text x={close ? x + 40 : TO[0] + 12} y={(close ? y : TO[1]) + 5} fontSize="14" fontWeight="650" fill="#02665e">{startsOn ? shortDay(startsOn) : "Dates to come"}</text></g>}
      {inSun || sun.state === "OVER" ? null : <circle className={css.day} cx="92" cy="166" r="30" fill="#7fe0c8" opacity=".7" />}
      <Ground {...landOf(region, kind)} sea={kind === "SAIL"} css={css} />
      <path className={css.road} pathLength={100} d={WAY[kind]} fill="none" stroke="#7fe0c8" strokeWidth="3" strokeLinecap="round" />
      <path className={css.runner} pathLength={100} d={WAY[kind]} fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
      <Heart kind={kind} css={css} />
      {inSun ? <g className={css.sunX} style={{ "--dx": `${FROM[0] - x}px` } as CSSProperties}><g className={css.sunY} style={{ "--dy": `${FROM[1] - y}px` } as CSSProperties}>
        <circle className={css.glow} cx={x} cy={y} r="27" fill={color} />
        <g transform={`translate(${x} ${y})`}><Clock part={ending?.part ?? null} color={color} /></g>
        <rect x={x - wide / 2} y={y + 35} width={wide} height="21" rx="4" fill={color} stroke="#fff" strokeWidth="1.5" />
        <text x={x} y={y + 50.5} textAnchor="middle" fontSize="14" fontWeight="700" fill="#fff">{inSun}</text>
      </g></g> : null}
    </svg>
  );
}
