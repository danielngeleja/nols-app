"use client";

/**
 * Long stays for the landlord or the tenant: what needs them now, where each
 * stay stands, and the history. One component, worded for each side; every
 * status and deadline comes from the server.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlarmClock, ArrowRight, ArrowUpDown, BadgeCheck, CalendarCheck, CalendarRange, ChevronRight, ClipboardCheck, FileSignature, Home, KeyRound, Loader2, ReceiptText, Search, SlidersHorizontal, Wallet } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { HomesAtAGlance, useOwnerHomes } from "./LongStayHomes";
import { homeProgress } from "./homeProgress";
import OwnerLongStayHeader from "./OwnerLongStayHeader";
import TablePagination from "@/components/TablePagination";

type Side = "TENANT" | "LANDLORD";
import { ownerNextStep } from "./ownerNextStep";

type Item = {
  landlordMoveInConfirmed?: boolean;
  needsHandover?: boolean;
  replyBy?: string | null;
  ref: string;
  status: string;
  homeTitle: string | null;
  otherPartyName: string | null;
  moveInDate: string | null;
  termMonths: number | null;
  endDate: string | null;
  confirmBy: string | null;
  paymentDueAt: string | null;
  leaseSigned: { tenant: boolean; landlord: boolean } | null;
  currency: string | null;
  monthlyRent: number | null;
  receiptAvailable?: boolean;
  updatedAt: string;
};

const TONE: Record<string, string> = {
  OFFERED: "bg-amber-50 text-amber-800",
  ACCEPTED: "bg-sky-50 text-sky-800",
  AWAITING_PAYMENT: "bg-sky-50 text-sky-800",
  RESERVED: "bg-emerald-50 text-emerald-800",
  MOVE_IN: "bg-emerald-50 text-emerald-800",
  ACTIVE: "bg-[#02665e]/10 text-[#02665e]",
  ENDING: "bg-amber-50 text-amber-800",
  OVERDUE: "bg-red-50 text-red-700",
  DISPUTED: "bg-red-50 text-red-700",
  ENDED: "bg-slate-100 text-slate-600",
  CANCELLED: "bg-slate-100 text-slate-500",
};
const LABEL: Record<Side, Record<string, string>> = {
  LANDLORD: {
    OFFERED: "To confirm", ACCEPTED: "Lease to sign", AWAITING_PAYMENT: "Tenant paying", RESERVED: "Reserved", MOVE_IN: "Moving in",
    ACTIVE: "Let", ENDING: "Ending", OVERDUE: "Overdue", DISPUTED: "Under review", ENDED: "Ended", CANCELLED: "Closed",
  },
  TENANT: {
    OFFERED: "Waiting for landlord", ACCEPTED: "Lease to sign", AWAITING_PAYMENT: "To pay", RESERVED: "Reserved", MOVE_IN: "Moving in",
    ACTIVE: "Living there", ENDING: "Ending", OVERDUE: "Overdue", DISPUTED: "Under review", ENDED: "Ended", CANCELLED: "Closed",
  },
};

function dayLabel(iso: string | null) {
  return iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
}
function left(iso: string | null) {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "time is up";
  const h = Math.floor(ms / 3_600_000);
  return h >= 1 ? `${h}h left` : `${Math.max(1, Math.round(ms / 60_000))}m left`;
}
function money(value: number | null, currency: string | null) {
  return value == null || !currency ? "" : `${currency} ${value.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
}

/** What the reader should do next on this stay, if anything. */
function nextStep(item: Item, side: Side): { text: string; urgent: boolean } | null {
  const s = item.status;
  if (side === "LANDLORD") {
    const step = ownerNextStep(item);
    return { text: step.text + (step.deadline ? ` · ${left(step.deadline)}` : ""), urgent: step.who === "You" };
  }

  if (s === "OFFERED") return { text: item.confirmBy ? `Response window · ${left(item.confirmBy)}` : "The landlord will respond next", urgent: false };
  if (s === "ACCEPTED") return item.leaseSigned?.tenant ? { text: "Waiting for the landlord to sign", urgent: false } : { text: "Read and sign the lease", urgent: true };
  if (s === "AWAITING_PAYMENT") return { text: item.paymentDueAt ? `Pay the first month · ${left(item.paymentDueAt)}` : "Pay the first month", urgent: true };
  if (s === "DISPUTED") return item.replyBy ? { text: `Answer the reported problem · ${left(item.replyBy)}`, urgent: true } : { text: "NoLSAF is reviewing a problem", urgent: false };
  if (item.needsHandover || (s === "MOVE_IN" && item.needsHandover == null)) return { text: "Confirm your payment and keys", urgent: true };
  if (s === "MOVE_IN") return { text: "Your handover is recorded", urgent: false };
  return null;
}

type ListProps = { side: Side; detailBase: string; intro?: string; extra?: React.ReactNode; hideHeading?: boolean; ownerActions?: boolean };

