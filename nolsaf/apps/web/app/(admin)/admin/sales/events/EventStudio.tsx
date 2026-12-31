"use client";

/**
 * One event from first idea to live page. The left side asks, the right side
 * answers: the real guest page while the event is described, the real map and
 * the real stays while its cities are placed.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import { ArrowRight, ArrowUpToLine, BedDouble, Check, ExternalLink, EyeOff, Loader2, Lock, X } from "lucide-react";
import { DateField } from "@/app/(admin)/admin/expenses/_shared";
import EventStays from "@/app/public/events/[slug]/EventStays";
import { dialogField, dialogLabel, dialogPrimary, dialogSecondary } from "@/components/sales/SalesDialog";
import apiClient from "@/lib/apiClient";
import { addDays, aroundDay, eventDays, eventMoney, inWords, isLong, placesLine, shortDay, type EventPage } from "@/lib/eventStays";
import { isoCountries } from "@/lib/isoCountries";
import { readable } from "@/lib/shareText";
import ApplicationCard from "./ApplicationCard";
import CityStep, { findPlaces } from "./CityStep";
import Story from "@/app/public/events/[slug]/Story";
import { daysBetween, formOf, gapsOf, MAX_EVENT_DAYS, savable, starterForm, type Detail, type Form, type PlaceForm, type Point, type Starter, type Stay, type Step, type Road, ROAD_WITHIN_M, spotOf } from "./model";
import Sight from "./Sight";
import css from "./events-admin.module.css";

const StudioMap = dynamic(() => import("./StudioMap"), { ssr: false });
const STEPS: Array<[Step, string]> = [["EVENT", "Event"], ["DATES", "Dates"], ["CITIES", "Cities"], ["STAYS", "Stays"], ["PARTNERS", "Partners"]];
const message = (cause: any) => cause?.response?.data?.error || "Nothing was changed. Try again.";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const NONE: Stay[] = [];

export default function EventStudio({ partnersToTell, eventKey, starter, today, maxSharerRate, openCountries, earning, onClose, onChanged }: { partnersToTell: number; eventKey: string | null; starter?: Starter; today: string; maxSharerRate: number; openCountries: string[]; earning: boolean; onClose: () => void; onChanged: () => void }) {
  const [key, setKey] = useState(eventKey);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [form, setForm] = useState<Form>(() => starterForm(starter));
  const [saved, setSaved] = useState<Form>(form);
  const [step, setStep] = useState<Step>("EVENT");
  const [active, setActive] = useState(form.places[0].id);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [asking, setAsking] = useState<"OFF" | "DECLINED" | "LIVE" | "LEAVE" | null>(null);
  const [reason, setReason] = useState("");
  const [tell, setTell] = useState(true);
  const [share, setShare] = useState({ percent: "", reason: "" });
  const frame = useRef<HTMLDivElement>(null);

  const load = useCallback(async (target: string, keepForm = false) => {
    const { data } = await apiClient.get<Detail>(`/api/admin/sales/events/${target}`);
    setDetail(data);
    setShare({ percent: data.event.sharerRatePercent == null ? "" : String(data.event.sharerRatePercent), reason: "" });
    if (keepForm) return;
    const next = formOf(data.event);
    setForm(next); setSaved(next);
    setActive((now) => (next.places.some((p) => p.id === now) ? now : next.places[0].id));
  }, []);
  useEffect(() => { if (eventKey) load(eventKey).catch((cause) => setError(message(cause))); }, [eventKey, load]);

  const run = async (name: string, work: () => Promise<unknown>) => {
    setBusy(name); setError("");
    try { await work(); onChanged(); } catch (cause) { setError(message(cause)); } finally { setBusy(""); }
  };
  const set = (change: Partial<Form>) => setForm((now) => ({ ...now, ...change }));
  const edit = useCallback((id: string, change: Partial<PlaceForm>) => setForm((now) => ({ ...now, places: now.places.map((p) => (p.id === id ? { ...p, ...change } : p)) })), []);

  const event = detail?.event;
  /** Partners are told once, when the page first goes live. */
  const firstTime = !event || event.state === "DRAFT" || event.state === "PROPOSED";
  const dirty = !same(form, saved);
  const closeNow = useCallback(() => { if (dirty) setAsking("LEAVE"); else onClose(); }, [dirty, onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeNow(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeNow]);
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    frame.current?.focus();
    return () => { document.body.style.overflow = before; };
  }, []);

  /** Saves the form and returns the event's key. */
  const store = async (): Promise<string> => {
    const inside = (p: PlaceForm) => (form.known ? p.days.filter((d) => d.on >= form.startsOn && d.on <= form.endsOn) : []);
    const body = {
      name: form.name, startsOn: form.known ? form.startsOn : "", endsOn: form.known ? form.endsOn : "", expected: form.known ? "" : form.expected, story: form.story, officialUrl: form.officialUrl,
      places: form.places.map((p) => ({ slug: p.slug, country: p.country, region: p.region, venue: p.venue, latitude: p.point?.latitude ?? null, longitude: p.point?.longitude ?? null, radiusKm: p.radiusKm, days: inside(p) })),
    };
    if (key) { await apiClient.put(`/api/admin/sales/events/${key}`, body); return key; }
    const { data } = await apiClient.post<{ event: { key: string } }>("/api/admin/sales/events", { ...body, ...(starter?.key ? { coming: starter.key } : {}) });
    setKey(data.event.key);
    return data.event.key;
  };
  // Cities get their address when they are first saved, so stay on the same one by its position.
  const reload = async (target: string) => {
    const at = form.places.findIndex((p) => p.id === active);
    const { data } = await apiClient.get<Detail>(`/api/admin/sales/events/${target}`);
    const next = formOf(data.event);
    setDetail(data); setForm(next); setSaved(next); setActive((next.places[at] ?? next.places[0]).id);
    setShare({ percent: data.event.sharerRatePercent == null ? "" : String(data.event.sharerRatePercent), reason: "" });
  };
  const save = () => run("save", async () => reload(await store()));
  const move = (to: "LIVE" | "OFF" | "DECLINED") => run(to, async () => {
    const target = to === "LIVE" && (dirty || !key) ? await store() : key!;
    await apiClient.post(`/api/admin/sales/events/${target}/status`, { to, reason: to === "LIVE" ? "" : reason, ...(to === "LIVE" ? { tellPartners: tell && firstTime } : {}) });
    setAsking(null); setReason("");
    if (to === "DECLINED") onClose(); else await reload(target);
  });

  const place = form.places.find((p) => p.id === active) ?? form.places[0];
  const sells = openCountries.includes(place.country);
  const country = useMemo(() => isoCountries().find((c) => c.code === place.country)?.name ?? place.country, [place.country]);
  const kept = saved.places.find((p) => p.id === place.id);
  // Choices belong to a saved pin: once it moves, the list is a fresh look and choosing waits for a save.
  const settled = Boolean(key && place.slug && kept && same([kept.country, kept.point, kept.radiusKm], [place.country, place.point, place.radiusKm]));
  const listed = detail?.places.find((p) => p.slug === place.slug);

  const point = place.point;
  const nearKey = sells && point && !settled ? `${place.country}|${point.latitude}|${point.longitude}|${place.radiusKm}` : "";
  const [near, setNear] = useState<{ key: string; stays: Stay[]; error: string }>({ key: "", stays: NONE, error: "" });
  useEffect(() => {
    if (!nearKey) return;
    let gone = false;
    const [code, lat, lng, km] = nearKey.split("|");
    const wait = setTimeout(() => {
      apiClient.get<{ stays: Stay[] }>("/api/admin/sales/events/near", { params: { country: code, lat, lng, km } })
        .then(({ data }) => { if (!gone) setNear({ key: nearKey, stays: data.stays, error: "" }); })
        .catch((cause) => { if (!gone) setNear({ key: nearKey, stays: NONE, error: cause?.response?.data?.error || "Stays could not be counted." }); });
    }, 350);
    return () => { gone = true; clearTimeout(wait); };
  }, [nearKey]);
  const stays = settled ? listed?.stays ?? NONE : nearKey ? near.stays : NONE;
  const counting = Boolean(nearKey) && near.key !== nearKey;
  const shown = stays.filter((s) => s.choice !== "HIDDEN").length;

  // Directions end at the pin, so a car must be able to come within 100 metres of it.
  const spot = sells && point ? spotOf(place.country, point) : "";
  const [roads, setRoads] = useState<Record<string, Road>>({});
  const asked = !spot || spot in roads;
  useEffect(() => {
    if (asked || step !== "CITIES") return;
    let gone = false;
    const [code, lat, lng] = spot.split("|");
    const keep = (road: Road) => { if (!gone) setRoads((all) => ({ ...all, [spot]: road })); };
    const wait = setTimeout(() => { apiClient.get<{ road: Road }>("/api/admin/sales/events/road", { params: { country: code, lat, lng } }).then(({ data }) => keep(data.road), () => keep(null)); }, 350);
    return () => { gone = true; clearTimeout(wait); };
  }, [spot, asked, step]);
  const [close, setClose] = useState(true);
  const road = spot ? roads[spot] : undefined;
  const closeUp = step === "CITIES" && Boolean(spot) && close;

  // Without a pin yet, the map goes to the city so the venue can be clicked.
  const [look, setLook] = useState<(Point & { id: string }) | null>(null);
  const seen = useRef(new Map<string, Point | null>());
  const wanted = step === "CITIES" && !point && place.region.trim().length >= 3 ? `${place.country}|${place.region.trim()}` : "";
  useEffect(() => {
    if (!wanted) return;
    let gone = false;
    const wait = setTimeout(async () => {
      const [code, city] = wanted.split("|");
      if (!seen.current.has(wanted)) seen.current.set(wanted, (await findPlaces(city, code, 1).catch(() => []))[0] ?? null);
      const at = seen.current.get(wanted);
      if (!gone && at) setLook({ latitude: at.latitude, longitude: at.longitude, id: active });
    }, 600);
    return () => { gone = true; clearTimeout(wait); };
  }, [wanted, active]);

  const mapPlaces = useMemo(() => form.places.map((p) => ({ id: p.id, name: p.region, point: p.point, open: openCountries.includes(p.country) })), [form.places, openCountries]);
  const pick = useCallback((at: Point) => edit(active, { point: at }), [edit, active]);

  const gaps = gapsOf(form, openCountries, today);
  if (form.story.trim().length >= 20 && !inWords(form.story)) gaps.unshift({ step: "EVENT", text: "Write the story in words" });
  for (const p of form.places) {
    const near = p.point ? roads[spotOf(p.country, p.point)] : null;
    if (near && near.metres > ROAD_WITHIN_M) gaps.push({ step: "CITIES", text: `Move the pin in ${p.region || "the city"} to a road`, place: p.id });
  }
  const tooLong = form.known && form.startsOn && form.endsOn && daysBetween(form.startsOn, form.endsOn) >= MAX_EVENT_DAYS;
  const canSave = savable(form) && !tooLong && (dirty || !key) && !busy;
  const editable = event?.state !== "DECLINED";
  const canGoLive = !event || ["PROPOSED", "DRAFT", "OFF"].includes(event.state);
  const done = (value: Step) => {
    if (value === "STAYS") return detail ? detail.places.some((p) => p.stays.some((s) => s.choice !== "HIDDEN")) : shown > 0;
    if (value === "PARTNERS") return Boolean(detail?.partners.length);
    return !gaps.some((g) => g.step === value);
  };
  const gap = gaps[0];
  const go = () => { if (!gap) return; setStep(gap.step); if (gap.place) setActive(gap.place); };

  const choose = (stay: Stay, choice: Stay["choice"]) => run(stay.ref, async () => {
    await apiClient.put(`/api/admin/sales/events/${key}/places/${place.slug}/stays/${stay.ref}`, { choice: stay.choice === choice ? null : choice });
    await load(key!, true);
  });
  const saveShare = () => run("share", async () => {
    await apiClient.put(`/api/admin/sales/events/${key}/share`, { percent: share.percent.trim() ? Number(share.percent) : null, reason: share.reason });
    await load(key!, true);
  });

  // The guest page itself, fed with what is typed.
  const preview = useMemo<EventPage>(() => {
    const names = new Map(isoCountries().map((c) => [c.code, c.name]));
    const places = form.places.filter((p) => p.region.trim()).map((p) => ({ slug: p.id, country: p.country, countryName: names.get(p.country) ?? p.country, region: p.region, venue: p.venue || null, open: openCountries.includes(p.country), days: p.days }));
    const dated = form.known && form.startsOn && form.endsOn ? { startsOn: form.startsOn, endsOn: form.endsOn } : null;
    const shownPlace = places.find((p) => p.open && p.slug === active) ?? places.find((p) => p.open);
    const opens = dated ? addDays(dated.startsOn, -365) : null;
    return {
      event: { slug: "", name: form.name.trim() || "your event", story: form.story.trim() || null, officialUrl: null, startsOn: dated?.startsOn ?? null, endsOn: dated?.endsOn ?? null, expected: form.known ? null : form.expected.trim() || null, ended: false, places },
      city: shownPlace?.slug ?? null, today, roomsOpenOn: opens && opens > today ? opens : null, partner: null, tours: [],
      dates: dated ? (isLong(dated) ? aroundDay(shownPlace?.days[0]?.on ?? dated.startsOn, today) : { checkIn: addDays(dated.startsOn, -1) < today ? today : addDays(dated.startsOn, -1), checkOut: addDays(dated.endsOn, 1) }) : null,
    };
  }, [form, active, openCountries, today]);

  const previewStays = useMemo(() => stays.filter((s) => s.choice !== "HIDDEN"), [stays]);
  const told = preview.event.places.find((p) => p.slug === preview.city);
  const about = useRef<HTMLElement>(null);
  const input = `${dialogField} h-10`;
  const dateBox = "mt-1.5 h-10 rounded-md border border-solid border-neutral-300 bg-white";
  const waiting = Boolean(eventKey) && !detail;
  const spin = <Loader2 className="h-3.5 w-3.5 animate-spin" />;
  const onMap = step === "CITIES" || step === "STAYS";

  return createPortal(
    <div className={css.studio}>
      <div ref={frame} role="dialog" aria-modal="true" aria-label={event?.name ?? "New event"} tabIndex={-1} className={`${css.frame} outline-none`}>
        <header className={css.top}>
          <h2>{form.name.trim() || "New event"}<small>{event ? { PROPOSED: "Suggested by a partner", DRAFT: "Draft, only administrators see it", LIVE: "Live", ENDED: "Over", OFF: "Taken off", DECLINED: "Declined" }[event.state] : "Not saved yet"}</small></h2>
          <ol className={css.steps}>
            {STEPS.map(([value, label]) => <li key={value} data-done={done(value) || undefined}><button type="button" aria-current={step === value ? "step" : undefined} disabled={waiting} onClick={() => setStep(value)}><i aria-hidden>{done(value) ? <Check /> : null}</i>{label}</button></li>)}
          </ol>
          <button type="button" aria-label="Close" onClick={closeNow} className={css.close}><X className="h-4 w-4" /></button>
        </header>

        <div className={css.body} data-step={step}>
          <div key={step} className={css.form}>
            {waiting ? <p className="m-0 flex items-center gap-2 text-sm text-neutral-600">{error || <>{spin}Loading</>}</p> : null}

            {!waiting && step === "EVENT" ? (
              <div className="grid gap-3.5">
                {event && detail?.application ? <ApplicationCard eventKey={event.key} application={detail.application} /> : null}
                {event?.proposalNote ? <p className="m-0 rounded-md border border-solid border-[#cfe2dc] bg-[#f3faf7] px-3 py-2 text-[13px] leading-5 text-[#40564f]">{detail?.application ? "They explained: " : "Note: "}{event.proposalNote}</p> : null}
                {event?.decisionReason ? <p className="m-0 rounded-md bg-neutral-100 px-3 py-2 text-[13px] leading-5 text-neutral-700">Reason: {event.decisionReason}</p> : null}
                {starter && !key ? <p className="m-0 rounded-md bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-900">{starter.key ? "Filled in from your list." : "Filled in from news reports."} Check the dates and venues with the organiser.</p> : null}
                <label className={dialogLabel}>Event name<input value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} className={input} /></label>
                <label className={dialogLabel}><span className="flex justify-between">Its story, in your own words<span className="font-normal text-neutral-500">{form.story.length}/600</span></span><textarea value={form.story} maxLength={600} rows={7} onFocus={() => about.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })} placeholder="Who comes, what the town feels like, why to sleep close by." onChange={(e) => set({ story: e.target.value })} className={`${dialogField} resize-y py-2 leading-5`} />{form.story.trim() && !inWords(form.story) ? <span role="alert" className="text-[13px] font-normal text-red-700">This looks like a command, not a story. Guests will not see it.</span> : null}</label>
                <label className={dialogLabel}>Official website<input type="url" value={form.officialUrl} maxLength={300} placeholder="https://" onChange={(e) => set({ officialUrl: e.target.value })} className={input} /></label>
              </div>
            ) : null}

            {!waiting && step === "DATES" ? (
              <div className="grid gap-4">
                <div role="group" aria-label="Are the dates announced?" className={css.either}>
                  <button type="button" aria-pressed={form.known} onClick={() => set({ known: true })}>Dates are announced</button>
                  <button type="button" aria-pressed={!form.known} onClick={() => set({ known: false })}>Not yet</button>
                </div>
                {form.known ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className={dialogLabel}>First day<DateField value={form.startsOn} onChange={(startsOn) => set({ startsOn, ...(!form.endsOn || form.endsOn < startsOn ? { endsOn: startsOn } : {}) })} min={today} ariaLabel="First day" className={dateBox} /></div>
                      <div className={dialogLabel}>Last day<DateField value={form.endsOn} onChange={(endsOn) => set({ endsOn })} min={form.startsOn || today} ariaLabel="Last day" className={dateBox} /></div>
                    </div>
                    {tooLong ? <p className="m-0 text-xs text-rose-700">An event can last {MAX_EVENT_DAYS} days at most.</p> : form.startsOn ? (
                      <ol className={css.path}>
                        <li data-done={addDays(form.startsOn, -365) <= today || undefined}><b>{addDays(form.startsOn, -365) <= today ? "Rooms are open" : `${shortDay(addDays(form.startsOn, -365))} ${addDays(form.startsOn, -365).slice(0, 4)}`}</b><span>{addDays(form.startsOn, -365) <= today ? "Guests can book as soon as the page is live" : "Rooms open for booking"}</span></li>
                        <li><b>{shortDay(form.startsOn)} {form.startsOn.slice(0, 4)}</b><span>Starts in {Math.max(0, daysBetween(today, form.startsOn))} days</span></li>
                        <li><b>{shortDay(form.endsOn)} {form.endsOn.slice(0, 4)}</b><span>The page stops taking bookings after this day</span></li>
                      </ol>
                    ) : null}
                  </>
                ) : <label className={dialogLabel}>When is it expected?<input value={form.expected} maxLength={60} placeholder="Early 2030s" onChange={(e) => set({ expected: e.target.value })} className={input} /></label>}
              </div>
            ) : null}

            {!waiting && step === "CITIES" ? <CityStep form={form} place={place} openCountries={openCountries} onEdit={edit} onPlaces={(places) => set({ places })} onActive={setActive} road={spot ? road : null} /> : null}

            {!waiting && step === "STAYS" ? (
              <>
                {form.places.length > 1 ? <ol className={css.cityTabs}>{form.places.map((p) => { const n = detail?.places.find((x) => x.slug === p.slug)?.stays.filter((s) => s.choice !== "HIDDEN").length; return <li key={p.id} className={openCountries.includes(p.country) ? (n ? css.good : css.bare) : ""}><button type="button" aria-pressed={p.id === place.id} onClick={() => setActive(p.id)}>{p.region || "New city"}</button></li>; })}</ol> : null}
                {stays.length ? (
                  <>
                    <p className="m-0 mb-1 text-xs leading-5 text-neutral-600">{detail?.event.programme ? "Only places that joined the programme. " : ""}{settled ? `${listed?.viewed ?? 0} viewed, ${listed?.booked ?? 0} booked` : "Save the draft to choose which stays come first."}</p>
                    <ul className="m-0 list-none p-0">
                      {stays.map((stay) => (
                        <li key={stay.ref} className={`flex items-center gap-2.5 border-0 border-t border-solid border-neutral-100 py-2 first:border-t-0 ${stay.choice === "HIDDEN" ? "opacity-60" : ""}`}>
                          <span className="w-14 shrink-0 text-[13px] font-semibold tabular-nums text-neutral-900">{stay.km} km</span>
                          <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold text-neutral-900">{stay.title}</span><span className="block truncate text-xs text-neutral-600">{[readable(stay.type), stay.area && readable(stay.area), stay.signedBy && `signed by ${stay.signedBy}`].filter(Boolean).join(", ")}</span></span>
                          {settled && !detail?.event.programme ? ([["FEATURED", "Show first", ArrowUpToLine, "!bg-[#02665e] !text-white"], ["HIDDEN", "Hide", EyeOff, "!bg-neutral-700 !text-white"]] as const).map(([choice, label, Icon, on]) => <button key={choice} type="button" aria-pressed={stay.choice === choice} aria-label={`${label}: ${stay.title}`} title={label} disabled={busy === stay.ref} onClick={() => void choose(stay, choice)} className={`grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-md border border-solid border-neutral-300 bg-white p-0 text-neutral-700 hover:bg-neutral-50 ${stay.choice === choice ? on : ""}`}><Icon className="h-3.5 w-3.5" /></button>) : null}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : <div className="text-[13px] leading-5 text-neutral-700">{counting ? spin : <><p className="m-0">{!sells ? `NoLSAF does not book stays in ${country} yet.` : !point ? "Place the venue on the map first. The stays around it then appear here." : near.error && !settled ? near.error : detail?.event.programme ? "No place has joined the programme here yet." : `No approved nightly stays within ${place.radiusKm} km of ${place.venue || place.region}. This city needs owners before the event.`}</p>{sells && !point ? <button type="button" onClick={() => setStep("CITIES")} className={`${dialogSecondary} mt-3`}>Place the venue<ArrowRight className="h-3.5 w-3.5" /></button> : null}</>}</div>}
              </>
            ) : null}

            {!waiting && step === "PARTNERS" ? (
              <>
                <p className="m-0 text-sm font-semibold text-neutral-900">What a partner earns here</p>
                <ul className={css.earn}>
                  <li><i aria-hidden /><b>Stay they signed</b><span>Their full commission</span></li>
                  <li><i aria-hidden /><b>Stay nobody signed</b><span>The normal referral</span></li>
                  <li data-set={share.percent.trim() ? true : undefined}><i aria-hidden /><b>Stay another partner signed</b><span>{share.percent.trim() ? `${share.percent}% of NoLSAF's commission. The signer keeps theirs in full.` : "Nothing yet. The signer keeps their full commission."}</span></li>
                </ul>
                {detail ? (
                  <div className="mt-1 grid gap-2 pl-6">
                    <div className="flex gap-2">
                      <label className="relative"><span className="sr-only">Percent</span><input type="number" min={0.5} max={maxSharerRate} step={0.5} value={share.percent} onChange={(e) => setShare({ ...share, percent: e.target.value })} placeholder="None" className={`${input} !mt-0 !w-24 !pr-7`} /><span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-neutral-600">%</span></label>
                      <input value={share.reason} maxLength={300} onChange={(e) => setShare({ ...share, reason: e.target.value })} aria-label="Reason" placeholder="Reason for the change" className={`${input} !mt-0 min-w-0 flex-1`} />
                    </div>
                    <button type="button" disabled={share.reason.trim().length < 5 || busy === "share"} onClick={() => void saveShare()} className={`${dialogPrimary} w-fit`}>{busy === "share" ? spin : null}Save share</button>
                  </div>
                ) : <p className="m-0 mt-1 pl-6 text-xs text-neutral-600">Save the draft to set this share.</p>}
                {earning ? null : <p className="m-0 mt-4 text-xs text-amber-800">Referral earnings are switched off, so nobody earns from events yet.</p>}
              </>
            ) : null}
          </div>

            <div className={css.view}>
              {onMap ? (
                <>
                  <StudioMap places={mapPlaces} active={place.id} radiusKm={place.radiusKm} stays={stays} look={look} closeUp={closeUp} road={road ?? null} onActive={setActive} onPick={step === "CITIES" && editable ? pick : undefined} />
                  {step === "CITIES" && spot ? <Sight close={close} onClose={setClose} road={road} stays={sells ? { count: shown, counting, radiusKm: place.radiusKm } : null} /> : null}
                  {sells && point && !closeUp ? (
                    <div className={css.reach}>
                      <strong aria-live="polite" data-none={!counting && !shown ? true : undefined}>{near.error && !settled && !counting ? near.error : <><b>{counting ? "…" : shown}</b> {shown === 1 ? "stay" : "stays"} within {place.radiusKm} km</>}</strong>
                      {step === "CITIES" ? <label><span className="sr-only">Distance in kilometres</span><input type="range" min={1} max={60} value={place.radiusKm} onChange={(e) => edit(place.id, { radiusKm: Number(e.target.value) })} />{place.radiusKm} km</label> : null}
                    </div>
                  ) : null}
                </>
              ) : waiting ? null : step === "PARTNERS" ? (
                <div className={css.preview}>
                  <div className={css.reached}>
                    <section aria-label="What a partner sends" className={css.sent}>
                      <p>{event?.state === "LIVE" ? "What partners send" : "What partners will send once it is live"}</p>
                      <div className={css.bubble}>
                        <div className={css.linkCard}><b>Stays for {preview.event.name}</b><span>{eventDays(preview.event)}</span><small>{preview.event.places.length ? placesLine(preview.event.places) : "Add its cities"}</small></div>
                        <span>nolsaf.com</span>
                      </div>
                    </section>
                    <ol className={css.journey}>{([["Opens the page", detail?.partners.reduce((n, p) => n + p.opened, 0)], ["Views a stay", detail?.partners.reduce((n, p) => n + p.viewed, 0)], ["Books it", detail?.partners.reduce((n, p) => n + p.booked, 0)], ["Partner is credited", null]] as const).map(([what, n], i) => <li key={what} style={{ animationDelay: `${i * 90}ms` }}><i aria-hidden>{n ? n.toLocaleString("en-US") : i + 1}</i><b>{what}</b></li>)}</ol>
                    {detail?.partners.length || detail?.event.own?.opened ? (
                      <div className={css.table}><table>
                        <thead><tr><th>Partner</th><th>Opened</th><th>Viewed</th><th>Booked</th><th>Earned</th></tr></thead>
                        <tbody>{detail.event.own?.opened ? <tr><td><b>NoLSAF itself</b> no partner</td><td>{detail.event.own.opened}</td><td>{detail.event.own.viewed}</td><td>{detail.event.own.booked}</td><td /></tr> : null}{detail.partners.map((p) => <tr key={`${p.agentCode}${p.name}`}><td><b>{p.name}</b> {p.agentCode}</td><td>{p.opened}</td><td>{p.viewed}</td><td>{p.booked}</td><td>{p.earned.map((e) => eventMoney(e.amount, e.currency)).join(" + ") || "0"}</td></tr>)}</tbody>
                      </table></div>
                    ) : event?.state === "LIVE" ? <p className="m-0 text-[13px] text-neutral-700">No partner has shared this page yet.</p> : null}
                  </div>
                </div>
              ) : (
                <div className={css.preview}>
                  <div className={css.sheet}>
                    <p className={`${css.address} m-0`}><Lock aria-hidden /><span className="min-w-0 flex-1 truncate">{event ? `nolsaf.com/public/events/${event.slug}` : "What guests will see"}</span>{event?.state === "LIVE" ? <a href={event.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-[#02665e] no-underline hover:underline">Open<ExternalLink /></a> : null}</p>
                    <div inert><EventStays key={`${preview.city}${preview.dates?.checkIn}${preview.dates?.checkOut}`} page={preview} code="" preview={previewStays} /></div>
                    {sells ? (
                      <section className={css.nearby} aria-label="Stays guests will find">
                        <header><b>Sleep near {place.venue.trim() || place.region || "the venue"}</b><span>{counting ? "Counting" : point ? `${shown} ${shown === 1 ? "stay" : "stays"} within ${place.radiusKm} km` : ""}</span></header>
                        {point ? null : <button type="button" onClick={() => setStep("CITIES")} className={dialogPrimary}>Place the venue to see its stays<ArrowRight className="h-3.5 w-3.5" /></button>}
                        {point && !shown && !counting ? <p>No approved nightly stays here yet. This city needs owners before the event.</p> : (
                          <ul data-empty={point ? undefined : true}>{(point ? stays.filter((s) => s.choice !== "HIDDEN").slice(0, 4) : [null, null]).map((s, i) => <li key={s?.ref ?? i} style={{ animationDelay: `${i * 70}ms` }}><i aria-hidden><BedDouble /></i>{s ? <><span><b>{s.title}</b><small>{[readable(s.type), s.area && readable(s.area)].filter(Boolean).join(", ")}</small></span><em>{s.approximate ? "about " : ""}{s.km} km</em></> : <span className={css.ghostLine} />}</li>)}</ul>
                        )}
                      </section>
                    ) : null}
                    <div inert className={css.told}><Story boxRef={about} event={{ ...preview.event, officialUrl: form.officialUrl.trim() || null }} region={told?.region ?? null} country={told?.countryName ?? null} today={today} /></div>
                  </div>
                </div>
              )}
            </div>
        </div>

        <footer className={css.bottom}>
          {error && !waiting ? <p role="alert" className="m-0 w-full text-[13px] text-rose-700">{error}</p> : null}
          {asking === "LEAVE" ? (
            <><span className="mr-auto text-[13px] font-semibold text-neutral-900">Leave without saving?</span><button type="button" onClick={() => setAsking(null)} className={dialogSecondary}>Keep editing</button><button type="button" onClick={onClose} className={`${dialogPrimary} !bg-rose-700`}>Leave</button></>
          ) : asking === "LIVE" ? (
            <><span className="mr-auto text-[13px] font-semibold text-neutral-900">Dates and venues checked with the organiser?{firstTime && partnersToTell ? <label className="mt-1 flex cursor-pointer items-center gap-2 text-[13px] font-normal text-neutral-700"><input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} className="m-0 h-4 w-4 text-[#02665e] accent-[#02665e]" />Tell {partnersToTell === 1 ? "1 sales partner" : `${partnersToTell.toLocaleString("en-US")} sales partners`} they can share it</label> : null}</span><button type="button" onClick={() => setAsking(null)} className={dialogSecondary}>Not yet</button><button type="button" disabled={Boolean(busy)} onClick={() => void move("LIVE")} className={dialogPrimary}>{busy === "LIVE" ? spin : null}Yes, publish</button></>
          ) : asking ? (
            <><input autoFocus value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} aria-label="Reason" placeholder={asking === "OFF" ? "Why take this page off?" : "Why not publish it? The partner sees this."} className={`${input} !mt-0 !h-9 min-w-0 flex-1 basis-56`} /><button type="button" onClick={() => setAsking(null)} className={dialogSecondary}>Back</button><button type="button" disabled={reason.trim().length < 5 || Boolean(busy)} onClick={() => void move(asking)} className={`${dialogPrimary} !bg-rose-700`}>{asking === "OFF" ? "Take it off" : "Decline"}</button></>
          ) : waiting ? null : (
            <>
              {!editable || event?.state === "ENDED" ? <span className="mr-auto" /> : gap ? <button type="button" onClick={go} className={css.next}>{gap.text}{gaps.length > 1 ? <small>{gaps.length - 1} more after this</small> : null}<ArrowRight /></button> : <span className={`${css.next} ${css.nextReady}`}><Check />{event?.state === "LIVE" ? (dirty ? "Changes not saved" : "Guests can see this page") : "Ready to publish"}</span>}
              {event?.state === "PROPOSED" ? <button type="button" onClick={() => setAsking("DECLINED")} className={dialogSecondary}>Decline</button> : null}
              {event?.state === "LIVE" ? <button type="button" onClick={() => setAsking("OFF")} className={dialogSecondary}>Take it off</button> : null}
              {editable ? <button type="button" disabled={!canSave} onClick={() => void save()} className={canGoLive ? dialogSecondary : dialogPrimary}>{busy === "save" ? spin : null}{key ? "Save" : "Save draft"}</button> : null}
              {canGoLive ? <button type="button" disabled={gaps.length > 0 || Boolean(tooLong) || Boolean(busy)} onClick={() => setAsking("LIVE")} className={dialogPrimary}>Publish</button> : null}
            </>
          )}
        </footer>
      </div>
    </div>, document.body);
}
