"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { BadgeCheck, BedDouble, CalendarDays, Check, Loader2, MapPin, Send, Share2, Ticket } from "lucide-react";
import { DateField } from "@/app/(admin)/admin/expenses/_shared";
import EventScene from "@/app/public/events/[slug]/EventScene";
import scene from "@/app/public/events/[slug]/story.module.css";
import CityInput from "@/components/sales/CityInput";
import SalesDialog from "@/components/sales/SalesDialog";
import apiClient from "@/lib/apiClient";
import { kindOf, landOf } from "@/lib/eventScene";
import { isoCountries } from "@/lib/isoCountries";
import css from "./suggest.module.css";

/** One stop on the way: its icon turns into a tick when the partner has filled it. */
function Stop({ icon, done, optional, children }: { icon: ReactNode; done: boolean; optional?: boolean; children: ReactNode }) {
  return <li data-done={done || undefined} data-optional={optional || undefined}><i aria-hidden>{done ? <Check /> : icon}</i><div>{children}</div></li>;
}

/** A partner tells NoLSAF about an event. The picture is the one guests will see, and it follows what is typed. */
export default function SuggestEvent({ today, onClose, onSent }: { today: string; onClose: () => void; onSent: () => void }) {
  const [form, setForm] = useState({ name: "", country: "TZ", region: "", venue: "", startsOn: "", endsOn: "", expected: "", officialUrl: "", note: "" });
  const [known, setKnown] = useState(true);
  const countries = useMemo(() => isoCountries(), []);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const set = (field: keyof typeof form) => (value: string) => { setError(""); setForm((now) => ({ ...now, [field]: value })); };
  const close = useCallback(() => (sent ? onSent() : onClose()), [sent, onSent, onClose]);

  const name = form.name.trim(), city = form.region.trim();
  const has = { name: name.length >= 3, city: city.length >= 2, when: known ? Boolean(form.startsOn) : form.expected.trim().length >= 2 };
  const next = !has.name ? "Name the event" : !has.city ? "Add the city" : !has.when ? (known ? "Pick the first day" : "Say when it is expected") : null;
  const send = async () => {
    setBusy(true); setError("");
    const site = form.officialUrl.trim();
    try {
      await apiClient.post("/api/sales/events/suggest", { ...form, officialUrl: site && !/^[a-z]+:/i.test(site) ? `https://${site}` : site, ...(known ? { expected: "" } : { startsOn: "", endsOn: "" }) });
      setSent(true);
    } catch (cause: any) { setError(cause?.response?.data?.error || "It was not sent. Try again."); }
    setBusy(false);
  };

  const kind = kindOf(name), startsOn = known && form.startsOn ? form.startsOn : null;
  const hero = (
    <div className={scene.box}>
      <section className={`${scene.story} ${css.hero}`} data-seen>
        <div className={css.words}><h2>{sent ? "Sent to NoLSAF" : "Suggest an event"}</h2><p data-empty={!name || undefined}>{name || "What is coming?"}</p></div>
        <div className={css.scene} key={`${kind} ${landOf(city, kind).land} ${startsOn}`}><EventScene kind={kind} region={city || null} today={today} startsOn={startsOn} endsOn={startsOn ? form.endsOn || startsOn : null} /></div>
        {city ? <p className={`${scene.place} ${css.city}`}><MapPin aria-hidden /><b>{city}</b></p> : null}
      </section>
    </div>
  );

  if (sent) {
    return (
      <SalesDialog title="Sent to NoLSAF" hero={hero} onClose={close}>
        <div className={css.sent} role="status">
          <ol><li data-done><i aria-hidden><Check /></i>Sent</li><li data-now><i aria-hidden><BadgeCheck /></i>NoLSAF checks</li><li><i aria-hidden><BedDouble /></i>Page ready</li><li><i aria-hidden><Share2 /></i>You share</li></ol>
          <p>NoLSAF will notify you when it decides.</p>
        </div>
        <div className={css.foot}><button type="button" autoFocus onClick={onSent} className={css.send}>Done</button></div>
      </SalesDialog>
    );
  }
  return (
    <SalesDialog title="Suggest an event" hero={hero} onClose={close}>
      <ol className={css.way}>
        <Stop icon={<Ticket />} done={has.name}>
          <label><small>Event name</small><input autoFocus value={form.name} maxLength={120} placeholder="City marathon" onChange={(e) => set("name")(e.target.value)} /></label>
        </Stop>
        <Stop icon={<MapPin />} done={has.city}>
          <label><small>Country</small><select value={form.country} onChange={(e) => set("country")(e.target.value)}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
          <label><small>City</small><CityInput country={form.country} value={form.region} onChange={set("region")} className="" /></label>
        </Stop>
        <Stop icon={<CalendarDays />} done={has.when}>
          <div className={css.known} role="group" aria-label="Are the dates known?"><button type="button" aria-pressed={known} onClick={() => { setError(""); setKnown(true); }}>Dates are known</button><button type="button" aria-pressed={!known} onClick={() => { setError(""); setKnown(false); }}>Not announced yet</button></div>
          {known ? (
            <>
              <div className={css.day}><small>First day</small><DateField value={form.startsOn} onChange={(day) => { setError(""); setForm((now) => ({ ...now, startsOn: day, endsOn: now.endsOn && now.endsOn < day ? "" : now.endsOn })); }} min={today} ariaLabel="First day of the event" /></div>
              <div className={css.day}><small>Last day</small><DateField value={form.endsOn} onChange={set("endsOn")} min={form.startsOn || today} placeholder="Same day" clearable ariaLabel="Last day of the event" /></div>
            </>
          ) : <label className={css.whole}><small>Expected</small><input value={form.expected} maxLength={60} placeholder="September 2029" onChange={(e) => set("expected")(e.target.value)} /></label>}
        </Stop>
        <Stop icon={<BedDouble />} optional done={Boolean(form.note.trim() || form.venue.trim() || form.officialUrl.trim())}>
          <label><small>Stadium or start place</small><input value={form.venue} maxLength={160} placeholder="Optional" onChange={(e) => set("venue")(e.target.value)} /></label>
          <label><small>Official website</small><input type="text" inputMode="url" value={form.officialUrl} maxLength={300} placeholder="Optional" onChange={(e) => set("officialUrl")(e.target.value)} /></label>
          <label className={css.whole}><small>Why guests will need a stay</small><input value={form.note} maxLength={300} placeholder="Optional" onChange={(e) => set("note")(e.target.value)} /></label>
        </Stop>
      </ol>
      {error ? <p role="alert" className={css.error}>{error}</p> : null}
      <div className={css.foot}>
        <p aria-live="polite"><span aria-hidden>{[has.name, has.city, has.when].map((ok, n) => <i key={n} data-on={ok || undefined} />)}</span>{next ?? "Ready to send"}</p>
        <button type="button" disabled={Boolean(next) || busy} onClick={() => void send()} className={css.send}>{busy ? <Loader2 className={css.spin} aria-hidden /> : <Send aria-hidden />}Send to NoLSAF</button>
      </div>
    </SalesDialog>
  );
}