export default function TenancyList(props: ListProps) {
  if (props.side === "TENANT" && props.hideHeading) return <TenantBookings detailBase={props.detailBase} />;
  return <TenancyOverview {...props} />;
}

const bookingFilters = {
  open: [
    ["all", "All statuses"], ["action", "Needs my action"], ["waiting", "Waiting for landlord"], ["moving", "Move-in"], ["active", "In progress"],
  ],
  closed: [["all", "All statuses"], ["ended", "Ended"], ["cancelled", "Closed"]],
} as const;
const bookingSorts = [["priority", "Needs action first"], ["recent", "Recently updated"], ["move-in", "Move-in date"]] as const;
type BookingScope = keyof typeof bookingFilters;
type BookingFilter = (typeof bookingFilters)[BookingScope][number][0];
type BookingSort = (typeof bookingSorts)[number][0];
type BookingResults = { items: Item[]; pagination: { page: number; pageSize: number; total: number }; counts: Record<BookingScope, number> };

function TenantBookings({ detailBase }: { detailBase: string }) {
  const [scope, setScope] = useState<BookingScope>("open");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<BookingFilter>("all");
  const [sort, setSort] = useState<BookingSort>("priority");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<BookingResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const searching = Boolean(query || filter !== "all");
  const appliedSort = scope === "closed" && sort === "priority" ? "recent" : sort;

  useEffect(() => {
    if (search.trim() === query) return;
    const timer = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 250);
    return () => window.clearTimeout(timer);
  }, [search, query]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    apiClient.get<BookingResults>("/api/customer/long-stay/tenancies", {
      params: { scope, page, q: query, filter, sort: appliedSort }, signal: controller.signal,
    }).then(({ data }) => {
      if (!controller.signal.aborted) setResult(data);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load your long stays.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [scope, page, query, filter, appliedSort, retry]);

  const control = "box-border flex min-h-9 min-w-0 items-center gap-2 rounded-md border border-solid border-slate-200 bg-white px-2.5 focus-within:border-[#02665e]";
  return (
    <section aria-labelledby="tenant-stays-title" className="@container min-w-0 overflow-hidden rounded-lg border border-solid border-[#d9e7e2] bg-white">
      <header className="flex flex-wrap items-center justify-between gap-3 bg-[#f8fbfa] px-4 py-3.5 sm:px-5">
        <h2 id="tenant-stays-title" className="m-0 text-lg font-bold tracking-tight text-slate-950">Reservations</h2>
        <div role="group" aria-label="Booking period" className="inline-flex gap-0.5 rounded-md bg-[#eaf3ef] p-0.5">
          {(["open", "closed"] as const).map((key) => (
            <button key={key} type="button" aria-pressed={scope === key} onClick={() => {
              if (key !== scope) { setScope(key); setFilter("all"); setPage(1); }
            }} className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded border-0 px-2.5 text-xs font-semibold [font-family:inherit] ${scope === key ? "bg-white text-[#165c51] shadow-sm" : "bg-transparent text-slate-600 hover:text-slate-900"}`}>
              {key === "open" ? "Current" : "History"}
              {result && <span className="tabular-nums text-slate-600">{result.counts[key]}</span>}
            </button>
          ))}
        </div>
      </header>
      <div className="grid grid-cols-2 gap-2 border-0 border-y border-solid border-[#e5efeb] px-4 py-3 @2xl:grid-cols-[minmax(0,1fr)_auto_auto] sm:px-5">
        <label className={`${control} col-span-2 @2xl:col-span-1`}>
          <Search className="size-4 shrink-0 text-[#02665e]" aria-hidden />
          <input type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} aria-label="Search long-stay bookings" placeholder="Search property or booking reference" className="min-h-9 w-full min-w-0 border-0 bg-transparent p-0 text-sm focus:outline-none" />
        </label>
        <label className={control}>
          <SlidersHorizontal className="size-3.5 shrink-0 text-[#02665e]" aria-hidden />
          <select aria-label="Filter by booking status" value={filter} onChange={(event) => { setFilter(event.target.value as BookingFilter); setPage(1); }}
            className="min-h-9 w-full min-w-0 cursor-pointer border-0 bg-transparent text-xs text-slate-800 focus:outline-none">
            {bookingFilters[scope].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className={control}>
          <ArrowUpDown className="size-3.5 shrink-0 text-[#02665e]" aria-hidden />
          <select aria-label="Sort long-stay bookings" value={appliedSort} onChange={(event) => { setSort(event.target.value as BookingSort); setPage(1); }}
            className="min-h-9 w-full min-w-0 cursor-pointer border-0 bg-transparent text-xs text-slate-800 focus:outline-none">
            {bookingSorts.filter(([value]) => scope === "open" || value !== "priority").map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {(search || filter !== "all") && <button type="button" onClick={() => { setSearch(""); setQuery(""); setFilter("all"); setPage(1); }}
          className="col-span-2 w-fit cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-[#02665e] hover:underline">Clear search and filters</button>}
      </div>
      <div aria-busy={loading}>
        {loading ? <p role="status" className="m-0 flex min-h-24 items-center justify-center gap-2 text-sm text-slate-600"><Loader2 className="size-4 animate-spin" aria-hidden />Loading long stays</p>
          : error ? <div className="px-5 py-4"><p role="alert" className="m-0 text-sm text-red-700">{error}</p><button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-2 cursor-pointer rounded-md border border-solid border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#02665e]">Try again</button></div>
          : !result?.items.length ? <EmptyState side="TENANT" scope={scope} searching={searching} />
          : <>
            <ul className="m-0 list-none divide-y divide-[#e5efeb] p-0">
              {result.items.map((item) => {
                const step = nextStep(item, "TENANT");
                const href = `${detailBase}/${encodeURIComponent(item.ref)}`;
                return (
                  <li key={item.ref} className="grid min-w-0 @2xl:grid-cols-[minmax(0,1fr)_auto]">
                    <Link href={href} className="group grid min-w-0 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5 text-slate-900 no-underline hover:bg-[#f8fbfa] hover:no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#02665e] @2xl:grid-cols-[2.25rem_minmax(0,1fr)_minmax(0,0.85fr)_auto] sm:px-5">
                      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-[#e9f4f0] text-[#02665e]"><Home className="size-4.5" aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <span className="break-words text-sm font-bold text-slate-950">{item.homeTitle || "Long stay"}</span>
                          <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${TONE[item.status] ?? "bg-slate-100 text-slate-700"}`}>{LABEL.TENANT[item.status] ?? item.status}</span>
                        </span>
                        {step && <span className={`mt-1 block text-xs font-medium ${step.urgent ? "text-amber-900" : "text-slate-600"}`}>{step.text}</span>}
                      </span>
                      <span className="col-start-2 row-start-2 -mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 @2xl:col-start-3 @2xl:row-start-1 @2xl:mt-0">
                        {item.moveInDate && <span><time dateTime={item.moveInDate}>{dayLabel(item.moveInDate)}</time>{item.endDate && <> to <time dateTime={item.endDate}>{dayLabel(item.endDate)}</time></>}</span>}
                        {item.termMonths ? <span>{item.termMonths} {item.termMonths === 1 ? "month" : "months"}</span> : null}
                        {item.monthlyRent != null && item.currency && <span>{money(item.monthlyRent, item.currency)} / month</span>}
                      </span>
                      <span className="col-start-3 row-start-1 flex items-center gap-1 text-xs font-semibold text-[#02665e] @2xl:col-start-4"><span className="sr-only">Open booking</span><ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden /></span>
                    </Link>
                    {item.receiptAvailable && <Link href={`${href}/receipt`} aria-label={`View receipt for ${item.homeTitle || "long stay"}`} className="mb-3 ml-[3.9rem] inline-flex min-h-8 w-fit items-center gap-1.5 self-center rounded-md border border-solid border-[#c5ded4] px-2.5 text-xs font-semibold text-[#02665e] no-underline hover:bg-[#edf6f2] @2xl:my-0 @2xl:ml-0 @2xl:mr-4 sm:ml-[4.25rem]"><ReceiptText className="size-3.5" aria-hidden />Receipt</Link>}
                  </li>
                );
              })}
            </ul>
            <TablePagination {...result.pagination} onPageChange={setPage} />
          </>}
      </div>
    </section>
  );
}


