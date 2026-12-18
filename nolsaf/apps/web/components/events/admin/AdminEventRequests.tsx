"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, CheckCircle2, ChevronDown, CircleDashed, Handshake, Loader2, PhoneCall, Search, ShieldCheck, UserPlus, XCircle } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { ALLOWED, endLabel, EVENT_TYPES, SPACE_TYPES, tsh } from "../eventHireTypes";
import { formatRequestCountdown, requestDeadline, useRequestClock } from "../eventRequestTiming";
import {
  ACTIVE_REQUEST, NEED_LABEL, REQUEST_LABEL, canDeskApprove, errorText, refreshEventHire, relative, requestNeeds, span, usePulse, when,
  type RequestRow,
} from "./eventAdmin";
import { ErrorNote, EyeButton, Loading, Pill, RecordDialog, Segments, SortTh, btn, btnPrimary, field, sortRows, type SortState } from "./ui";

type View = "needs" | "open" | "callback" | "approve" | "partner" | "escalated" | "WAITING_OWNER" | "READY_TO_PAY" | "closed" | "all";
const VIEWS: View[] = ["needs", "open", "callback", "approve", "partner", "escalated", "WAITING_OWNER", "READY_TO_PAY", "closed", "all"];
type SortKey = "date" | "event" | "venue" | "route" | "total" | "status" | "next";
type PartnerIdentity = { id: number; name: string | null; agentCode: string | null };
type Detail = RequestRow & {
  ownerContact?: { name: string; phone?: string };
  clientContact?: { name?: string; fullName?: string; phone?: string; email?: string };
  assignedPartner?: (PartnerIdentity & { accepted: boolean; acceptedAt: string | null }) | null;
  events: { id: number; action: string; createdAt: string; details?: { note?: string }; actor: { id: number; name: string | null } | null; assignedPartner?: PartnerIdentity }[];
};

const activityLabels: Record<string, [label: string, role?: string]> = {
  REQUESTED: ["Date request submitted", "Client"],
  ASSIGN: ["Sales partner assigned", "NoLSAF admin"],
  ACCEPT: ["Assignment accepted", "Sales partner"],
  RECORD_CALL: ["Owner call recorded", "Sales partner"],
  CONFIRM: ["Availability confirmed", "Venue owner"],
  VERIFY_CALL: ["Owner callback verified", "NoLSAF admin"],
  APPROVE: ["Availability approved"],
  PARTNER_REMINDER: ["Partner reminded"],
  PARTNER_ESCALATED: ["Partner silent, desk alerted"],
  PARTNER_RETURNED: ["Returned to the desk"],
  DECLINE: ["Requested time declined", "Venue owner"],
  CANCEL: ["Request cancelled", "Client"],
  VENUES_RECOMMENDED: ["Venue recommendations sent", "Sales partner"],
  OWNER_REMINDER: ["Reminder sent to venue owner"],
  ESCALATED: ["Request escalated for follow-up"],
  EXPIRED: ["Request expired"],
  CHECKOUT_STARTED: ["Checkout started", "Client"],
  BOOKING_CONFIRMED: ["Booking confirmed after payment"],
  LATE_PAYMENT_REVIEW: ["Late payment sent for review"],
  EXTRA_PAYMENT_REVIEW: ["Additional payment sent for review"],
  PAYMENT_DECLINED: ["Payment declined"],
  CHECKOUT_EXPIRED: ["Checkout expired"],
};
const partnerName = (partner: PartnerIdentity) => partner.name || partner.agentCode || `Partner #${partner.id}`;

