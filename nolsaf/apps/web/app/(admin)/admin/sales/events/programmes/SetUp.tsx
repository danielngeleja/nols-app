"use client";

import { useState, type ReactNode } from "react";
import { Award, CalendarClock, Check, Flag, Landmark, Loader2, Lock, PencilLine, Ticket, Undo2, Users, type LucideIcon } from "lucide-react";
import DatePickerField from "@/components/DatePickerField";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { addDays, addMonths, brandIn, inWords, n, type Programme, type Settings } from "./model";
import { RANK, RANKS } from "./deals";
import css from "./setup.module.css";

/** The days the settings decide. A field lights its own day on the line. */
type Stop = "join" | "back" | "name" | "event" | "route";
const digits = (text: string) => { const value = text.replace(/\D/g, "").slice(0, 9); return value ? Number(value) : null; };

/** One question with its answer right under it. `fixed`: it is agreed or promised already, so it can only be read. */
function Field({ name, note, warm, fixed, wide, children }: { name: string; note?: ReactNode; warm?: boolean; fixed?: boolean; wide?: boolean; children: ReactNode }) {
  return <fieldset className={css.field} data-wide={wide || undefined} disabled={fixed}><legend>{name}{fixed ? <Lock aria-label="Cannot change now" /> : null}</legend>{children}{note ? <small data-warm={warm || undefined}>{note}</small> : null}</fieldset>;
}
/** A number that may still be unknown, with its unit inside the box. */
function Amount({ label, value, onChange, before, after, hint, onFocus }: { label: string; value: number | null; onChange: (value: number | null) => void; before?: string; after?: string; hint?: string; onFocus?: () => void }) {
  return <label className={css.box}>{before ? <span>{before}</span> : null}<input data-field-focus="" inputMode="numeric" aria-label={label} placeholder={hint} value={value == null ? "" : n(value)} onFocus={onFocus} onChange={(e) => onChange(digits(e.target.value))} />{after ? <span>{after}</span> : null}</label>;
}
function Choice<K extends string>({ label, value, options, onChange }: { label: string; value: K; options: Array<[K, string]>; onChange: (value: K) => void }) {
  return <div className={css.choice} role="group" aria-label={label}>{options.map(([key, name]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}><i aria-hidden>{value === key ? <Check /> : null}</i>{name}</button>)}</div>;
}
function Part({ Icon, name, left, wide, children }: { Icon: LucideIcon; name: string; left: number; wide?: boolean; children: ReactNode }) {
  return <section className={css.part} data-wide={wide || undefined}><h2><i aria-hidden><Icon /></i>{name}<span data-left={left || undefined}>{left ? `${left} to fill` : <Check aria-label="Filled" />}</span></h2><div>{children}</div></section>;
}