const actionFilters = [
  { key: "all", label: "All actions", Icon: CalendarCheck },
  { key: "overview", label: "Requests", Icon: ClipboardCheck },
  { key: "agreement", label: "Agreements", Icon: FileSignature },
  { key: "handover", label: "Handovers", Icon: KeyRound },
] as const;

const actionColumns = "@4xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1.2fr)_9rem] @4xl:gap-x-5";

/** Stays that are moving without the owner: who is on it, and when. */
function ComingUp({ items, detailBase }: { items: Item[]; detailBase: string }) {
  const rows = items.map(item => {
    const step = ownerNextStep(item);
    const day = step.deadline ? step.deadline.slice(0, 10) : ["RESERVED", "ACCEPTED"].includes(item.status) ? item.moveInDate : item.status === "DISPUTED" ? null : item.endDate;
    return { item, step, day };
  }).sort((a, b) => (a.day ?? "9999").localeCompare(b.day ?? "9999"));
  return (
    <section aria-labelledby="coming-up" className="border-0 border-t border-solid border-slate-200">
      <h2 id="coming-up" className="m-0 px-4 pt-4 text-[15px] font-semibold text-slate-950 @lg:px-5">Coming up</h2>
      <ol className="m-0 list-none px-4 pb-2 pt-1 @lg:px-5">
        {rows.slice(0, 6).map(({ item, step, day }) => (
          <li key={item.ref} className="border-0 border-t border-solid border-slate-100 first:border-t-0">
            <Link href={detailBase + "/" + encodeURIComponent(item.ref) + "?tab=" + step.tab} className="group flex items-center gap-3 py-3 text-slate-900 no-underline hover:no-underline">
              <span className="box-border grid w-12 shrink-0 place-items-center rounded-lg border border-solid border-slate-200 bg-slate-50 py-1.5 text-center">
                {day ? <><span className="text-base font-bold leading-none tabular-nums">{Number(day.slice(8, 10))}</span><span className="mt-0.5 text-[11px] font-semibold text-slate-600">{new Date(day.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}</span></> : <AlarmClock className="size-4 text-slate-600" aria-label="No date yet" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold group-hover:text-[#02665e]">{step.who === "Tenant" ? "Tenant: " : step.who === "NoLSAF" ? "NoLSAF: " : ""}{step.who === "Scheduled" && day && day === item.endDate ? "Lease ends" : step.text}</span>
                <span className="block truncate text-[13px] text-slate-600">{[item.homeTitle || "Long stay", item.otherPartyName].filter(Boolean).join(" · ")}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden />
            </Link>
          </li>
        ))}
      </ol>
      {rows.length > 6 && <Link href="/owner/long-stays/bookings" className="block px-5 pb-4 text-[13px] font-semibold text-[#02665e]">See all bookings</Link>}
    </section>
  );
}

function OwnerActions({ items, upcoming, loading, error, capped, detailBase }: {
  items: Item[]; upcoming: Item[]; loading: boolean; error: string; capped: boolean; detailBase: string;
}) {
  const [filter, setFilter] = useState<(typeof actionFilters)[number]["key"]>("all");
  const [search, setSearch] = useState("");
  const homes = useOwnerHomes();
  const yourHomes = homes.data?.homes.filter(home => homeProgress(home, homes.data?.account).who === "You").length ?? 0;
  const query = search.trim().toLowerCase();
  const rows = items.map(item => ({ item, step: ownerNextStep(item) }));
  const visible = rows.filter(({ item, step }) =>
    (filter === "all" || step.tab === filter) &&
    [item.homeTitle, item.otherPartyName, item.ref].join(" ").toLowerCase().includes(query)
  ).sort((a, b) => {
    const dueA = a.step.deadline ? Date.parse(a.step.deadline) : Infinity;
    const dueB = b.step.deadline ? Date.parse(b.step.deadline) : Infinity;
    return dueA - dueB || (a.item.homeTitle ?? "").localeCompare(b.item.homeTitle ?? "");
  });

  return (
    <section aria-labelledby="owner-queue" className="@container my-2 overflow-hidden rounded-md border border-solid border-[#d7e4df] bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 @lg:px-5 @lg:py-4">
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded bg-[#e8f4ef] text-[#02665e]"><CalendarRange className="size-5" aria-hidden /></span>
          <h1 id="owner-queue" className="m-0 text-lg font-semibold tracking-tight text-slate-950 @lg:text-xl">Long-stay actions</h1>
        </div>
        <Link href="/owner/long-stays/bookings" className="inline-flex min-h-9 items-center gap-2 text-[13px] font-semibold text-[#02665e] no-underline hover:underline focus-visible:outline-teal-700">
          All bookings <ArrowRight className="size-4" aria-hidden />
        </Link>
      </header>

      {error ? (
        <p role="alert" className="m-0 bg-red-50 px-5 py-4 text-sm text-red-800">{error}</p>
      ) : loading ? (
        <p role="status" className="m-0 flex items-center gap-2 bg-slate-50 px-5 py-4 text-sm text-slate-600">
          <Loader2 className="size-4 animate-spin text-[#02665e]" aria-hidden />Loading actions…
        </p>
      ) : !rows.length ? (
        <div role="status" className="flex items-center gap-3 border-0 border-t border-solid border-slate-200 px-4 py-5 @lg:px-5">
          <span className={"grid size-11 shrink-0 place-items-center rounded-lg " + (yourHomes ? "bg-amber-50 text-amber-700" : "bg-[#e8f4ef] text-[#02665e]")}>{yourHomes ? <AlarmClock className="size-5" aria-hidden /> : <BadgeCheck className="size-5" aria-hidden />}</span>
          <div>
            <p className="m-0 text-base font-semibold text-slate-950">{yourHomes ? (yourHomes === 1 ? "One home needs you" : yourHomes + " homes need you") : "Nothing needs you now"}</p>
            <p className="m-0 mt-0.5 text-[13px] text-slate-600">{yourHomes ? "No booking is waiting for you." : upcoming.length ? "Here is what happens next." : "We will notify you when a tenant reserves."}</p>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-col-reverse justify-between gap-2 px-3 @lg:px-5 @5xl:flex-row @5xl:items-center">
            <div role="group" aria-label="Filter actions" className="grid grid-cols-2 gap-x-2 @2xl:flex @2xl:gap-x-5">
              {actionFilters.map(({ key, label, Icon }) => {
                const count = key === "all" ? rows.length : rows.filter(row => row.step.tab === key).length;
                return (
                  <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid border-transparent bg-transparent px-0 text-xs font-semibold text-slate-600 hover:text-[#02665e] focus-visible:outline-teal-700 aria-pressed:border-[#02665e] aria-pressed:text-[#02665e] @lg:text-[13px]">
                    <Icon className="hidden size-4 @lg:block" aria-hidden />{label}
                    <span className={"rounded px-1.5 py-0.5 text-[11px] tabular-nums " + (key === filter ? "bg-[#e5f3ee]" : "bg-slate-100")}>{count}</span>
                  </button>
                );
              })}
            </div>
            <label className="relative w-full @5xl:mb-2 @5xl:w-64">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
              <input type="search" value={search} onChange={event => setSearch(event.target.value)} aria-label="Search by property, tenant or reference" placeholder="Property, tenant or reference"
                className="h-9 w-full rounded border border-solid border-[#d7e4df] bg-white pl-9 pr-2 text-[13px] text-slate-900 placeholder:text-slate-500 focus-visible:outline-teal-700" />
            </label>
          </div>
          <span className="sr-only" role="status">{visible.length} actions shown</span>
          {!visible.length ? (
            <div className="flex flex-wrap items-center gap-3 bg-slate-50 px-5 py-4 text-[13px] text-slate-600">
              {query ? "No matching bookings." : "No pending actions in this category."}
              <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[#02665e] hover:underline"
                onClick={() => { setFilter("all"); setSearch(""); }}>Show all actions</button>
            </div>
          ) : (
            <>
              <div aria-hidden className={"hidden border-0 border-t border-solid border-[#dce8e3] bg-[#f4f8f6] px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#506961] @4xl:grid " + actionColumns}>
                <span>Property / tenant</span><span>Lease details</span><span>Next step</span><span className="text-right">Action</span>
              </div>
              <ul className="m-0 list-none p-0">
                {visible.map(({ item, step }) => {
                  const request = step.tab === "overview";
                  const signing = step.tab === "agreement";
                  const movingIn = item.status === "MOVE_IN" || item.needsHandover;
                  const Icon = request ? ClipboardCheck : signing ? FileSignature : KeyRound;
                  const action = request ? "Review request" : signing ? "Review lease" : movingIn ? "Handover" : "Move-out";
                  const rent = money(item.monthlyRent, item.currency);
                  const term = item.termMonths ? item.termMonths + (item.termMonths === 1 ? " month" : " months") : "";
                  const moveOut = step.tab === "handover" && !movingIn;
                  const date = dayLabel(moveOut ? item.endDate : item.moveInDate);
                  return (
                    <li key={item.ref} className="border-0 border-t border-solid border-[#e5ecea]">
                      <Link href={detailBase + "/" + encodeURIComponent(item.ref) + "?tab=" + step.tab}
                        className={"group grid min-w-0 grid-cols-1 items-center gap-2 px-3 py-3 text-slate-900 no-underline transition-colors hover:bg-[#f7fbfa] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#02665e] @lg:px-5 @2xl:grid-cols-2 " + actionColumns}>
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className={"grid size-9 shrink-0 place-items-center rounded " + (request ? "bg-amber-50 text-amber-800" : signing ? "bg-indigo-50 text-indigo-700" : "bg-[#e8f4ef] text-[#02665e]")}>
                            <Icon className="size-4" aria-hidden />
                          </span>
                          <div className="min-w-0 [overflow-wrap:anywhere]">
                            <p className="m-0 text-sm font-semibold leading-5 text-slate-950">{item.homeTitle || "Long stay"}</p>
                            <p className="mb-0 mt-0.5 text-xs leading-4 text-slate-600">{[item.otherPartyName, item.ref].filter(Boolean).join(" · ")}</p>
                          </div>
                        </div>
                        <div className="min-w-0 text-xs leading-5 text-slate-600 [overflow-wrap:anywhere]">
                          {rent && <p className="m-0 text-[13px] font-semibold tabular-nums text-slate-900">{rent} <span className="text-xs font-normal text-slate-500">/ month</span></p>}
                          {[date && (moveOut ? "Ends " : "Starts ") + date, term].filter(Boolean).join(" · ") || (!rent && "Lease details pending")}
                        </div>
                        <div className="min-w-0">
                          <p className="m-0 text-[13px] font-medium leading-5 text-slate-800">{step.text}</p>
                          {step.deadline && (
                            <time dateTime={step.deadline} className="mt-1 flex items-center gap-1 text-xs font-medium tabular-nums text-amber-800">
                              <AlarmClock className="size-3.5 shrink-0" aria-hidden />
                              Due {new Date(step.deadline).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", dateStyle: "medium", timeStyle: "short" })} EAT
                            </time>
                          )}
                        </div>
                        <span className="inline-flex min-h-9 items-center justify-center gap-1.5 justify-self-start rounded bg-[#02665e] px-3 text-xs font-semibold text-white group-hover:bg-[#014e47] @2xl:justify-self-end">
                          {action}<ChevronRight className="size-4" aria-hidden />
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}
      {!loading && !error && upcoming.length > 0 && <ComingUp items={upcoming} detailBase={detailBase} />}
      {homes.data && <section aria-labelledby="your-homes" className="border-0 border-t border-solid border-slate-200">
        <h2 id="your-homes" className="m-0 px-4 pt-4 text-[15px] font-semibold text-slate-950 @lg:px-5">Your homes</h2>
        <HomesAtAGlance data={homes.data} />
      </section>}
      {capped && <p className="m-0 px-5 py-2 text-xs text-slate-600">Showing up to 100 bookings. Refresh after completing an action to update the list.</p>}
    </section>
  );
}

function TenancyOverview({ side, detailBase, intro, extra, hideHeading = false, ownerActions = false }: ListProps) {
  const [scope, setScope] = useState<"open" | "closed">("open");
  const [open, setOpen] = useState<Item[] | null>(null);
  const [closed, setClosed] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const base = side === "TENANT" ? "/api/customer" : "/api/owner";

  useEffect(() => {
    let active = true;
    Promise.all([
      apiClient.get<{ items: Item[] }>(`${base}/long-stay/tenancies?scope=${ownerActions ? "action" : "open"}`),
      apiClient.get<{ items: Item[] }>(`${base}/long-stay/tenancies?scope=${ownerActions ? "open" : "closed"}`),
    ])
      .then(([a, b]) => { if (active) { setOpen(a.data.items); setClosed(b.data.items); } })
      .catch(() => { if (active) { setError("Could not load your long stays."); setOpen([]); setClosed([]); } });
    return () => { active = false; };
  }, [base, ownerActions]);

  const counts = useMemo(() => {
    const list = open ?? [];
    const n = (statuses: string[]) => list.filter((i) => statuses.includes(i.status)).length;
    return {
      first: n(["OFFERED"]),
      sign: n(["ACCEPTED", "AWAITING_PAYMENT"]),
      moving: n(["RESERVED", "MOVE_IN"]),
      living: n(["ACTIVE", "ENDING", "OVERDUE", "DISPUTED"]),
    };
  }, [open]);

  const needsYou = (open ?? []).filter((i) => nextStep(i, side)?.urgent);
  const shown = (scope === "open" ? open : closed) ?? [];
  const needle = q.trim().toLowerCase();
  const filtered = needle ? shown.filter((i) => `${i.homeTitle ?? ""} ${i.otherPartyName ?? ""} ${i.ref}`.toLowerCase().includes(needle)) : shown;
  const loading = open === null;

  const tiles = side === "LANDLORD"
    ? [
      { label: "To confirm", value: counts.first, Icon: AlarmClock, hint: "within 24 hours", warn: counts.first > 0 },
      { label: "Lease and payment", value: counts.sign, Icon: FileSignature, hint: "signing or paying", warn: false },
      { label: "Moving in", value: counts.moving, Icon: KeyRound, hint: "paid, keys next", warn: false },
      { label: "Let", value: counts.living, Icon: Home, hint: "tenants living there", warn: false },
    ]
    : [
      { label: "Waiting for landlord", value: counts.first, Icon: AlarmClock, hint: "answers within 24 hours", warn: false },
      { label: "To sign or pay", value: counts.sign, Icon: FileSignature, hint: "your next step", warn: counts.sign > 0 },
      { label: "Moving in", value: counts.moving, Icon: KeyRound, hint: "paid and reserved", warn: false },
      { label: "Living there", value: counts.living, Icon: Home, hint: "your homes now", warn: false },
    ];

  if (ownerActions) return (
    <OwnerActions items={needsYou} upcoming={(closed ?? []).filter((i) => ownerNextStep(i).who !== "You")} loading={open === null} error={error} capped={(open?.length ?? 0) >= 100} detailBase={detailBase} />
  );

  return (
    <div id="tenancy-list" className="w-full py-2">
      <style>{`#tenancy-list, #tenancy-list * { box-sizing: border-box; }`}</style>

      {side === "LANDLORD" ? <OwnerLongStayHeader title="Long-stay bookings" description={intro} Icon={CalendarRange} link={{ href: "/owner/long-stays", label: "Long-stay actions" }} /> : (
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            {!hideHeading && <>
              <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#02665e]">Your monthly stays</p>
              <h1 className="m-0 mt-1 text-2xl font-bold tracking-tight text-slate-900">Long stays</h1>
              {intro && <p className="m-0 mt-1 max-w-2xl text-sm text-slate-600">{intro}</p>}
            </>}
            {extra}
          </div>
            <Link href="/public/properties" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#02665e] px-3 text-[13px] font-semibold text-white no-underline hover:bg-[#014e47]">
              <Search className="h-4 w-4" />Find a home
            </Link>
        </header>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {tiles.map(({ label, value, Icon, hint, warn }) => (
          <div key={label} className={`rounded-lg border border-solid bg-white px-3.5 py-3 ${warn ? "border-amber-200" : "border-slate-200"}`}>
            <p className="m-0 flex items-center gap-1.5 text-[12px] font-semibold text-slate-500"><Icon className={`h-3.5 w-3.5 ${warn ? "text-amber-600" : "text-[#02665e]"}`} />{label}</p>
            <p className={`m-0 mt-1 text-2xl font-bold tabular-nums ${warn ? "text-amber-700" : "text-slate-900"}`}>{loading ? "-" : value}</p>
            <p className="m-0 text-[11.5px] text-slate-400">{hint}</p>
          </div>
        ))}
      </div>

      {side === "TENANT" && needsYou.length ? (
        <section className="mt-4 overflow-hidden rounded-lg border border-solid border-amber-200 bg-amber-50/50" aria-label="Needs you">
          <p className="m-0 border-0 border-b border-solid border-amber-100 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-amber-800">Needs you now ({needsYou.length})</p>
          <ul className="m-0 list-none p-0">
            {needsYou.map((item) => (
              <li key={item.ref} className="border-0 border-t border-solid border-amber-100 first:border-t-0">
                <Link href={`${detailBase}/${encodeURIComponent(item.ref)}`} className="flex items-center gap-3 px-4 py-2.5 text-slate-900 no-underline hover:bg-amber-50">
                  <AlarmClock className="h-4 w-4 shrink-0 text-amber-600" />
                  <span className="min-w-0 flex-1 truncate text-[13.5px]"><b>{item.homeTitle || "Long stay"}</b><span className="text-slate-600"> · {nextStep(item, side)?.text}</span></span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-amber-700" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-5 flex flex-wrap items-end justify-between gap-3 border-0 border-b border-solid border-slate-200">
        <nav className="flex gap-5" aria-label="Long stays">
          {(["open", "closed"] as const).map((key) => {
            const n = (key === "open" ? open : closed)?.length;
            return (
              <button key={key} type="button" onClick={() => setScope(key)}
                className={`-mb-px inline-flex cursor-pointer items-center gap-1.5 border-0 border-b-2 border-solid bg-transparent px-0 pb-2.5 text-sm font-semibold [font-family:inherit] ${scope === key ? "border-[#02665e] text-[#02665e]" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
                {key === "open" ? "Open" : "History"}
                {n != null ? <span className={`rounded px-1.5 text-[11px] tabular-nums ${scope === key ? "bg-[#02665e]/10" : "bg-slate-100"}`}>{n}</span> : null}
              </button>
            );
          })}
        </nav>
        {shown.length > 5 ? (
          <label className="relative mb-2 flex h-8 w-full items-center sm:w-56">
            <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search homes" aria-label="Search" className="h-8 w-full rounded-md border border-solid border-slate-300 bg-white pl-7 pr-2 text-[13px] outline-none focus:border-[#02665e]" />
          </label>
        ) : null}
      </div>

      <div className="mt-3 overflow-hidden rounded-lg border border-solid border-slate-200 bg-white">
        {loading ? (
          <div className="grid min-h-28 place-items-center text-slate-400"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : error ? (
          <p className="m-0 p-5 text-sm text-red-700">{error}</p>
        ) : filtered.length === 0 ? (
          <EmptyState side={side} scope={scope} searching={Boolean(needle)} />
        ) : (
          <>
            <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_20px] gap-3 border-0 border-b border-solid border-slate-100 bg-slate-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400 md:grid">
              <span>Home</span><span>Stay</span><span>Status</span><span>Next</span><span />
            </div>
            <ul className="m-0 list-none p-0">
              {filtered.map((item) => {
                const step = nextStep(item, side);
                return (
                  <li key={item.ref} className="border-0 border-t border-solid border-slate-100 first:border-t-0">
                    <Link href={`${detailBase}/${encodeURIComponent(item.ref)}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-slate-900 no-underline hover:bg-slate-50 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_20px]">
                      <span className="col-start-1 row-start-1 min-w-0">
                        <span className="block truncate text-sm font-semibold">{item.homeTitle || "Long stay"}</span>
                        <span className="block truncate text-[12px] text-slate-500">
                          {item.otherPartyName ? `${side === "TENANT" ? "Landlord" : "Tenant"}: ${item.otherPartyName}` : side === "LANDLORD" ? "Tenant verified by NoLSAF" : "Landlord via NoLSAF"}
                        </span>
                      </span>
                      <span className="col-start-2 row-start-1 md:col-start-3">
                        <span className={`inline-flex rounded-md px-2 py-0.5 text-[11.5px] font-semibold ${TONE[item.status] ?? "bg-slate-100 text-slate-600"}`}>{LABEL[side][item.status] ?? item.status}</span>
                      </span>
                      <span className="col-span-2 min-w-0 text-[12.5px] text-slate-600 md:col-span-1 md:col-start-2 md:row-start-1">
                        {item.termMonths ? <span className="inline-flex items-center gap-1"><CalendarRange className="h-3.5 w-3.5 text-slate-400" />{item.termMonths} months</span> : null}
                        <span className="block text-slate-500">{item.moveInDate ? `${dayLabel(item.moveInDate)}${item.endDate ? ` to ${dayLabel(item.endDate)}` : ""}` : ""}</span>
                        {item.monthlyRent ? <span className="block text-slate-400">{money(item.monthlyRent, item.currency)} a month</span> : null}
                      </span>
                      <span className={`col-span-2 text-[12.5px] md:col-span-1 md:col-start-4 md:row-start-1 ${step?.urgent ? "font-semibold text-amber-800" : "text-slate-500"}`}>
                        {step ? step.text : item.status === "ACTIVE" ? <span className="inline-flex items-center gap-1 text-[#02665e]"><BadgeCheck className="h-3.5 w-3.5" />All in order</span> : item.status === "RESERVED" ? <span className="inline-flex items-center gap-1"><CalendarCheck className="h-3.5 w-3.5" />Move-in {dayLabel(item.moveInDate)}</span> : ""}
                      </span>
                      <ChevronRight className="hidden h-4 w-4 text-slate-300 md:col-start-5 md:row-start-1 md:block" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      <HowItWorks side={side} />
    </div>
  );
}

function EmptyState({ side, scope, searching }: { side: Side; scope: "open" | "closed"; searching: boolean }) {
  if (searching) return <p className="m-0 p-8 text-center text-sm text-slate-500">No long stays match your search.</p>;
  if (scope === "closed") return <p className="m-0 p-8 text-center text-sm text-slate-500">Ended and closed stays show here.</p>;
  return (
    <div className="px-5 py-10 text-center">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#02665e]/10 text-[#02665e]"><CalendarRange className="h-6 w-6" /></span>
      <p className="m-0 mt-3 text-[15px] font-bold text-slate-900">{side === "LANDLORD" ? "No reservations yet" : "No long stays yet"}</p>
      <p className="m-0 mx-auto mt-1 max-w-md text-[13px] text-slate-500">
        {side === "LANDLORD"
          ? "Tenants reserve your homes at the terms you listed, and you confirm within 24 hours. A home takes reservations once a NoLSAF Sales Partner has inspected it."
          : "Find a home for a few months, reserve it at its listed terms, and pay only the first month through NoLSAF after you sign."}
      </p>
      {side === "LANDLORD" ? (
        <Link href="/owner/properties/approved" className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-[#02665e] px-3.5 text-[13px] font-semibold text-white no-underline hover:bg-[#014e47]"><Home className="h-4 w-4" />Check my homes</Link>
      ) : (
        <Link href="/public/properties" className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-[#02665e] px-3.5 text-[13px] font-semibold text-white no-underline hover:bg-[#014e47]"><Search className="h-4 w-4" />Find a home</Link>
      )}
    </div>
  );
}

export function HowItWorks({ side, compact = false }: { side: Side; compact?: boolean }) {
  const steps = side === "LANDLORD"
    ? [
      { Icon: ClipboardCheck, title: "Inspected", text: "A NoLSAF Sales Partner checks the home once a year." },
      { Icon: AlarmClock, title: "Reserved", text: "A verified tenant reserves; you confirm in 24 hours." },
      { Icon: Wallet, title: "Paid", text: "The tenant pays the first month to NoLSAF after both sign." },
      { Icon: KeyRound, title: "Moved in", text: "The balance comes to you; NoLSAF pays the first month out." },
    ]
    : [
      { Icon: CalendarCheck, title: "Reserve", text: "At the listed terms. Nothing is charged." },
      { Icon: FileSignature, title: "Sign", text: "Once the landlord confirms and your ID is verified." },
      { Icon: Wallet, title: "Pay", text: "The first month and fee through NoLSAF, within 48 hours." },
      { Icon: KeyRound, title: "Move in", text: "Pay the balance to the landlord when you get the keys." },
    ];
  return (
    <section className={compact ? "px-3.5 pb-3" : "mt-5 rounded-lg border border-solid border-slate-200 bg-white px-4 py-3.5"} aria-label="How long stays work">
      {!compact && <p className="m-0 text-[12px] font-bold uppercase tracking-wide text-slate-400">How it works</p>}
      <ol className={`m-0 grid list-none gap-3 p-0 ${compact ? "" : "mt-2 sm:grid-cols-2 lg:grid-cols-4"}`}>
        {steps.map(({ Icon, title, text }, i) => (
          <li key={title} className="flex items-start gap-2.5">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#02665e]/10 text-[12px] font-bold text-[#02665e]">{i + 1}</span>
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-[13px] font-semibold text-slate-900"><Icon className="h-3.5 w-3.5 text-[#02665e]" />{title}</span>
              <span className="block text-[12.5px] text-slate-500">{text}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
