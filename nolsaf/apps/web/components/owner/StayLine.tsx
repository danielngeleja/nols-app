"use client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { BedDouble, DoorOpen, House, KeyRound, LockKeyhole } from "lucide-react";
import { dayParts, dayWords, easyName, guestsOn, homeToday, intoLanes, MOST_LANES, plural, stayNote, stayWords, toneOf, tzs, type LineData, type LineProperty, type LineStay } from "./lineDays";
import css from "./owner-home.module.css";

const MARK = { needs: KeyRound, arriving: DoorOpen, staying: BedDouble, held: LockKeyhole, free: House };
const FIRST_ROWS = 4;
/** Narrower than this the line shows one week each way. */
const WIDE = 680;

export type LinePick = { key: string; title: string; place: string; money?: boolean; stay: LineStay | null };

/** The owner's days on one line: money behind today, guests around it. */
export default function StayLine({ line, picked, onPick }: { line: LineData; picked: string | null; onPick: (pick: LinePick) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(true);
  const [all, setAll] = useState(false);

  // Measured before the first drawing, so a phone never shows the laptop layout for a moment.
  useLayoutEffect(() => {
    if (!box.current) return;
    const pad = getComputedStyle(box.current);
    setWide(box.current.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight) >= WIDE);
    const watcher = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= WIDE));
    watcher.observe(box.current);
    return () => watcher.disconnect();
  }, []);

  const first = wide ? 0 : line.today - 6;
  const count = wide ? line.days : 14;
  const last = first + count - 1;
  const days = Array.from({ length: count }, (_, i) => first + i);
  const pct = (n: number) => `${(n / count) * 100}%`;
  const middle = (day: number) => ((day - first + 0.5) / count) * 100;

  const most = Math.max(1, ...line.earned);
  const total = line.earned.reduce((a, b) => a + b, 0);
  const rows = all ? line.properties : line.properties.slice(0, FIRST_ROWS);

  return (
    <div ref={box} className={`${css.line} ${wide ? css.wide : ""}`}>
      <div className={css.share}>
        <span>Your share, last 14 days</span>
        <b>{tzs(total)}</b>
      </div>

      <div className={css.ruler}>
        <div className={css.ahead} style={{ left: `${middle(line.today)}%` }} aria-hidden />
        <div className={css.coins}>
          {days.filter((d) => (line.earned[d] ?? 0) > 0).map((d) => (
            <button
              key={d}
              type="button"
              className={css.coin}
              aria-pressed={picked === `coin-${d}`}
              aria-label={`${dayWords(line.firstDay, d, line.today)}: ${tzs(line.earned[d])}`}
              style={{ left: pct(d - first), width: pct(1) }}
              onClick={() => onPick({ key: `coin-${d}`, stay: null, money: true, title: `${tzs(line.earned[d])} is your share`, place: `Stays that began ${dayWords(line.firstDay, d, line.today)}` })}
            >
              <i style={{ height: `${Math.max(14, (line.earned[d] / most) * 100)}%` }} />
            </button>
          ))}
        </div>
        <div className={css.wire}><i style={{ width: `${middle(line.today)}%` }} /></div>
        <span className={css.dot} style={{ left: `${middle(line.today)}%` }} aria-hidden />
        <ol className={css.dates}>
          {days.map((d) => {
            const p = dayParts(line.firstDay, d);
            const now = d === line.today;
            return (
              <li key={d} className={now ? css.now : p.weekday[0] === "S" ? css.rest : undefined} aria-label={`${p.weekday} ${p.date} ${p.month}`}>
                <small>{now ? "Today" : p.weekday.slice(0, wide ? 3 : 1)}</small>
                <span>{p.date}</span>
              </li>
            );
          })}
        </ol>
      </div>

      {rows.map((property, index) => (
        <Row key={`${index}-${property.title}`} id={index} {...{ property, line, first, last, days, count, picked, onPick, middle }} />
      ))}

      {line.properties.length > FIRST_ROWS && (
        <button type="button" className={css.more} aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer homes" : `Show ${plural(line.properties.length - FIRST_ROWS, "more home", "more homes")}`}
        </button>
      )}
    </div>
  );
}

function Row({ id, property, line, first, last, days, count, picked, onPick, middle }: {
  id: number; property: LineProperty; line: LineData; first: number; last: number; days: number[]; count: number;
  picked: string | null; onPick: (pick: LinePick) => void; middle: (day: number) => number;
}) {
  const stays = useMemo(() => property.stays.filter((s) => s.to >= first && s.from <= last), [property.stays, first, last]);
  const lanes = useMemo(() => intoLanes(stays), [stays]);
  // On a phone the next guest can be beyond the days shown.
  const later = property.stays.find((s) => s.from > last);
  const busy = lanes.length > MOST_LANES;
  const title = easyName(property.title, "Your home");
  const now = homeToday(property.stays, line.today);
  const Mark = MARK[now.tone];
  const most = busy ? Math.max(1, ...days.map((d) => guestsOn(stays, d))) : 1;

  return (
    <>
      <div className={css.home} title={title}>
        <i data-tone={now.tone} aria-hidden><Mark /></i>
        <div><b>{title}</b><small>{now.words}</small></div>
      </div>
      <div className={css.track}>
        <span className={css.thread} style={{ left: `${middle(line.today)}%` }} aria-hidden />
        {busy ? (
          <div className={css.counts}>
            {days.map((d) => {
              const n = guestsOn(stays, d);
              const key = `day-${id}-${d}`;
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={picked === key}
                  aria-label={`${dayWords(line.firstDay, d, line.today)}: ${plural(n, "booking", "bookings")}`}
                  style={{ background: n ? `color-mix(in srgb, #2f8573 ${Math.round(14 + (n / most) * 36)}%, #fff)` : "#f4f9f7" }}
                  onClick={() => onPick({ key, stay: null, title: `${n ? plural(n, "booking", "bookings") : "No guests"}, ${dayWords(line.firstDay, d, line.today)}`, place: title })}
                >
                  {n || ""}
                </button>
              );
            })}
          </div>
        ) : lanes.length === 0 ? (
          <div className={css.free} style={{ left: `${middle(line.today)}%` }}><span>{later ? `Free until ${dayWords(line.firstDay, later.from, line.today)}` : `Free for the next ${line.days - line.today - 1} days`}</span></div>
        ) : lanes.map((lane, l) => (
          <div key={l} className={css.lane}>
            {lane.map((stay) => {
              const key = `stay-${id}-${stay.bookingReference ?? `${l}-${stay.from}-${stay.to}`}`;
              const from = Math.max(0, middle(stay.from));
              const to = Math.min(100, stay.to > stay.from ? middle(stay.to) : middle(stay.from) + 100 / count);
              const words = stayWords(stay, title, line);
              return (
                <button
                  key={key}
                  type="button"
                  className={`${css.stay} ${css[toneOf(stay, line.today)]}`}
                  data-early={stay.from < first || undefined}
                  data-late={stay.to > last || undefined}
                  aria-pressed={picked === key}
                  aria-label={words}
                  style={{ left: `${from}%`, width: `calc(${to - from}% - 3px)` }}
                  onClick={() => onPick({ key, stay, ...stayNote(stay, title, line) })}
                >
                  {stay.kind === "blocked" ? <LockKeyhole aria-hidden /> : <span>{easyName(stay.guestName).split(" ")[0]}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}