/** Every point a sponsor's contract settles. Nothing here needs a code change when the contract comes. */
export default function SetUp({ data, fixed, selling = false, onSave }: { data: Programme; fixed: boolean; /** Tickets are open: what guests were promised holds still too. */ selling?: boolean; onSave: (title: string, settings: Settings, joinBy: string | null) => Promise<string | null> }) {
  const { title: savedTitle, settings, joinBy: savedJoinBy } = data.programme, { firstDay } = data, lastDay = data.lastDay ?? firstDay;
  const [title, setTitle] = useState(savedTitle), [joinBy, setJoinBy] = useState(savedJoinBy), [form, setForm] = useState<Settings>(settings);
  const [levels, setLevels] = useState<Array<number | null>>([0, 1, 2].map((i) => settings.levels[i] ?? null));
  const [busy, setBusy] = useState(false), [note, setNote] = useState<{ bad: boolean; text: string } | null>(null), [lit, setLit] = useState<Stop | null>(null);
  const put = (part: Partial<Settings>) => { setForm((now) => ({ ...now, ...part })); setNote(null); };
  const organiser = (part: Partial<Settings["organiser"]>) => put({ organiser: { ...form.organiser, ...part } });
  const next: Settings = { ...form, levels: levels.filter((l): l is number => l != null) };
  const changed = title.trim() !== savedTitle || joinBy !== savedJoinBy || JSON.stringify(next) !== JSON.stringify(settings);
  const undo = () => { setTitle(savedTitle); setJoinBy(savedJoinBy); setForm(settings); setLevels([0, 1, 2].map((i) => settings.levels[i] ?? null)); setNote(null); };
  const save = async () => {
    setBusy(true);
    const problem = await onSave(title.trim(), next, joinBy);
    setNote(problem ? { bad: true, text: problem } : { bad: false, text: "Saved" }); setBusy(false);
  };

  const brand = brandIn(title, data.sponsors), partner = form.organiser.kind === "PARTNER", wrongWay = form.nameDays > form.refundDays, wrongRank = RANKS.some((rank, i) => i > 0 && form.ranks[rank] >= form.ranks[RANKS[i - 1]]);
  const stops: Array<{ key: Stop; day: string | null; says: string }> = !firstDay || !lastDay ? [] : [
    { key: "join" as const, day: joinBy, says: "Last day to join" },
    { key: "back" as const, day: addDays(firstDay, -form.refundDays), says: "Entry money back until" },
    { key: "name" as const, day: addDays(firstDay, -form.nameDays), says: "Entries and names until" },
    { key: "event" as const, day: firstDay, says: "The event" },
    { key: "route" as const, day: addMonths(lastDay, form.routeMonths), says: "Sponsor payouts end" },
  ].sort((a, b) => (a.day ?? "").localeCompare(b.day ?? ""));

  return (
    <form className={css.setup} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {stops.length ? <ol className={css.days} aria-label="The days these settings decide">{stops.map(({ key, day, says }) => <li key={key} data-event={key === "event" || undefined} data-lit={lit === key || undefined} data-none={!day || undefined}><i aria-hidden>{key === "event" ? <Flag /> : null}</i><b>{day ? inWords(day) : "Not chosen"}</b><span>{says}</span></li>)}</ol>
        : <p className={css.nodays}><CalendarClock aria-hidden />This event has no dates yet. Add them under Event pages, and every day here is worked out.</p>}

      <div className={css.parts} onBlur={() => setLit(null)}>
        <Part Icon={Flag} name="The event" left={partner && !form.organiser.name ? 1 : 0}>
          <Field name="Title" wide fixed={fixed} warm={Boolean(brand)} note={brand ? `Names ${brand}. Take it out until their contract is signed.` : "What owners and partners read"}><label className={css.box}><input data-field-focus="" aria-label="Title" maxLength={120} value={title} onChange={(e) => { setTitle(e.target.value); setNote(null); }} /></label></Field>
          <Field name="Who organises it" wide fixed={selling}><Choice label="Who organises it" value={form.organiser.kind} options={[["PARTNER", "A partner"], ["NOLSAF", "NoLSAF"]]} onChange={(kind) => organiser({ kind })} /></Field>
          {partner ? <>
            <Field name="Partner's name" fixed={selling}><label className={css.box} data-empty={!form.organiser.name || undefined}><input data-field-focus="" aria-label="Partner's name" placeholder="Not known yet" maxLength={120} value={form.organiser.name ?? ""} onChange={(e) => organiser({ name: e.target.value || null })} /></label></Field>
            <Field name="Phone or email" fixed={selling}><label className={css.box}><input data-field-focus="" aria-label="Partner's phone or email" placeholder="Optional" maxLength={160} value={form.organiser.contact ?? ""} onChange={(e) => organiser({ contact: e.target.value || null })} /></label></Field>
          </> : null}
        </Part>

        <Part Icon={Users} name="Owners join" left={joinBy || !firstDay ? 0 : 1}>
          <Field name="Places wanted"><Amount label="Places wanted" value={form.wanted} after="places" onChange={(v) => put({ wanted: v ?? 0 })} /></Field>
          <Field name="To open tickets" fixed={selling}><Amount label="Places needed before tickets open" value={form.ownersToOpen} after="places" onChange={(v) => put({ ownersToOpen: v ?? 0 })} /></Field>
          <Field name="Last day to join" note="At least 14 days before the event">{firstDay ? <div className={css.date} data-empty={!joinBy || undefined} onFocus={() => setLit("join")}><DatePickerField label="Last day to join" placeholder="Choose the day" value={joinBy ?? ""} onChangeAction={(day) => { setJoinBy(day.slice(0, 10) || null); setNote(null); }} max={addDays(firstDay, -14)} allowPast={false} twoMonths={false} size="sm" squared strongBorder widthClassName="w-full" /></div> : <p className={css.later}>After the event has dates</p>}</Field>
          <Field name="Rooms each place keeps" fixed={fixed} note="A small place keeps half"><Amount label="Rooms each place keeps" value={form.rooms} after={form.rooms === 1 ? "room" : "rooms"} onChange={(v) => put({ rooms: v ?? 0 })} /></Field>
          <Field name="Percent an owner can give" wide fixed={fixed} note="What the owner keeps from a night of TSh 100,000">
            <div className={css.levels}>{levels.map((level, i) => <div key={i}><Amount label={`Percent ${i + 1}`} value={level} after="%" hint="None" onChange={(v) => { setLevels((now) => now.map((l, at) => (at === i ? v : l))); setNote(null); }} /><b>{level == null || level > 100 ? "" : n(100_000 - level * 1000)}</b></div>)}</div>
          </Field>
        </Part>

        <Part Icon={Ticket} name="Runners buy" left={Number(form.entryFee == null) + Number(form.entries == null)}>
          <Field name="Entry fee" fixed={selling} note="Added to the stay"><div data-empty={form.entryFee == null || undefined}><Amount label="Entry fee" before="TSh" hint="Not set" value={form.entryFee} onChange={(entryFee) => put({ entryFee })} /></div></Field>
          <Field name="Entries for sale" note={selling ? "Can grow, never below what is sold" : form.entryFee && form.entries ? `TSh ${n(form.entryFee * form.entries)} in all` : undefined}><div data-empty={form.entries == null || undefined}><Amount label="Entries for sale" hint="Not set" after="entries" value={form.entries} onChange={(entries) => put({ entries })} /></div></Field>
          <Field name="Entry money back until" fixed={selling}><Amount label="Days before the event an entry can be given back" value={form.refundDays} after="days before" onFocus={() => setLit("back")} onChange={(v) => put({ refundDays: v ?? 0 })} /></Field>
          <Field name="Sales and new names until" fixed={selling} warm={wrongWay} note={wrongWay ? "Must not be earlier than the money-back day" : undefined}><Amount label="Days before the event a name can change" value={form.nameDays} after="days before" onFocus={() => setLit("name")} onChange={(v) => put({ nameDays: v ?? 0 })} /></Field>
          <Field name="Entries without a stay" fixed={selling} note="For people who live there"><Amount label="Entries without a stay" hint="Not sold" value={form.entryOnly} onChange={(entryOnly) => put({ entryOnly })} /></Field>
        </Part>

        <Part Icon={Landmark} name="Where money goes" left={0}>
          <Field name="Paid through sponsor" fixed={fixed} note="Every joined owner, after the event"><Amount label="Months after the event" value={form.routeMonths} after={form.routeMonths === 1 ? "month" : "months"} onFocus={() => setLit("route")} onChange={(v) => put({ routeMonths: v ?? 0 })} /></Field>
          <Field name="Bonus for a sales partner" note="After an owner's first event stay. It can go up, not down"><Amount label="Bonus for a sales partner" before="TSh" hint="None" value={form.partnerBonus} onChange={(partnerBonus) => put({ partnerBonus })} /></Field>
          <Field name="What owners give goes to" wide fixed={fixed}><Choice label="What owners give goes to" value={form.contributionTo} options={[["EVENT", "The event"], ["CAUSE", "A cause"], ["NOLSAF", "NoLSAF"]]} onChange={(contributionTo) => put({ contributionTo })} /></Field>
        </Part>

        <Part Icon={Award} name="Sponsors and community" left={0} wide>
          <Field name="The least money for each rank" wide warm={wrongRank} note={wrongRank ? "Each rank must ask for less than the one before it" : "Without VAT. Less than the last one is a supporter"}>
            <div className={css.ranks}>{RANKS.map((rank) => <div key={rank}><span>{RANK[rank].label}</span><Amount label={RANK[rank].label} before="TSh" value={form.ranks[rank]} onChange={(v) => put({ ranks: { ...form.ranks, [rank]: v ?? 0 } })} /></div>)}</div>
          </Field>
          <Field name="For the community" note={selling ? "Guests read this. It can go up, not down" : "Of what NoLSAF itself earns from this programme"}><Amount label="Percent for the community" value={form.communityPercent} after="%" onChange={(v) => put({ communityPercent: Math.min(50, v ?? 0) })} /></Field>
        </Part>
      </div>

      {changed || note ? <div className={css.foot} data-bad={note?.bad || undefined}>
        <p role={note?.bad ? "alert" : "status"}>{note && !note.bad && !changed ? <Check aria-hidden /> : <PencilLine aria-hidden />}{note?.bad ? note.text : changed ? "Not saved yet" : note?.text}</p>
        {changed ? <><button type="button" className={pay.ghost} disabled={busy} onClick={undo}><Undo2 aria-hidden />Undo</button><button type="submit" className={pay.go} disabled={busy || title.trim().length < 3 || wrongWay || wrongRank}>{busy ? <Loader2 className={pay.spin} aria-hidden /> : null}Save</button></> : null}
      </div> : null}
    </form>
  );
}
