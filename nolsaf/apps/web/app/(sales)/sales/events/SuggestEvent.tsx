"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { AlertCircle, BadgeCheck, BedDouble, CalendarDays, Check, CheckCircle2, CircleDashed, ImagePlus, Loader2, MapPin, Send, Share2, ShieldCheck, Users } from "lucide-react";
import { DateField } from "@/app/(admin)/admin/expenses/_shared";
import { findPlaces } from "@/app/(admin)/admin/sales/events/CityStep";
import CityInput from "@/components/sales/CityInput";
import SalesDialog from "@/components/sales/SalesDialog";
import apiClient from "@/lib/apiClient";
import {
  CROWDS, EMPTY, FROMS, KINDS, OWN_STAYS, PROOFS, TIES, checksOf, finished, hotelSite, hotelVenue, keepDraft, readDraft, toSend, wordFor, type Application, type Around, type Point,
} from "@/lib/eventApplication";
import { eventDays } from "@/lib/eventStays";
import { isoCountries } from "@/lib/isoCountries";
import css from "./apply.module.css";

const VenueMap = dynamic(() => import("@/app/(admin)/admin/sales/events/StudioMap"), { ssr: false });
const PARTS = [["The event", CalendarDays], ["The proof", ShieldCheck], ["The guests", Users], ["Review", Send]] as const;
const MARK = { ok: CheckCircle2, todo: CircleDashed, doubt: AlertCircle };
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"], MAX_PHOTO = 5 * 1024 * 1024;

function Choice({ label, list, value, onPick }: { label: string; list: ReadonlyArray<readonly [string, string]>; value: string; onPick: (key: string) => void }) {
  return (
    <div className={css.whole} role="group" aria-label={label}><small>{label}</small>
      <div className={css.picks}>{list.map(([key, name]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onPick(key)}>{name}</button>)}</div>
    </div>
  );
}
function Field({ label, whole, hint, children }: { label: string; whole?: boolean; hint?: string | null; children: ReactNode }) {
  return <label className={whole ? css.whole : undefined}><small>{label}</small>{children}{hint ? <em>{hint}</em> : null}</label>;
}

