"use client";

import type { CSSProperties, ReactNode } from "react";
import { BedDouble, Calendar, Check, ChevronDown, ClipboardCheck, House, ListChecks, Minus, Plus, Users, type LucideIcon } from "lucide-react";
import { REGIONS as TZ_REGIONS } from "@/lib/tzRegions";
import { REGIONS_FULL_DATA } from "@/lib/tzRegionsFull";
import { readable } from "@/lib/shareText";
import css from "./group-stays.module.css";

const STEP_ICONS = [Users, House, ListChecks, ClipboardCheck];

/** The brief as it builds up: finished steps say what was chosen. A line across on a phone, down the side on a laptop. */
export function BriefRail({ labels, current, summaries, onJump, locked, people, rooms, nights }: { labels: readonly string[]; current: number; summaries: string[][]; onJump: (step: number) => void; locked?: boolean; people: number; rooms: number; nights: string }) {
  return (
    <nav aria-label="Request steps" className={css.rail}>
      <div className={css.stuck}>
        <ol className={css.stops}>
          {labels.map((label, i) => {
            const step = i + 1, done = step < current, Icon = STEP_ICONS[i];
            return (
              <li key={label} data-on={step <= current} data-past={done}>
                <button type="button" onClick={() => onJump(step)} disabled={locked} aria-current={step === current ? "step" : undefined} data-done={done} className={css.stop}>
                  <span className={css.node}>{done ? <Check strokeWidth={3} aria-hidden /> : <Icon aria-hidden />}</span>
                  <span><b>{label}</b>{done ? <span className={css.facts}>{summaries[i].map((line) => <span key={line}>{line}</span>)}</span> : null}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <p className={css.live} aria-live="polite">
          <span><Users aria-hidden />{people} {people === 1 ? "person" : "people"}</span><i aria-hidden />
          <span><BedDouble aria-hidden />{rooms} {rooms === 1 ? "room" : "rooms"}</span>
          {nights ? <><i aria-hidden /><span><Calendar aria-hidden />{nights}</span></> : null}
        </p>
      </div>
    </nav>
  );
}

/** One question of the brief, joined to the next one. */
export function Ask({ Icon, title, hint, need, done, aside, children }: { Icon: LucideIcon; title: string; hint?: string; need?: boolean; done?: boolean; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className={css.ask}>
      <div className={css.askTop}>
        <span className={css.askNode} data-done={Boolean(done)}>{done ? <Check strokeWidth={3} aria-hidden /> : <Icon aria-hidden />}</span>
        <div><h3>{title}{need ? <span className={css.need} title="Required"> *</span> : null}</h3>{hint ? <p>{hint}</p> : null}</div>
        {aside ? <span className={css.aside}>{aside}</span> : null}
      </div>
      <div className={css.answer}>{children}</div>
    </section>
  );
}

export function Pick({ id, label, value, onChange, options, empty, disabled, need, full }: { id: string; label: string; value: string; onChange: (value: string) => void; options: readonly { value: string; label: string }[]; empty: string; disabled?: boolean; need?: boolean; full?: boolean }) {
  return (
    <label htmlFor={id} className={`${css.field} ${full ? css.full : ""}`}>
      <span>{label}{need ? <span className={css.need}> *</span> : null}</span>
      <span className={css.box}>
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={css.input}>
          <option value="">{empty}</option>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <ChevronDown aria-hidden />
      </span>
    </label>
  );
}

export type Place = { region: string; district: string; ward: string; street: string };
/** "DODOMA CBD" as people write it. */
export const placeLabel = (name: string) => readable(name).replace(/\bCbd\b/, "CBD");
const same = (names: string[]) => names.map((name) => ({ value: name, label: placeLabel(name) }));
const REGIONS = TZ_REGIONS.map((r) => ({ value: r.id, label: placeLabel(r.name) }));

/** A place in Tanzania, from region down to street. Changing one empties the smaller ones. */
export function PlaceFields({ id, place, onChange, needDistrict }: { id: string; place: Place; onChange: (place: Place) => void; needDistrict?: boolean }) {
  const region = TZ_REGIONS.find((r) => r.id === place.region);
  const wards = REGIONS_FULL_DATA.find((r) => r.name === region?.name)?.districts?.find((d) => d.name === place.district)?.wards ?? [];
  const streets = wards.find((w) => w.name === place.ward)?.streets ?? [];
  return (
    <div className={css.fields}>
      <Pick id={`${id}-region`} label="Region" need empty="Choose region" value={place.region} options={REGIONS} onChange={(v) => onChange({ region: v, district: "", ward: "", street: "" })} />
      <Pick id={`${id}-district`} label="District" need={needDistrict} empty="Choose district" disabled={!region} value={place.district} options={same(region?.districts ?? [])} onChange={(v) => onChange({ ...place, district: v, ward: "", street: "" })} />
      {/* The smaller places help, but nobody has to know them. */}
      {place.district ? <Pick id={`${id}-ward`} label="Ward" empty="Any ward" value={place.ward} options={same(wards.map((w) => w.name))} onChange={(v) => onChange({ ...place, ward: v, street: "" })} /> : null}
      {!place.ward ? null : streets.length ? (
        <Pick id={`${id}-location`} label="Street" empty="Any street" value={place.street} options={same(streets)} onChange={(v) => onChange({ ...place, street: v })} />
      ) : (
        <label htmlFor={`${id}-location`} className={css.field}><span>Street</span><input id={`${id}-location`} type="text" maxLength={200} value={place.street} onChange={(e) => onChange({ ...place, street: e.target.value })} placeholder="Forodhani" className={css.input} /></label>
      )}
    </div>
  );
}

export function Stepper({ id, label, value, min = 0, max = 999, onChange }: { id: string; label: string; value: number; min?: number; max?: number; onChange: (value: number) => void }) {
  const set = (n: number) => onChange(Math.min(max, Math.max(min, n)));
  return (
    <span className={css.stepper}>
      <button type="button" onClick={() => set(value - 1)} disabled={value <= min} aria-label={`Fewer: ${label}`}><Minus aria-hidden /></button>
      <input id={id} type="text" inputMode="numeric" aria-label={label} value={value} onChange={(e) => set(parseInt(e.target.value.replace(/\D/g, ""), 10) || min)} />
      <button type="button" onClick={() => set(value + 1)} disabled={value >= max} aria-label={`More: ${label}`}><Plus aria-hidden /></button>
    </span>
  );
}

const SHOWN_ROOMS = 10;
/** Who sleeps where: each room with its people in it. */
export function RoomLine({ people, share, alone, rooms }: { people: number; share: number; alone: number; rooms: number }) {
  const inRoom = (i: number) => (i < alone ? 1 : Math.min(share, people - alone - (i - alone) * share));
  const shown = Math.min(rooms, SHOWN_ROOMS);
  return (
    <ul className={css.rooms} aria-label={`${rooms} rooms for ${people} people`}>
      {Array.from({ length: shown }, (_, i) => (
        <li key={i} style={{ animationDelay: `${i * 35}ms` } as CSSProperties} aria-hidden>
          <span className={css.room} data-alone={i < alone}>{Array.from({ length: Math.max(1, inRoom(i)) }, (_, k) => <i key={k} />)}</span>
          {i === shown - 1 && rooms > shown ? <small>and {rooms - shown} more</small> : null}
        </li>
      ))}
    </ul>
  );
}
