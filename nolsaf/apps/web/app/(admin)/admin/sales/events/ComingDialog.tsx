"use client";

/** Add an event to the list of coming ones, or change it. Only what is known: the rest is asked when its page is started. */
import { useMemo, useState, type ReactNode } from "react";
import { CalendarDays, Check, Loader2, MapPin, Plus, StickyNote, Ticket, X } from "lucide-react";
import { DateField } from "@/app/(admin)/admin/expenses/_shared";
import form from "@/app/(sales)/sales/events/suggest.module.css";
import EventScene from "@/app/public/events/[slug]/EventScene";
import scene from "@/app/public/events/[slug]/story.module.css";
import CityInput from "@/components/sales/CityInput";
import SalesDialog from "@/components/sales/SalesDialog";
import apiClient from "@/lib/apiClient";
import { kindOf } from "@/lib/eventScene";
import { isoCountries } from "@/lib/isoCountries";
import { MAX_PLACES, isOver, type Starter } from "./model";
import css from "./coming.module.css";

type City = { id: number; country: string; region: string; venue: string };
type Fields = Pick<Starter, "name" | "startsOn" | "endsOn" | "expected" | "officialUrl" | "note" | "places">;
const API = "/api/admin/sales/events/coming";
const bodyOf = (s: Fields) => ({ name: s.name, startsOn: s.startsOn ?? "", endsOn: s.endsOn ?? "", expected: s.startsOn ? "" : s.expected ?? "", officialUrl: s.officialUrl, note: s.note ?? "", places: s.places.map(([country, region, venue]) => ({ country, region, venue })) });
/** Off the list, or back on it. One that was only looked up is saved first, so it stays off. */
export const setListed = (s: Starter, listed: boolean) => (s.key ? apiClient.post(`${API}/${s.key}/list`, { listed }) : apiClient.post(API, { ...bodyOf(s), was: s.name, drop: true }));

function Stop({ icon, done, optional, children }: { icon: ReactNode; done: boolean; optional?: boolean; children: ReactNode }) {
  return <li data-done={done || undefined} data-optional={optional || undefined}><i aria-hidden>{done ? <Check /> : icon}</i><div>{children}</div></li>;
}