/** A sales partner applies for an event page: the event, the proof, the guests, then one look at all of it. */
export default function SuggestEvent({ from = EMPTY, today, onClose, onSent }: { /** Answers to correct; without them the kept draft is opened. */ from?: Application; today: string; onClose: () => void; onSent: () => void }) {
  const [form, setForm] = useState<Application>(() => (from === EMPTY ? readDraft() ?? EMPTY : from));
  const [part, setPart] = useState(0);
  const [photo, setPhoto] = useState<File | null>(null);
  const [around, setAround] = useState<Around | null>(null);
  const [look, setLook] = useState<(Point & { id: string }) | null>(null);
  const [finding, setFinding] = useState(false);
  const [mapSays, setMapSays] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const top = useRef<HTMLDivElement>(null);
  const countries = useMemo(() => isoCountries(), []);
  const edit = useCallback((change: Partial<Application>) => { setError(""); setForm((now) => ({ ...now, ...change })); }, []);
  const close = useCallback(() => (sent ? onSent() : onClose()), [sent, onSent, onClose]);
  useEffect(() => { if (!sent && form !== EMPTY) keepDraft(form); }, [form, sent]);

  // The road to the pin, and the partner's own stays around it.
  const { country, point } = form, lat = point?.latitude, lng = point?.longitude;
  useEffect(() => {
    if (lat == null || lng == null) return;
    let here = true;
    const wait = setTimeout(() => {
      apiClient.get<Around>("/api/sales/events/suggest/around", { params: { country, lat, lng } }).then(({ data }) => { if (here) setAround(data); }, (cause) => { if (here) setMapSays(cause?.response?.data?.error ?? ""); });
    }, 400);
    return () => { here = false; clearTimeout(wait); };
  }, [country, lat, lng]);
  const pin = useCallback((at: Point | null) => { setAround(null); setMapSays(""); edit({ point: at }); }, [edit]);
  const find = async () => {
    setFinding(true); setMapSays("");
    try {
      const [spot] = await findPlaces([form.venue, form.region].filter(Boolean).join(", "), form.country, 1);
      if (spot) { pin(null); setLook({ id: "venue", latitude: spot.latitude, longitude: spot.longitude }); } else setMapSays("Not found. Move the map and touch the place.");
    } catch { setMapSays("Search did not answer. Move the map and touch the place."); }
    setFinding(false);
  };
  const places = useMemo(() => [{ id: "venue", name: form.venue.trim() || form.region.trim(), point, open: true }], [form.venue, form.region, point]);

  const checks = checksOf(form, Boolean(photo), around), whole = checks.every(finished);
  const go = (to: number) => { setPart(to); setError(""); top.current?.scrollIntoView({ block: "nearest" }); };
  const choosePhoto = (file: File | undefined) => {
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type)) return setError("Use a JPG, PNG or WebP photo.");
    if (file.size > MAX_PHOTO) return setError("The photo is too large. The limit is 5 MB.");
    setError(""); setPhoto(file);
  };
  const send = async () => {
    const open = checks.findIndex((one) => !finished(one));
    if (open >= 0) { go(open); return setError("Finish this part first."); }
    if (!sure) return setError("Confirm that what you wrote is true.");
    setBusy(true); setError("");
    const body = new FormData();
    body.append("application", JSON.stringify(toSend(form)));
    if (photo && form.proofKind !== "NEWS") body.append("proof", photo);
    try { await apiClient.post("/api/sales/events/suggest", body); keepDraft(null); setSent(true); } catch (cause: any) { setError(cause?.response?.data?.error || "It was not sent. Try again."); }
    setBusy(false);
  };

  if (sent) {
    return (
      <SalesDialog title="Sent to NoLSAF" onClose={close}>
        <div className={css.sent} role="status">
          <ol><li data-done><i aria-hidden><Check /></i>Sent</li><li data-now><i aria-hidden><BadgeCheck /></i>NoLSAF checks</li><li><i aria-hidden><BedDouble /></i>Page ready</li><li><i aria-hidden><Share2 /></i>You share</li></ol>
          <p>We may call the organiser. You will be told what we decide.</p>
          <button type="button" autoFocus onClick={onSent} className={css.next}>Done</button>
        </div>
      </SalesDialog>
    );
  }

  const asked = hotelVenue(form) || hotelSite(form), days = !form.known ? form.expected : form.startsOn ? eventDays({ startsOn: form.startsOn, endsOn: form.endsOn || form.startsOn }) : "";
  const answers: Array<[string, string, number]> = [
    ["Event", [form.name, form.kind && wordFor(KINDS, form.kind)].filter(Boolean).join(", "), 0], ["When", days, 0], ["Where", [form.venue, form.region].filter(Boolean).join(", "), 0],
    ["Organiser", [form.organiser, form.organiserContact].filter(Boolean).join(", "), 1], ["Proof", !form.proofKind ? "" : form.proofKind === "NEWS" ? form.proofUrl : photo ? `${wordFor(PROOFS, form.proofKind)}: ${photo.name}` : "", 1],
    ["Guests", form.crowd && form.guestsFrom && form.nights ? `${wordFor(CROWDS, form.crowd)}, from ${wordFor(FROMS, form.guestsFrom).toLowerCase()}, ${form.nights === 4 ? "4 nights or more" : form.nights === 1 ? "1 night" : `${form.nights} nights`}` : "", 2], ["Sharing", form.sharePlan, 2],
  ];
  const beside = part < 3 ? checks[part] : checks.map((one, i) => { const left = one.filter((c) => c.state === "todo").length; return { says: left ? `${PARTS[i][0]}: ${left} left` : `${PARTS[i][0]}: complete`, state: left ? "todo" as const : "ok" as const }; });

  return (
    <SalesDialog title="Apply for an event page" note="NoLSAF checks every event before guests see it." wide onClose={close}>
      <div className={css.apply} ref={top}>
        <ol className={css.line}>{PARTS.map(([name, Icon], i) => { const done = i < 3 && finished(checks[i]); return <li key={name} data-done={done || undefined}><button type="button" aria-current={part === i ? "step" : undefined} onClick={() => go(i)}><i aria-hidden>{done && part !== i ? <Check /> : <Icon />}</i>{name}</button></li>; })}</ol>
        <div className={css.body}>
          <div className={css.part} key={part}>
            {part === 0 ? (
              <>
                <Field label="Full event name" whole><input value={form.name} maxLength={120} placeholder="Dodoma City Marathon 2027" onChange={(e) => edit({ name: e.target.value })} /></Field>
                <Choice label="Kind of event" list={KINDS} value={form.kind} onPick={(kind) => edit({ kind })} />
                <Choice label="Dates" list={[["YES", "Announced"], ["NO", "Not announced yet"]]} value={form.known ? "YES" : "NO"} onPick={(key) => edit({ known: key === "YES" })} />
                {form.known ? (
                  <>
                    <div className={css.day}><small>First day</small><DateField value={form.startsOn} onChange={(startsOn) => edit({ startsOn, ...(form.endsOn && form.endsOn < startsOn ? { endsOn: "" } : {}) })} min={today} ariaLabel="First day of the event" className={css.date} /></div>
                    <div className={css.day}><small>Last day</small><DateField value={form.endsOn} onChange={(endsOn) => edit({ endsOn })} min={form.startsOn || today} placeholder="Same day" clearable ariaLabel="Last day of the event" className={css.date} /></div>
                  </>
                ) : <Field label="When it is expected" whole><input value={form.expected} maxLength={60} placeholder="September 2029" onChange={(e) => edit({ expected: e.target.value })} /></Field>}
                <Field label="Country"><select value={form.country} onChange={(e) => { pin(null); setLook(null); edit({ country: e.target.value, region: "" }); }}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
                <Field label="City"><CityInput country={form.country} value={form.region} onChange={(region) => edit({ region })} className="" /></Field>
                <Field label={form.known ? "Stadium or start line" : "Stadium or start line, if chosen"} whole hint={hotelVenue(form) ? "This looks like a hotel. Is the start line really there? You explain it in the next part." : null}><input value={form.venue} maxLength={160} placeholder="Jamhuri Stadium, main gate" onChange={(e) => edit({ venue: e.target.value })} /></Field>
                <div className={css.whole}>
                  <div className={css.spot}><small>Exact point{form.known ? "" : ", if chosen"}</small><button type="button" disabled={finding || !form.region.trim()} onClick={() => void find()}>{finding ? <Loader2 className={css.spin} aria-hidden /> : <MapPin aria-hidden />}Find it on the map</button></div>
                  <div className={css.map}><VenueMap places={places} active="venue" radiusKm={15} stays={[]} closeUp={Boolean(point)} road={null} look={look} onPick={pin} onActive={() => undefined} /></div>
                  <p aria-live="polite">{mapSays || (!point ? "Touch the gate or start line. Guests will be directed to this point." : !around ? "Checking the road" : around.road ? `Pin set, ${around.road.metres} m from a road` : "Pin set")}</p>
                </div>
              </>
            ) : part === 1 ? (
              <>
                <Field label="Organiser"><input value={form.organiser} maxLength={120} placeholder="Name of the organisation" onChange={(e) => edit({ organiser: e.target.value })} /></Field>
                <Field label="Organiser's phone or email"><input value={form.organiserContact} maxLength={160} placeholder="Their office, not yours" onChange={(e) => edit({ organiserContact: e.target.value })} /></Field>
                <Field label="Organiser's official page" whole hint={hotelSite(form) ? "This looks like a hotel's page, not the organiser's." : null}><input inputMode="url" value={form.officialUrl} maxLength={290} placeholder="Website or Instagram page" onChange={(e) => edit({ officialUrl: e.target.value })} /></Field>
                {asked ? <Field label="Why does a hotel appear here?" whole><input value={form.note} maxLength={300} placeholder="The race starts at its gate" onChange={(e) => edit({ note: e.target.value })} /></Field> : null}
                <Choice label="Proof you can show" list={PROOFS} value={form.proofKind} onPick={(proofKind) => edit({ proofKind })} />
                {form.proofKind === "NEWS" ? <Field label="Link to the news or post" whole><input inputMode="url" value={form.proofUrl} maxLength={290} placeholder="https://" onChange={(e) => edit({ proofUrl: e.target.value })} /></Field>
                  : form.proofKind ? <label className={`${css.whole} ${css.file}`} data-has={photo ? true : undefined}><input type="file" accept={PHOTO_TYPES.join(",")} onChange={(e) => { choosePhoto(e.target.files?.[0]); e.target.value = ""; }} />{photo ? <Check aria-hidden /> : <ImagePlus aria-hidden />}<span><b>{photo ? photo.name : `Add a photo of the ${form.proofKind === "LETTER" ? "letter" : "poster"}`}</b>{photo ? "Touch to change it" : "Only NoLSAF sees it. Up to 5 MB."}</span></label> : null}
                <Choice label="How you know this event" list={TIES} value={form.tie} onPick={(tie) => edit({ tie })} />
              </>
            ) : part === 2 ? (
              <>
                <Choice label="People expected" list={CROWDS} value={form.crowd} onPick={(crowd) => edit({ crowd })} />
                <Choice label="Where most come from" list={FROMS} value={form.guestsFrom} onPick={(guestsFrom) => edit({ guestsFrom })} />
                <Choice label="Nights most will stay" list={[["1", "1"], ["2", "2"], ["3", "3"], ["4", "4 or more"]]} value={String(form.nights)} onPick={(nights) => edit({ nights: Number(nights) })} />
                <Choice label="Your own stays near it" list={around ? OWN_STAYS.map(([key, name]) => [key, key === "HAVE" && around.mine ? `${around.mine} within 15 km` : name] as const) : OWN_STAYS} value={form.ownStays} onPick={(ownStays) => edit({ ownStays })} />
                <Field label="How you will share it" whole><input value={form.sharePlan} maxLength={300} placeholder="Running clubs, WhatsApp groups, companies" onChange={(e) => edit({ sharePlan: e.target.value })} /></Field>
              </>
            ) : (
              <>
                <dl className={css.whole}>{answers.map(([name, said, from]) => <div key={name}><dt>{name}</dt><dd data-empty={!said || undefined}>{said || "Not given"}</dd><button type="button" onClick={() => go(from)} aria-label={`Change ${name.toLowerCase()}`}>Change</button></div>)}</dl>
                <label className={`${css.whole} ${css.sure}`}><input type="checkbox" checked={sure} onChange={(e) => { setError(""); setSure(e.target.checked); }} /><span>{form.tie === "ORGANISER" ? "What I wrote is true, and the organiser knows that I am applying." : "What I wrote is true, and I do not claim to speak for the organiser."}</span></label>
              </>
            )}
          </div>
          <aside><p>{part < 3 ? "What NoLSAF checks" : whole ? "Ready to send" : "Still open"}</p><ul aria-live="polite">{beside.map(({ says, state }, i) => { const Icon = MARK[state]; return <li key={i} data-state={state}><Icon aria-hidden />{says}</li>; })}</ul></aside>
        </div>
        <footer>
          {part ? <button type="button" onClick={() => go(part - 1)} className={css.back}>Back</button> : <span />}
          <p role={error ? "alert" : undefined} data-error={error ? true : undefined}>{error || "Kept on this device, except the contact and photo"}</p>
          <button type="button" disabled={busy} onClick={() => (part < 3 ? go(part + 1) : void send())} className={css.next}>{busy ? <Loader2 className={css.spin} aria-hidden /> : part === 3 ? <Send aria-hidden /> : null}{part < 3 ? "Next" : "Send for review"}</button>
        </footer>
      </div>
    </SalesDialog>
  );
}
