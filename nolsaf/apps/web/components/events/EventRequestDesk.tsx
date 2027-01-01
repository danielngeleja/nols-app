"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { noteAct } from "@/lib/visitSteps";
import { Dialog, DialogDescription, DialogPanel, DialogTitle } from "@headlessui/react";
import Link from "next/link";
import { ArrowRight, CalendarClock, Check, ChevronDown, Clock3, CreditCard, Handshake, RefreshCw, ShieldCheck, UsersRound } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useSocket } from "@/hooks/useSocket";
import { Lead } from "@/components/account-security/parts";
import MoneyLine from "@/components/owner-payouts/MoneyLine";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import PageProblem from "@/components/ui/PageProblem";
import { briefOf, OWNER_STOPS, OwnerRequestBody, OwnerRequestRow, ownerMustAnswer, ownerStop, slotOf, type OwnerStop } from "./OwnerRequest";
import hired from "./hired-events.module.css";
import DateTimeField from "@/components/ui/DateTimeField";
import EventVenueRecommendations, { ClientVenueRecommendations, type RecommendedVenue } from "./EventVenueRecommendations";
import { ALLOWED, endLabel, EVENT_TYPES, tsh, type EventTerms } from "./eventHireTypes";
import { formatRequestCountdown, requestDeadline, useRequestClock } from "./eventRequestTiming";
import s from "./event-request-desk.module.css";

type Audience = "customer" | "owner" | "sales" | "admin";
export type RequestRow = {
  reference: string; version: number; status: string; propertyTitle?: string;
  startsAt: string; endsAt: string; people: number; eventType: string;
  assisted: boolean; partnerAssigned: boolean; partnerApprovedAt?: string | null; confirmationVia?: string;
  canPay?: boolean;
  hasVenueRecommendations?: boolean;
  terms?: EventTerms;
  expiresAt?: string; holdExpiresAt?: string; needsAssistance: boolean;
  quote: { total: number; deposit: number; cleaningFee: number; clientFee: number; ownerReceives: number };
};
const label: Record<string, string> = { WAITING_OWNER: "Awaiting owner", OWNER_CONFIRMED: "Partner check pending", READY_TO_PAY: "Availability confirmed", DECLINED: "Declined", CANCELLED: "Cancelled", EXPIRED: "Expired", BOOKED: "Booking confirmed", PAYMENT_PENDING: "Payment pending", PAYMENT_REVIEW: "Payment under review" };
const when = (v: string) => new Date(v).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const eventSchedule = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", year: "numeric",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const eventDay = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", year: "numeric" });
const eventTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const requestActivity: Record<string, { title: string; actor?: string }> = {
  REQUESTED: { title: "Date request submitted", actor: "Client" },
  CONFIRM: { title: "Availability confirmed", actor: "Venue owner" },
  DECLINE: { title: "Requested time declined", actor: "Venue owner" },
  CANCEL: { title: "Request cancelled", actor: "Client" },
  ASSIGN: { title: "Sales partner assigned", actor: "NoLSAF team" },
  ACCEPT: { title: "Sales partner took the request", actor: "Sales partner" },
  VENUES_RECOMMENDED: { title: "Venue recommendations sent", actor: "Sales partner" },
  RECORD_CALL: { title: "Owner call recorded", actor: "Sales partner" },
  VERIFY_CALL: { title: "Owner callback verified", actor: "NoLSAF team" },
  APPROVE: { title: "Availability check approved", actor: "Sales partner" },
  OWNER_REMINDER: { title: "Reminder sent to venue owner", actor: "NoLSAF" },
  ESCALATED: { title: "Request escalated for follow-up", actor: "NoLSAF" },
  EXPIRED: { title: "Request expired" },
  CHECKOUT_STARTED: { title: "Checkout opened", actor: "Client" },
  BOOKING_CONFIRMED: { title: "Booking confirmed after payment", actor: "NoLSAF" },
  LATE_PAYMENT_REVIEW: { title: "Payment sent for review" },
  EXTRA_PAYMENT_REVIEW: { title: "Additional payment sent for review" },
  PAYMENT_DECLINED: { title: "Payment declined" },
  CHECKOUT_EXPIRED: { title: "Checkout expired" },
};
const field = "min-h-10 w-full rounded-lg border border-solid border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";
const button = "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-solid border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50";
const primary = `${button} !border-[#02665e] !bg-[#02665e] !text-white`;
const errorText = (e: any) => e?.response?.status === 404 ? "Event requests are not available for this account yet." : e?.response?.data?.error || "Could not complete that action. Please try again.";

const decisionCopy = {
  CONFIRM: { title: "Confirm this time?", detail: "This tells NoLSAF the venue is available and places a temporary hold on the time.", button: "Confirm availability" },
  DECLINE: { title: "Decline this time?", detail: "This closes the request and releases any hold on the time.", button: "Decline request" },
  CANCEL: { title: "Cancel this request?", detail: "This closes your request and releases any hold on the time.", button: "Cancel request" },
};
type ReviewedDecision = keyof typeof decisionCopy;

function requestNext(row: RequestRow) {
  if (row.status === "WAITING_OWNER") return row.needsAssistance ? "NoLSAF is following up on availability." : "The venue owner is checking availability.";
  if (row.status === "OWNER_CONFIRMED") return "The owner confirmed. NoLSAF is completing the availability check.";
  if (row.status === "READY_TO_PAY") return row.canPay ? "Review the venue rules and pay to confirm your booking." : "Online checkout is currently unavailable for this request.";
  if (row.status === "PAYMENT_PENDING") return "NoLSAF is checking your payment.";
  return "";
}

function customerRequestStatus(row: RequestRow) {
  if (row.status !== "OWNER_CONFIRMED") return label[row.status] || row.status;
  if (row.confirmationVia === "PARTNER_CALL") return "Owner callback verification pending";
  return row.partnerAssigned ? "Partner approval pending" : "Waiting for a sales partner";
}

function customerPartnerStatus(row: RequestRow) {
  if (row.partnerApprovedAt) return "Availability approved by your sales partner";
  if (row.partnerAssigned) return "Sales partner assigned";
  return row.assisted ? "Sales partner assistance requested" : "";
}

