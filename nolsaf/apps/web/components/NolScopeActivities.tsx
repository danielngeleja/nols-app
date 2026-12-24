"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Binoculars, Car, Check, Footprints, Info, Landmark, Leaf, MapPin, Mountain, Plus, Sailboat, Sparkles, Trees, Utensils, Waves, X, type LucideIcon } from "lucide-react";
import { FULL_DAY, activityHours, durationText, fillDays, placeColours } from "@/lib/nolscopeActivityDays";
import { fmtUSD } from "@/lib/nolscopeEstimateReport";
import css from "./NolScopeActivities.module.css";

export type ActivityChoice = { code: string; name: string; category: string; basePrice: number; priceUnit: string; duration?: string; description?: string; total: number };
export type ActivityPlace = { code: string; name: string; kind: string; days: number; activities: ActivityChoice[] };

const LOOKS: [RegExp, LucideIcon][] = [
  [/dhow|sail|boat|cruise|canoe/i, Sailboat], [/snorkel|scuba|div(e|ing)|swim|water|marine|beach|dolphin/i, Waves], [/spice|farm|coffee|plant/i, Leaf],
  [/climb|trek|hik|summit|kilimanjaro/i, Mountain], [/walk|stroll|foot/i, Footprints], [/game drive|vehicle/i, Car], [/food|cook|culinary|dinner/i, Utensils],
  [/safari|wildlife|bird|chimp/i, Binoculars], [/forest|nature|waterfall/i, Trees], [/cultur|heritage|histor|museum|village|maasai/i, Landmark],
];
const lookOf = (one: ActivityChoice) => (LOOKS.find(([word]) => word.test(one.name)) ?? LOOKS.find(([word]) => word.test(one.category)))?.[1] ?? Sparkles;

/** The trip's days on one line. Each place has its own border colour, and every activity added fills a day. */
export default function NolScopeActivities({ places, chosen, adults, onChange }: { places: ActivityPlace[]; chosen: string[]; adults: number; onChange: (codes: string[]) => void }) {
  const [at, setAt] = useState(() => Math.max(0, places.findIndex((one) => one.activities.length > 0)));
  const [open, setOpen] = useState("");
  const [last, setLast] = useState<{ code: string; added: boolean } | null>(null);
  const line = useRef<HTMLDivElement>(null);
  const now = Math.min(at, places.length - 1), place = places[now];
  const byCode = useMemo(() => new Map(places.flatMap((one) => one.activities.map((activity) => [activity.code, activity] as const))), [places]);
  const colours = useMemo(() => placeColours(places.map((one) => `${one.kind} ${one.name}`)), [places]);
  const picked = chosen.flatMap((code) => byCode.get(code) ?? []);
  const { filled, unplaced } = fillDays(places.map((one) => ({ days: one.days, codes: one.activities.map((activity) => activity.code) })), picked.map((one) => ({ code: one.code, hours: activityHours(one.duration) })));
  const free = filled[now].filter((day) => !day.hours).length, total = picked.reduce((sum, one) => sum + one.total, 0);
  const about = last && byCode.get(last.code);

  // A long trip slides sideways inside its own line; the page itself never moves.
  useEffect(() => {
    const box = line.current, one = box?.children[now] as HTMLElement | undefined;
    if (box && one && box.scrollWidth > box.clientWidth) box.scrollTo({ left: one.offsetLeft - 16, behavior: "smooth" });
  }, [now]);

  const show = (i: number) => { setAt(i); setLast(null); setOpen(""); };
  const toggle = (code: string) => {
    const added = !chosen.includes(code);
    onChange(added ? [...chosen, code] : chosen.filter((one) => one !== code));
    setLast({ code, added });
  };

  const freeText = free ? `${free} free ${free === 1 ? "day" : "days"} left here.` : "Every day here has a plan.";
  const said = !place.activities.length ? "No activities are listed here yet."
    : !about ? (filled[now].some((day) => day.hours) ? freeText : "Touch an activity and watch it fill a day.")
      : !last.added ? `${about.name} removed. ${freeText}`
        : unplaced.includes(about.code) ? (activityHours(about.duration) > FULL_DAY ? `${about.name} needs ${activityHours(about.duration) / FULL_DAY} free days in a row. Add nights to fit it.` : `The days here are full. Add a night to fit ${about.name}.`)
          : `${about.name} added. ${freeText}`;

  let before = 0;
  return (
    <div className={css.box} style={{ "--c": colours[now] } as CSSProperties}>
      <div className={css.top}>
        <p aria-live="polite" aria-atomic="true"><strong>{fmtUSD(total)}</strong> {picked.length ? `for ${picked.length} ${picked.length === 1 ? "activity" : "activities"}` : "for activities"}, {adults} {adults === 1 ? "adult" : "adults"}<small>Before the season is counted</small></p>
        {picked.length > 0 && <button type="button" onClick={() => { onChange([]); setLast(null); }}><X aria-hidden />Clear all</button>}
      </div>

      <div ref={line} className={css.line}>
        {places.map((one, i) => {
          const first = before; before += one.days;
          return (
            <div key={`${one.code}-${i}`} className={css.place} data-on={i === now || undefined} style={{ "--own": colours[i], "--from": colours[i - 1] ?? colours[i], "--days": one.days } as CSSProperties}>
              <button type="button" aria-pressed={i === now} onClick={() => show(i)}><MapPin aria-hidden /><b>{one.name}</b></button>
              <ol onClick={() => show(i)}>
                {filled[i].map((day, d) => (
                  <li key={d} aria-label={`Day ${first + d + 1}, ${day.codes.length ? day.codes.map((code) => byCode.get(code)?.name).join(", ") : "free"}`}>
                    <span className={css.day}><i style={{ height: `${Math.min(100, (day.hours / FULL_DAY) * 100)}%` }} /><span aria-hidden>{day.codes.slice(0, 2).map((code) => { const Look = lookOf(byCode.get(code)!); return <Look key={code} />; })}{day.codes.length > 2 && <em>+{day.codes.length - 2}</em>}</span></span>
                    <span aria-hidden>Day {first + d + 1}</span>
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
      </div>

      <section className={css.section} aria-label={place.name}>
        <p className={css.say} aria-live="polite" aria-atomic="true"><b>{place.name}</b><span key={said}>{said}</span></p>
        {place.activities.length > 0 && <ul key={now}>
          {place.activities.map((one, i) => {
            const Look = lookOf(one), on = chosen.includes(one.code), about = open === one.code;
            const unit = one.priceUnit === "per-vehicle" ? "per vehicle" : one.priceUnit === "per-group" ? "per group" : adults > 1 ? `${adults} × ${fmtUSD(one.basePrice)}` : "per adult";
            return (
              <li key={one.code} data-on={on || undefined} style={{ "--i": Math.min(i, 8) } as CSSProperties}>
                <span className={css.look} aria-hidden><Look /></span>
                <div><b>{one.name}</b><p>{durationText(one.duration)}{one.description && <button type="button" aria-expanded={about} aria-label={`About ${one.name}`} onClick={() => setOpen(about ? "" : one.code)}><Info aria-hidden /></button>}</p></div>
                <p className={css.price}><b>{fmtUSD(one.total)}</b>{unit}</p>
                <button type="button" className={css.add} aria-pressed={on} aria-label={one.name} onClick={() => toggle(one.code)}>{on ? <Check aria-hidden /> : <Plus aria-hidden />}</button>
                {about && <p className={css.about}>{one.description}</p>}
              </li>
            );
          })}
        </ul>}
      </section>
    </div>
  );
}
