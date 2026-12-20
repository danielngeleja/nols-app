"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BadgeCheck, Check, ChevronRight, CircleHelp, Clock3, History, LifeBuoy, LockKeyhole, Plus, RefreshCw, Search, Siren, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { TENANCY_STATUS_LABEL } from "./TenancyDetail";

type Severity = "EMERGENCY" | "HOLD" | "ISSUE";
type Report = { label: string; at: string; held: boolean; severity: Severity; closedAt: string | null; outcome: string | null };
export type SupportBooking = {
  ref: string;
  status: string;
  homeTitle: string | null;
  otherPartyName: string | null;
  disputedAt?: string | null;
  ownerReports?: Report[];
};
type Options = { reasons: { code: string; label: string; severity: Severity }[]; emergencyNumber?: string };
const endpoint = "/api/owner/long-stay/tenancies";
const active = ["RESERVED", "MOVE_IN", "ACTIVE", "ENDING", "OVERDUE", "DISPUTED"];
const detail = (ref: string) => "/owner/long-stays/" + encodeURIComponent(ref);
const primary = "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3.5 text-xs font-semibold text-white no-underline transition hover:bg-[#014e47] hover:text-white disabled:cursor-default disabled:opacity-50";
const secondary = "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 no-underline transition hover:border-emerald-600 hover:text-emerald-800 disabled:opacity-50";
const input = "w-full rounded-md border border-solid border-neutral-300 bg-white px-3 text-[13px] font-normal text-neutral-900 focus-visible:outline-emerald-700";
const eyebrow = "m-0 text-[10px] font-bold uppercase tracking-[0.13em] text-neutral-500";
const format = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", dateStyle: "medium", timeStyle: "short" });
const stamp = (value: string) => format.format(new Date(value)) + " EAT";
const identity = (item: SupportBooking) => [item.otherPartyName, item.ref].filter(Boolean).join(" · ");
const matches = (item: SupportBooking, text: string) =>
  [item.homeTitle, item.otherPartyName, item.ref, ...(item.ownerReports ?? []).map(report => report.label)].join(" ").toLowerCase().includes(text.trim().toLowerCase());

