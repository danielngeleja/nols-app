"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, ArrowUpRight, Building2, CalendarClock, Check, ChevronDown, CircleAlert, CircleCheck, CircleX, Clock3, Handshake, Inbox, Loader2, MapPinned, Phone, RefreshCw, ShieldCheck, TimerOff, UserRound, UsersRound, VolumeX } from "lucide-react";
import apiClient from "@/lib/apiClient";
import ConsentCheck from "./ConsentCheck";
import EventVenueRecommendations, { ClientVenueRecommendations, type RecommendedVenue } from "./EventVenueRecommendations";
import { ALLOWED, endLabel, EVENT_TYPES, tsh, type EventTerms } from "./eventHireTypes";
import { formatRequestCountdown, requestDeadline, useRequestClock } from "./eventRequestTiming";

const href = "/sales/event-requests";
const api = "/api/sales/event-requests";
const requestTimeoutMs = 20_000;
const FOCUS_REFRESH_MS = 30_000;
const venueDirectory = "/public/properties?rental=events";
const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const eventName = (key: string) => EVENT_TYPES.find(event => event.key === key)?.label ?? "Event";
const panel = "min-w-0 rounded-lg border border-solid border-[#dbe5e0] bg-white";
const primary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md border-0 bg-[#00645e] px-3.5 text-sm font-semibold text-white hover:bg-[#004d48] disabled:cursor-not-allowed disabled:opacity-50";
const secondary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-solid border-[#dbe5e0] bg-white px-3.5 text-sm font-semibold text-[#14564e] no-underline hover:bg-[#f0f6f3] hover:no-underline disabled:opacity-50";

type RequestRow = {
  reference: string; version: number; propertyTitle: string; eventType: string;
  startsAt: string; endsAt: string; expiresAt?: string; holdExpiresAt?: string | null;
  people: number; seating: string; status: string; bookingStatus: string | null;
  partnerAccepted: boolean; confirmationVia?: string | null; canPay?: boolean;
};
type Contact = { name?: string; fullName?: string; phone?: string; email?: string };
type Detail = RequestRow & {
  ownerContact?: Contact; clientContact?: Contact; terms?: EventTerms;
  quote: { total: number; deposit: number };
  recommendations?: RecommendedVenue[]; recommendationNote?: string;
  events: { action: string; createdAt: string; details?: unknown }[];
};
type Queue = "new" | "working" | "outcomes";
type Decision = "ACCEPT" | "RECORD_CALL" | "APPROVE";
const queues = [
  { key: "new", label: "New Assign" }, { key: "working", label: "In progress" }, { key: "outcomes", label: "Outcomes" },
] as const;
const inactive = ["BOOKED", "CANCELLED", "DECLINED", "EXPIRED"];
const labels: Record<string, string> = {
  WAITING_OWNER: "Awaiting owner", OWNER_CONFIRMED: "Owner confirmed", READY_TO_PAY: "Availability approved",
  PAYMENT_PENDING: "Payment pending", PAYMENT_REVIEW: "Payment under review", BOOKED: "Booked", CONFIRMED: "Booking confirmed",
  CANCELLED: "Cancelled", DECLINED: "Declined", EXPIRED: "Expired", COMPLETED: "Event completed",
};
const statusLabel = (value: string) => labels[value] ?? value.toLowerCase().replaceAll("_", " ");
const statusAt = (row: RequestRow, now: number) => {
  const deadline = requestDeadline(row);
  return deadline && deadline.at <= now ? "EXPIRED" : row.status;
};
const isAssignable = (status: string) => ["WAITING_OWNER", "OWNER_CONFIRMED"].includes(status);
const independentlyConfirmed = (row: RequestRow) => row.confirmationVia === "APP" || row.confirmationVia === "DESK_CALL";
function queueFor(row: RequestRow, now: number): Queue {
  const status = statusAt(row, now);
  if (inactive.includes(status)) return "outcomes";
  return !row.partnerAccepted && isAssignable(status) ? "new" : "working";
}

function nextStep(row: RequestRow, status: string) {
  if (!row.partnerAccepted && isAssignable(status)) return "Accept assignment";
  switch (status) {
    case "WAITING_OWNER": return "Contact the venue owner";
    case "OWNER_CONFIRMED": return independentlyConfirmed(row) ? "Review and approve availability" : "Waiting for owner or NoLSAF verification";
    case "READY_TO_PAY": return row.canPay ? "Client can proceed to checkout" : "Online checkout is unavailable";
    case "PAYMENT_PENDING": return "Payment is being verified";
    case "PAYMENT_REVIEW": return "NoLSAF is reviewing the payment";
    default: return statusLabel(row.bookingStatus ?? status);
  }
}

const message = (error: unknown, fallback: string) => {
  const response = (error as { response?: { status?: number; data?: { error?: string } } }).response;
  return response?.status === 404 ? fallback : response?.data?.error || fallback;
};

function readError(error: unknown, fallback: string, requestId?: string) {
  const code = (error as { code?: string }).code;
  const detail = code === "ECONNABORTED" || code === "ETIMEDOUT" ? "The server took too long to respond. Try refreshing." : message(error, fallback);
  return requestId ? `${detail} Request ID ${requestId}` : detail;
}

export default function PartnerEventWorkspace() {
  const param = useSearchParams().get("ref");
  const reference = param && /^er_[A-Za-z0-9_-]{32}$/.test(param) ? param : null;
  const [queue, setQueue] = useState<Queue | null>(null);
  const [rows, setRows] = useState<RequestRow[] | null>(null);
  const [listError, setListError] = useState("");
  const [result, setResult] = useState<{ reference: string; detail?: Detail; error?: string }>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [queueTime, setQueueTime] = useState(Date.now);
  const listInFlight = useRef(false);
  const refreshQueued = useRef(false);
  const reload = useCallback(() => {
    if (listInFlight.current) refreshQueued.current = true;
    else setRefresh(value => value + 1);
  }, []);

  // A notification always refreshes. Coming back to the tab refreshes only when
  // the queue is older than 30 s, so switching windows does not refetch the
  // list and the open assignment every time.
  const loadedAt = useRef(0);
  useEffect(() => {
    const onFocus = () => { if (Date.now() - loadedAt.current > FOCUS_REFRESH_MS) reload(); };
    window.addEventListener("sales-notification-arrived", reload);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("sales-notification-arrived", reload);
      window.removeEventListener("focus", onFocus);
    };
  }, [reload]);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = globalThis.crypto?.randomUUID?.();
    listInFlight.current = true;
    let loaded = false;
    setLoading(true);
    apiClient.get<{ requests: RequestRow[] }>(api, {
      signal: controller.signal, timeout: requestTimeoutMs, headers: requestId ? { "x-request-id": requestId } : undefined,
    }).then(({ data }) => {
      if (!controller.signal.aborted) { loaded = true; loadedAt.current = Date.now(); setRows(data.requests); setQueueTime(Date.now()); setListError(""); }
    }).catch(error => {
      if (!controller.signal.aborted) {
        setRows(null);
        setListError(readError(error, "Could not open your event queue. Check your Agency Desk access or try again.", requestId));
      }
    }).finally(() => {
      if (controller.signal.aborted) return;
      listInFlight.current = false;
      if (loaded && refreshQueued.current) setRefresh(value => value + 1);
      refreshQueued.current = false;
      setLoading(false);
    });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    if (!reference) return;
    const controller = new AbortController();
    const requestId = globalThis.crypto?.randomUUID?.();
    apiClient.get<Detail>(`${api}/${encodeURIComponent(reference)}`, {
      signal: controller.signal, timeout: requestTimeoutMs, headers: requestId ? { "x-request-id": requestId } : undefined,
    }).then(({ data }) => {
      if (!controller.signal.aborted) setResult({ reference, detail: data });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ reference, error: readError(error, "This request may have been reassigned or is unavailable. Refresh or open another assignment.", requestId) });
    });
    return () => controller.abort();
  }, [reference, refresh]);

  const selected = result?.reference === reference ? result : undefined;
  const selectedRow = selected?.detail ?? rows?.find(row => row.reference === reference);
  const groups: Record<Queue, RequestRow[]> = { new: [], working: [], outcomes: [] };
  let nextDeadline = Infinity;
  for (const row of rows ?? []) {
    groups[queueFor(row, queueTime)].push(row);
    const deadline = requestDeadline(row)?.at;
    if (deadline && deadline > queueTime) nextDeadline = Math.min(nextDeadline, deadline);
  }
  useEffect(() => {
    if (!Number.isFinite(nextDeadline)) return;
    const timer = window.setTimeout(() => setQueueTime(Date.now()), Math.max(0, nextDeadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [nextDeadline]);
  for (const key of ["new", "working"] as const) groups[key].sort((a, b) => (requestDeadline(a)?.at ?? Infinity) - (requestDeadline(b)?.at ?? Infinity));
  const activeQueue = queue ?? (selectedRow ? queueFor(selectedRow, queueTime) : queues.find(({ key }) => groups[key].length)?.key ?? "new");
  const visible = groups[activeQueue];

  return (
    <div className="space-y-4 text-[#152f2a]">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md bg-[#0d302a] px-3 py-2.5 text-white sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-white/10 text-emerald-200"><Handshake size={17} aria-hidden /></span>
          <div><h1 className="m-0 text-lg font-bold leading-tight tracking-tight">Hired events</h1><p className="m-0 mt-0.5 text-xs leading-snug text-emerald-50/85">Check venue availability and send clients a shortlist.</p></div>
        </div>
        <Link href={venueDirectory} className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-md border border-solid border-white/25 px-2.5 text-xs font-semibold text-white no-underline hover:bg-white/10 hover:text-white hover:no-underline"><MapPinned size={14} aria-hidden /> Approved venues <ArrowUpRight size={12} aria-hidden /></Link>
      </header>

      {/* Assignment switcher: queue pill, then one small chip per assignment. */}
      <section className="flex min-w-0 flex-wrap items-center gap-2.5 sm:flex-nowrap" aria-label="Event assignments">
        <div className="inline-flex shrink-0 gap-0.5 rounded-full bg-[#eef3f1] p-[3px]" role="group" aria-label="Assignment queue">
          {queues.map(({ key, label }) => {
            const on = activeQueue === key;
            const n = rows ? groups[key].length : null;
            return (
              <button key={key} type="button" aria-pressed={on} onClick={() => setQueue(key)}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-0 px-3 text-xs font-semibold [font-family:inherit] ${on ? "bg-white text-[#0d302a] shadow-sm" : "bg-transparent text-[#4b655e] hover:text-[#0d302a]"}`}>
                {label}{n !== null && <span className={`grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10.5px] tabular-nums ${n ? (on ? "bg-[#d9efe6] text-[#0b5a4f]" : "bg-white text-[#2e4a43]") : "text-[#8aa39b]"}`}>{n}</span>}
              </button>
            );
          })}
        </div>
        <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-0.5 [scrollbar-width:thin]">
          {listError ? <p role="alert" className="m-0 self-center break-words text-sm text-rose-800">{listError}</p>
            : !rows ? <p role="status" className="m-0 flex items-center gap-2 self-center text-sm text-[#4b655e]"><Loader2 size={15} className="animate-spin" aria-hidden /> Loading assignments</p>
            : !visible.length ? <p className="m-0 self-center text-[13px] text-[#6b827b]">{activeQueue === "new" ? "No new assignments." : activeQueue === "working" ? "Nothing in progress." : "No closed requests yet."}</p>
            : visible.map(row => <AssignmentChip key={row.reference} row={row} now={queueTime} selected={row.reference === reference} />)}
        </div>
        <button type="button" onClick={reload} disabled={loading} className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-md border border-solid border-[#dbe5e0] bg-white text-[#14564e] hover:bg-[#f0f6f3] disabled:opacity-50" aria-label="Refresh assignments"><RefreshCw size={15} className={loading ? "animate-spin" : undefined} aria-hidden /></button>
      </section>

      <div className="min-w-0">
        {!reference ? (
          <div className={`${panel} flex min-h-40 items-center gap-3 px-6`}><Inbox size={23} className="shrink-0 text-[#00645e]" aria-hidden /><div><h2 className="m-0 text-base font-bold">Pick an assignment above</h2><p className="m-0 mt-1 text-sm text-[#4b655e]">Open the client brief to see the next step.</p></div></div>
        ) : selected?.detail ? (
          <Assignment key={reference} request={selected.detail} reload={reload} />
        ) : (
          <p className={`${panel} m-0 break-words px-4 py-5 text-sm`} role={selected?.error ? "alert" : "status"}>{selected?.error ?? <span className="inline-flex items-center gap-2 text-[#4b655e]"><Loader2 size={15} className="animate-spin" aria-hidden />Opening assignment</span>}{selected?.error && <button type="button" className={`${secondary} ml-2`} onClick={reload}>Try again</button>}</p>
        )}
      </div>
    </div>
  );
}

function Assignment({ request, reload }: { request: Detail; reload: () => void }) {
  const [note, setNote] = useState("");
  const [attested, setAttested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [syncedVersion, setSyncedVersion] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const venueOptions = useRef<HTMLDetailsElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  const deadline = requestDeadline(request);
  const now = useRequestClock(deadline?.at ?? null);
  const status = statusAt(request, now);
  const schedule = `${date.formatRange(new Date(request.startsAt), new Date(request.endsAt))} EAT`;
  const event = eventName(request.eventType);
  const guests = `${request.people} ${request.seating === "STANDING" ? "standing" : "seated"}`;
  const canAct = isAssignable(status);
  const waitingForCallback = status === "OWNER_CONFIRMED" && !independentlyConfirmed(request);
  const recommendationOpen = Date.parse(request.startsAt) > now && ["WAITING_OWNER", "OWNER_CONFIRMED", "READY_TO_PAY", "DECLINED", "EXPIRED"].includes(status);
  const actionsLocked = busy || syncedVersion > request.version;
  const latestSent = request.events.find(entry => entry.action === "VENUES_RECOMMENDED");

  async function decide(action: Decision) {
    setBusy(true); setError(""); setNotice("");
    try {
      const { data } = await apiClient.post<{ version: number }>(`${api}/${encodeURIComponent(request.reference)}/decide`, {
        version: request.version, action, ...(action === "RECORD_CALL" ? { note, attested } : action === "APPROVE" ? { attested } : {}),
      });
      setSyncedVersion(data.version);
      setNote(""); setAttested(false);
      setNotice(action === "ACCEPT" ? "Assignment accepted." : action === "RECORD_CALL" ? "Owner call recorded." : "Availability approved.");
      reload();
    } catch (cause) {
      setError(message(cause, "Could not update this assignment."));
      if ((cause as { response?: { status?: number } }).response?.status === 409) reload();
    } finally { setBusy(false); }
  }

  const takingAssignment = canAct && !request.partnerAccepted;
  const step = takingAssignment ? "Take this request" : nextStep(request, status);
  let action: ReactNode;
  if (takingAssignment) {
    action = <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <p className="m-0 min-w-0 flex-[1_1_16rem] text-sm leading-snug text-[#475f57]">Check the date with the owner and suggest other venues if needed.</p>
      <button type="button" className={primary} disabled={actionsLocked} onClick={() => void decide("ACCEPT")}>Accept assignment <ArrowRight size={15} aria-hidden /></button>
    </div>;
  } else if (canAct && !waitingForCallback) {
    const recording = status === "WAITING_OWNER";
    action = <form className="m-0 space-y-3" onSubmit={e => { e.preventDefault(); void decide(recording ? "RECORD_CALL" : "APPROVE"); }}>
      {recording && <label className="block text-sm font-semibold" htmlFor="partner-event-call-note">Owner call notes<textarea id="partner-event-call-note" value={note} onChange={e => setNote(e.target.value)} rows={3} minLength={12} maxLength={500} required placeholder="Who confirmed, when you spoke, and the time they confirmed" className="mt-1 block box-border w-full resize-y rounded-md border border-solid border-[#bdd2ca] bg-white p-2.5 font-sans text-sm font-normal" /></label>}
      <ConsentCheck checked={attested} onChange={setAttested}>I checked the requested time, guest count and venue access with the owner.</ConsentCheck>
      <button className={primary} disabled={actionsLocked || !attested || (recording && note.trim().length < 12)}>{recording ? "Save owner confirmation" : "Approve availability"} <Check size={15} aria-hidden /></button>
    </form>;
  } else if (waitingForCallback) {
    action = <p className="m-0 text-sm text-[#475f57]">The owner can acknowledge the call in their workspace, or NoLSAF can verify it independently. You can approve availability after that check.</p>;
  } else if (recommendationOpen && ["DECLINED", "EXPIRED"].includes(status)) {
    action = <a href="#partner-venue-options" className={secondary} onClick={() => { if (venueOptions.current) venueOptions.current.open = true; }}>Find another venue <ArrowRight size={15} aria-hidden /></a>;
  }

  return (
    <article className="min-w-0 space-y-3">
      <section className={`${panel} overflow-hidden`} aria-label="Client brief">
        <header className="flex flex-wrap items-start gap-x-4 gap-y-3 px-4 pb-2 pt-4 sm:px-5">
          <div className="min-w-0 flex-[1_1_18rem]">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#47635b]"><span>{event}</span><StatusPill status={status} bookingStatus={request.bookingStatus} /></div>
            <h2 ref={heading} tabIndex={-1} className="m-0 mt-1.5 break-words text-xl font-bold leading-tight sm:text-2xl">{request.propertyTitle || "Event venue"}</h2>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-[#38584f]"><span className="inline-flex items-start gap-1.5"><CalendarClock size={15} className="mt-0.5 shrink-0 text-[#00645e]" aria-hidden />{schedule}</span><span className="inline-flex items-center gap-1.5"><UsersRound size={15} className="text-[#00645e]" aria-hidden />{guests}</span></div>
          </div>
          <div className="shrink-0 sm:text-right">
            <p className="m-0 text-xl font-bold tabular-nums leading-tight">{tsh(request.quote.total)}</p>
            <p className="m-0 mt-0.5 text-xs text-[#4b655e]">{request.quote.deposit > 0 ? `incl. ${tsh(request.quote.deposit)} refundable deposit` : "Client total"}</p>
          </div>
        </header>
        <JourneyTrack request={request} status={status} />
        <div className="flex flex-wrap gap-2 border-0 border-t border-solid border-[#e6eeea] bg-[#f7faf9] px-4 py-2.5 sm:px-5">
          <ContactChips label="Client" icon={UserRound} contact={request.clientContact} />
          <ContactChips label="Owner" icon={Building2} contact={request.ownerContact} />
        </div>
      </section>

      {inactive.includes(status) ? (
        <WhatHappened request={request} status={status} action={action} />
      ) : (
        <section className={`${panel} px-4 py-3 sm:px-5`} aria-label="Next step">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <div><p className="m-0 text-xs font-semibold text-[#00645e]">Next step</p><h3 className="m-0 mt-1 text-base font-bold">{step}</h3></div>
            {deadline && deadline.at > now && <span className="inline-flex items-center gap-1.5 rounded-md bg-[#eef5f1] px-2 py-1 text-xs font-medium text-[#22594d]"><Clock3 size={13} aria-hidden />{deadline.kind} <strong className="tabular-nums">{formatRequestCountdown(deadline.at - now)}</strong></span>}
          </div>
          {action && <div className="mt-2.5">{action}</div>}
          {notice && <p className="m-0 mt-2 text-sm text-[#00645e]" role="status">{notice}</p>}
          {error && <p className="m-0 mt-2 text-sm text-rose-800" role="alert">{error}</p>}
        </section>
      )}

      {request.terms && <VenueRules terms={request.terms} />}

      {recommendationOpen && <details ref={venueOptions} id="partner-venue-options" className={`${panel} scroll-mt-4`}>
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold sm:px-5">Find and recommend alternative venues</summary>
        <EventVenueRecommendations reference={request.reference} schedule={schedule} event={event} guests={`${guests} guests`} onSent={reload} embedded />
      </details>}
      {!!request.recommendations?.length && <div className="space-y-1">
        {latestSent && <p className="m-0 px-1 text-xs text-[#4b655e]">Sent {date.format(new Date(latestSent.createdAt))} EAT</p>}
        <ClientVenueRecommendations venues={request.recommendations} note={request.recommendationNote} forPartner />
      </div>}
      <p className="m-0 break-all px-1 text-xs text-[#4b655e]">Request <code>{request.reference}</code></p>
    </article>
  );
}

function VenueRules({ terms }: { terms: EventTerms }) {
  const hours = terms.earliestStart && terms.latestEnd ? `${terms.earliestStart} to ${endLabel(terms.earliestStart, terms.latestEnd)}` : null;
  const quietFrom = terms.noiseCutoff ? endLabel(terms.earliestStart, terms.noiseCutoff) : null;
  const groups = [
    { label: "Restricted", items: ALLOWED.filter(({ key }) => terms.allowed?.[key] === false), icon: CircleAlert, color: "text-amber-800" },
    { label: "Allowed", items: ALLOWED.filter(({ key }) => terms.allowed?.[key] === true), icon: Check, color: "text-[#00645e]" },
  ].filter(group => group.items.length);
  if (!hours && !quietFrom && !groups.length && !terms.permitNote) return null;

  return <details className={`${panel} @container group`}>
    <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-4 py-3 text-sm font-semibold hover:bg-[#f5f9f7] [&::-webkit-details-marker]:hidden">
      <ShieldCheck size={16} className="shrink-0 text-[#00645e]" aria-hidden />
      <span className="flex-1">Venue rules for this request</span>
      <ChevronDown size={16} className="shrink-0 text-[#4b655e] transition-transform group-open:rotate-180" aria-hidden />
    </summary>
    <div className="space-y-3 px-4 pb-3">
      {(hours || quietFrom) && <dl className="m-0 grid gap-x-4 gap-y-2 rounded-md bg-[#f5f9f7] px-3 py-2 @[24rem]:grid-cols-2">
        {hours && <div className="flex min-w-0 items-start gap-2">
          <Clock3 size={14} className="mt-0.5 shrink-0 text-[#00645e]" aria-hidden />
          <div><dt className="text-xs text-[#4b655e]">Event hours</dt><dd className="m-0 text-xs font-semibold tabular-nums">{hours} EAT</dd></div>
        </div>}
        {quietFrom && <div className="flex min-w-0 items-start gap-2">
          <VolumeX size={14} className="mt-0.5 shrink-0 text-[#00645e]" aria-hidden />
          <div><dt className="text-xs text-[#4b655e]">Quiet from</dt><dd className="m-0 text-xs font-semibold tabular-nums">{quietFrom} EAT</dd></div>
        </div>}
      </dl>}
      {groups.map(({ label, items, icon: Icon, color }) => <div key={label}>
        <h3 className={`m-0 flex items-center gap-1.5 text-xs font-semibold ${color}`}><Icon size={14} aria-hidden />{label}</h3>
        <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-1.5 p-0">
          {items.map(item => <li key={item.key} className="rounded border border-solid border-[#e1ebe6] px-2 py-1 text-xs text-[#38584f]">{item.label}</li>)}
        </ul>
      </div>)}
      {terms.permitNote && <p className="m-0 text-xs leading-snug text-[#4b655e]"><strong className="text-[#152f2a]">Permit note</strong> {terms.permitNote}</p>}
    </div>
  </details>;
}

/** Name chip plus a one-tap call chip; the number shows on hover and to screen readers. */
function ContactChips({ label, icon: Icon, contact }: { label: string; icon: typeof Phone; contact?: Contact }) {
  const phone = contact?.phone?.replace(/[^\d+]/g, "");
  const name = contact?.fullName || contact?.name || contact?.email || "Contact unavailable";
  return <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
    <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-solid border-[#dbe5e0] bg-white px-2.5 py-1 text-xs text-[#152f2a]"><Icon size={13} className="shrink-0 text-[#4b655e]" aria-hidden /><span className="text-[#4b655e]">{label}</span><span className="truncate font-semibold">{name}</span></span>
    {phone && <a href={`tel:${phone}`} title={contact?.phone} aria-label={`Call ${label.toLowerCase()} ${contact?.phone}`} className="inline-flex items-center gap-1 rounded-full bg-[#e3f3ec] px-2.5 py-1 text-xs font-semibold text-[#0b5a4f] no-underline hover:bg-[#d2ebe0] hover:no-underline"><Phone size={12} aria-hidden />Call {label.toLowerCase()}</a>}
  </span>;
}

const isBooked = (status: string, bookingStatus: string | null) => status === "BOOKED" || ["PAID", "CONFIRMED", "COMPLETED"].includes(bookingStatus ?? "");

function StatusPill({ status, bookingStatus }: { status: string; bookingStatus: string | null }) {
  const booked = isBooked(status, bookingStatus);
  const closed = inactive.includes(status) && !booked;
  const tone = booked ? "bg-[#e3f3ec] text-[#0b5a4f]" : closed ? "bg-[#eef1f0] text-[#5b6f69]" : "bg-amber-50 text-amber-800";
  const dot = booked ? "bg-emerald-500" : closed ? "bg-slate-400" : "bg-amber-500";
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 ${tone}`}><span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden />{statusLabel(bookingStatus ?? status)}</span>;
}

/** One small chip per assignment: date tile, venue, and a dot with the next step. */
function AssignmentChip({ row, now, selected }: { row: RequestRow; now: number; selected: boolean }) {
  const status = statusAt(row, now);
  const start = new Date(row.startsAt);
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric" }).format(start);
  const month = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", month: "short" }).format(start);
  const queue = queueFor(row, now);
  const booked = isBooked(status, row.bookingStatus);
  const deadline = requestDeadline(row);
  const left = queue !== "outcomes" && deadline && deadline.at > now ? formatRequestCountdown(deadline.at - now) : null;
  const tone = queue === "new" ? { tile: "bg-violet-50 text-violet-900", dot: "bg-violet-500", text: "text-violet-800" }
    : queue === "working" ? { tile: "bg-amber-50 text-amber-900", dot: "bg-amber-500", text: "text-amber-800" }
    : booked ? { tile: "bg-[#e3f3ec] text-[#0b5a4f]", dot: "bg-emerald-500", text: "text-[#0b5a4f]" }
    : { tile: "bg-[#eef1f0] text-[#2e4a43]", dot: "bg-slate-400", text: "text-[#5b6f69]" };
  const line = queue === "outcomes" ? statusLabel(row.bookingStatus ?? status) : nextStep(row, status);
  return (
    <Link href={`${href}?ref=${encodeURIComponent(row.reference)}`} scroll={false} aria-current={selected ? "true" : undefined}
      className={`inline-flex max-w-[16rem] shrink-0 items-center gap-2 rounded-[10px] border border-solid py-1.5 pl-1.5 pr-3 text-[#152f2a] no-underline hover:no-underline ${selected ? "border-[#0f7a6c] bg-[#f1f9f6] ring-1 ring-[#0f7a6c]/20" : "border-[#dbe5e0] bg-white hover:border-[#b9d0c7]"}`}>
      <span className={`grid w-8 shrink-0 place-items-center rounded-md py-0.5 leading-tight ${tone.tile}`}><span className="text-[13px] font-bold tabular-nums">{day}</span><span className="text-[9.5px] font-semibold">{month}</span></span>
      <span className="min-w-0">
        <span className="block truncate text-[12.5px] font-semibold">{row.propertyTitle || "Event venue"}</span>
        <span className={`flex items-center gap-1 truncate text-[11px] font-medium ${tone.text}`}><span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} aria-hidden /><span className="truncate">{line}{left ? ` · ${left}` : ""}</span></span>
      </span>
    </Link>
  );
}

/* ---------- where the request stands ---------- */

type Journey = { steps: { label: string; done: boolean }[]; stopAt: number | null; current: number | null };
const has = (request: Detail, ...actions: string[]) => request.events.some(e => actions.includes(e.action));
const PAST_OWNER = ["OWNER_CONFIRMED", "READY_TO_PAY", "PAYMENT_PENDING", "PAYMENT_REVIEW", "BOOKED"];
const PAST_APPROVAL = ["READY_TO_PAY", "PAYMENT_PENDING", "PAYMENT_REVIEW", "BOOKED"];

function journeyOf(request: Detail, status: string): Journey {
  const paid = isBooked(status, request.bookingStatus);
  const steps = [
    { label: "Assigned", done: true },
    { label: "Accepted", done: request.partnerAccepted || has(request, "ACCEPT") || paid },
    { label: "Owner check", done: PAST_OWNER.includes(status) || has(request, "CONFIRM", "RECORD_CALL", "VERIFY_CALL") || paid },
    { label: "Approved", done: PAST_APPROVAL.includes(status) || has(request, "APPROVE") || paid },
    { label: "Paid", done: paid },
  ];
  const first = steps.findIndex(s => !s.done);
  const closed = inactive.includes(status) && !paid;
  return { steps, stopAt: closed && first >= 0 ? first : null, current: !closed && first >= 0 ? first : null };
}

function JourneyTrack({ request, status }: { request: Detail; status: string }) {
  const { steps, stopAt, current } = journeyOf(request, status);
  return (
    <ol className="m-0 flex list-none items-start px-3 pb-3.5 pt-2 sm:px-5" aria-label="Request progress">
      {steps.map((s, i) => {
        const stopped = stopAt === i;
        const now = current === i;
        const after = (stopAt !== null && i > stopAt) || (current !== null && i > current);
        const dot = s.done ? "bg-[#0f8a6c] text-white" : stopped ? "bg-rose-50 text-rose-700 ring-1 ring-rose-400" : now ? "bg-amber-50 text-amber-800 ring-1 ring-amber-400" : "bg-[#eef1f0] text-[#8aa39b]";
        const lineDone = s.done && steps[i + 1]?.done;
        return (
          <li key={s.label} className="flex min-w-0 flex-1 items-start last:flex-none">
            <span className="flex w-14 shrink-0 flex-col items-center sm:w-20">
              <span className={`grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold ${dot}`}>
                {s.done ? <Check size={13} aria-hidden /> : stopped ? <TimerOff size={13} aria-hidden /> : now ? <Clock3 size={13} aria-hidden /> : i + 1}
              </span>
              <span className={`mt-1 text-center text-[10.5px] font-medium leading-tight sm:text-[11px] ${stopped ? "text-rose-700" : now ? "text-amber-800" : after ? "text-[#8aa39b]" : "text-[#38584f]"}`}>{s.label}</span>
            </span>
            {i < steps.length - 1 && <span className={`mt-3 h-0 min-w-2 flex-1 border-0 border-t-2 ${lineDone ? "border-solid border-[#0f8a6c]" : after || stopped || now ? "border-dotted border-[#c9d6d1]" : "border-solid border-[#b9c7c2]"}`} aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

const EVENT_LINE: Record<string, string> = {
  REQUESTED: "Client sent the request", ASSIGN: "NoLSAF assigned it to you", ACCEPT: "You accepted the assignment",
  CONFIRM: "Owner confirmed the date", RECORD_CALL: "Owner confirmation recorded", VERIFY_CALL: "NoLSAF verified the owner call",
  APPROVE: "Availability approved", DECLINE: "Owner declined", CANCEL: "Request cancelled", EXPIRED: "Request expired",
  OWNER_REMINDER: "Owner reminded", ESCALATED: "Escalated to NoLSAF", VENUES_RECOMMENDED: "Other venues sent to the client",
  PARTNER_REMINDER: "You were reminded", PARTNER_ESCALATED: "NoLSAF desk alerted to step in",
};
const STOP_WHY: Record<string, string> = {
  Accepted: "The assignment was not accepted in time.",
  "Owner check": "The owner did not confirm before the deadline.",
  Approved: "Availability was not approved in time.",
  Paid: "The client did not pay before the hold ended.",
};

/** Replaces the bare outcome card: why it ended, and the request's own timeline. */
function WhatHappened({ request, status, action }: { request: Detail; status: string; action: ReactNode }) {
  const { steps, stopAt } = journeyOf(request, status);
  const booked = isBooked(status, request.bookingStatus);
  const declined = request.events.find(e => e.action === "DECLINE");
  const declineReason = declined && declined.details && typeof declined.details === "object" && typeof (declined.details as { reason?: unknown }).reason === "string" ? (declined.details as { reason: string }).reason : null;
  const stopLabel = stopAt !== null ? steps[stopAt].label : null;
  const title = booked ? statusLabel(request.bookingStatus ?? status)
    : status === "DECLINED" ? "The owner declined"
    : status === "CANCELLED" ? "Request cancelled"
    : stopLabel ? `Expired at ${stopLabel.toLowerCase()}` : statusLabel(status);
  const why = booked ? "The client booked this venue." : status === "DECLINED" ? (declineReason || "The venue is not available for this request.") : status === "CANCELLED" ? "The request was closed before booking." : stopLabel ? STOP_WHY[stopLabel] : null;
  const timeline = request.events.filter(e => EVENT_LINE[e.action]).slice(0, 8);
  const Icon = booked ? CircleCheck : status === "EXPIRED" ? TimerOff : CircleX;
  return (
    <section className={`${panel} px-4 py-3.5 sm:px-5`} aria-label="What happened">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${booked ? "bg-[#e3f3ec] text-[#0b5a4f]" : "bg-[#eef1f0] text-[#5b6f69]"}`}><Icon size={17} aria-hidden /></span>
        <div className="min-w-0 flex-1"><h3 className="m-0 text-[15px] font-bold">{title}</h3>{why && <p className="m-0 mt-0.5 text-[12.5px] text-[#4b655e]">{why}</p>}</div>
        {action}
      </div>
      {timeline.length > 0 && <ol className="m-0 ml-4 mt-3 list-none border-0 border-l border-solid border-[#d5e0dc] p-0 pl-4">
        {timeline.map((e, i) => {
          const good = ["ACCEPT", "CONFIRM", "RECORD_CALL", "VERIFY_CALL", "APPROVE", "ASSIGN", "REQUESTED"].includes(e.action);
          return <li key={`${e.action}-${e.createdAt}-${i}`} className="relative pb-2.5 last:pb-0">
            <span className={`absolute -left-[20.5px] top-1.5 h-2 w-2 rounded-full ring-2 ring-white ${good ? "bg-[#0f8a6c]" : "bg-slate-400"}`} aria-hidden />
            <p className="m-0 text-[13px] text-[#152f2a]">{EVENT_LINE[e.action]}</p>
            <p className="m-0 text-[11.5px] tabular-nums text-[#6b827b]">{date.format(new Date(e.createdAt))} EAT</p>
          </li>;
        })}
      </ol>}
    </section>
  );
}
