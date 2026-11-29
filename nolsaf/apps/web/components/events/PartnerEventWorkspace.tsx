"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, CalendarClock, Check, ChevronDown, ChevronRight, CircleAlert, Clock3, Handshake, Inbox, Loader2, MapPinned, Phone, RefreshCw, ShieldCheck, UsersRound, VolumeX } from "lucide-react";
import apiClient from "@/lib/apiClient";
import ConsentCheck from "./ConsentCheck";
import EventVenueRecommendations, { ClientVenueRecommendations, type RecommendedVenue } from "./EventVenueRecommendations";
import { ALLOWED, endLabel, EVENT_TYPES, tsh, type EventTerms } from "./eventHireTypes";
import { formatRequestCountdown, requestDeadline, useRequestClock } from "./eventRequestTiming";

const href = "/sales/event-requests";
const api = "/api/sales/event-requests";
const requestTimeoutMs = 20_000;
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
  events: { action: string; createdAt: string }[];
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

  useEffect(() => {
    window.addEventListener("sales-notification-arrived", reload);
    window.addEventListener("focus", reload);
    return () => {
      window.removeEventListener("sales-notification-arrived", reload);
      window.removeEventListener("focus", reload);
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
      if (!controller.signal.aborted) { loaded = true; setRows(data.requests); setQueueTime(Date.now()); setListError(""); }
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

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(17rem,0.72fr)_minmax(0,1.6fr)]">
        <section className={`${panel} ${reference ? "hidden lg:block" : ""}`} aria-label="Event assignments">
          <div className="flex items-center justify-between gap-2 px-4 py-3">
            <h2 className="m-0 text-base font-bold">Your assignments</h2>
            <button type="button" onClick={reload} disabled={loading} className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-solid border-[#dbe5e0] bg-white text-[#14564e] hover:bg-[#f0f6f3] disabled:opacity-50" aria-label="Refresh assignments"><RefreshCw size={15} className={loading ? "animate-spin" : undefined} aria-hidden /></button>
          </div>
          <div className="grid grid-cols-3 border-0 border-y border-solid border-[#dbe5e0] bg-[#f7f9f8] px-2" role="group" aria-label="Assignment queue">
            {queues.map(({ key, label }) => (
              <button key={key} type="button" aria-pressed={activeQueue === key} onClick={() => setQueue(key)} className={`flex min-h-12 flex-col items-center justify-center gap-0.5 border-0 border-b-2 border-solid bg-transparent px-1 py-1.5 text-center text-xs font-semibold ${activeQueue === key ? "border-[#007166] text-[#005a50]" : "border-transparent text-[#4b655e] hover:text-[#005a50]"}`}>
                {label}{rows && <span className="text-xs tabular-nums">{groups[key].length}</span>}
              </button>
            ))}
          </div>
          {listError && <p role="alert" className="m-0 break-words px-4 py-3 text-sm text-rose-800">{listError}</p>}
          {!rows && !listError && <p role="status" className="m-0 flex items-center gap-2 px-4 py-5 text-sm text-[#4b655e]"><Loader2 size={15} className="animate-spin" aria-hidden /> Loading assignments</p>}
          {rows && !listError && !visible.length && <p className="m-0 px-4 py-5 text-sm text-[#4b655e]">{activeQueue === "new" ? "New assignments will appear here." : activeQueue === "working" ? "Requests you’re coordinating will appear here." : "No completed or closed requests yet."}</p>}
          <ul className="m-0 list-none divide-y divide-[#e8eeeb] p-0 lg:max-h-[min(56vh,36rem)] lg:overflow-y-auto">
            {visible.map(row => (
              <li key={row.reference}>
                <Link href={`${href}?ref=${encodeURIComponent(row.reference)}`} scroll={false} aria-current={row.reference === reference ? "true" : undefined} className={`flex min-w-0 items-center gap-3 border-0 border-l-2 border-solid px-3 py-3 text-[#152f2a] no-underline hover:bg-[#edf6f3] hover:no-underline ${row.reference === reference ? "border-[#007166] bg-[#edf6f3]" : "border-transparent"}`}>
                  <div className="min-w-0 flex-1"><span className="block break-words text-sm font-semibold">{row.propertyTitle || "Event venue"}</span><span className="mt-0.5 block text-xs text-[#4b655e]">{eventName(row.eventType)} · {date.format(new Date(row.startsAt))} EAT</span><span className="mt-1 block text-xs font-semibold text-[#00645e]">{nextStep(row, statusAt(row, queueTime))}</span></div>
                  <ChevronRight size={16} className="shrink-0 text-[#55756b]" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <div className="min-w-0">
          {reference && <Link href={href} scroll={false} className={`${secondary} mb-3 lg:hidden`}><ArrowLeft size={15} aria-hidden /> Assignments</Link>}
          {!reference ? (
            <div className={`${panel} hidden min-h-52 items-center gap-3 px-6 lg:flex`}><Inbox size={23} className="shrink-0 text-[#00645e]" aria-hidden /><div><h2 className="m-0 text-base font-bold">Select an assignment</h2><p className="m-0 mt-1 text-sm text-[#4b655e]">Open the client brief to see the next step.</p></div></div>
          ) : selected?.detail ? (
            <Assignment key={reference} request={selected.detail} reload={reload} />
          ) : (
            <p className={`${panel} m-0 break-words px-4 py-5 text-sm`} role={selected?.error ? "alert" : "status"}>{selected?.error ?? "Opening assignment…"}{selected?.error && <button type="button" className={`${secondary} ml-2`} onClick={reload}>Try again</button>}</p>
          )}
        </div>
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
      <section className={`${panel} @container overflow-hidden`} aria-label="Client brief">
        <header className="px-4 py-4 sm:px-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-[#47635b]"><span>{event}</span><span className="rounded bg-[#eaf4ef] px-2 py-1 text-[#12584d]">{statusLabel(request.bookingStatus ?? status)}</span></div>
          <h2 ref={heading} tabIndex={-1} className="m-0 mt-2 break-words text-xl font-bold leading-tight sm:text-2xl">{request.propertyTitle || "Event venue"}</h2>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm text-[#38584f]"><span className="inline-flex items-start gap-1.5"><CalendarClock size={16} className="mt-0.5 shrink-0 text-[#00645e]" aria-hidden />{schedule}</span><span className="inline-flex items-center gap-1.5"><UsersRound size={16} className="text-[#00645e]" aria-hidden />{guests}</span></div>
        </header>
        <div className="mx-3 mb-3 grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-md bg-[#f5f9f7] px-3 py-3 text-sm @[32rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.15fr)]">
          <ContactInfo label="Client" contact={request.clientContact} />
          <ContactInfo label="Venue owner" contact={request.ownerContact} />
          <div className="col-span-2 min-w-0 border-0 border-t border-solid border-[#dbe5e0] pt-2 @[32rem]:col-span-1 @[32rem]:border-l @[32rem]:border-t-0 @[32rem]:pl-3 @[32rem]:pt-0">
            <p className="m-0 text-xs font-semibold text-[#4b655e]">Client total</p>
            <p className="m-0 mt-0.5 font-bold tabular-nums">{tsh(request.quote.total)}</p>
            {request.quote.deposit > 0 && <p className="m-0 mt-0.5 text-xs leading-snug text-[#475f57]">Includes {tsh(request.quote.deposit)} refundable deposit</p>}
          </div>
        </div>
      </section>

      <section className={`${panel} px-4 py-3 sm:px-5`} aria-label="Next step">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div><p className="m-0 text-xs font-semibold text-[#00645e]">{inactive.includes(status) ? "Outcome" : "Next step"}</p><h3 className="m-0 mt-1 text-base font-bold">{step}</h3></div>
          {deadline && deadline.at > now && <span className="inline-flex items-center gap-1.5 rounded-md bg-[#eef5f1] px-2 py-1 text-xs font-medium text-[#22594d]"><Clock3 size={13} aria-hidden />{deadline.kind} <strong className="tabular-nums">{formatRequestCountdown(deadline.at - now)}</strong></span>}
        </div>
        {action && <div className="mt-2.5">{action}</div>}
        {notice && <p className="m-0 mt-2 text-sm text-[#00645e]" role="status">{notice}</p>}
        {error && <p className="m-0 mt-2 text-sm text-rose-800" role="alert">{error}</p>}
      </section>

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
  const hours = terms.earliestStart && terms.latestEnd ? `${terms.earliestStart}–${endLabel(terms.earliestStart, terms.latestEnd)}` : null;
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

function ContactInfo({ label, contact }: { label: string; contact?: Contact }) {
  const phone = contact?.phone?.replace(/[^\d+]/g, "");
  return <div className="min-w-0">
    <p className="m-0 text-xs font-semibold text-[#4b655e]">{label}</p>
    <p className="m-0 mt-0.5 break-words font-semibold">{contact?.fullName || contact?.name || contact?.email || "Contact unavailable"}</p>
    {phone && <a href={`tel:${phone}`} className="mt-0.5 inline-flex max-w-full items-center gap-1 text-xs font-semibold text-[#00645e] underline-offset-2"><Phone size={12} className="shrink-0" aria-hidden /><span className="min-w-0 break-all tabular-nums">{contact?.phone}</span></a>}
  </div>;
}