function ReportForm({ item, back, sent }: {
  item: SupportBooking;
  back: () => void;
  sent: (ref: string, message: string) => void;
}) {
  const [options, setOptions] = useState<Options | null>(null);
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const url = endpoint + "/" + encodeURIComponent(item.ref);
  useEffect(() => {
    const controller = new AbortController();
    apiClient.get<{ problems?: Options }>(url, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setOptions(data.problems ?? { reasons: [] }); })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load reporting options. Open the booking to continue."); });
    return () => controller.abort();
  }, [url]);
  const reason = options?.reasons.find(choice => choice.code === code);
  async function submit() {
    if (busy || !reason || note.trim().length < 10) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await apiClient.post<{ frozen: boolean; emergencyNumber?: string }>(url + "/dispute", { code, note: note.trim() });
      sent(item.ref, data.frozen ? "Report submitted. The tenancy is on hold for NoLSAF review." :
        data.emergencyNumber ? "NoLSAF has been alerted. Police " + data.emergencyNumber + "." : "Report submitted to NoLSAF for follow-up.");
    } catch (err) {
      const message = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(typeof message === "string" ? message : "Submission could not be confirmed. Check booking activity before trying again.");
      setBusy(false);
    }
  }
  return (
    <form className="space-y-3 p-4 @lg:p-5" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className={eyebrow}>New report</p>
          <h2 className="my-1 text-base font-bold">{item.homeTitle || "Long stay"}</h2>
          <p className="m-0 text-xs text-neutral-600">{identity(item)}</p>
        </div>
        <button type="button" className={secondary} disabled={busy} onClick={back}>Change booking</button>
      </div>
      {error && <p role="alert" className="m-0 text-sm text-red-800">{error}</p>}
      {!options && !error && <p role="status" className="text-sm text-neutral-600">Loading report options…</p>}
      {options && !options.reasons.length && <p className="text-sm text-neutral-600">No new reports are available at this booking stage.</p>}
      {options && options.reasons.length > 0 && <>
        <fieldset disabled={busy} className="m-0 grid min-w-0 gap-3 border-0 p-0">
          <label className="grid gap-1.5 text-xs font-bold">What happened?
            <select required className={input + " h-10"} value={code} onChange={event => { setCode(event.target.value); setError(""); }}>
              <option value="">Select a reason</option>
              {options.reasons.map(choice => <option key={choice.code} value={choice.code}>{choice.label}</option>)}
            </select>
          </label>
          {reason && <div role="status" className={"rounded-md px-3 py-2.5 text-[13px] leading-5 " + (reason.severity === "ISSUE" ? "bg-sky-50 text-sky-900" : "bg-red-50 text-red-900")}>
            {reason.severity === "EMERGENCY" ? <>This alerts NoLSAF immediately. {options.emergencyNumber && <a className="font-bold text-red-900 underline" href={"tel:" + options.emergencyNumber}>Call police {options.emergencyNumber}</a>}</>
              : reason.severity === "HOLD" ? "Submitting this report puts the tenancy on hold and may delay the first-month payout until NoLSAF decides." : "NoLSAF will follow up with both parties. This report does not put the tenancy on hold."}
          </div>}
          <label className="grid gap-1.5 text-xs font-bold">Details
            <textarea required minLength={10} maxLength={500} rows={4} value={note} onChange={event => setNote(event.target.value)}
              placeholder="Describe what happened and when. Leave out passwords and payment codes." className={input + " resize-y py-2 leading-5"} />
            <span className="text-right text-[11px] font-normal tabular-nums text-neutral-500">10 characters minimum · {note.length}/500</span>
          </label>
        </fieldset>
      </>}
      <div className="flex flex-wrap items-center gap-2">
        {options?.reasons.length ? <button type="submit" className={primary} disabled={busy || !reason || note.trim().length < 10}>{busy ? "Submitting…" : reason?.severity === "HOLD" ? "Report and put on hold" : "Report to NoLSAF"}</button> : null}
        {!busy && <Link className={secondary} href={detail(item.ref) + "?tab=handover"}>Open booking <ArrowUpRight className="size-3.5" aria-hidden /></Link>}
      </div>
    </form>
  );
}

