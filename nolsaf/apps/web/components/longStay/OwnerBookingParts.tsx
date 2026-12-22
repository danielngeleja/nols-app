"use client";

/** The owner's booking page: header with the lease timeline, the journey, and the money split. */
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Check, Copy, MapPin, MessageCircle, Phone } from "lucide-react";
import OwnerPayoutProgress from "./OwnerPayoutProgress";
import { leaseProgress, prepaidUntil } from "./ownerBooking";
import type { OwnerBookingTab } from "./ownerNextStep";
import type { View } from "./TenancyDetail";

type Open = (tab: OwnerBookingTab) => void;
const card = "rounded-xl border border-solid border-slate-200 bg-white";
export const quietButton = "inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-solid border-slate-200 bg-white px-3 text-[13px] font-semibold text-slate-700 no-underline transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 hover:no-underline [font-family:inherit]";
const iconButton = "grid size-10 shrink-0 cursor-pointer place-items-center rounded-full border border-solid border-slate-200 bg-white p-0 transition hover:border-[#02665e] hover:bg-[#f0f8f5]";
const day = (iso?: string | null) => iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : null;
const eatDay = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }) : null;
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Dar_es_Salaam" }).format(new Date());
const cash = (value: number, currency: string) => `${currency} ${value.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
const plural = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;

export function OwnerBookingHeader({ view, status, tone, copyStatus, onCopy, onOpen }: {
  view: View; status: string; tone: string; copyStatus: string; onCopy: () => void; onOpen: Open;
}) {
  const start = view.offer?.moveInDate;
  const end = view.endDate ?? view.offer?.endDate;
  const progress = leaseProgress(view.status, start, end, today());
  const running = ["ACTIVE", "ENDING", "OVERDUE", "DISPUTED", "MOVE_IN"].includes(view.status);
  const name = view.otherParty.name || "Tenant";
  return (
    <header className="px-4 pb-4 pt-5 @lg:px-6">
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="m-0 text-xl font-bold leading-tight tracking-tight text-slate-950 [overflow-wrap:anywhere] @lg:text-2xl">{view.home?.title || "Long stay"}</h1>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}><span className="size-1.5 rounded-full bg-current" />{status}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-slate-600">
        {view.home?.area && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5 shrink-0 text-[#02665e]" aria-hidden />{view.home.area}</span>}
        {view.roomLabel && <span>{view.roomLabel}</span>}
        <button type="button" onClick={onCopy} aria-label="Copy booking reference" title="Copy booking reference"
          className="inline-flex max-w-full cursor-pointer select-text items-center gap-1.5 border-0 bg-transparent p-0 text-left text-[13px] text-slate-600 hover:text-[#02665e] [font-family:inherit]">
          Ref <span className="font-mono text-xs [overflow-wrap:anywhere]">{view.ref}</span><Copy className="size-3.5 shrink-0" aria-hidden />
        </button>
        <span role="status" className="text-xs font-semibold text-[#02665e]">{copyStatus}</span>
      </div>

      <div className="mt-5 grid items-center gap-x-10 gap-y-5 @3xl:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-[#e6f3ef] text-sm font-bold text-[#02665e]">{name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase()}</span>
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[15px] font-semibold text-slate-950 [overflow-wrap:anywhere]">{name}</p>
            <p className="m-0 text-xs text-slate-600">{view.contactsShared ? "Your tenant" : "Contacts open after payment"}</p>
          </div>
          {view.contactsShared && <div className="flex shrink-0 gap-2">
            {view.otherParty.phone && <a href={`tel:${view.otherParty.phone}`} aria-label={`Call ${name}`} title={view.otherParty.phone} className={iconButton}><Phone className="size-4 text-[#02665e]" aria-hidden /></a>}
            <button type="button" onClick={() => onOpen("activity")} aria-label={`Message ${name}`} title="Messages" className={iconButton}><MessageCircle className="size-4 text-[#02665e]" aria-hidden /></button>
          </div>}
        </div>
        {start && end && progress ? (
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
              <span className="font-semibold text-slate-950">{progress.text}</span>
              {view.offer && <span className="text-slate-600">{view.offer.termMonths}-month lease</span>}
            </div>
            <div className="relative my-2 h-2 rounded-full bg-slate-100" aria-hidden>
              <span className="absolute inset-y-0 left-0 rounded-full bg-[#02665e]" style={{ width: `${progress.percent}%` }} />
              {running && <span className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-solid border-white bg-[#02665e] shadow-[0_1px_4px_rgba(2,60,55,0.4)]" style={{ left: `clamp(8px, ${progress.percent}%, calc(100% - 8px))` }} />}
            </div>
            <div className="flex justify-between gap-3 text-xs tabular-nums text-slate-600"><span>Move-in {day(start)}</span><span className="text-right">Ends {day(end)}</span></div>
          </div>
        ) : null}
      </div>
    </header>
  );
}

/** Reservation to lease end as one connected line; every stop opens its section. */
export function OwnerJourney({ view, payoutLabel, onOpen }: { view: View; payoutLabel?: string; onOpen: Open }) {
  const closed = view.status === "CANCELLED";
  const signed = view.lease?.landlordAcceptedAt && view.lease.tenantAcceptedAt
    ? [view.lease.landlordAcceptedAt, view.lease.tenantAcceptedAt].sort().pop() : null;
  const reserved = view.events.find((event) => event.type === "RESERVATION_REQUESTED")?.at;
  const movedIn = view.moveIn?.confirmedAt;
  const payoutDone = view.payout?.status === "RELEASED" || view.payout?.status === "REFUNDED";
  const refund = view.payout?.status.startsWith("REFUND");
  const stops: Array<{ tab: OwnerBookingTab; label: string; done: boolean; text: string }> = [
    { tab: "activity", label: "Reserved", done: true, text: eatDay(reserved) ?? "Recorded" },
    { tab: "agreement", label: "Lease signed", done: Boolean(signed), text: eatDay(signed) ?? (!view.lease ? "Not prepared yet" : !view.lease.landlordAcceptedAt ? "Waiting for your signature" : "Waiting for the tenant") },
    { tab: "money", label: "First month paid to NoLSAF", done: Boolean(view.paidAt), text: eatDay(view.paidAt) ?? "Not paid yet" },
    { tab: "handover", label: "Moved in", done: Boolean(movedIn), text: eatDay(movedIn) ?? `Planned ${day(view.offer?.moveInDate) ?? ""}` },
    { tab: "money", label: refund ? "Refund to the tenant" : "Payout to you", done: payoutDone, text: view.paidAt ? payoutLabel ?? "Not started" : "After move-in" },
    { tab: "handover", label: "Lease ends", done: view.status === "ENDED", text: day(view.endDate ?? view.offer?.endDate) ?? "Not set" },
  ];
  const shown = closed ? stops.filter((stop) => stop.done || (stop.tab === "money" && view.paidAt)) : stops;
  const current = closed ? -1 : shown.findIndex((stop) => !stop.done);
  return (
    <ol aria-label="Booking journey" className="m-0 list-none p-0">
      {shown.map((stop, index) => (
        <li key={stop.label} aria-current={index === current ? "step" : undefined} className="relative">
          {index < shown.length - 1 && <span aria-hidden className={`absolute -bottom-3 left-[21px] top-6 w-0.5 ${stop.done && shown[index + 1].done ? "bg-[#02665e]" : "bg-slate-200"}`} />}
          <button type="button" onClick={() => onOpen(stop.tab)}
            className="group flex w-full cursor-pointer items-center gap-3.5 rounded-lg border-0 bg-transparent px-2 py-2.5 text-left transition hover:bg-slate-50 [font-family:inherit]">
            <span aria-hidden className={`relative z-10 grid size-7 shrink-0 place-items-center rounded-full ${stop.done ? "bg-[#02665e] text-white" : index === current ? "bg-white ring-2 ring-inset ring-[#02665e]" : "bg-white ring-2 ring-inset ring-slate-200"}`}>
              {stop.done ? <Check className="size-4" strokeWidth={3} /> : index === current ? <span className="size-2.5 rounded-full bg-[#02665e]" /> : null}
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-sm font-semibold ${stop.done || index === current ? "text-slate-950" : "text-slate-600"}`}>{stop.label}</span>
              <span className="block text-[13px] text-slate-600">{stop.text}</span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-[#02665e]" aria-hidden />
          </button>
        </li>
      ))}
    </ol>
  );
}

