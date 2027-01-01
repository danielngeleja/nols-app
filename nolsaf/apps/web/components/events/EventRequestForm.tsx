"use client";

import { useEffect, useRef, useState } from "react";
import { noteAct } from "@/lib/visitSteps";
import Link from "next/link";
import { Armchair, ArrowLeft, ArrowRight, CalendarClock, Check, Clock3, Handshake, MapPin, PersonStanding, UsersRound } from "lucide-react";
import apiClient from "@/lib/apiClient";
import DatePickerField from "@/components/DatePickerField";
import { PropertyGalleryImage } from "@/components/PropertyPhotoGrid";
import { eventVenueCheckoutTotal, eventVenueDetailHref, type EventHirePackageKey } from "@/lib/publicEventVenue";
import { depositFor, endLabel, EVENT_TYPES, eventMoney, SPACE_TYPES, tsh, type EventTerms } from "./eventHireTypes";
import s from "./event-request-form.module.css";

const packages = [
  { key: "HALF_DAY", price: "halfDayPrice", title: "Half day", hours: "Up to 5 hours", maxMinutes: 300 },
  { key: "FULL_DAY", price: "fullDayPrice", title: "Full day", hours: "The full event window", maxMinutes: 1080 },
  { key: "EVENING", price: "eveningPrice", title: "Evening", hours: "From 17:00 · up to 6 hours", maxMinutes: 360 },
] as const;

const browseHref = "/public/properties?rental=events";
const requestsHref = "/account/event-requests?tab=requests";
const eatSuffix = ":00+03:00";
const clockMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
const requestError = (error: unknown, fallback: string) => {
  const message = (error as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
  return typeof message === "string" ? message : fallback;
};

type Venue = { propertyId: number; title: string; slug?: string; photo?: string | null; terms: EventTerms };
type Receipt = {
  reference: string;
  status: string;
  assisted: boolean;
  partnerAssigned: boolean;
  startsAt: string;
  endsAt: string;
  package: EventHirePackageKey;
  quote: { total: number };
};
type Source = { venue: string; package: string | null };
const arrangements = [
  { key: "SEATED", title: "Seated", capacity: "capacitySeated", Icon: Armchair },
  { key: "STANDING", title: "Standing", capacity: "capacityStanding", Icon: PersonStanding },
] as const;

function offered(venue?: Venue) {
  return packages.flatMap(option => {
    const ownerPrice = venue?.terms[option.price];
    return ownerPrice ? [{ ...option, ownerPrice }] : [];
  });
}

function minutesUntilClosing(terms: EventTerms, startClock: string) {
  if (!terms.earliestStart || !terms.latestEnd) return null;
  const opening = clockMinutes(terms.earliestStart);
  const window = (clockMinutes(terms.latestEnd) - opening + 1440) % 1440 || 1440;
  const elapsed = (clockMinutes(startClock) - opening + 1440) % 1440;
  return window - elapsed;
}

function timingProblem(start: string, end: string, terms: EventTerms, pack: EventHirePackageKey | "", now: number) {
  const starts = Date.parse(start + eatSuffix);
  const duration = (Date.parse(end + eatSuffix) - starts) / 60_000;
  if (starts <= now) return "This start time has already passed. Choose a later time or date.";
  if (starts > now + 366 * 24 * 60 * 60_000) return "Choose a start date no more than 366 days ahead.";
  if (!Number.isFinite(duration) || duration <= 0) return "Choose an end time after the start.";
  if (duration > 18 * 60) return "A single event request can cover up to 18 hours.";
  const remaining = minutesUntilClosing(terms, start.slice(11));
  if (remaining !== null && duration > remaining) return "Choose a start and end within the venue’s event hours.";
  if (pack === "HALF_DAY" && duration > 300) return "Half-day hire covers up to 5 hours. Shorten the event or change the package.";
  if (pack === "EVENING" && (clockMinutes(start.slice(11)) < 17 * 60 || duration > 360)) return "Evening hire starts from 17:00 and covers up to 6 hours.";
  return "";
}

function durationLabel(start: string, end: string) {
  const minutes = (Date.parse(end + eatSuffix) - Date.parse(start + eatSuffix)) / 60_000;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return [hours && `${hours} hr`, remainder && `${remainder} min`].filter(Boolean).join(" ");
}

const eventDay = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam",
});
const eventClock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Africa/Dar_es_Salaam",
});