const ownerDecisionPending = ownerMustAnswer;

function RequestOverview({ row, owner, ownerAction, hold }: {
  row: RequestRow; owner: boolean; ownerAction?: ReactNode; hold?: ReactNode;
}) {
  const { terms, quote } = row;
  const allowed = terms ? ALLOWED.filter(rule => terms.allowed[rule.key]) : [];
  const next = !owner && row.status === "OWNER_CONFIRMED" && row.confirmationVia === "PARTNER_CALL"
    ? "Your sales partner recorded the call. The venue owner or NoLSAF still needs to verify it."
    : requestNext(row);
  const partner = owner && row.partnerApprovedAt ? "" : customerPartnerStatus(row);
  return <div className={s.overview}>
    <div className={s.journey}>
      <ol className={s.timeline} aria-label="Request progress">
        <li><span className={s.completeMarker}><Check size={13} aria-hidden /></span><strong>Request sent</strong></li>
        <li aria-current="step"><span className={s.currentMarker}><Clock3 size={14} aria-hidden /></span>
          <div>
            {ownerAction || <><strong>{owner ? label[row.status] || row.status : customerRequestStatus(row)}</strong>{next && <p>{next}</p>}</>}
            {partner && <p className={s.partner}>{row.partnerApprovedAt ? <Check size={15} aria-hidden /> : <Handshake size={15} aria-hidden />}{partner}</p>}
            {hold}
          </div>
        </li>
      </ol>
      {terms && <details className={s.rules}>
        <summary><ShieldCheck size={17} aria-hidden />Venue rules<ChevronDown size={15} aria-hidden /></summary>
        {terms.description && <p>{terms.description}</p>}
        {(terms.earliestStart && terms.latestEnd || terms.noiseCutoff) && <dl>
          {terms.earliestStart && terms.latestEnd && <div><dt>Event hours</dt><dd>{terms.earliestStart} to {endLabel(terms.earliestStart, terms.latestEnd)} EAT</dd></div>}
          {terms.noiseCutoff && <div><dt>Noise cutoff</dt><dd>{terms.noiseCutoff} EAT</dd></div>}
        </dl>}
        {allowed.length ? <ul aria-label="Allowed activities">{allowed.map(rule => <li key={rule.key}>{rule.label}</li>)}</ul>
          : <p>Only activities agreed in the approved venue rules are allowed.</p>}
      </details>}
    </div>
    <div className={s.quote}>
      <h3>Price breakdown</h3>
      <dl>
        <div><dt>Venue hire</dt><dd>{tsh(quote.total - quote.deposit - quote.cleaningFee)}</dd></div>
        {quote.cleaningFee > 0 && <div><dt>Cleaning</dt><dd>{tsh(quote.cleaningFee)}</dd></div>}
        {quote.deposit > 0 && <div><dt>Refundable deposit</dt><dd>{tsh(quote.deposit)}</dd></div>}
        <div className={s.quoteTotal}><dt>Total at checkout</dt><dd>{tsh(quote.total)}</dd></div>
        {owner && <div><dt>Your venue earnings</dt><dd>{tsh(quote.ownerReceives)}</dd></div>}
      </dl>
    </div>
  </div>;
}