const TZ = "Africa/Dar_es_Salaam";
const eventName = (key: string) => EVENT_TYPES.find(e => e.key === key)?.label || key.toLowerCase().replace(/_/g, " ");
const route = (r: RequestRow) => (r.assisted ? (r.partnerAssigned ? "Partner assigned" : "Partner requested") : "Owner direct");
const shortDate = (v: string) => new Date(v).toLocaleDateString("en-GB", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
const shortTime = (v: string) => new Date(v).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

export default function AdminEventRequests() {
  return <Suspense fallback={<Loading />}><Requests /></Suspense>;
}

function Requests() {
  const pulse = usePulse();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const fromUrl = params.get("view") as View | null;
  const [view, setView] = useState<View>(fromUrl && VIEWS.includes(fromUrl) ? fromUrl : "needs");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortState<SortKey>>({ key: "date", dir: "asc" });
  const [openRef, setOpenRef] = useState<string | null>(params.get("request"));
  const rows = useMemo(() => pulse.requests ?? [], [pulse.requests]);

  useEffect(() => { if (fromUrl && VIEWS.includes(fromUrl)) setView(fromUrl); }, [fromUrl]);
  // Land on everything open when nothing needs a decision, so the page is never blank by default.
  useEffect(() => {
    if (!fromUrl && pulse.requests && view === "needs" && !pulse.requests.some(r => requestNeeds(r).length)) setView("open");
  }, [pulse.requests, fromUrl, view]);

  const match = (r: RequestRow, v: View) => {
    const needs = requestNeeds(r);
    switch (v) {
      case "needs": return needs.length > 0;
      case "open": return ACTIVE_REQUEST.includes(r.status);
      case "callback": case "approve": case "partner": case "escalated": return needs.includes(v);
      case "WAITING_OWNER": case "READY_TO_PAY": return r.status === v;
      case "closed": return !ACTIVE_REQUEST.includes(r.status);
      default: return true;
    }
  };
  const count = (v: View) => (pulse.requests ? rows.filter(r => match(r, v)).length : null);
  const q = query.trim().toLowerCase();
  const visible = sortRows(
    rows.filter(r => match(r, view) && (!q || (r.propertyTitle || "").toLowerCase().includes(q) || eventName(r.eventType).toLowerCase().includes(q))),
    sort,
    (r, k) => k === "date" ? new Date(r.startsAt).getTime() : k === "event" ? eventName(r.eventType) : k === "venue" ? (r.propertyTitle || "").toLowerCase()
      : k === "route" ? route(r) : k === "total" ? r.quote.total : k === "status" ? (REQUEST_LABEL[r.status] || r.status) : (requestNeeds(r).length ? 0 : 1),
  );
  const onSort = (k: SortKey) => setSort(p => (p.key === k ? { key: k, dir: p.dir === "asc" ? "desc" : "asc" } : { key: k, dir: k === "total" ? "desc" : "asc" }));
  const pick = (v: View) => { setView(v); router.replace(`${pathname}?view=${v}`, { scroll: false }); };

  if (pulse.requestsOff) return <RequestsOff />;

  const cell = (k: SortKey, x = "") => `px-3 py-2 align-middle ${k !== "date" ? "border-0 border-l border-solid border-neutral-100" : ""} ${sort.key === k ? "bg-[#02665e]/[0.04]" : ""} ${x}`;

  return (
    <div className="space-y-3">
      <Segments label="Request queues" value={view} onChange={pick} items={[
        { key: "needs", label: "Needs you", count: count("needs"), warm: true, hint: "Callbacks, approvals, partner assignments and silent owners" },
        { key: "open", label: "All open", count: count("open") },
        { key: "callback", label: "Callbacks", count: count("callback"), warm: true, hint: "A partner recorded the owner's yes; call the owner yourself" },
        { key: "approve", label: "Approve", count: count("approve"), warm: true, hint: "Owner said yes, partner silent or none assigned" },
        { key: "partner", label: "Needs a partner", count: count("partner"), warm: true },
        { key: "escalated", label: "Owner silent", count: count("escalated"), warm: true, hint: "Past the reminder window without an answer" },
        { key: "WAITING_OWNER", label: "With owner", count: count("WAITING_OWNER") },
        { key: "READY_TO_PAY", label: "Ready to pay", count: count("READY_TO_PAY") },
        { key: "closed", label: "Closed", count: count("closed") },
      ]} />

      <section className="min-w-0 rounded-lg border border-solid border-neutral-200 bg-white">
        <div className="flex min-w-0 flex-wrap items-center gap-2 border-0 border-b border-solid border-neutral-100 px-3 py-2">
          <p className="m-0 flex-1 text-[13px] font-semibold text-neutral-900">Date requests<span className="ml-1.5 font-normal text-neutral-400">{pulse.requests ? visible.length : ""}</span></p>
          <label className="relative w-full sm:w-64">
            <span className="sr-only">Search requests</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" aria-hidden />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search venue or event" className="h-8 w-full rounded-md border border-solid border-neutral-200 bg-neutral-50 pl-8 pr-3 text-[12.5px] text-neutral-900 outline-none focus:border-[#02665e] focus:bg-white focus:ring-2 focus:ring-[#02665e]/15" />
          </label>
        </div>
        {pulse.requests === null ? <Loading /> : visible.length === 0 ? (
          <p className="m-0 px-4 py-4 text-[12.5px] text-neutral-500">{q ? "No request matches that search." : view === "needs" ? "No request needs you. Owners are confirming and partners are covering assisted requests." : "No requests in this queue."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-left text-[12.5px]">
              <thead className="sticky top-0 z-[1]">
                <tr className="border-0 border-b border-solid border-neutral-200 bg-neutral-100">
                  <SortTh k="date" label="Event date" sort={sort} onSort={onSort} first />
                  <SortTh k="event" label="Event" sort={sort} onSort={onSort} />
                  <SortTh k="venue" label="Venue" sort={sort} onSort={onSort} />
                  <SortTh k="route" label="Confirmed by" sort={sort} onSort={onSort} />
                  <SortTh k="total" label="Client pays" sort={sort} onSort={onSort} right />
                  <SortTh k="status" label="Status" sort={sort} onSort={onSort} />
                  <SortTh k="next" label="Next step" sort={sort} onSort={onSort} />
                  <th className="w-12 border-0 border-l border-solid border-neutral-200 px-3 py-2"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r, i) => {
                  const needs = requestNeeds(r);
                  return (
                    <tr key={r.reference} onDoubleClick={() => setOpenRef(r.reference)} className={`border-0 border-t border-solid border-neutral-100 transition-colors hover:bg-[#02665e]/[0.05] ${i % 2 ? "bg-neutral-50" : "bg-white"}`}>
                      <td className={cell("date", "whitespace-nowrap")}><p className="m-0 font-semibold tabular-nums text-neutral-900">{shortDate(r.startsAt)}</p><p className="m-0 text-[11px] tabular-nums text-neutral-500">{shortTime(r.startsAt)} · {relative(r.startsAt)}</p></td>
                      <td className={cell("event")}><p className="m-0 text-neutral-900">{eventName(r.eventType)}</p><p className="m-0 text-[11px] text-neutral-500">{r.people} guests</p></td>
                      <td className={cell("venue", "max-w-[220px]")}><p className="m-0 truncate font-medium text-neutral-900">{r.propertyTitle || "Event venue"}</p><p className="m-0 truncate text-[11px] text-neutral-500">{span(r.startsAt, r.endsAt)}</p></td>
                      <td className={cell("route", "text-neutral-700")}>{route(r)}{r.confirmationVia && <p className="m-0 text-[11px] text-neutral-400">{r.confirmationVia === "PARTNER_CALL" ? "Partner phone record" : r.confirmationVia === "DESK_CALL" ? "NoLSAF callback" : "Owner in app"}</p>}</td>
                      <td className={cell("total", "text-right tabular-nums")}><p className="m-0 font-semibold text-neutral-900">{tsh(r.quote.total)}</p><p className="m-0 text-[11px] text-neutral-500">{tsh(r.quote.deposit)} deposit</p></td>
                      <td className={cell("status")}><Pill status={r.status}>{REQUEST_LABEL[r.status] || r.status}</Pill>{r.holdExpiresAt && ["OWNER_CONFIRMED", "READY_TO_PAY"].includes(r.status) && <p className="m-0 mt-0.5 text-[11px] text-neutral-500">Held {relative(r.holdExpiresAt)}</p>}</td>
                      <td className={cell("next")}>{needs.length ? <span className="text-[12px] font-semibold text-amber-700">{NEED_LABEL[needs[0]]}</span> : <span className="text-[11.5px] text-neutral-400">{ACTIVE_REQUEST.includes(r.status) ? "With owner or client" : "None"}</span>}</td>
                      <td className="border-0 border-l border-solid border-neutral-100 px-3 py-2 text-right align-middle"><EyeButton onClick={() => setOpenRef(r.reference)} label={`Open request for ${r.propertyTitle || "venue"}`} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows.length >= 100 && <p className="m-0 border-0 border-t border-solid border-neutral-100 px-3 py-1.5 text-[11px] text-neutral-400">Showing the 100 most recent requests.</p>}
      </section>

      {openRef && <RequestDialog key={openRef} reference={openRef} onClose={() => { setOpenRef(null); if (params.get("request")) router.replace(`${pathname}?view=${view}`, { scroll: false }); }} />}
    </div>
  );
}

/** Requests are switched off: say what is ready, what is not, and what admins will do once they open. */
function RequestsOff() {
  const pulse = usePulse();
  const live = pulse.venueCounts?.APPROVED ?? null;
  const review = pulse.venueCounts?.PENDING ?? 0;
  const checks: Array<{ ok: boolean | null; title: string; note: string; href?: string; cta?: string }> = [
    { ok: live == null ? null : live > 0, title: live ? `${live} live ${live === 1 ? "venue" : "venues"} ready to be requested` : "No live venue yet", note: review ? `${review} more waiting for your review` : "Clients can only request approved venues", href: "/admin/event-hire/venues", cta: "Venues" },
    { ok: false, title: "Date requests are switched off", note: "Turned on by the platform team with EVENT_HIRE_REQUESTS_ENABLED on the API" },
    { ok: pulse.summary ? pulse.summary.paymentsEnabled : null, title: pulse.summary?.paymentsEnabled ? "Online checkout is on" : "Online checkout is off", note: "Without it, confirmed dates cannot be paid online" },
  ];
  const flow = [
    { who: "Client", what: "Asks for a venue, date and time", admin: false },
    { who: "Owner or partner", what: "Confirms the date is free", admin: false },
    { who: "You", what: "Assign a partner or verify the owner by phone", admin: true },
    { who: "Client", what: "Pays within the hold window", admin: false },
    { who: "You", what: "Manage the booking, deposit and payout", admin: true },
  ];
  return (
    <div className="space-y-3">
      <section className="flex min-w-0 flex-wrap items-center gap-3 rounded-lg border border-solid border-amber-200 bg-amber-50/70 px-4 py-2.5">
        <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden />
        <p className="m-0 min-w-0 flex-1 text-[13px] text-amber-950"><strong className="font-semibold">Date requests are not open yet.</strong> Clients cannot ask for event dates in this environment. Everything else in Event hire works.</p>
      </section>

      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <section className="min-w-0 rounded-lg border border-solid border-neutral-200 bg-white">
          <p className="m-0 border-0 border-b border-solid border-neutral-100 px-3 py-2 text-[13px] font-semibold text-neutral-900">Ready to open?</p>
          <ul className="m-0 list-none p-0">
            {checks.map(c => (
              <li key={c.title} className="flex items-center gap-2.5 border-0 border-t border-solid border-neutral-100 px-3 py-2.5 first:border-t-0">
                {c.ok == null ? <CircleDashed className="h-4 w-4 shrink-0 text-neutral-300" /> : c.ok ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> : <XCircle className="h-4 w-4 shrink-0 text-rose-500" />}
                <span className="min-w-0 flex-1"><span className="block text-[12.5px] font-semibold text-neutral-900">{c.title}</span><span className="block text-[11px] text-neutral-500">{c.note}</span></span>
                {c.href && <Link href={c.href} className="shrink-0 text-[11.5px] font-semibold text-[#02665e] no-underline hover:underline">{c.cta}</Link>}
              </li>
            ))}
          </ul>
        </section>

        <section className="min-w-0 rounded-lg border border-solid border-neutral-200 bg-white">
          <p className="m-0 border-0 border-b border-solid border-neutral-100 px-3 py-2 text-[13px] font-semibold text-neutral-900">How a date request travels</p>
          <ol className="m-0 list-none p-3">
            {flow.map((f, i) => (
              <li key={i} className="relative flex gap-3 pb-3 last:pb-0">
                {i < flow.length - 1 && <span className="absolute left-[11px] top-6 h-[calc(100%-1.25rem)] w-px bg-neutral-200" aria-hidden />}
                <span className={`relative grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${f.admin ? "bg-[#0b2420] text-white" : "bg-neutral-100 text-neutral-500"}`}>{i + 1}</span>
                <span className="min-w-0 pt-0.5">
                  <span className={`block text-[11px] font-semibold ${f.admin ? "text-[#02665e]" : "text-neutral-500"}`}>{f.who}</span>
                  <span className="block text-[12.5px] text-neutral-800">{f.what}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="m-0 border-0 border-t border-solid border-neutral-100 px-3 py-1.5 text-[11px] text-neutral-400">Dark steps are yours. They appear in this queue with an amber count once requests open.</p>
        </section>
      </div>
    </div>
  );
}

function RequestDialog({ reference, onClose }: { reference: string; onClose: () => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [partners, setPartners] = useState<PartnerIdentity[] | null>(null);
  const [partnerError, setPartnerError] = useState("");
  const [changingPartner, setChangingPartner] = useState(false);
  const [partner, setPartner] = useState("");
  const [note, setNote] = useState("");
  const [attested, setAttested] = useState(false);

  const load = useCallback(async () => {
    try { const r = await apiClient.get(`/api/admin/event-requests/${encodeURIComponent(reference)}`); setDetail(r.data); setError(""); }
    catch (e) { setError(errorText(e, "Could not open this request.")); }
  }, [reference]);
  useEffect(() => { void load(); }, [load]);

  const d = detail;
  const deadline = d ? requestDeadline(d) : null;
  const now = useRequestClock(deadline?.at ?? null);
  const expiredWhileOpen = deadline !== null && now >= deadline.at;
  const status = expiredWhileOpen ? "EXPIRED" : d?.status;
  useEffect(() => {
    if (expiredWhileOpen) { void load(); refreshEventHire(); }
  }, [expiredWhileOpen, load]);
  const canAssign = Boolean(d && deadline && !expiredWhileOpen && d.assisted && !d.partnerApprovedAt && status !== "PAYMENT_PENDING");
  const canVerify = Boolean(d && status === "OWNER_CONFIRMED" && d.confirmationVia === "PARTNER_CALL");
  const canApprove = Boolean(d && status && !expiredWhileOpen && canDeskApprove({ ...d, status }));
  const showPartnerPicker = canAssign && (!d?.partnerAssigned || changingPartner);
  useEffect(() => {
    if (!showPartnerPicker) return;
    const controller = new AbortController();
    setPartners(null); setPartnerError("");
    apiClient.get<{ partners: PartnerIdentity[] }>("/api/admin/event-requests/assignment/partners", { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setPartners(data.partners); })
      .catch(cause => { if (!controller.signal.aborted) setPartnerError(errorText(cause, "Could not load eligible partners.")); });
    return () => controller.abort();
  }, [showPartnerPicker]);

  const candidates = partners?.filter(candidate => candidate.id !== d?.assignedPartnerId);

  const decide = async (action: "ASSIGN" | "VERIFY_CALL" | "APPROVE") => {
    if (!d) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { data } = await apiClient.post<{ version: number }>(`/api/admin/event-requests/${encodeURIComponent(d.reference)}/decide`, {
        version: d.version, action,
        ...(action === "ASSIGN" ? { partnerId: Number(partner) } : action === "APPROVE" ? { attested: true } : { note, attested }),
      });
      if (action === "ASSIGN") {
        const assigned = candidates?.find(candidate => candidate.id === Number(partner));
        if (assigned) setDetail({ ...d, version: data.version, partnerAssigned: true, assignedPartnerId: assigned.id,
          assignedPartner: { ...assigned, accepted: false, acceptedAt: null } });
        setChangingPartner(false);
      }
      setNotice(action === "ASSIGN" ? "Assignment saved. The sales partner can now review the request."
        : action === "APPROVE" ? "Availability approved. The client can now pay."
        : "Callback recorded. The sales partner can now approve availability.");
      setNote(""); setAttested(false); setPartner("");
      await load();
      refreshEventHire();
    } catch (e) { await load(); setError(errorText(e)); }
    finally { setBusy(false); }
  };

  const t = d?.terms;
  return (
    <RecordDialog open onClose={onClose} busy={busy} kicker="Date request" title={d?.propertyTitle || "Event request"}
      status={d && status && <><Pill status={status}>{REQUEST_LABEL[status] || status}</Pill>{status !== "EXPIRED" && requestNeeds(d).filter(n => n === "escalated").map(n => <Pill key={n} kind="amber">{NEED_LABEL[n]}</Pill>)}</>}>
      {!d ? (error ? <ErrorNote>{error}</ErrorNote> : <Loading />) : (
        <div className="space-y-4">
          {notice && <p role="status" className="m-0 flex items-center gap-2 rounded-md border border-solid border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-900"><ShieldCheck className="h-4 w-4 shrink-0" />{notice}</p>}
          {error && <ErrorNote>{error}</ErrorNote>}

          <div className="grid overflow-hidden rounded-lg border border-solid border-[#d9e5e0] sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <section aria-label="Event and contacts" className="min-w-0 px-3.5 py-3">
              <div className="flex items-start gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-[#eaf4ef] text-[#02665e]"><CalendarClock size={17} aria-hidden /></span>
                <div className="min-w-0">
                  <h3 className="m-0 text-base font-semibold tracking-tight text-neutral-900">{eventName(d.eventType)}</h3>
                  <p className="m-0 mt-0.5 text-[13px] font-medium text-neutral-800">{span(d.startsAt, d.endsAt)} EAT</p>
                  <p className="m-0 mt-0.5 text-xs text-neutral-600">{d.people} {d.people === 1 ? "guest" : "guests"}{d.seating ? ` · ${d.seating.toLowerCase()}` : ""}</p>
                </div>
              </div>
              <dl className="m-0 mt-3 grid grid-cols-2 gap-3 border-0 border-t border-solid border-[#e4ece8] pt-2.5 text-xs [overflow-wrap:anywhere]">
                <div><dt className="text-neutral-600">Venue owner</dt><dd className="m-0 mt-0.5 font-semibold text-neutral-900">{d.ownerContact?.name || "Owner"}</dd><dd className="m-0 text-neutral-600">{d.ownerContact?.phone || "Phone unavailable"}</dd></div>
                <div><dt className="text-neutral-600">Client</dt><dd className="m-0 mt-0.5 font-semibold text-neutral-900">{d.clientContact?.fullName || d.clientContact?.name || "NoLSAF client"}</dd><dd className="m-0 text-neutral-600">{d.clientContact?.phone || d.clientContact?.email || "Contact unavailable"}</dd></div>
              </dl>
            </section>
            <section aria-label="Request quote" className="min-w-0 border-0 border-t border-solid border-[#d9e5e0] bg-[#f4f8f6] px-3.5 py-3 sm:border-l sm:border-t-0">
              <h3 className="m-0 text-[13px] font-semibold text-[#12322b]">Quote</h3>
              <dl className="m-0 mt-2 grid gap-1.5 text-xs text-neutral-600 [&_dd]:m-0 [&_dd]:text-right [&_dd]:font-semibold [&_dd]:tabular-nums [&_dd]:text-[#12322b] [&>div]:flex [&>div]:items-baseline [&>div]:justify-between [&>div]:gap-2">
                <div><dt>Client pays</dt><dd className="text-sm">{tsh(d.quote.total)}</dd></div>
                <div><dt>Refundable deposit included</dt><dd>{tsh(d.quote.deposit)}</dd></div>
                <div><dt>Cleaning fee</dt><dd>{tsh(d.quote.cleaningFee)}</dd></div>
                <div className="mt-0.5 border-0 border-t border-solid border-[#d9e5e0] pt-1.5"><dt>Owner receives</dt><dd>{tsh(d.quote.ownerReceives)}</dd></div>
              </dl>
            </section>
            {(status === "EXPIRED" || deadline) && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-0 border-t border-solid border-[#d9e5e0] px-3.5 py-2 text-xs text-neutral-600 sm:col-span-2">
              {status === "EXPIRED" ? <strong className="font-semibold text-neutral-800">The request has expired.</strong> : deadline && <>
                <strong className="font-semibold text-neutral-800">{deadline.kind} ends</strong>
                <time dateTime={new Date(deadline.at).toISOString()}>{when(new Date(deadline.at).toISOString())} EAT</time>
                <span role="timer" className="rounded border border-solid border-[#c2dacf] bg-[#edf6f1] px-1.5 py-0.5 font-semibold tabular-nums text-[#07574f]">{formatRequestCountdown(deadline.at - now)} remaining</span>
              </>}
            </div>}
          </div>

          {canVerify && (
            <section className="rounded-lg border border-solid border-amber-200 bg-amber-50/60 p-3.5">
              <p className="m-0 flex items-center gap-2 text-[13px] font-semibold text-amber-900"><PhoneCall className="h-4 w-4" />Independent callback needed</p>
              <p className="m-0 mt-1 text-[12px] text-amber-900/80">A partner recorded the owner's confirmation by phone. Call the owner yourself before the client can pay.</p>
              <label className="mt-3 block text-[12px] font-medium text-neutral-700">Callback record
                <textarea className={`${field} mt-1 min-h-[76px]`} value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="Who you spoke with, when, and the exact event time they confirmed" />
              </label>
              <label className="mt-2 flex items-start gap-2 text-[12px] text-neutral-700"><input type="checkbox" className="mt-0.5 accent-[#02665e]" checked={attested} onChange={e => setAttested(e.target.checked)} />I contacted the owner myself and verified this confirmation.</label>
              <button type="button" className={`${btnPrimary} mt-3`} disabled={busy || !attested || note.trim().length < 12} onClick={() => void decide("VERIFY_CALL")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PhoneCall className="h-4 w-4" />}Record callback</button>
              {note.trim().length > 0 && note.trim().length < 12 && <p className="m-0 mt-1.5 text-[11px] text-neutral-500">Add a little more detail (12 characters at least).</p>}
            </section>
          )}

          {canApprove && (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-solid border-[#b9d6ca] bg-[#f2f8f5] p-3.5">
              <div className="flex min-w-0 items-start gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[#02665e] text-white"><ShieldCheck size={16} aria-hidden /></span>
                <div className="min-w-0">
                  <p className="m-0 text-[13px] font-semibold text-[#12322b]">{d.partnerAssigned ? "Partner has not approved yet" : "No partner on this request"}</p>
                  <p className="m-0 mt-0.5 text-[12px] text-neutral-600">{d.confirmationVia === "DESK_CALL" ? "NoLSAF verified the owner's yes by phone." : "The owner confirmed in their app."} Approve so the client can pay before the hold ends.</p>
                </div>
              </div>
              <button type="button" className={btnPrimary} disabled={busy} onClick={() => void decide("APPROVE")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}Approve availability</button>
            </section>
          )}

          {(d.partnerAssigned || canAssign) && (
            <section className="rounded-lg border border-solid border-[#b9d6ca] bg-[#f7fbf9] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[#e8f3ee] text-[#02665e]"><Handshake size={16} aria-hidden /></span>
                  <div className="min-w-0">
                    <h3 className="m-0 text-xs font-medium text-neutral-600">{d.partnerAssigned ? "Assigned sales partner" : "Assign a sales partner"}</h3>
                    {d.assignedPartner && <p className="m-0 mt-0.5 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-neutral-900">
                      {partnerName(d.assignedPartner)}{d.assignedPartner.name && d.assignedPartner.agentCode && <span className="font-mono text-[11px] font-normal text-neutral-600">{d.assignedPartner.agentCode}</span>}
                    </p>}
                    {d.partnerAssigned && !d.assignedPartner && <p className="m-0 mt-0.5 text-sm text-neutral-700">Partner details unavailable</p>}
                    {d.assignedPartner?.acceptedAt && <p className="m-0 mt-0.5 text-xs text-neutral-600">Accepted <time dateTime={d.assignedPartner.acceptedAt}>{when(d.assignedPartner.acceptedAt)} EAT</time></p>}
                  </div>
                </div>
                {d.partnerAssigned && <div className="flex flex-wrap items-center gap-2">
                  <Pill kind={d.partnerApprovedAt || d.assignedPartner?.accepted ? "teal" : "slate"}>{d.partnerApprovedAt ? "Availability approved" : d.assignedPartner?.accepted ? "Accepted" : "Assigned"}</Pill>
                  {canAssign && <button type="button" className={btn} aria-expanded={showPartnerPicker} disabled={busy} onClick={() => { setChangingPartner(value => !value); setPartner(""); }}>{changingPartner ? "Cancel change" : "Change partner"}</button>}
                </div>}
              </div>
              {showPartnerPicker && <div className="mt-3 border-0 border-t border-solid border-[#dbe8e1] pt-3">
                {partnerError ? <ErrorNote>{partnerError}</ErrorNote> : candidates === undefined ? <p role="status" className="m-0 text-xs text-neutral-600">Loading eligible partners…</p> : candidates.length === 0 ? <p className="m-0 text-xs text-neutral-600">{d.partnerAssigned ? "No other eligible partners are available." : "No eligible partners are available."}</p> : (
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <select className={`${field} bg-white`} disabled={busy} value={partner} onChange={e => setPartner(e.target.value)} aria-label={d.partnerAssigned ? "Replacement sales partner" : "Sales partner"}>
                      <option value="">Choose an eligible partner</option>
                      {candidates.map(p => <option key={p.id} value={p.id}>{partnerName(p)}{p.name && p.agentCode && ` · ${p.agentCode}`}</option>)}
                    </select>
                    <button type="button" className={btnPrimary} disabled={busy || !partner} onClick={() => void decide("ASSIGN")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}{d.partnerAssigned ? "Reassign" : "Assign"}</button>
                  </div>
                )}
              </div>}
            </section>
          )}

          {t && (
            <details className="group rounded-md border border-solid border-neutral-200 px-3 py-2.5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[13px] font-semibold text-neutral-800 [&::-webkit-details-marker]:hidden">Venue rules agreed for this quote<ChevronDown size={15} className="shrink-0 text-[#02665e] group-open:rotate-180" aria-hidden /></summary>
              <div className="mt-2 space-y-1.5 text-[12px] text-neutral-600">
                {t.description && <p className="m-0">{t.description}</p>}
                <p className="m-0">{SPACE_TYPES.find(x => x.key === t.spaceType)?.label || "Event venue"}{t.earliestStart && t.latestEnd && ` · ${t.earliestStart}–${endLabel(t.earliestStart, t.latestEnd)} EAT`}{t.noiseCutoff && ` · Quiet from ${t.noiseCutoff} EAT`}</p>
                <p className="m-0">{ALLOWED.filter(rule => t.allowed?.[rule.key]).map(rule => rule.label).join(" · ") || "Only activities agreed in the venue rules are allowed."}</p>
              </div>
            </details>
          )}

          <section aria-labelledby="event-request-activity" className="rounded-lg border border-solid border-neutral-200">
            <h3 id="event-request-activity" className="m-0 border-0 border-b border-solid border-neutral-100 px-3.5 py-2.5 text-[13px] font-semibold text-neutral-900">Request activity</h3>
            {d.events.length ? (
              <ol className="m-0 list-none divide-y divide-neutral-100 p-0">
                {d.events.map(e => {
                  const [title, role] = activityLabels[e.action] ?? [e.action.charAt(0) + e.action.slice(1).toLowerCase().replace(/_/g, " ")];
                  return <li key={e.id} className="grid gap-x-4 gap-y-1 px-3.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <div className="min-w-0">
                      <p className="m-0 text-[13px] font-semibold text-neutral-900">{title}</p>
                      <p className="m-0 mt-0.5 text-xs text-neutral-600">{e.actor ? <><span className="font-medium text-neutral-800">{e.actor.name || `User #${e.actor.id}`}</span>{role && ` · ${role}`}</> : role ? `${role} · Name not recorded` : "NoLSAF system"}</p>
                      {e.assignedPartner && <p className="m-0 mt-1 text-xs text-[#07574f]">Assigned to <strong>{partnerName(e.assignedPartner)}</strong>{e.assignedPartner.name && e.assignedPartner.agentCode && ` · ${e.assignedPartner.agentCode}`}</p>}
                    </div>
                    <time dateTime={e.createdAt} className="text-xs tabular-nums text-neutral-600">{when(e.createdAt)} EAT</time>
                    {e.details?.note && <p className="m-0 mt-0.5 whitespace-pre-wrap break-words rounded-md bg-neutral-50 px-2.5 py-1.5 text-xs text-neutral-700 sm:col-span-2">{e.details.note}</p>}
                  </li>;
                })}
              </ol>
            ) : <p className="m-0 px-3.5 py-2.5 text-[12px] text-neutral-600">No activity recorded yet.</p>}
          </section>
        </div>
      )}
    </RecordDialog>
  );
}