function BookingPicker({ choose, close }: { choose: (item: SupportBooking) => void; close: () => void }) {
  const [items, setItems] = useState<SupportBooking[] | null>(null);
  const [query, setQuery] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    apiClient.get<{ items: SupportBooking[] }>(endpoint, { params: { scope: "open" }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setItems(data.items); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);
  const choices = items?.filter(item => active.includes(item.status) && matches(item, query)) ?? [];
  return <div className="p-4 @lg:p-5">
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="m-0 text-sm font-bold">Which booking needs help?</h2>
      <button type="button" className={secondary} onClick={close}><X className="size-4" aria-hidden />Cancel</button>
    </div>
    {items && <input type="search" aria-label="Find booking" placeholder="Property, tenant or booking reference" className={input + " mb-2 h-10"} value={query} onChange={event => setQuery(event.target.value)} />}
    {failed ? <p role="alert">Could not load bookings.</p> : !items ? <p role="status">Loading bookings…</p> : !choices.length ?
      <p className="text-[13px] text-neutral-600">{query ? "No matching bookings." : "No eligible bookings found. You can report a problem once a booking is reserved."}</p> :
      <div className="max-h-80 divide-y divide-neutral-100 overflow-y-auto">
        {choices.map(item => <button type="button" key={item.ref} onClick={() => choose(item)} className="flex w-full cursor-pointer items-center gap-3 border-0 bg-white px-2 py-3 text-left hover:bg-emerald-50">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><strong className="block text-sm">{item.homeTitle || "Long stay"}</strong><span className="text-xs text-neutral-600">{identity(item)}</span></span>
          <span className="text-xs text-neutral-600">{TENANCY_STATUS_LABEL[item.status] ?? item.status}</span><ChevronRight className="size-4" aria-hidden />
        </button>)}
      </div>}
    {items && items.length >= 100 && <p className="text-xs text-neutral-500">Showing eligible bookings from the latest 100 open stays.</p>}
    <Link className="mt-3 inline-block text-xs font-bold text-emerald-800" href="/owner/long-stays/bookings">All bookings ↗</Link>
  </div>;
}

function queue(item: SupportBooking) {
  if (item.status === "DISPUTED") return "hold";
  if (item.ownerReports?.some(report => !report.held && !report.closedAt)) return "follow";
  return "history";
}
const groups = [
  { key: "hold", title: "On hold", note: "Awaiting a decision", Icon: LockKeyhole, tone: "bg-amber-50 text-amber-800" },
  { key: "follow", title: "Follow-up", note: "Open owner reports", Icon: Clock3, tone: "bg-sky-50 text-sky-800" },
  { key: "history", title: "History", note: "Other recorded cases", Icon: History, tone: "bg-neutral-100 text-neutral-600" },
] as const;

function CaseDetail({ item, report }: { item: SupportBooking; report: () => void }) {
  const reports = item.ownerReports ?? [];
  const path = detail(item.ref);
  const hold = item.status === "DISPUTED";
  return <div className="min-w-0 p-4 @lg:p-5">
    <p className={eyebrow}>Booking details</p>
    <h2 className="mb-1 mt-2 text-base font-bold [overflow-wrap:anywhere]">{item.homeTitle || "Long stay"}</h2>
    <p className="m-0 text-xs text-neutral-600 [overflow-wrap:anywhere]">{identity(item)} · {TENANCY_STATUS_LABEL[item.status] ?? item.status}</p>
    {hold && <div className="mt-4 rounded-md bg-amber-50 p-3 text-[13px] leading-5 text-amber-900">
      <strong className="block">Tenancy on hold</strong>NoLSAF is reviewing the dispute.{item.disputedAt && <span className="mt-1 block text-xs">{stamp(item.disputedAt)}</span>}
    </div>}
    {reports.length > 0 ? <ol className="mb-0 mt-4 max-h-80 list-none overflow-y-auto p-0">
      {reports.map((r, i) => {
        const Icon = r.closedAt ? BadgeCheck : r.severity === "EMERGENCY" ? Siren : r.held ? LockKeyhole : Clock3;
        return <li key={r.at + i} className="relative flex gap-3 pb-4 after:absolute after:bottom-0 after:left-[11px] after:top-6 after:w-px after:bg-neutral-200 last:after:hidden">
          <span className={"grid size-6 shrink-0 place-items-center rounded-md " + (r.closedAt ? "bg-emerald-50 text-emerald-800" : r.severity === "EMERGENCY" ? "bg-rose-50 text-rose-700" : "bg-neutral-100 text-neutral-600")}><Icon className="size-3.5" aria-hidden /></span>
          <div className="min-w-0">
            <strong className="text-[13px]">{r.label}</strong>
            <p className="mb-0 mt-0.5 text-[11px] text-neutral-500">Reported {stamp(r.at)}</p>
            <p className="mb-0 mt-1 text-xs font-medium text-neutral-700">{r.closedAt ? (r.outcome || "Closed") + " · " + stamp(r.closedAt) : r.held ? "Dispute recorded · See booking activity" : "Awaiting follow-up"}</p>
          </div>
        </li>;
      })}
    </ol> : <p className="my-4 text-[13px] text-neutral-600">See booking activity for recorded updates and decisions.</p>}
    <div className="flex flex-wrap gap-2 border-0 border-t border-solid border-neutral-200 pt-3">
      <Link href={path + "?tab=activity"} className={primary}>Booking activity <ArrowUpRight className="size-3.5" aria-hidden /></Link>
      <Link href={path + "?tab=money"} className={secondary}>Payments</Link>
      {active.includes(item.status) && <>
        <Link href={path + "?tab=handover"} className={secondary}>Handover</Link>
        <button type="button" onClick={report} className={secondary}>New report</button>
      </>}
    </div>
  </div>;
}

export default function OwnerProblemDesk({ bookings, loading, error, refresh }: {
  bookings: SupportBooking[]; loading: boolean; error: boolean; refresh: () => void;
}) {
  const [filter, setFilter] = useState<"all" | ReturnType<typeof queue>>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [mode, setMode] = useState<"browse" | "pick" | SupportBooking>("browse");
  const [notice, setNotice] = useState("");
  const ready = !loading && !error;
  const browsing = mode === "browse";
  const visible = bookings.filter(item => (filter === "all" || queue(item) === filter) && matches(item, query));
  const current = visible.find(item => item.ref === selected) ?? visible[0];
  function chooseGroup(key: typeof filter) {
    setFilter(key); setSelected(""); setQuery("");
  }
  function start() { setNotice(""); setMode("pick"); }
  return <section aria-labelledby="support-heading" className="@container my-2 overflow-hidden rounded-lg bg-white text-neutral-950 shadow-[0_14px_38px_-32px_rgba(15,23,42,0.5)] ring-1 ring-neutral-200">
    <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 @lg:px-5">
      <div>
        <p className="m-0 text-[10px] font-bold uppercase tracking-[0.17em] text-emerald-700">Long stays</p>
        <h1 id="support-heading" className="mb-0 mt-0.5 text-xl font-bold tracking-tight">Problems &amp; support</h1>
      </div>
      {browsing && <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={loading} aria-label="Refresh reports" title="Refresh reports" onClick={refresh} className="grid size-9 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-neutral-500 hover:bg-neutral-100"><RefreshCw className={loading ? "size-4 motion-safe:animate-spin" : "size-4"} aria-hidden /></button>
        <Link href="/owner/long-stays/bookings" className={secondary}>All bookings <ArrowUpRight className="size-3.5" aria-hidden /></Link>
        <button type="button" className={primary} onClick={start}><Plus className="size-4" aria-hidden />Report a problem</button>
      </div>}
    </header>
    {!browsing ? <div className="border-0 border-t border-solid border-neutral-200">
      {mode === "pick" ? <BookingPicker choose={setMode} close={() => setMode("browse")} /> :
        typeof mode === "object" && <ReportForm key={mode.ref} item={mode} back={() => setMode("pick")} sent={(ref, message) => {
          chooseGroup("all"); setSelected(ref); setNotice(message); setMode("browse"); refresh();
        }} />}
    </div> : <>
      <div role="group" aria-label="Filter bookings by support status" className="grid grid-cols-3 gap-2 bg-neutral-50 p-2 @lg:p-3">
        {groups.map(({ key, title, note, Icon, tone }) => (
          <button key={key} type="button" disabled={!ready} onClick={() => chooseGroup(filter === key ? "all" : key)} aria-pressed={filter === key}
            className="flex min-w-0 cursor-pointer flex-col items-start gap-1 rounded-md border-0 bg-white p-2.5 text-left ring-1 ring-neutral-200 transition hover:ring-emerald-600 aria-pressed:bg-emerald-50 aria-pressed:ring-emerald-700 @2xl:flex-row @2xl:items-center @2xl:gap-3 @2xl:px-3.5">
            <span className={"grid size-8 shrink-0 place-items-center rounded-md " + tone}><Icon className="size-4" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold text-neutral-900 @lg:text-[13px]">{title}</span>
              <span className="mt-0.5 hidden text-[11px] text-neutral-500 @2xl:block">{note}</span>
            </span>
            <span className="text-lg font-bold tabular-nums text-neutral-900">{ready ? bookings.filter(item => queue(item) === key).length : "—"}</span>
          </button>
        ))}
      </div>
      {notice && <p role="status" className="m-0 flex items-center gap-2 bg-emerald-50 px-5 py-3 text-[13px] font-medium text-emerald-900"><Check className="size-4" aria-hidden />{notice}</p>}
      {!ready ? <div className="flex items-center gap-3 p-5 text-sm text-neutral-600" role={error ? "alert" : "status"}>
        {error ? <>Reports could not be loaded. <button type="button" onClick={refresh} className={secondary}>Retry</button></> : "Loading reports…"}
      </div> : !bookings.length ? <div className="flex flex-wrap items-center gap-3 px-4 py-5 @lg:px-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-emerald-50 text-emerald-700"><BadgeCheck className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="m-0 text-sm font-bold">{filter === "all" ? "No reported problems" : filter === "hold" ? "No bookings on hold" : filter === "follow" ? "No reports awaiting follow-up" : "No past cases"}</h2>
          <p className="mb-0 mt-1 text-[13px] leading-5 text-neutral-600">{filter === "hold" ? "Disputes that pause a tenancy appear here until NoLSAF decides." : filter === "follow" ? "Reports that need attention without pausing a tenancy appear here." : "Select a booking to report an issue. NoLSAF’s updates will appear here."}</p>
        </div>
        <button type="button" className={secondary} onClick={start}>Find a booking <ChevronRight className="size-4" aria-hidden /></button>
      </div> : <div className="grid @3xl:grid-cols-[minmax(0,40%)_minmax(0,1fr)]">
        <div className="min-w-0 border-0 border-b border-solid border-neutral-200 @3xl:border-b-0 @3xl:border-r">
          <div className="space-y-2 p-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="m-0 text-xs font-bold">Bookings · {visible.length} of {bookings.length}</h2>
              {(filter !== "all" || query) && <button type="button" onClick={() => chooseGroup("all")} className="cursor-pointer border-0 bg-transparent text-xs font-semibold text-emerald-800">Clear filters</button>}
            </div>
            <label className="relative block">
              <Search className="absolute left-3 top-2.5 size-4 text-neutral-400" aria-hidden />
              <input type="search" aria-label="Search property, tenant, reference or issue" value={query} onChange={event => setQuery(event.target.value)} placeholder="Property, tenant, reference or issue" className={input + " h-9 pl-9"} />
            </label>
          </div>
          <div className="max-h-56 overflow-y-auto @3xl:max-h-[28rem]">
            {visible.map(item => {
              const group = groups.find(group => group.key === queue(item))!;
              const urgent = item.ownerReports?.some(r => r.severity === "EMERGENCY" && !r.closedAt);
              return <button type="button" key={item.ref} aria-pressed={current?.ref === item.ref} onClick={() => setSelected(item.ref)}
                className="block w-full cursor-pointer border-0 border-t border-solid border-neutral-100 bg-white px-4 py-3 text-left transition hover:bg-neutral-50 aria-pressed:bg-[#f0f9f6] aria-pressed:shadow-[inset_3px_0_0_#02665e]">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="min-w-0 text-[13px] [overflow-wrap:anywhere]">{item.homeTitle || "Long stay"}</strong>
                  <span className={"rounded px-2 py-1 text-[10px] font-bold " + (urgent ? "bg-rose-50 text-rose-800" : group.tone)}>{urgent ? "Emergency" : group.title}</span>
                </span>
                <span className="mt-1 block text-xs text-neutral-600 [overflow-wrap:anywhere]">{identity(item)}</span>
              </button>;
            })}
          </div>
          {bookings.length >= 100 && <p className="px-3 text-xs text-neutral-500">Latest 100 bookings with reports.</p>}
        </div>
        {current ? <CaseDetail item={current} report={() => { setNotice(""); setMode(current); }} /> :
          <div className="flex items-center justify-center gap-3 p-6 text-sm text-neutral-600">No matching bookings. <button type="button" className={secondary} onClick={() => chooseGroup("all")}>Show all</button></div>}
      </div>}
    </>}
    <footer className="flex flex-wrap items-center justify-between gap-2 border-0 border-t border-solid border-neutral-200 px-4 py-3 text-xs @lg:px-5">
      <span className="inline-flex items-center gap-2 text-neutral-600"><CircleHelp className="size-4" aria-hidden />Need help with something outside a booking?</span>
      <Link className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 no-underline hover:underline" href="/owner/support"><LifeBuoy className="size-4" aria-hidden />Contact support <ArrowUpRight className="size-3.5" aria-hidden /></Link>
    </footer>
  </section>;
}