export default function EventRequestDesk({ audience, propertyId, embedded = false, paymentsEnabled = false, requestRef, show, onRows }: {
  audience: Audience; propertyId?: number; embedded?: boolean; paymentsEnabled?: boolean; requestRef?: string;
  /** Which rows to list, when the page around this one sorts them. */
  show?: (row: RequestRow) => boolean;
  /** Hands every row to the page around this one; null when they did not load. */
  onRows?: (rows: RequestRow[] | null) => void;
}) {
  const base = `/api/${audience}/event-requests`;
  const isCustomer = audience === "customer";
  const isOwner = audience === "owner";
  const isSales = audience === "sales";
  const styled = isCustomer || isOwner || isSales;
  const trackedRef = styled && requestRef && /^er_[A-Za-z0-9_-]{32}$/.test(requestRef) ? requestRef : undefined;
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [unread, setUnread] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [opened, setSelected] = useState<RequestRow | null>(null);
  const listedSelection = opened && rows.find(row => row.reference === opened.reference);
  const selected = listedSelection && opened && listedSelection.version >= opened.version ? listedSelection : opened;
  const deadline = selected ? requestDeadline(selected) : null;
  const now = useRequestClock(deadline?.at ?? null);
  const expiredWhileOpen = deadline !== null && now >= deadline.at;
  const [pendingDecision, setPendingDecision] = useState<{ action: ReviewedDecision; reference: string; reason: string; termsAccepted: boolean } | null>(null);
  const [detail, setDetail] = useState<{
    ownerContact?: { name: string; phone?: string }; clientContact?: { name?: string; fullName?: string; phone?: string; email?: string };
    partnerAccepted?: boolean; recommendations?: RecommendedVenue[]; recommendationNote?: string;
    events: { action: string; createdAt: string; details?: { note?: string } }[];
  } | null>(null);
  const selectedHeading = useRef<HTMLHeadingElement>(null);
  const selectedReference = selected?.reference;
  useEffect(() => {
    if (styled && selectedReference && !loading) selectedHeading.current?.focus();
  }, [styled, loading, selectedReference]);
  const [note, setNote] = useState("");
  const [attested, setAttested] = useState(false);
  const [quoteAccepted, setQuoteAccepted] = useState(false);
  const [checkoutFocus, setCheckoutFocus] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<{ message: string; verifyPhone: boolean } | null>(null);
  const checkoutHeading = useRef<HTMLHeadingElement>(null);
  const checkoutReady = Boolean(isCustomer && selected?.canPay && !expiredWhileOpen);
  useEffect(() => {
    if (checkoutFocus && checkoutFocus === selectedReference && checkoutReady) {
      checkoutHeading.current?.focus();
      setCheckoutFocus(null);
    }
  }, [checkoutFocus, checkoutReady, selectedReference]);
  const [partner, setPartner] = useState("");
  const [partners, setPartners] = useState<{ id: number; name: string; agentCode: string }[]>([]);
  // The owner's requests stand on a line of stops; the clock runs for the first answer that is due.
  const [stop, setStop] = useState<OwnerStop | "all" | null>(null);
  const dueNext = isOwner ? rows.filter(row => ownerDecisionPending(row) && (requestDeadline(row)?.at ?? 0) > Date.now()).sort((a, b) => requestDeadline(a)!.at - requestDeadline(b)!.at)[0] : undefined;
  const ownerNow = useRequestClock(dueNext ? requestDeadline(dueNext)!.at : null);
  const latestLoad = useRef(0);
  const load = useCallback(async () => {
    const sequence = ++latestLoad.current;
    try {
      const response = await apiClient.get<{ requests: RequestRow[] }>(base, { params: propertyId ? { propertyId } : undefined });
      if (sequence !== latestLoad.current) return;
      setRows(response.data.requests);
      setUnread(false);
      setError("");
    } catch (e) { if (sequence === latestLoad.current) { setUnread(true); setError(errorText(e)); } }
    finally { if (sequence === latestLoad.current) setLoading(false); }
  }, [base, propertyId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!loading) onRows?.(unread && !rows.length ? null : rows); }, [loading, onRows, rows, unread]);
  useEffect(() => {
    const refresh = () => { void load(); };
    window.addEventListener("event-hire-refresh", refresh);
    if (isCustomer || isOwner) window.addEventListener("focus", refresh);
    if (isOwner) window.addEventListener("nols:owner-notification-arrived", refresh);
    return () => {
      window.removeEventListener("event-hire-refresh", refresh);
      if (isCustomer || isOwner) window.removeEventListener("focus", refresh);
      if (isOwner) window.removeEventListener("nols:owner-notification-arrived", refresh);
    };
  }, [isCustomer, isOwner, load]);
  const { socket } = useSocket(undefined, { enabled: isCustomer, joinDriverRoom: false });
  useEffect(() => {
    if (!socket) return;
    const onConnect = () => { void load(); };
    const onNotice = (notice?: { notificationKind?: string }) => {
      if (notice?.notificationKind === "event_hire_request" || notice?.notificationKind === "event_hire_booking") void load();
    };
    socket.on("connect", onConnect);
    socket.on("notification:new", onNotice);
    return () => {
      socket.off("connect", onConnect);
      socket.off("notification:new", onNotice);
    };
  }, [socket, load]);
  useEffect(() => {
    if (audience !== "admin") return;
    void apiClient.get(`${base}/assignment/partners`).then(r => setPartners(r.data.partners)).catch(() => setPartners([]));
  }, [audience, base]);
  const open = useCallback(async (reference: string) => {
    setBusy(reference); setError(""); setNote(""); setAttested(false); setQuoteAccepted(false); setCheckoutError(null); setPartner("");
    try {
      const r = await apiClient.get(`${base}/${encodeURIComponent(reference)}`);
      setSelected(r.data); setDetail(r.data);
      setRows(current => current.map(row => row.reference === reference && row.version <= r.data.version ? { ...row, ...r.data } : row));
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(""); }
  }, [base]);
  useEffect(() => {
    if (trackedRef) void open(trackedRef);
  }, [trackedRef, open]);
  const needsFreshActivity = Boolean(opened && listedSelection && listedSelection.version > opened.version);
  useEffect(() => {
    if (!selectedReference || !needsFreshActivity) return;
    const controller = new AbortController();
    void apiClient.get(`${base}/${encodeURIComponent(selectedReference)}`, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) { setSelected(data); setDetail(data); }
    }).catch(() => { /* The latest list status remains visible if history is temporarily unavailable. */ });
    return () => controller.abort();
  }, [base, needsFreshActivity, selectedReference, listedSelection?.version]);
  const decide = async (action: string, options?: { reason?: string; termsAccepted?: boolean }) => {
    if (!selected) return;
    setBusy(selected.reference); setError(""); setNotice("");
    try {
      await apiClient.post(`${base}/${selected.reference}/decide`, { version: selected.version, action,
        ...(["RECORD_CALL", "VERIFY_CALL"].includes(action) ? { note, attested } : {}),
        ...(action === "APPROVE" ? { attested } : {}),
        ...(action === "ASSIGN" ? { partnerId: Number(partner) } : {}),
        ...(action === "DECLINE" ? { reason: options?.reason } : {}),
        ...(action === "CONFIRM" ? { termsAccepted: options?.termsAccepted } : {}) });
      if (isSales) await open(selected.reference);
      else { setSelected(null); setDetail(null); }
      setNotice(action === "ACCEPT" ? "Request accepted." : isOwner && action === "CONFIRM" ? "Availability confirmed." : isOwner && action === "DECLINE" ? "Requested time declined." : "Request updated.");
      await load();
    } catch (e) {
      await load();
      setError(errorText(e));
    }
    finally { setBusy(""); }
  };
  const active = !expiredWhileOpen && selected && ["WAITING_OWNER", "OWNER_CONFIRMED", "READY_TO_PAY"].includes(selected.status);
  const needsOwnerDecision = !expiredWhileOpen && isOwner && selected && ownerDecisionPending(selected);
  const reviewedAction = active && pendingDecision?.reference === selected.reference ? pendingDecision.action : undefined;
  const confirmation = reviewedAction ? decisionCopy[reviewedAction] : undefined;
  const reviewDecision = (action: ReviewedDecision) => {
    if (selected && !busy) setPendingDecision({ action, reference: selected.reference, reason: "", termsAccepted: false });
  };
  const declineReason = pendingDecision?.reason.trim() ?? "";
  const termsAccepted = pendingDecision?.termsAccepted ?? false;
  const canSubmitDecision = !busy && (reviewedAction !== "DECLINE" || Boolean(declineReason)) && (reviewedAction !== "CONFIRM" || termsAccepted);
  const ownerAction = needsOwnerDecision && <div className={hired.ask}>
    <h3>{selected.confirmationVia === "PARTNER_CALL" ? "Did you agree this with the sales partner?" : "Can you host this event?"}</h3>
    <p>{briefOf(selected)}, {slotOf(selected)}. Guests need the venue for the full time. Your yes holds the time for the client for a short while.</p>
    <div>
      <button type="button" className={pay.go} disabled={Boolean(busy)} onClick={() => reviewDecision("CONFIRM")}><Check aria-hidden />Confirm this time</button>
      <button type="button" className={pay.ghost} disabled={Boolean(busy)} onClick={() => reviewDecision("DECLINE")}>Decline</button>
    </div>
    {error && <p role="alert" className={hired.bad}>{error}</p>}
  </div>;
  const selectedInList = selected && rows.some(row => row.reference === selected.reference);
  const close = () => { setSelected(null); setDetail(null); setCheckoutFocus(null); };
  const reviewCheckout = (reference: string) => {
    setCheckoutFocus(reference);
    if (selectedReference !== reference) void open(reference);
  };
  const startCheckout = async () => {
    if (!selected || !checkoutReady || !quoteAccepted || busy) return;
    setBusy(selected.reference);
    setCheckoutError(null);
    noteAct("PAY", "Event venue");
    noteAct("TRY");
    try {
      const { data } = await apiClient.post<{ checkoutUrl: string }>("/api/customer/event-hire/checkout", { requestRef: selected.reference, consent: true });
      const url = new URL(data.checkoutUrl);
      if (url.protocol !== "https:") throw new Error("Invalid payment URL");
      window.location.assign(url.toString());
    } catch (cause) {
      const code = (cause as { response?: { data?: { code?: string } } }).response?.data?.code;
      noteAct("TROUBLE", "NOT_SENT");
      setCheckoutError({ message: errorText(cause), verifyPhone: code === "PHONE_REQUIRED" });
      void load();
    } finally { setBusy(""); }
  };
  const activity = <ol className={s.activity}>{detail?.events.map((e, i) => {
    const entry = requestActivity[e.action];
    const humanAction = e.action.toLowerCase().replace(/_/g, " ");
    const title = entry?.title || humanAction.charAt(0).toUpperCase() + humanAction.slice(1);
    return <li key={`${e.createdAt}-${i}`}>
      <strong className={s.activityTitle}>{title}</strong>
      <p className={s.activityMeta}>
        {entry?.actor && <><span>{entry.actor}</span><span aria-hidden="true">·</span></>}
        <time dateTime={e.createdAt}>{when(e.createdAt)} EAT</time>
      </p>
      {e.details?.note && <p className={s.activityNote}>{e.details.note}</p>}
    </li>;
  })}</ol>;
  const selectedPanel = selected && <section id={`event-request-details-${selected.reference}`} aria-label="Selected event request" className={styled ? s.detail : "rounded-xl border border-solid border-teal-200 bg-[#f7fbfa] p-4"}>
      <div className="flex justify-between gap-3">
        <h2 ref={selectedHeading} tabIndex={-1} className="m-0 text-base font-semibold">
          {styled && selectedInList ? "Request details" : `${selected.propertyTitle || "Event request"} · ${expiredWhileOpen ? "Expired" : label[selected.status] || selected.status}`}
        </h2>
        {(!styled || !selectedInList) && <button className={button} onClick={close}>Close</button>}
      </div>
      {styled ? <>
        {!selectedInList && <p className={s.reference}>{eventSchedule.formatRange(new Date(selected.startsAt), new Date(selected.endsAt))} EAT</p>}
        <RequestOverview row={expiredWhileOpen ? { ...selected, status: "EXPIRED" } : selected} owner={isOwner} ownerAction={ownerAction}
          hold={!expiredWhileOpen && deadline && deadline.kind !== "Request window" ? <p className={s.holdCountdown}>
            <span>{deadline.kind} ends {when(new Date(deadline.at).toISOString())} EAT</span>
            <strong role="timer">{formatRequestCountdown(deadline.at - now)} remaining</strong>
          </p> : undefined} />
      </> : <>
        <p className="text-sm">{when(selected.startsAt)} to {when(selected.endsAt)} · {selected.people} guests</p>
        <p className="text-sm">Estimated total {tsh(selected.quote.total)} · refundable deposit {tsh(selected.quote.deposit)} · cleaning {tsh(selected.quote.cleaningFee)}.</p>
      </>}
      {!styled && selected.terms&&<details className="mb-3 rounded-lg border border-solid border-slate-200 bg-white p-3 text-sm"><summary className="cursor-pointer font-semibold">Approved venue rules</summary><p>{selected.terms.description}</p><p>Event hours: {selected.terms.earliestStart}–{selected.terms.latestEnd}. Noise cutoff: {selected.terms.noiseCutoff}.</p><p>Allowed: {Object.entries(selected.terms.allowed).filter(([,allowed])=>allowed).map(([key])=>key.replace(/([A-Z])/g," $1").toLowerCase()).join(", ")||"Only activities explicitly agreed in the approved venue rules"}.</p></details>}
      {checkoutReady && <section className={s.checkoutReview} aria-labelledby="event-checkout-heading">
        <header>
          <CreditCard size={19} aria-hidden />
          <div><h3 id="event-checkout-heading" ref={checkoutHeading} tabIndex={-1}>Review and pay</h3><p>Pay by card. Your booking is confirmed once NoLSAF verifies payment.</p></div>
        </header>
        <div className={s.checkoutReviewBody}>
          <p>Checkout holds the slot for up to 20 minutes, subject to the time remaining on your hold.</p>
          {selected.quote.deposit > 0 && <p>NoLSAF holds the refundable deposit separately. The owner has 48 hours after the event to report damage, and you have 48 hours to respond. NoLSAF reviews claims and refund requests before deciding.</p>}
          <div className={s.confirmationTerms}>
            <label className={s.confirmationTermsLabel}>
              <input type="checkbox" checked={quoteAccepted} onChange={event => setQuoteAccepted(event.target.checked)} />
              <span className={s.confirmationTermsBox} aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
              <span>I accept this quote, the approved venue rules, and the deposit and review conditions.</span>
            </label>
          </div>
          <button type="button" className={s.checkoutPrimary} disabled={!quoteAccepted || Boolean(busy)} onClick={() => void startCheckout()}>
            {busy === selected.reference ? "Opening checkout…" : `Continue to card payment · ${tsh(selected.quote.total)}`} <ArrowRight size={15} aria-hidden />
          </button>
        </div>
      </section>}
      {checkoutError && <p role="alert" className={s.decisionError}>{checkoutError.message}{checkoutError.verifyPhone && <> <Link href="/account/security">Open Account security</Link></>}</p>}
      {detail?.ownerContact && <p className="text-sm">Owner contact: {detail.ownerContact.name} · {detail.ownerContact.phone || "Phone unavailable; contact NoLSAF support"}</p>}
      {detail?.clientContact&&<p className="text-sm">Client contact: {detail.clientContact.fullName||detail.clientContact.name||"NoLSAF client"} · {detail.clientContact.phone||detail.clientContact.email||"Contact NoLSAF support"}</p>}
      {!needsOwnerDecision && selected.confirmationVia === "PARTNER_CALL" && <p className="text-sm text-amber-900">A partner recorded a phone confirmation. It needs owner acknowledgement or an independent NoLSAF callback.</p>}
      {active && (isSales || !styled) && <div className="mt-4 space-y-3 rounded-md border border-solid border-[#d5e4de] px-3 py-3">
        {isSales && <h3 className="m-0 text-sm font-semibold text-[#12322b]">Availability check</h3>}
        {isSales && !detail?.partnerAccepted && selected.status !== "READY_TO_PAY" && <button type="button" className={primary} disabled={Boolean(busy)} onClick={() => void decide("ACCEPT")}>Accept assigned request</button>}
        {isSales && detail?.partnerAccepted && <p className="m-0 text-xs font-semibold text-teal-800">You accepted this request.</p>}
        {audience === "sales" && <><label className="block text-sm">Call record<textarea className={`${field} mt-1`} value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="Who confirmed the date and time, and when you spoke" /></label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={attested} onChange={e => setAttested(e.target.checked)} />I contacted the owner and checked the exact event time and capacity.</label></>}
        {audience === "admin" && selected.assisted && <label className="block text-sm">Assign sales partner<select className={`${field} mt-1`} value={partner} onChange={e => setPartner(e.target.value)}><option value="">Choose an eligible partner</option>{partners.map(p => <option key={p.id} value={p.id}>{p.name || p.agentCode} · {p.agentCode}</option>)}</select></label>}
        {audience === "admin" && selected.confirmationVia === "PARTNER_CALL" && <><label className="block text-sm">Independent callback record<textarea className={`${field} mt-1`} value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="Who you spoke with, when, and the exact event time confirmed" /></label><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={attested} onChange={e => setAttested(e.target.checked)} />I independently contacted the owner and verified this confirmation.</label></>}
        <div className="flex flex-wrap gap-2">
          {audience === "sales" && selected.status === "WAITING_OWNER" && <button className={primary} disabled={Boolean(busy) || !attested || note.trim().length < 12} onClick={() => void decide("RECORD_CALL")}>Record owner call</button>}
          {audience === "sales" && selected.status === "OWNER_CONFIRMED" && ["APP", "DESK_CALL"].includes(selected.confirmationVia || "") && <button className={primary} disabled={Boolean(busy) || !attested} onClick={() => void decide("APPROVE")}>Approve availability</button>}
          {audience === "admin" && selected.assisted && <button className={primary} disabled={Boolean(busy) || !partner} onClick={() => void decide("ASSIGN")}>Assign partner</button>}
          {audience === "admin" && selected.confirmationVia === "PARTNER_CALL" && <button className={primary} disabled={Boolean(busy) || !attested || note.trim().length < 12} onClick={() => void decide("VERIFY_CALL")}>Verify owner callback</button>}
        </div>
      </div>}
      {isSales && new Date(selected.startsAt).getTime() > Date.now() && ["WAITING_OWNER", "OWNER_CONFIRMED", "READY_TO_PAY", "DECLINED", "EXPIRED"].includes(selected.status) &&
        <EventVenueRecommendations key={selected.reference} reference={selected.reference}
          schedule={`${eventSchedule.formatRange(new Date(selected.startsAt), new Date(selected.endsAt))} EAT`}
          event={EVENT_TYPES.find(event => event.key === selected.eventType)?.label} guests={`${selected.people} guests`}
          onSent={() => void open(selected.reference)} />}
      {(isCustomer || isSales) && detail?.recommendations && detail.recommendations.length > 0 &&
        <ClientVenueRecommendations venues={detail.recommendations} note={detail.recommendationNote} forPartner={isSales} />}
      {styled && <footer className={s.detailFooter}>
        <p className={s.reference}>Request reference <code>{selected.reference}</code></p>
        {active && isCustomer && <button type="button" className={s.cancel} disabled={Boolean(busy)} onClick={() => reviewDecision("CANCEL")}>Cancel request</button>}
        {active && isOwner && !needsOwnerDecision && <button type="button" className={button} disabled={Boolean(busy)} onClick={() => reviewDecision("DECLINE")}>Decline request</button>}
      </footer>}
      {Boolean(detail?.events.length) && (styled ? <details className={s.history}>
        <summary>Request activity <ChevronDown size={16} aria-hidden /></summary>{activity}
      </details> : activity)}
    </section>;
  const ownerPanel = selected && isOwner && <section id={`event-request-details-${selected.reference}`} aria-label="Selected event request" className={hired.open}>
    <h2 ref={selectedHeading} tabIndex={-1}>Request for {selected.propertyTitle || "your venue"}, {slotOf(selected)}</h2>
    <OwnerRequestBody row={expiredWhileOpen ? { ...selected, status: "EXPIRED" } : selected} now={now} question={ownerAction}
      hold={!expiredWhileOpen && deadline && deadline.kind !== "Request window" ? <p className={hired.hold}>The time is held until {when(new Date(deadline.at).toISOString())} EAT, <b role="timer">{formatRequestCountdown(deadline.at - now)}</b> left.</p> : undefined} />
    <div className={hired.more}>
      {detail?.clientContact && <p>Client: {detail.clientContact.fullName || detail.clientContact.name || "NoLSAF client"}, {detail.clientContact.phone || detail.clientContact.email || "ask NoLSAF support"}</p>}
      {Boolean(detail?.events.length) && <details className={hired.fold}><summary><Clock3 aria-hidden />What happened so far<ChevronDown aria-hidden /></summary>{activity}<p className={s.reference}>For NoLSAF support: <code>{selected.reference}</code></p></details>}
      {active && !needsOwnerDecision && <footer><button type="button" className={hired.quiet} disabled={Boolean(busy)} onClick={() => reviewDecision("DECLINE")}>I can no longer host it</button></footer>}
    </div>
  </section>;
  const ownerDesk = () => {
    if (loading) return <div className={pay.wait} role="status" aria-label="Loading your requests"><i /><i /><i /></div>;
    if (unread && !rows.length) return <PageProblem what="page" title="Your requests did not open" cause={error} onRetry={load} compact />;
    const at = (key: OwnerStop) => rows.filter(row => ownerStop(row, ownerNow) === key);
    const waiting = at("answer").length;
    const first = OWNER_STOPS.find(({ key }) => at(key).length)?.key;
    // An opened request keeps its own stop in view; an emptied stop gives way to the next one.
    const here = stop === "all" ? null : stop && at(stop).length ? stop : first ?? null;
    const shown = here ? at(here) : rows;
    const dueRow = dueNext ?? at("answer")[0];
    return <>
      {dueRow
        ? <Lead warm label={waiting > 1 ? `${waiting} requests wait for you, the first closes in` : "Left to answer"} big={dueNext ? formatRequestCountdown(requestDeadline(dueNext)!.at - ownerNow) : "Answer soon"}
            says={`${dueRow.propertyTitle || "Your venue"}, ${slotOf(dueRow)}. ${briefOf(dueRow)}.`}>
            {selectedReference === dueRow.reference ? null : <button type="button" className={pay.go} disabled={Boolean(busy)} onClick={() => { setStop("answer"); void open(dueRow.reference); }}>Answer it</button>}
          </Lead>
        : <Lead label="Date requests" big={rows.length ? "All answered" : "None yet"} says={rows.length ? "Nothing waits for you. New requests show here." : "When a client asks for your venue, you say yes or no here."} />}
      {notice && <p role="status" className={hired.foot}>{notice}</p>}
      {error && !needsOwnerDecision && <p role="alert" className={pay.stale}>{error}</p>}
      {rows.length > 0 && <>
        <MoneyLine label="Your requests, step by step" open={here} onOpen={key => { setStop(key ?? "all"); close(); }}
          stops={OWNER_STOPS.map(({ key, label: name, Icon }) => ({ key, label: name, Icon, amount: at(key).length, count: at(key).length, held: key === "answer", strong: key === "booked", tone: key === "check" || key === "pay" ? "moving" as const : key === "closed" ? "idle" as const : undefined }))} />
        <section className={pay.part} aria-label="Requests">
          <div className={pay.partTop}><h2>{here ? OWNER_STOPS.find(({ key }) => key === here)!.title : "Every request"}</h2>{rows.length === 100 && <span>The latest 100</span>}</div>
          <ul className={hired.list}>
            {selected && !shown.some(row => row.reference === selected.reference) && <li>{ownerPanel}</li>}
            {shown.map(row => {
              const expanded = selected?.reference === row.reference;
              return <OwnerRequestRow key={row.reference} row={row} now={ownerNow} open={expanded} opening={!expanded && busy === row.reference} busy={Boolean(busy)} onToggle={expanded ? close : () => void open(row.reference)}>{expanded && ownerPanel}</OwnerRequestRow>;
            })}
          </ul>
        </section>
      </>}
      {!rows.length && ownerPanel && <div className={hired.block}>{ownerPanel}</div>}
      {propertyId ? <div className={hired.block}><EventAvailability propertyId={propertyId} /></div> : null}
    </>;
  };
  return <div className={isOwner ? undefined : "space-y-4 text-slate-900"}>
    {isOwner ? ownerDesk() : <>
    {!embedded && <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="m-0 flex items-center gap-2 text-xl font-bold"><CalendarClock className="h-5 w-5 text-[#02665e]" />Event requests</h1>
        <p className="m-0 mt-1 text-sm text-slate-600">Track venue requests and confirmed time slots. All times are East Africa Time.</p></div>
      <button className={button} disabled={loading || Boolean(busy)} onClick={() => void load()}><RefreshCw className="h-4 w-4" />Refresh</button>
    </header>}
    {!styled && <p className="m-0 flex gap-2 rounded-lg border border-solid border-teal-200 bg-teal-50 px-3 py-3 text-sm text-teal-900"><ShieldCheck className="h-4 w-4 shrink-0" />{paymentsEnabled ? "Availability must be confirmed before checkout. A booking is confirmed only after NoLSAF verifies the payment." : "Availability must be confirmed first. Online event checkout is awaiting activation."}</p>}
    {error && !needsOwnerDecision && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="text-sm text-teal-800">{notice}</p>}
    {isSales && <div className={s.toolbar}>
      <div><h2>Assigned event requests</h2><p>Review the brief, check availability, or recommend another venue.</p></div>
      <Link className={s.detailsButton} href="/public/properties?rental=events">Browse approved venues</Link>
    </div>}
    {loading ? !show && <p role="status">Loading requests…</p> : <div className={isCustomer ? undefined : "space-y-3"}>
      {!rows.length && !error && !show && <p className="rounded-lg border border-solid border-slate-200 bg-white p-5 text-sm text-slate-600">No event requests yet.</p>}
      {(show ? rows.filter(show) : rows).map(row => {
        if (styled) {
          const expanded = selected?.reference === row.reference;
          const occasion = EVENT_TYPES.find(event => event.key === row.eventType)?.label;
          if (isCustomer) {
            const start = new Date(row.startsAt);
            const end = new Date(row.endsAt);
            const dateParts = eventDay.formatToParts(start);
            const day = dateParts.find(part => part.type === "day")?.value;
            const month = dateParts.find(part => part.type === "month")?.value;
            const year = dateParts.find(part => part.type === "year")?.value;
            const schedule = eventDay.format(start) === eventDay.format(end) ? eventTime.formatRange(start, end) : eventSchedule.formatRange(start, end);
            const closed = ["EXPIRED", "CANCELLED", "DECLINED"].includes(row.status);
            const confirmed = row.status === "READY_TO_PAY" || row.status === "BOOKED";
            const payable = row.canPay && (requestDeadline(row)?.at ?? 0) > Date.now();
            return <article key={row.reference} className={`${s.request} ${s.customerRequest}`} data-expanded={expanded || undefined}>
              <div className={s.customerGrid}>
                <div className={s.customerVenue}>
                  <time className={s.customerDate} dateTime={row.startsAt} aria-label={eventDay.format(start)}>
                    <span>{month} {year}</span><strong>{day}</strong>
                  </time>
                  <div className={s.customerVenueInfo}>
                    <h3>{row.propertyTitle || "Event venue"}</h3>
                    <p><strong>{occasion || "Event"}</strong><span aria-hidden="true">·</span>{row.people} {row.people === 1 ? "guest" : "guests"}</p>
                  </div>
                </div>
                <div className={s.customerSchedule}>
                  <p><Clock3 size={14} aria-hidden />{schedule} EAT</p>
                </div>
                <div className={s.customerProgress}>
                  <p className={s.customerStatus} data-tone={closed ? "closed" : confirmed ? "confirmed" : "pending"}>
                    {confirmed ? <Check size={14} aria-hidden /> : <span className={s.customerStatusDot} aria-hidden="true" />}
                    {customerRequestStatus(row)}
                  </p>
                  {row.partnerApprovedAt && <span className={s.customerPartnerApproval}><Handshake size={14} aria-hidden /> Approved by your sales partner</span>}
                  {!expanded && row.hasVenueRecommendations && <p className={s.partner}><Handshake size={14} aria-hidden /> Venue recommendations available</p>}
                </div>
                <div className={s.customerCheckout} data-payable={payable || undefined}>
                  <div className={s.requestPrice}><span>{row.status === "BOOKED" ? "Booking total" : closed ? "Quoted total" : "Total at checkout"}</span><strong>{tsh(row.quote.total)}</strong></div>
                  {payable && !expanded && <button type="button" className={s.checkoutPrimary} disabled={Boolean(busy)} onClick={() => reviewCheckout(row.reference)}>Review and pay <ArrowRight size={15} aria-hidden /></button>}
                  <button type="button" className={`${s.detailsButton} ${s.customerDetailsToggle}`} disabled={Boolean(busy)} aria-expanded={expanded}
                    aria-controls={expanded ? `event-request-details-${row.reference}` : undefined} aria-busy={!expanded && busy === row.reference}
                    onClick={expanded ? close : () => void open(row.reference)}>
                    <span>{expanded ? "Hide details" : busy === row.reference ? "Opening…" : "View details"}</span>
                    <span className={s.customerToggleIcon} aria-hidden="true">
                      {!expanded && busy === row.reference ? <RefreshCw size={13} className={s.customerToggleSpinner} /> : <ChevronDown size={16} />}
                    </span>
                  </button>
                </div>
              </div>
              {expanded && selectedPanel}
            </article>;
          }
          const ownerStatus = ownerDecisionPending(row)
            ? row.confirmationVia === "PARTNER_CALL" ? "Verify the partner’s call" : "Your confirmation needed"
            : label[row.status] || row.status;
          return <article key={row.reference} className={s.request} data-expanded={expanded || undefined} data-owner={isOwner || undefined}>
            <div className={s.requestBody}>
              <div className={s.requestIdentity}>
                <span className={s.requestIcon}><CalendarClock size={19} aria-hidden /></span>
                <div>
                  <h3>{row.propertyTitle || "Event venue"}</h3>
                  <p>{eventSchedule.formatRange(new Date(row.startsAt), new Date(row.endsAt))} EAT</p>
                  <p className={s.guests}><UsersRound size={15} aria-hidden />{occasion && <><strong>{occasion}</strong><span aria-hidden="true">·</span></>}{row.people} {row.people === 1 ? "guest" : "guests"}</p>
                  {isOwner ? (
                    <div className={s.requestStatuses}>
                      {!expanded && <span className={s.ownerStatus} data-action={ownerDecisionPending(row) || undefined}>{ownerStatus}</span>}
                      {row.partnerApprovedAt && <span className={s.partnerApproval}>
                        <Check size={13} aria-hidden /> Availability approved by sales partner
                      </span>}
                    </div>
                  ) : !expanded && <p className={s.status}><Clock3 size={14} aria-hidden />{label[row.status] || row.status}</p>}
                </div>
              </div>
              <div className={s.requestActions}>
              {!expanded && <div className={s.requestPrice}>
                <span>{isOwner ? "Your venue earnings" : "Total at checkout"}</span><strong>{tsh(isOwner ? row.quote.ownerReceives : row.quote.total)}</strong>
              </div>}
              <button type="button" className={s.detailsButton} disabled={Boolean(busy)} aria-expanded={expanded}
                onClick={expanded ? close : () => void open(row.reference)}>
                {busy === row.reference ? expanded ? "Working…" : "Opening…" : expanded ? "Hide details" : isOwner && ownerDecisionPending(row) ? "Review request" : "View details"} <ChevronDown size={16} aria-hidden />
              </button>
              </div>
            </div>
            {expanded && selectedPanel}
          </article>;
        }
        return <article key={row.reference} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-solid border-slate-200 bg-white p-4">
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="m-0 text-base font-semibold">{row.propertyTitle || "Event venue"}</h2><span className="rounded-full bg-teal-50 px-2 py-1 text-xs font-semibold text-teal-800">{label[row.status] || row.status}</span></div>
          <p className="m-0 mt-1 text-sm text-slate-700">{when(row.startsAt)} to {when(row.endsAt)}</p>
          <p className="m-0 mt-1 text-xs text-slate-500">{row.people} guests · {row.assisted ? row.partnerAssigned ? "Sales partner assigned" : "Sales assistance requested" : "Direct request"}</p>
          {row.needsAssistance && <p className="m-0 mt-1 text-xs font-semibold text-amber-800">Needs NoLSAF follow-up</p>}
          {row.holdExpiresAt && ["OWNER_CONFIRMED", "READY_TO_PAY"].includes(row.status) && <p className="m-0 mt-1 text-xs text-teal-800">Held until {when(row.holdExpiresAt)}</p>}
        </div>
        <div className="flex items-center gap-4"><div className="text-right"><strong className="text-sm">{tsh(row.quote.total)}</strong><p className="m-0 mt-1 text-xs text-slate-500">Includes {tsh(row.quote.deposit)} refundable deposit</p></div>
          <button className={button} disabled={Boolean(busy)} onClick={() => void open(row.reference)}>Details</button></div>
      </article>;
      })}
      {rows.length === 100 && <p className="text-xs text-slate-500">Showing the 100 most recent requests.</p>}
    </div>}
    {(!styled || !selectedInList) && selectedPanel}
    </>}
    {selected && reviewedAction && confirmation && <Dialog open onClose={() => setPendingDecision(null)} className={s.confirmation}>
      <div className={s.confirmationBackdrop} aria-hidden="true" />
      <div className={s.confirmationPosition}>
        <DialogPanel className={s.confirmationPanel}>
          <DialogTitle as="h2">{confirmation.title}</DialogTitle>
          <div className={s.confirmationSlot}>
            <CalendarClock size={17} aria-hidden />
            <div>
              <strong>{selected.propertyTitle || "Event venue"}</strong>
              <span>{eventSchedule.formatRange(new Date(selected.startsAt), new Date(selected.endsAt))} EAT</span>
            </div>
          </div>
          <DialogDescription>{confirmation.detail}</DialogDescription>
          {reviewedAction === "CONFIRM" && <div className={s.confirmationTerms}>
            <label className={s.confirmationTermsLabel}>
              <input type="checkbox" required checked={termsAccepted} onChange={event => {
                const accepted = event.target.checked;
                setPendingDecision(current => current ? { ...current, termsAccepted: accepted } : current);
              }} />
              <span className={s.confirmationTermsBox} aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
              <span>I agree to NoLSAF’s Terms and Conditions.</span>
            </label>
            <a href="/owner/terms" target="_blank" rel="noopener noreferrer">Read the terms <span className="sr-only">(opens in a new tab)</span></a>
          </div>}
          {reviewedAction === "DECLINE" && <label className={s.confirmationReason}>
            Reason for declining
            <textarea className={s.confirmationInput} rows={3} maxLength={500} required value={pendingDecision?.reason ?? ""}
              placeholder="Why is this time unavailable?"
              onChange={event => {
                const reason = event.target.value;
                setPendingDecision(current => current ? { ...current, reason } : current);
              }} />
          </label>}
          <div className={s.confirmationActions}>
            <button type="button" className={button} data-autofocus onClick={() => setPendingDecision(null)}>Keep reviewing</button>
            <button type="button" className={reviewedAction === "CONFIRM" ? s.confirmationPrimary : s.confirmationDestructive} disabled={!canSubmitDecision} onClick={() => {
              if (!canSubmitDecision) return;
              setPendingDecision(null);
              void decide(reviewedAction, { reason: declineReason, termsAccepted });
            }}>{confirmation.button}</button>
          </div>
        </DialogPanel>
      </div>
    </Dialog>}
  </div>;
}