export default function ComingDialog({ starter, today, onClose, onSaved }: { starter?: Starter; today: string; onClose: () => void; onSaved: () => void }) {
  const over = Boolean(starter && isOver(starter, today));
  const [name, setName] = useState(starter?.name ?? "");
  const [known, setKnown] = useState(!starter?.expected);
  const [startsOn, setStartsOn] = useState(over ? "" : starter?.startsOn ?? ""), [endsOn, setEndsOn] = useState(over ? "" : starter?.endsOn ?? "");
  const [expected, setExpected] = useState(starter?.expected ?? "");
  const [officialUrl, setOfficialUrl] = useState(starter?.officialUrl ?? ""), [note, setNote] = useState(starter?.note ?? "");
  const [cities, setCities] = useState<City[]>(() => (starter?.places.length ? starter.places : [["TZ", "", ""]]).map(([country, region, venue], id) => ({ id, country, region, venue })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const countries = useMemo(() => isoCountries(), []);
  const edit = (id: number, change: Partial<City>) => setCities((now) => now.map((c) => (c.id === id ? { ...c, ...change } : c)));

  const title = name.trim(), when = known ? Boolean(startsOn) : expected.trim().length >= 2, named = cities.every((c) => c.region.trim().length >= 2);
  const next = title.length < 3 ? "Name the event" : !when ? (known ? "Pick the first day" : "Say when it is expected") : !named ? "Name the city" : null;
  const save = async () => {
    setBusy(true); setError("");
    const site = officialUrl.trim();
    const body = bodyOf({ name: title, startsOn: known ? startsOn : "", endsOn: known ? endsOn : "", expected, officialUrl: site && !/^[a-z]+:/i.test(site) ? `https://${site}` : site, note, places: cities.map((c) => [c.country, c.region, c.venue]) });
    try {
      if (starter?.key) await apiClient.put(`${API}/${starter.key}`, body); else await apiClient.post(API, starter ? { ...body, was: starter.name } : body);
      onSaved();
    } catch (cause: any) { setError(cause?.response?.data?.error || "It was not saved. Try again."); setBusy(false); }
  };

  const heading = starter ? "Change this event" : "Add a coming event", kind = kindOf(title), city = cities[0].region.trim(), day = known && startsOn ? startsOn : null;
  const hero = (
    <div className={scene.box}>
      <section className={`${scene.story} ${form.hero}`} data-seen>
        <div className={form.words}><h2>{heading}</h2><p data-empty={!title || undefined}>{title || "What is coming?"}</p></div>
        <div className={form.scene} key={`${kind} ${day}`}><EventScene kind={kind} region={city || null} today={today} startsOn={day} endsOn={day ? endsOn || day : null} /></div>
        {city ? <p className={`${scene.place} ${form.city}`}><MapPin aria-hidden /><b>{city}{cities.length > 1 ? ` and ${cities.length - 1} more` : ""}</b></p> : null}
      </section>
    </div>
  );
  return (
    <SalesDialog title={heading} hero={hero} onClose={onClose}>
      <ol className={form.way}>
        <Stop icon={<Ticket />} done={title.length >= 3}><label><small>Event name</small><input autoFocus={!starter} value={name} maxLength={120} placeholder="City marathon" onChange={(e) => setName(e.target.value)} /></label></Stop>
        <Stop icon={<CalendarDays />} done={when}>
          <div className={form.known} role="group" aria-label="Are the dates known?"><button type="button" aria-pressed={known} onClick={() => setKnown(true)}>Dates are known</button><button type="button" aria-pressed={!known} onClick={() => setKnown(false)}>Not announced yet</button></div>
          {known ? (
            <>
              <div className={form.day}><small>First day</small><DateField value={startsOn} onChange={(d) => { setStartsOn(d); if (endsOn && endsOn < d) setEndsOn(""); }} min={today} ariaLabel="First day of the event" /></div>
              <div className={form.day}><small>Last day</small><DateField value={endsOn} onChange={setEndsOn} min={startsOn || today} placeholder="Same day" clearable ariaLabel="Last day of the event" /></div>
            </>
          ) : <label className={form.whole}><small>Expected</small><input value={expected} maxLength={60} placeholder="Late July 2027" onChange={(e) => setExpected(e.target.value)} /></label>}
        </Stop>
        {cities.map((c, i) => (
          <Stop key={c.id} icon={<MapPin />} done={c.region.trim().length >= 2}>
            <label><small>Country</small><select value={c.country} onChange={(e) => edit(c.id, { country: e.target.value })}>{countries.map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}</select></label>
            <label><small>City</small><CityInput country={c.country} value={c.region} onChange={(region) => edit(c.id, { region })} className="" /></label>
            <div className={css.venue}><label><small>Stadium or start place</small><input value={c.venue} maxLength={160} placeholder="Optional" onChange={(e) => edit(c.id, { venue: e.target.value })} /></label>{cities.length > 1 ? <button type="button" aria-label={`Remove ${c.region || `city ${i + 1}`}`} onClick={() => setCities(cities.filter((x) => x.id !== c.id))}><X aria-hidden /></button> : null}</div>
          </Stop>
        ))}
        {cities.length < MAX_PLACES ? <li className={css.more}><i aria-hidden><Plus /></i><div><button type="button" onClick={() => setCities([...cities, { id: Math.max(...cities.map((c) => c.id)) + 1, country: cities.at(-1)!.country, region: "", venue: "" }])}>Add another city</button></div></li> : null}
        <Stop icon={<StickyNote />} optional done={Boolean(officialUrl.trim() || note.trim())}>
          <label className={form.whole}><small>Official website</small><input type="text" inputMode="url" value={officialUrl} maxLength={300} placeholder="Optional" onChange={(e) => setOfficialUrl(e.target.value)} /></label>
          <label className={form.whole}><small>Note for NoLSAF staff</small><input value={note} maxLength={300} placeholder="Optional" onChange={(e) => setNote(e.target.value)} /></label>
        </Stop>
      </ol>
      {error ? <p role="alert" className={form.error}>{error}</p> : null}
      <div className={form.foot}>
        <p aria-live="polite"><span aria-hidden>{[title.length >= 3, when, named].map((ok, i) => <i key={i} data-on={ok || undefined} />)}</span>{next ?? "Ready to save"}</p>
        <button type="button" disabled={Boolean(next) || busy} onClick={() => void save()} className={form.send}>{busy ? <Loader2 className={form.spin} aria-hidden /> : <Check aria-hidden />}{starter ? "Save" : "Add to the list"}</button>
      </div>
    </SalesDialog>
  );
}
