"use client";

import { useEffect, useMemo, useRef } from "react";
import { CalendarDays, Hourglass, Plus } from "lucide-react";
import { eventDays, placesLine } from "@/lib/eventStays";
import { stageLabel, type AdminEvent, type Starter } from "./model";
import css from "./events-admin.module.css";

const MONTH = 104, LANE = 46, MONTHS = 18;
type Mark = { id: string; name: string; startsOn: string; endsOn: string; tone: string; note: string; open: () => void; starter: boolean };

const monthAt = (today: string, i: number) => new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + i, 1));
/** Pixels from the start of this month, each month equally wide. */
function place(day: string, today: string): number {
  const months = (Number(day.slice(0, 4)) - Number(today.slice(0, 4))) * 12 + Number(day.slice(5, 7)) - Number(today.slice(5, 7));
  const length = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();
  return (months + (Number(day.slice(8, 10)) - 1) / length) * MONTH;
}

/** Everything coming, where it falls in the months ahead. Dashed ones have no page yet. */
export default function Timeline({ events, starters, today, onOpen, onStart }: { events: AdminEvent[]; starters: Starter[]; today: string; onOpen: (key: string) => void; onStart: (starter: Starter) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const { lanes, later } = useMemo(() => {
    const marks: Mark[] = [
      ...events.filter((e) => e.startsOn && e.endsOn && e.endsOn >= today && e.state !== "DECLINED").map((e) => ({ id: e.key, name: e.name, startsOn: e.startsOn!, endsOn: e.endsOn!, tone: e.state === "LIVE" ? css.live : e.state === "PROPOSED" ? css.asked : css.draft, note: `${stageLabel(e.state)}, ${eventDays(e)}, ${placesLine(e.places)}`, open: () => onOpen(e.key), starter: false })),
      ...starters.filter((s) => s.startsOn).map((s) => ({ id: s.id, name: s.name, startsOn: s.startsOn!, endsOn: s.endsOn!, tone: css.ghost, note: `No page yet, ${eventDays({ startsOn: s.startsOn!, endsOn: s.endsOn! })}`, open: () => onStart(s), starter: true })),
    ].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
    const end = MONTHS * MONTH, rows: Array<{ until: number; marks: Array<Mark & { x: number; width: number }> }> = [], after: Mark[] = [];
    for (const mark of marks) {
      const x = Math.max(place(today, today), place(mark.startsOn, today));
      if (x > end - 90) { after.push(mark); continue; }
      const width = Math.max(10, place(mark.endsOn, today) - x);
      let row = rows.find((r) => r.until < x);
      if (!row) rows.push(row = { until: 0, marks: [] });
      // The name is written beside the bar, so it needs room of its own.
      row.until = x + width + Math.min(230, mark.name.length * 7.6 + 44);
      row.marks.push({ ...mark, x, width });
    }
    const undated: Mark[] = [
      ...events.filter((e) => !e.startsOn && e.state !== "DECLINED").map((e) => ({ id: e.key, name: e.name, startsOn: "", endsOn: "", tone: e.state === "LIVE" ? css.live : e.state === "PROPOSED" ? css.asked : css.draft, note: e.expected ?? "No date yet", open: () => onOpen(e.key), starter: false })),
      ...starters.filter((s) => !s.startsOn).map((s) => ({ id: s.id, name: s.name, startsOn: "", endsOn: "", tone: css.ghost, note: s.expected ?? "No date yet", open: () => onStart(s), starter: true })),
    ];
    // The year is known even where the date is not, so all of them keep one order.
    const year = (m: Mark) => Number(/20\d\d/.exec(m.startsOn || m.note)?.[0] ?? 9999);
    return { lanes: rows, later: [...after.map((m) => ({ ...m, note: eventDays(m) })), ...undated].sort((a, b) => year(a) - year(b)) };
  }, [events, starters, today, onOpen, onStart]);

  // Start at the first thing that is coming.
  const first = lanes.flatMap((l) => l.marks).sort((a, b) => a.x - b.x)[0]?.x ?? 0;
  useEffect(() => { scroller.current?.scrollTo({ left: first > 600 ? first - 180 : 0 }); }, [first]);
  const height = Math.max(2, lanes.length) * LANE;

  return (
    <div className={css.ahead}>
      <div className={css.track} ref={scroller} tabIndex={0} role="group" aria-label="Events by month">
        <div className={css.span} style={{ width: MONTHS * MONTH }}>
          <div className={css.lanes} style={{ minHeight: height }}>
            {Array.from({ length: MONTHS }, (_, i) => <i key={i} aria-hidden className={css.rule} style={{ left: i * MONTH }} />)}
            <i aria-hidden className={css.now} style={{ left: place(today, today) }} />
            {lanes.map((lane, row) => lane.marks.map((mark) => (
              <button key={mark.id} type="button" onClick={mark.open} title={mark.note} className={`${css.mark} ${mark.tone}`} style={{ left: mark.x, top: row * LANE + 8, animationDelay: `${mark.x / 5}ms` }}>
                <i aria-hidden style={{ width: mark.width }} /><b>{mark.name}</b>{mark.starter ? <Plus aria-hidden /> : null}
              </button>
            )))}
          </div>
          <div className={css.months} aria-hidden>
            {Array.from({ length: MONTHS }, (_, i) => { const m = monthAt(today, i); return <span key={i} style={{ width: MONTH }}>{m.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}{i === 0 || m.getUTCMonth() === 0 ? <b> {m.getUTCFullYear()}</b> : null}</span>; })}
          </div>
        </div>
      </div>
      {later.length ? (
        <section className={css.later} aria-label="Further ahead">
          <p>Further ahead</p>
          <ol>
            {later.map((mark) => (
              <li key={mark.id} className={mark.tone}>
                <button type="button" onClick={mark.open}>
                  <i aria-hidden>{mark.startsOn ? <CalendarDays /> : <Hourglass />}</i>
                  <span><b>{mark.name}</b><small>{mark.note}{mark.startsOn || mark.note === "No date yet" ? null : <em>date to confirm</em>}</small></span>
                  {mark.starter ? <u><Plus aria-hidden />Add</u> : null}
                </button>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
