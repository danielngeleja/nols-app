"use client";

/**
 * The whole network in one picture: who shares, on which channel, what guests
 * open, and the bookings that come out. A line is as thick as the people on it.
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import { BedDouble, Globe, Home, Mountain, Share2 } from "lucide-react";
import { sourceName } from "@/lib/eventGraphs";
import { CHANNEL } from "./channels";
import { LINE_LABEL, initials, n, type People, type Wire } from "./model";
import css from "./distribution.module.css";

const SERVICE = { STAYS: BedDouble, LONG_STAY: Home, TOURS: Mountain } as const;
const USUAL = ["whatsapp", "instagram", "facebook", "tiktok"];

type Spot = { id: string; label: string; people: number; paid: number; face: ReactNode };
/** Middle of each column, across a drawing 1000 wide. */
const X = [85, 361.7, 638.3, 915], ROW = 52;

export default function Network({ people, sharing }: { people: People; sharing: number }) {
  const { network, counts } = people;
  const [chosen, setChosen] = useState<string | null>(null);

  const partners: Spot[] = network.partners.length
    ? network.partners.map((p, i) => ({ id: `p${i}`, label: p.label, people: p.people, paid: p.paid, face: /^\d/.test(p.label) ? "+" : initials(p.label) }))
    : [0, 1, 2].map((i) => ({ id: `p${i}`, label: "Partner", people: 0, paid: 0, face: <Share2 /> }));
  // The usual channels keep their place while they are still quiet.
  const quiet = USUAL.filter((s) => !network.channels.some((c) => c.source === s)).slice(0, Math.max(0, 4 - network.channels.length));
  const channels: Spot[] = [...network.channels, ...quiet.map((source) => ({ source, people: 0, paid: 0 }))].map((c, i) => { const Icon = CHANNEL[c.source] ?? Globe; return { id: `c${i}`, label: sourceName(c.source), people: c.people, paid: c.paid, face: <Icon /> }; });
  const kinds = [...network.services, ...(["STAYS", "LONG_STAY", "TOURS"] as const).filter((s) => !network.services.some((x) => x.service === s)).map((service) => ({ service, people: 0, paid: 0 }))];
  const services: Spot[] = kinds.map((s, i) => { const Icon = SERVICE[s.service as keyof typeof SERVICE] ?? BedDouble; return { id: `s${i}`, label: LINE_LABEL[s.service as keyof typeof LINE_LABEL] ?? s.service, people: s.people, paid: s.paid, face: <Icon /> }; });

  const columns = [partners, channels, services], tall = Math.max(4, ...columns.map((c) => c.length)) * ROW;
  const y = (count: number, i: number) => tall / 2 + (i - (count - 1) / 2) * ROW;
  const most = Math.max(1, ...network.shared.map((w) => w.people), ...network.opened.map((w) => w.people));
  type Drawn = { key: string; a: string; b: string; d: string; people: number; wide: number };
  const curve = (col: number, from: number, to: number, a: number, b: number) => { const x1 = X[col], x2 = X[col + 1], mid = (x1 + x2) / 2, y1 = y(a, from), y2 = b ? y(b, to) : tall / 2; return `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`; };
  const wires = (col: number, list: Wire[], left: Spot[], right: Spot[]): Drawn[] => (list.length ? list : left.flatMap((_, from) => right.map((__, to) => ({ from, to, people: 0 }))))
    .map((w) => ({ key: `${col}${w.from}-${w.to}`, a: left[w.from].id, b: right[w.to].id, d: curve(col, w.from, w.to, left.length, right.length), people: w.people, wide: w.people ? 2 + (w.people / most) * 16 : 1 }));
  const drawn = [
    ...wires(0, network.shared, partners, channels), ...wires(1, network.opened, channels, services),
    ...services.map((s, i): Drawn => ({ key: `2${i}`, a: s.id, b: "end", d: curve(2, i, 0, services.length, 0), people: s.paid, wide: s.paid ? 2 + (s.paid / Math.max(1, counts.paid)) * 10 : 1 })),
  ].sort((a, b) => a.people - b.people);
  const touching = chosen ? drawn.filter((w) => w.a === chosen || w.b === chosen) : [];
  const near = new Set([chosen, ...touching.filter((w) => w.people).flatMap((w) => [w.a, w.b])]);
  const picked = columns.flat().find((spot) => spot.id === chosen);
  const rest = [counts.waiting ? `${n(counts.waiting)} not paid yet` : "", counts.cancelled ? `${n(counts.cancelled)} cancelled` : "", counts.finished ? `${n(counts.finished)} finished` : ""].filter(Boolean).join(", ");
  const say = picked ? `${picked.label}: ${n(picked.people)} ${picked.people === 1 ? "visitor" : "visitors"}, ${n(picked.paid)} paid` : counts.booked ? `${n(counts.booked)} ${counts.booked === 1 ? "booking" : "bookings"}${rest ? `: ${rest}` : ""}` : "Lines light up when guests come through a link";
  const heads = [[sharing, "sharing"], [counts.visited, counts.visited === 1 ? "visitor" : "visitors"], [counts.viewed, "looked"], [counts.booked, "booked"]] as const;

  return (
    <section className={css.net} aria-label="The network, from partners to paid bookings">
      <ol className={css.heads}>{heads.map(([value, word]) => <li key={word}><b>{n(value)}</b> <span>{word}</span></li>)}</ol>
      <div className={css.stage} style={{ height: tall }} data-chosen={chosen !== null || undefined}>
        <svg viewBox={`0 0 1000 ${tall}`} preserveAspectRatio="none" aria-hidden>
          {drawn.map((w) => {
            const on = chosen !== null && w.people > 0 && (w.a === chosen || w.b === chosen);
            return <g key={w.key} data-on={on || undefined} data-quiet={!w.people || undefined}><path d={w.d} style={{ strokeWidth: w.wide }} />{w.people ? <path d={w.d} className={css.light} style={{ animationDelay: `${-(w.wide * 0.37).toFixed(2)}s` }} /> : null}</g>;
          })}
        </svg>
        {columns.map((list, col) => (
          <ul key={col} style={{ left: `${X[col] / 10}%` }}>
            {list.map((spot, i) => (
              <li key={spot.id} style={{ top: y(list.length, i) }}>
                <button type="button" aria-pressed={chosen === spot.id} data-quiet={!spot.people || undefined} data-near={near.has(spot.id) || undefined} aria-label={`${spot.label}: ${n(spot.people)} visitors, ${n(spot.paid)} paid`}
                  onClick={() => setChosen(chosen === spot.id ? null : spot.id)}>
                  <i data-name={(col === 0 && typeof spot.face === "string") || undefined}>{spot.face}</i><span>{spot.label}</span><b>{n(spot.people)}</b>
                </button>
              </li>
            ))}
          </ul>
        ))}
        <p className={css.end} style={{ "--done": `${counts.booked ? Math.round((counts.paid / counts.booked) * 100) : 0}%` } as CSSProperties}><span><b>{n(counts.paid)}</b>paid</span></p>
      </div>
      <p className={css.say} aria-live="polite">{say}</p>
      {people.cut ? <p className={css.say}>Only the newest visits are counted. Choose a shorter period to see all.</p> : null}
    </section>
  );
}