export function EventAvailability({ propertyId }: { propertyId: number }) {
  const [blocks, setBlocks] = useState<{ reference: string; startsAt: string; endsAt: string; reason: string }[]>([]);
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("EXTERNAL_BOOKING");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const base = `/api/owner/properties/${propertyId}/event-availability`;
  const load = useCallback(async () => { const r = await apiClient.get(base); setBlocks(r.data.blocks); }, [base]);
  useEffect(() => { void load().catch(e => setError(errorText(e))); }, [load]);
  return <details className="rounded-xl border border-solid border-slate-200 bg-white p-4"><summary className="cursor-pointer text-sm font-semibold text-[#02665e]">Manage event availability</summary>
    <p className="text-sm text-slate-600">Block times booked elsewhere or closed for maintenance. Confirmed requests cannot be overwritten here. Accommodation availability is managed separately.</p>
    <form className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={async e => {
      e.preventDefault();
      if (!startsAt || !endsAt) { setError("Choose both the start and end date and time."); return; }
      setBusy(true); setError("");
      try { await apiClient.post(base, { startsAt: `${startsAt}:00+03:00`, endsAt: `${endsAt}:00+03:00`, reason }); await load(); setStartsAt(""); setEndsAt(""); }
      catch (cause) { setError(errorText(cause)); } finally { setBusy(false); }
    }}>
      <div className="min-w-0 text-sm">From (EAT)<div className="mt-1"><DateTimeField label="From (EAT)" value={startsAt} onChangeAction={setStartsAt} /></div></div>
      <div className="min-w-0 text-sm">Until (EAT)<div className="mt-1"><DateTimeField label="Until (EAT)" value={endsAt} onChangeAction={setEndsAt} /></div></div>
      <label className="text-sm">Reason<select className={`${field} mt-1`} value={reason} onChange={e => setReason(e.target.value)}><option value="EXTERNAL_BOOKING">Booked elsewhere</option><option value="MAINTENANCE">Maintenance</option><option value="UNAVAILABLE">Unavailable</option></select></label>
      <button className={primary} disabled={busy}>Block time</button>
    </form>
    {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
    <ul className="mt-3 list-none space-y-2 p-0">{blocks.map(b => <li key={b.reference} className="flex flex-wrap items-center justify-between gap-2 border-b border-solid border-slate-200 py-2 text-sm"><span>{when(b.startsAt)} to {when(b.endsAt)} · {b.reason.toLowerCase().replace(/_/g, " ")}</span><button className={button} disabled={busy} onClick={async () => { setBusy(true); setError(""); try { await apiClient.delete(`${base}/${b.reference}`); await load(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } }}>Reopen time</button></li>)}</ul>
  </details>;
}