function scheduleLabel(start: string, end: string) {
  const from = new Date(start);
  const until = new Date(end);
  const startDay = eventDay.format(from);
  const endDay = eventDay.format(until);
  const startTime = eventClock.format(from);
  const endTime = eventClock.format(until);
  return startDay === endDay
    ? `${startDay} · ${startTime} to ${endTime} EAT`
    : `${startDay}, ${startTime} to ${endDay}, ${endTime} EAT`;
}

export default function EventRequestForm({ source, open, onCreated }: { source?: Source; open?: boolean; onCreated?: () => Promise<void> }) {
  const [expanded, setExpanded] = useState(Boolean(source) || Boolean(open));
  if (!expanded) {
    return <button type="button" className={s.primary} onClick={() => setExpanded(true)}>
      <CalendarClock size={17} aria-hidden /> Request an event venue
    </button>;
  }
  return <RequestEditor source={source} onCreated={onCreated} />;
}

function RequestEditor({ source, onCreated }: { source?: Source; onCreated?: () => Promise<void> }) {
  const [venues, setVenues] = useState<Venue[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [venueId, setVenueId] = useState("");
  const [changingVenue, setChangingVenue] = useState(!source);
  const [type, setType] = useState("");
  const [startDate, setStartDate] = useState("");
  const [manualEndDate, setEndDate] = useState<string | null>(null);
  const [startTime, setStartTime] = useState<string | null>(null);
  const [endTime, setEndTime] = useState<string | null>(null);
  const [guests, setGuests] = useState("");
  const [seating, setSeating] = useState<(typeof arrangements)[number]["key"]>("SEATED");
  const [pack, setPack] = useState<EventHirePackageKey | "">("");
  const [assisted, setAssisted] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [availabilityNote, setAvailabilityNote] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const receiptHeading = useRef<HTMLHeadingElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const movedStep = useRef(false);
  const submitting = useRef(false);
  const venue = venues.find(item => String(item.propertyId) === venueId);
  const terms = venue?.terms;
  const availablePackages = offered(venue);
  const selectedPackage = availablePackages.find(option => option.key === pack);
  const capacity = seating === "SEATED" ? terms?.capacitySeated : terms?.capacityStanding;
  const guestCount = Number(guests);
  const guestIssue = !capacity ? "Choose an arrangement with available capacity."
    : guests && guestCount < 1 ? "Enter at least 1 guest."
    : guestCount > capacity ? `This arrangement fits up to ${capacity} guests.` : "";
  const price = selectedPackage?.ownerPrice ?? null;
  const hire = price ? eventMoney(price).clientPays : null;
  const cleaning = terms?.cleaningFee ?? 0;
  const deposit = terms && price ? depositFor(terms, price) : null;
  const total = hire == null ? null : eventVenueCheckoutTotal(hire, cleaning, deposit);
  const occasion = EVENT_TYPES.find(item => item.key === type)?.label;
  const guestSummary = guestCount > 0 ? `${guestCount} ${seating.toLowerCase()} ${guestCount === 1 ? "guest" : "guests"}` : "";
  const hours = terms?.earliestStart && terms.latestEnd
    ? `${terms.earliestStart} to ${endLabel(terms.earliestStart, terms.latestEnd)} EAT`
    : "";
  const defaultStart = pack === "EVENING" && (!terms?.earliestStart || terms.earliestStart < "17:00") ? "17:00" : terms?.earliestStart ?? undefined;
  const startClock = startTime ?? defaultStart ?? "09:00";
  const startsAt = startDate && startClock ? `${startDate}T${startClock}` : "";
  const remaining = terms && startsAt ? minutesUntilClosing(terms, startClock) : null;
  const startIssue = startsAt && remaining !== null && remaining <= 0
    ? "Choose a start time within the venue’s event hours."
    : startsAt && pack === "EVENING" && startClock < "17:00"
      ? "Evening hire starts from 17:00."
      : "";
  // Use UTC arithmetic on the EAT wall-clock fields to roll the date forward at midnight.
  const suggestedEnd = startsAt && selectedPackage && remaining !== null && remaining > 0 && !startIssue
    ? new Date(Date.parse(startsAt + ":00Z") + Math.min(remaining, selectedPackage.maxMinutes) * 60_000).toISOString().slice(0, 16)
    : "";
  const endDate = manualEndDate ?? suggestedEnd.slice(0, 10);
  const endClock = endTime ?? suggestedEnd.slice(11);
  const endsAt = endDate && endClock ? `${endDate}T${endClock}` : "";
  const dateIssue = startIssue || (terms && startsAt && endsAt ? timingProblem(startsAt, endsAt, terms, pack, Date.now()) : "");
  const schedule = startsAt && endsAt && !dateIssue ? scheduleLabel(startsAt + eatSuffix, endsAt + eatSuffix) : "";
  const sourceVenue = source?.venue;
  const sourcePackage = source?.package;
  const backHref = sourceVenue ? eventVenueDetailHref(sourceVenue) : browseHref;
  const Heading = source ? "h1" : "h2";

  useEffect(() => {
    let active = true;
    void apiClient.get("/api/customer/event-requests/venues/approved", { params: { venue: sourceVenue } }).then(({ data }) => {
      if (!active) return;
      const list = data.venues as Venue[];
      setVenues(list);
      if (!sourceVenue) return;
      const match = list.find(item => item.propertyId === data.selectedVenueId || item.slug === sourceVenue);
      if (!match) {
        setChangingVenue(true);
        setAvailabilityNote("This venue is currently unavailable. Choose another space to continue.");
        return;
      }
      setVenueId(String(match.propertyId));
      const choices = offered(match);
      const requested = choices.find(option => option.key === sourcePackage);
      if (sourcePackage && !requested) {
        setAvailabilityNote("That package is no longer offered. Choose another package to continue.");
      } else {
        setPack(requested?.key ?? (choices.length === 1 ? choices[0].key : ""));
      }
    }).catch(cause => {
      if (active) setLoadError(requestError(cause, "Couldn’t load event venues. Try again."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [retry, sourceVenue, sourcePackage]);

  useEffect(() => {
    if (receipt) receiptHeading.current?.focus();
  }, [receipt]);

  useEffect(() => {
    if (movedStep.current) stepHeading.current?.focus();
  }, [reviewing]);

  function changeStep(next: boolean) {
    movedStep.current = true;
    setError("");
    setReviewing(next);
  }

  function resetSchedule() {
    setStartDate("");
    resetEnd();
    setStartTime(null);
  }

  function resetEnd() {
    setEndDate(null);
    setEndTime(null);
  }

  return <section className={s.shell} aria-labelledby="event-request-heading">
    {source && <Link className={s.back} href={backHref}><ArrowLeft size={16} aria-hidden /> Venue details</Link>}
    {!receipt && <header className={s.heading}>
      <Heading id="event-request-heading">Request availability</Heading>
    </header>}

    {receipt ? <div className={s.receipt}>
      <header className={s.receiptHeader}>
        <span className={s.receiptIcon}><Check size={22} aria-hidden /></span>
        <Heading ref={receiptHeading} id="event-request-heading" tabIndex={-1}>Request sent</Heading>
      </header>
      <div className={s.receiptBody}>
        <div className={s.receiptVenue}>
          {venue?.photo && <div className={s.receiptPhoto}><PropertyGalleryImage src={venue.photo} alt="" sizes="120px" /></div>}
          <div className={s.receiptVenueDetails}>
            <strong>{venue?.title || "Event venue"}</strong>
            <span>{packages.find(option => option.key === receipt.package)?.title}</span>
            <p><CalendarClock size={16} aria-hidden />{scheduleLabel(receipt.startsAt, receipt.endsAt)}</p>
          </div>
        </div>
        <div className={s.receiptNext}>
          <strong>{receipt.status === "WAITING_OWNER" ? "Awaiting the venue owner" : "Follow your request"}</strong>
          <p>{receipt.status === "WAITING_OWNER" ? "The owner will check availability for your selected time." : "Open your request to see its latest status."}</p>
          {receipt.assisted && <p className={s.receiptAssistance}><Handshake size={16} aria-hidden />
            {receipt.partnerAssigned ? "Sales partner assigned" : "Sales partner assistance requested"}
          </p>}
          <dl className={s.receiptCost}>
            <div><dt>Total at checkout</dt><dd>{tsh(receipt.quote.total)}</dd></div>
            <div><dt>Due with this request</dt><dd>{tsh(0)}</dd></div>
          </dl>
        </div>
      </div>
      <footer className={s.receiptFooter}>
        <p><span>Request reference</span><code>{receipt.reference}</code></p>
        <div>
          {!source && <button type="button" className={s.textButton} onClick={() => {
            setReceipt(null);
            resetSchedule();
            changeStep(false);
          }}>Start another request</button>}
          <Link className={s.primary} href={`${requestsHref}&ref=${encodeURIComponent(receipt.reference)}`}>Track request <ArrowRight size={16} aria-hidden /></Link>
        </div>
      </footer>
    </div> : loading ? <p className={s.feedback} role="status">Loading available venues…</p>
      : loadError ? <div className={s.feedback}><p role="alert">{loadError}</p><button type="button" className={s.textButton} onClick={() => {
        setLoading(true);
        setLoadError("");
        setRetry(value => value + 1);
      }}>Try again</button></div>
      : venues.length === 0 ? <div className={s.feedback}><p>{availabilityNote || "No event venues are available to request right now."}</p><Link href={browseHref}>Browse event venues</Link></div>
      : <form className={s.layout} onSubmit={async event => {
        event.preventDefault();
        if (submitting.current || !venue || !selectedPackage) return;
        if (guestIssue || !guests) {
          if (reviewing) changeStep(false);
          setError(guestIssue || "Enter your guest count.");
          return;
        }
        const issue = startIssue || (startsAt && endsAt ? timingProblem(startsAt, endsAt, venue.terms, pack, Date.now()) : "Choose both the start and end date and time.");
        if (issue) {
          if (reviewing) changeStep(false);
          setError(issue);
          return;
        }
        if (!reviewing) {
          changeStep(true);
          return;
        }
        submitting.current = true;
        setBusy(true);
        setError("");
        try {
          const { data } = await apiClient.post<Receipt>("/api/customer/event-requests", {
            propertyId: venue.propertyId, startsAt: startsAt + eatSuffix, endsAt: endsAt + eatSuffix,
            eventType: type, people: guestCount, seating, package: selectedPackage.key, assisted,
          });
          setReceipt(data);
          noteAct("SENT", "Event venue");
          void onCreated?.();
        } catch (cause) {
          noteAct("TROUBLE", "NOT_BOOKED");
          setError(requestError(cause, "Couldn’t send the request. Try again."));
        } finally {
          submitting.current = false;
          setBusy(false);
        }
      }}>
          <aside className={s.venueBar} aria-label="Selected venue">
            {venue?.photo
              ? <div className={s.venuePhoto}><PropertyGalleryImage src={venue.photo} alt="" sizes="(min-width: 768px) 260px, 120px" /></div>
              : <span className={s.venueIcon}><MapPin size={20} aria-hidden /></span>}
            <div className={s.venueIdentity}>
              <h2>{venue?.title || "Choose an event venue"}</h2>
              {venue && <>
                <p>{SPACE_TYPES.find(space => space.key === terms?.spaceType)?.label || "Event venue"}</p>
                {hours && <p><span><Clock3 size={14} aria-hidden />{hours}</span></p>}
                {terms?.capacitySeated && terms.capacityStanding && <p className={s.venueCapacity}><span><UsersRound size={14} aria-hidden />{terms.capacitySeated} seated · {terms.capacityStanding} standing</span></p>}
              </>}
            </div>
            {venue && <ol className={s.requestSteps} aria-label="Request progress">
              <li aria-current={reviewing ? undefined : "step"} data-complete={reviewing || undefined}>
                <span className={s.stepMarker} aria-hidden="true">{reviewing ? <Check size={14} /> : "1"}</span>
                <span>Event details{reviewing && <span className="sr-only">, complete</span>}</span>
              </li>
              <li aria-current={reviewing ? "step" : undefined}>
                <span className={s.stepMarker} aria-hidden="true">2</span>
                <span>Review request</span>
              </li>
            </ol>}
            {venue && !reviewing && <button type="button" className={s.textButton} aria-expanded={changingVenue} disabled={busy} onClick={() => setChangingVenue(value => !value)}>{changingVenue ? "Done" : "Change venue"}</button>}
          </aside>

          <div className={s.formPanel}>
          {!reviewing && changingVenue && <div className={s.chooser}><label className={s.field}>
              Venue
              <select required disabled={busy} value={venueId} onChange={event => {
                const nextId = event.target.value;
                const choices = offered(venues.find(item => String(item.propertyId) === nextId));
                setVenueId(nextId);
                setType("");
                resetSchedule();
                setPack(choices.length === 1 ? choices[0].key : "");
                setError("");
                setAvailabilityNote("");
                if (nextId) setChangingVenue(false);
              }}>
                <option value="">Choose a venue</option>
                {venues.map(item => <option key={item.propertyId} value={item.propertyId}>{item.title}</option>)}
              </select>
            </label></div>}
          {availabilityNote && <p role="status" className={s.availabilityNote}>{availabilityNote}</p>}
          {venue && terms && <>
            <div className={s.stepHeading}>
              <h2 ref={stepHeading} tabIndex={-1}>{reviewing ? "Review your request" : "Plan your event"}</h2>
            </div>
            <fieldset className={s.packageFieldset} hidden={reviewing} disabled={busy || reviewing}>
              <legend className="sr-only">Hire package</legend>
              <p className={s.sectionTitle} aria-hidden="true">Hire package</p>
              <div className={s.packageOptions}>
                {availablePackages.map(option => <label key={option.key} className={s.packageOption}>
                  <input type="radio" name="event-hire-package" value={option.key} checked={pack === option.key} required onChange={() => {
                    setPack(option.key);
                    resetEnd();
                    setAvailabilityNote("");
                    setError("");
                  }} />
                  <span><strong>{option.title}</strong><small>{option.hours}</small></span>
                  <span className={s.packagePrice}>{tsh(eventMoney(option.ownerPrice).clientPays)}<small>Venue hire</small></span>
                </label>)}
              </div>
              {!availablePackages.length && <p className={s.hint}>No hire packages are currently available.</p>}
            </fieldset>
            <fieldset className={s.fields} hidden={reviewing} disabled={busy || reviewing} aria-label="Event details">
              <fieldset className={s.group}>
                <legend>Event schedule <span className={s.timeZone}>EAT</span></legend>
                <div className={s.scheduleFields}>
                  <div className={s.field}>
                    <span>Start date</span>
                    <DatePickerField label="Start date" placeholder="Choose date" value={startDate} onChangeAction={value => { setStartDate(value.slice(0, 10)); setStartTime(current => current ?? startClock); setError(""); }} allowPast={false} twoMonths={false} size="sm" squared strongBorder widthClassName="w-full" />
                  </div>
                  <label className={s.field}>Start time
                    <input type="time" value={startClock} required onChange={event => { setStartTime(event.target.value); setError(""); }} />
                  </label>
                  <div className={s.field}>
                    <span>End date</span>
                    <DatePickerField label="End date" placeholder="Choose date" value={endDate} onChangeAction={value => { setEndDate(value.slice(0, 10)); setError(""); }} min={startDate || undefined} allowPast={false} twoMonths={false} size="sm" squared strongBorder widthClassName="w-full" />
                  </div>
                  <label className={s.field}>End time
                    <input type="time" value={endClock} required onChange={event => { setEndTime(event.target.value); setError(""); }} />
                  </label>
                </div>
                <div className={s.scheduleResult}>
                  <p className={dateIssue ? s.invalid : s.hint} aria-live="polite">
                    {dateIssue || (schedule ? <><strong>{durationLabel(startsAt, endsAt)} at the venue</strong>{endsAt === suggestedEnd ? " · End filled from your package" : ""}</> : "Choose a start date and package to fill the end automatically.")}
                  </p>
                  {suggestedEnd && (manualEndDate !== null || endTime !== null) && endsAt !== suggestedEnd &&
                    <button type="button" className={s.textButton} onClick={() => { resetEnd(); setError(""); }}>Use suggested end</button>}
                </div>
              </fieldset>
              <fieldset className={s.group}>
                <legend>Event and guests</legend>
                <label className={s.field}>Occasion
                  <select required value={type} onChange={event => setType(event.target.value)}>
                    <option value="">Choose an occasion</option>
                    {terms.eventTypes.map(key => <option key={key} value={key}>{EVENT_TYPES.find(item => item.key === key)?.label || key}</option>)}
                  </select>
                </label>
                <div className={s.pair}>
                  <div className={s.field} role="radiogroup" aria-labelledby="event-request-arrangement" aria-describedby="event-request-arrangement-limit">
                    <span id="event-request-arrangement">Arrangement</span>
                    <div className={s.arrangementOptions}>
                      {arrangements.map(option => <label key={option.key} className={s.arrangementOption}>
                        <input type="radio" name="event-seating" value={option.key} checked={seating === option.key} disabled={!terms[option.capacity]} onChange={() => {
                          setSeating(option.key);
                          setError("");
                        }} />
                        <option.Icon size={17} aria-hidden="true" />
                        <span>{option.title}{!terms[option.capacity] && <span className="sr-only">, unavailable</span>}</span>
                      </label>)}
                    </div>
                    <p id="event-request-arrangement-limit" className={s.hint} aria-live="polite">
                      {capacity ? `Capacity: ${capacity} guests` : "Capacity unavailable"}
                    </p>
                  </div>
                  <div className={s.field}>
                    <label htmlFor="event-request-guests">Guest count</label>
                    <input id="event-request-guests" type="text" inputMode="numeric" pattern="[0-9]+" maxLength={4} required value={guests} placeholder="Enter guest count"
                      aria-invalid={Boolean(guestIssue)} aria-describedby={guestIssue ? "event-request-capacity" : undefined}
                      onChange={event => {
                        if (/^[0-9]{0,4}$/.test(event.target.value)) {
                          setGuests(event.target.value);
                          setError("");
                        }
                      }} />
                    {guestIssue && <p id="event-request-capacity" className={s.invalid} aria-live="polite">{guestIssue}</p>}
                  </div>
                </div>
              </fieldset>
            </fieldset>
            {reviewing && <section className={s.summary} aria-label="Event and pricing summary">
              <ul className={s.summaryFacts}>
                <li><CalendarClock size={17} aria-hidden /><span>{schedule || "Add your event date and time"}</span></li>
                <li><UsersRound size={17} aria-hidden /><span>{[occasion, guestSummary].filter(Boolean).join(" · ") || "Add your occasion and guests"}</span></li>
              </ul>
              {hire != null && <dl className={s.costs} aria-live="polite">
                <div><dt>{selectedPackage?.title} hire<small>Service fee included</small></dt><dd>{tsh(hire)}</dd></div>
                {cleaning > 0 && <div><dt>Cleaning</dt><dd>{tsh(cleaning)}</dd></div>}
                {deposit !== 0 && <div><dt>Refundable deposit</dt><dd>{deposit == null ? "To confirm" : tsh(deposit)}</dd></div>}
                <div className={s.total}><dt>Total at checkout</dt><dd>{total == null ? "To confirm" : tsh(total)}</dd></div>
              </dl>}
              {total == null && <p className={s.hint}>{selectedPackage ? "This package is awaiting complete pricing." : "Choose a hire package to see the total."}</p>}
            </section>}
            <footer className={s.submitBar}>
              {reviewing && <label className={s.assistance}>
                <span className={s.assistanceIcon}><Handshake size={20} aria-hidden /></span>
                <span><strong>NoLSAF sales partner</strong><small>Help confirm your date with the venue owner.</small></span>
                <input type="checkbox" role="switch" disabled={busy} checked={assisted} aria-label="Request help from a NoLSAF sales partner" onChange={event => setAssisted(event.target.checked)} />
              </label>}
              {!reviewing && selectedPackage && total == null && <p className={s.hint}>This package is awaiting complete pricing.</p>}
              <div className={s.submitAction}>
                {reviewing && <>
                  <button className={s.textButton} type="button" onClick={() => changeStep(false)} disabled={busy}>Edit event details</button>
                  <p className={s.due}>{tsh(0)} due with this request</p>
                </>}
                <button className={s.primary} disabled={!selectedPackage || total == null || busy} type="submit">
                  {busy ? "Sending request…" : reviewing ? "Send request" : "Review request"} <ArrowRight size={17} aria-hidden />
                </button>
              </div>
              {error && <p role="alert" className={s.invalid}>{error}</p>}
            </footer>
          </>}
          </div>
      </form>}
  </section>;
}