function Route({ color, label, text, value, minus }: { color: string; label: string; text: string; value: string; minus?: boolean }) {
  return (
    <div className="flex items-start gap-3 py-3">
      <span aria-hidden className={`mt-1.5 size-2.5 shrink-0 rounded-full ${color}`} />
      <dt className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-900">{label}</span><span className="block text-[13px] text-slate-600">{text}</span></dt>
      <dd className="m-0 text-right text-sm font-semibold tabular-nums text-slate-950">{minus ? "− " : ""}{value}</dd>
    </div>
  );
}

export function OwnerMoney({ view, payoutLabel, payoutDetail, extra, onOpen, onChanged }: {
  view: View; payoutLabel?: string; payoutDetail?: string; extra?: ReactNode; onOpen: Open; onChanged: () => void;
}) {
  const m = view.money;
  if (!m) return <p className="m-0 p-6 text-sm text-slate-600">Payment details appear when the lease is prepared.</p>;
  const mi = view.moveIn;
  const refund = view.payout?.status.startsWith("REFUND");
  const split = !refund && !view.cancellation && view.status !== "CANCELLED";
  const received = mi?.landlordBalanceAmount;
  const direct = received ?? m.balanceDue;
  const commission = m.landlordCommission ?? 0;
  const payout = m.landlordPayout ?? 0;
  const total = direct + payout + commission;
  const width = (value: number) => ({ width: `${total ? (value / total) * 100 : 0}%` });
  const later = view.offer && view.offer.termMonths > m.upfrontMonths ? prepaidUntil(view.offer.moveInDate, m.upfrontMonths) : null;
  const toConfirm = Boolean(mi?.acceptsLateHandover && !mi.landlordConfirmedAt);
  const sent = view.payout?.status === "RELEASED" ? view.payout.amount : null;
  return (
    <div className="grid items-start gap-5 p-4 @lg:p-6 @4xl:grid-cols-2">
      <section aria-label="Your rent" className="min-w-0">
        {split ? <>
          <p className="m-0 text-sm text-slate-600">{m.upfrontMonths === 1 ? "Your share of the first month's rent" : `Your share of the first ${plural(m.upfrontMonths)} of rent`}</p>
          <p className="m-0 mt-1 text-3xl font-bold tabular-nums tracking-tight text-slate-950">{cash(direct + payout, m.currency)}</p>
          <div aria-hidden className="mt-4 flex h-3 gap-0.5 overflow-hidden rounded-full bg-slate-100">
            {direct > 0 && <span className="bg-[#02665e]" style={width(direct)} />}
            <span className="bg-[#5fb8a5]" style={width(payout)} />
            <span className="bg-amber-400" style={width(commission)} />
          </div>
          <dl className="mb-0 mt-2 divide-x-0 divide-y divide-solid divide-slate-100">
            {direct > 0 && <Route color="bg-[#02665e]" label="Paid to you directly" value={cash(direct, m.currency)}
              text={received != null ? "You confirmed receiving it" : toConfirm ? "Waiting for you to confirm the amount" : "Due on move-in day"} />}
            <Route color="bg-[#5fb8a5]" label="From NoLSAF, first month" value={cash(payout, m.currency)}
              text={view.paidAt ? `Tenant paid ${eatDay(view.paidAt)}` : "Tenant has not paid yet"} />
            <Route color="bg-amber-400" label="NoLSAF commission" value={cash(commission, m.currency)} text={`Kept from the first month of ${cash(m.firstMonth ?? m.monthlyRent, m.currency)}`} minus />
          </dl>
          <p className="m-0 mt-1 rounded-lg bg-slate-50 px-3.5 py-3 text-[13px] leading-5 text-slate-700">
            {later ? <>From <b className="font-semibold text-slate-950">{day(later)}</b>, the tenant pays you {cash(m.monthlyRent, m.currency)} a month directly.</>
              : <>The rent of {cash(m.monthlyRent, m.currency)} a month is prepaid for the whole lease.</>}
          </p>
          {mi?.balanceMismatch && <p className="m-0 mt-2 rounded-lg bg-amber-50 px-3.5 py-3 text-[13px] text-amber-900">The amount recorded at move-in differs from the lease. NoLSAF is checking it.</p>}
          {view.paidAt && <button type="button" onClick={() => onOpen("handover")} className={`${quietButton} mt-3`}>{toConfirm ? "Confirm what you received" : "See the handover record"}<ArrowRight className="size-4" aria-hidden /></button>}
        </> : <>
          <p className="m-0 text-sm text-slate-600">First month paid by the tenant</p>
          <p className="m-0 mt-1 text-3xl font-bold tabular-nums tracking-tight text-slate-950">{view.paidAt ? cash(m.firstMonth ?? m.monthlyRent, m.currency) : "Not paid"}</p>
          {view.paidAt && <p className="m-0 mt-1 text-[13px] text-slate-600">{eatDay(view.paidAt)}</p>}
        </>}
      </section>
      <section aria-label="First-month payout" className={`${card} min-w-0 p-4 @lg:p-5`}>
        <h2 className="m-0 text-[15px] font-bold text-slate-950">{refund ? "Refund to the tenant" : "Your NoLSAF payout"}</h2>
        {view.tracking && !refund && view.payout?.status !== "NONE" ? <OwnerPayoutProgress tracking={view.tracking} bookingRef={view.ref} onChanged={onChanged} /> : <>
          <p className="m-0 mt-3 text-sm font-semibold text-slate-900">{payoutLabel ?? "Not started"}</p>
          <p className="m-0 mt-0.5 text-[13px] leading-5 text-slate-600">{sent === 0 ? "No funds were transferred to your account." : payoutDetail ?? "Your payout starts after the tenant pays and moves in."}</p>
          {sent != null && sent > 0 && <p className="m-0 mt-3 text-xl font-bold tabular-nums text-slate-950">{cash(sent, m.currency)}</p>}
          {view.payout?.deduction ? <p className="m-0 mt-1 text-[13px] text-slate-600">{cash(view.payout.deduction, m.currency)} went to claims.</p> : null}
          {view.payout?.releasedAt && <p className="m-0 mt-1 text-[13px] text-slate-600">{eatDay(view.payout.releasedAt)}</p>}
        </>}
        <Link href="/owner/long-stays/payments" className="mt-4 inline-flex items-center gap-1 text-[13px] font-semibold text-[#02665e] no-underline hover:underline">All payments and payouts<ArrowUpRight className="size-3.5" aria-hidden /></Link>
      </section>
      {extra ? <div className="min-w-0 @4xl:col-span-2">{extra}</div> : null}
    </div>
  );
}
