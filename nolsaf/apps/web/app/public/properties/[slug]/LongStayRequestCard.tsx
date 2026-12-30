"use client";

/**
 * Side card for a long-stay home (docs/LONG_STAY_RENTALS.md section 13).
 * Everything a tenant needs is on the listing: rent, terms, availability and
 * NoLSAF's on-site inspection. The tenant reserves at the listed terms; the
 * landlord confirms within 24 hours. Questions and visits go to NoLSAF, never
 * straight to the landlord, until the booking is paid.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Armchair, BadgeCheck, CalendarCheck, CalendarRange, Check, CheckCircle2, Footprints, Loader2, Lock, MessageCircleQuestion, PawPrint, Plus, Timer, UsersRound, X, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { readSalesPortfolioToken } from "@/lib/salesPortfolioToken";
import DatePickerField from "@/components/DatePickerField";
import { leaseSummary, minimumDiscount, type LeasePrice } from "./leaseSummary";
import type { PublicInspectionReport } from "./LongStayInspectionReport";

export type PublicLongStay = {
  monthlyRent: number;
  currency: string;
  minTermMonths: number;
  maxTermMonths: number | null;
  upfrontMonths: number;
  furnished: "FURNISHED" | "SEMI" | "UNFURNISHED";
  utilities: Record<string, "INCLUDED" | "TENANT">;
  securityDepositMonths: number;
  securityDepositAmount?: number | null;
  noticePeriodDays: number;
  residencyRules: { monthlyAmenities?: Array<{ roomCode: string | null; items: string[] }>; petsAllowed: boolean; maxOccupants: number } | null;
  discounts?: { m6: number | null; m12: number | null } | null;
  billEstimates?: Partial<Record<string, number>> | null;
  depositAmount?: number;
  minimumLeasePrice?: LeasePrice | null;
  startsByTerm?: Record<number, string[]>;
  availableFrom: string | null;
  availableNow: boolean;
  reserved: boolean;
  inspected: { inspectedOn: string | null; validUntil: string | null } | null;
  inspectionReport?: PublicInspectionReport | null;
  open: boolean;
};
type Quote = LeasePrice & { quoteVersion?: string; currency: string; listedRent: number; discountPercent?: number };

const UTILITY_LABEL: Record<string, string> = { water: "Water", electricity: "Electricity", internet: "Internet", security: "Security", serviceCharge: "Service charge" };
const FURNISHED = { FURNISHED: "Furnished", SEMI: "Semi-furnished", UNFURNISHED: "Unfurnished" } as const;
const TERMS = [3, 6, 12];
const TIMES = ["09:00", "10:00", "11:00", "12:00", "14:00", "15:00", "16:00", "17:00"];

function money(value: number, currency: string) {
  return `${currency} ${value.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
}
function dayLabel(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
function addDays(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}
/** A date and time in Dar es Salaam (UTC+3, no daylight saving) as an ISO instant. */
function eatInstant(day: string, time: string) {
  return new Date(`${day}T${time}:00+03:00`).toISOString();
}

export default function LongStayRequestCard({ propertySlug, propertyTitle, longStay, roomCode = null }: { propertySlug: string; propertyTitle: string; longStay: PublicLongStay; /** Monthly add-on: the unit type rented. */ roomCode?: string | null }) {
  const router = useRouter();
  const reviewId = useId();
  const review = useRef<HTMLDialogElement>(null);
  const submittingReservation = useRef(false);
  const terms = TERMS.filter((t) => t >= longStay.minTermMonths && t <= (longStay.maxTermMonths ?? 24));
  const [term, setTerm] = useState<number>(terms[0] ?? longStay.minTermMonths);
  const [moveIn, setMoveIn] = useState("");
  const [pricing, setPricing] = useState<{ propertySlug: string; term: number; quote: Quote | null } | null>(null);
  const [quoteAttempt, setQuoteAttempt] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reservedProperty, setReservedProperty] = useState<string | null>(null);
  const [mode, setMode] = useState<"reserve" | "ask" | "visit">("reserve");
  const [text, setText] = useState("");
  const [slots, setSlots] = useState<Array<{ day: string; time: string }>>([{ day: "", time: "10:00" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ kind: "reserved"; ref: string } | { kind: "asked" } | null>(null);

  const included = Object.entries(longStay.utilities).filter(([, v]) => v === "INCLUDED").map(([k]) => UTILITY_LABEL[k] || k);
  const tenantBills = Object.entries(longStay.utilities).filter(([, v]) => v === "TENANT").map(([k]) => {
    const est = longStay.billEstimates?.[k];
    return { key: k, label: UTILITY_LABEL[k] || k, estimate: est && est > 0 ? money(est, longStay.currency) : null };
  });
  const minimum = longStay.minimumLeasePrice;
  const discount = minimumDiscount(longStay);
  const longerOffers = terms.filter(m => m > longStay.minTermMonths).map(months => ({
    months, percent: months === 12 ? longStay.discounts?.m12 ?? longStay.discounts?.m6 : longStay.discounts?.m6,
  })).filter(offer => (offer.percent ?? 0) > discount);
  const earliest = [longStay.availableFrom ?? addDays(2), addDays(2)].sort().pop() as string;
  const latest = addDays(60);
  const reserved = longStay.reserved || reservedProperty === propertySlug;
  const nextAvailable = longStay.reserved && longStay.availableFrom && longStay.availableFrom > addDays(0) ? longStay.availableFrom : null;
  const canReserve = !reserved && longStay.open && Boolean(longStay.availableFrom) && earliest <= latest && terms.length > 0;
  const allowedDays = longStay.startsByTerm?.[term];
  const validMoveIn = moveIn >= earliest && moveIn <= latest && (!allowedDays || allowedDays.includes(moveIn));
  const stayLength = longStay.maxTermMonths && longStay.maxTermMonths !== longStay.minTermMonths
    ? `${longStay.minTermMonths} to ${longStay.maxTermMonths} months`
    : `${longStay.minTermMonths} months${longStay.maxTermMonths ? "" : " minimum"}`;
  const matchingPricing = pricing?.propertySlug === propertySlug && pricing.term === term ? pricing : null;
  const quote = matchingPricing?.quote ?? null;

  useEffect(() => {
    if (!reviewOpen || !canReserve) return;
    const controller = new AbortController();
    apiClient.get<{ quote: Quote }>(`/api/customer/long-stay/quote?property=${encodeURIComponent(propertySlug)}&termMonths=${term}${roomCode ? `&room=${encodeURIComponent(roomCode)}` : ""}`, { signal: controller.signal })
      .then((r) => { if (!controller.signal.aborted) setPricing({ propertySlug, term, quote: r.data.quote }); })
      .catch(() => { if (!controller.signal.aborted) setPricing({ propertySlug, term, quote: null }); });
    return () => controller.abort();
  }, [propertySlug, term, reviewOpen, canReserve, quoteAttempt, roomCode]);

  const signIn = () => router.push(`/login?next=${encodeURIComponent(`/public/properties/${propertySlug}${longStay.startsByTerm ? "?rental=long-stay" : ""}`)}`);

  function openReview() {
    const dialog = review.current;
    if (!canReserve || busy || !dialog || dialog.open) return;
    setPricing(null);
    setError("");
    setReviewOpen(true);
    dialog.showModal();
  }

  const confirmReservation = async () => {
    if (!review.current?.open || !canReserve || !validMoveIn || !quote || !terms.includes(term) || submittingReservation.current) return;
    submittingReservation.current = true;
    setError("");
    setBusy(true);
    try {
      const response = await apiClient.post<{ ref: string }>("/api/customer/long-stay/reservations", { property: propertySlug, moveInDate: moveIn, termMonths: term, quoteVersion: quote.quoteVersion, ...(roomCode ? { roomCode } : {}), salesPortfolioToken: readSalesPortfolioToken() });
      setDone({ kind: "reserved", ref: response.data.ref });
      review.current?.close();
    } catch (requestError: any) {
      if (requestError?.response?.status === 401) return signIn();
      if (requestError?.response?.data?.code === "QUOTE_CHANGED") {
        setPricing(null);
        setMoveIn("");
        setQuoteAttempt(current => current + 1);
        setError("The terms changed. Review the updated quote and select your date again.");
        return;
      }
      if (requestError?.response?.data?.code === "HOME_RESERVED" && allowedDays) {
        setMoveIn("");
        setError("Those dates just became unavailable. Choose different dates or refresh the listing.");
        return;
      }
      if (requestError?.response?.data?.code === "HOME_RESERVED") {
        review.current?.close();
        setReviewOpen(false);
        setReservedProperty(propertySlug);
        return;
      }
      setError(requestError?.response?.data?.error || "Could not reserve. Try again.");
    } finally {
      submittingReservation.current = false;
      setBusy(false);
    }
  };

  const ask = async () => {
    setError("");
    const chosen = slots.filter((s) => s.day);
    if (text.trim().length < 5) { setError(mode === "visit" ? "Tell NoLSAF who is coming (at least 5 characters)." : "Write your question (at least 5 characters)."); return; }
    if (mode === "visit" && !chosen.length) { setError("Pick at least one day that suits you."); return; }
    setBusy(true);
    try {
      await apiClient.post("/api/customer/long-stay/enquiries", {
        property: propertySlug,
        kind: mode === "visit" ? "VISIT" : "QUESTION",
        text: text.trim(),
        slots: mode === "visit" ? chosen.map((s) => eatInstant(s.day, s.time)) : null,
      });
      setDone({ kind: "asked" });
    } catch (requestError: any) {
      if (requestError?.response?.status === 401) return signIn();
      setError(requestError?.response?.data?.error || "Could not send. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const tab = (key: typeof mode, label: string, Icon: LucideIcon) => {
    const selected = mode === key;
    const tone = key === "ask"
      ? selected ? "border-sky-300 bg-sky-100 text-sky-900" : "border-transparent bg-transparent text-sky-800 hover:bg-sky-50"
      : selected ? "border-[#d4e6df] bg-[#eaf4f0] text-[#215b50]" : "border-transparent bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900";
    return (
      <button type="button" onClick={() => {
        setMode(key);
        setError("");
        if (key === "reserve") openReview();
      }} aria-pressed={selected} aria-haspopup={key === "reserve" && canReserve ? "dialog" : undefined}
        className={`inline-flex min-h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-sm border border-solid px-1.5 py-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#02665e] [font-family:inherit] ${tone}`}>
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {label}
      </button>
    );
  };

  return (
    <section id="booking-card" aria-label="Long-stay terms and reservations" className="stay-edge box-border min-w-0 scroll-mt-24 overflow-hidden rounded-lg border border-solid border-slate-200 bg-white">
      <header className="px-4 pb-4 pt-4 sm:px-5">
        {/* Availability: one slim strip. When reserved, how long until it frees up. */}
        {reserved ? (() => {
          const daysLeft = nextAvailable ? Math.max(0, Math.round((new Date(`${nextAvailable}T00:00:00Z`).getTime() - Date.now()) / 86_400_000)) : null;
          const monthsLeft = daysLeft != null ? Math.round(daysLeft / 30.44) : null;
          return (
            <div role="status" className="rounded-md border border-solid border-[#cfe2da] bg-[#edf6f2] px-3 py-2.5">
              <div className="flex items-center gap-2">
                <Lock className="size-3.5 shrink-0 text-[#02665e]" aria-hidden />
                <p className="m-0 flex-1 text-[13px] font-bold text-[#164c44]">Reserved by another tenant</p>
                {nextAvailable ? <span className="rounded bg-white px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#215b50]">{monthsLeft && monthsLeft >= 1 ? `in ${monthsLeft} ${monthsLeft === 1 ? "month" : "months"}` : `in ${daysLeft} days`}</span> : null}
              </div>
              <p className="m-0 mt-1 text-xs leading-5 text-slate-700">
                {nextAvailable ? <>Free again from <time dateTime={nextAvailable} className="font-semibold text-[#164c44]">{dayLabel(nextAvailable)}</time>. Ask NoLSAF to hold your interest.</> : "New bookings are closed for now. Ask NoLSAF about the next opening."}
              </p>
            </div>
          );
        })() : !longStay.open ? (
          // Not bookable yet: say why, instead of "Available now" above a closed card.
          <p className={`m-0 inline-flex items-center gap-2 rounded px-2 py-1 text-xs font-semibold ${longStay.inspected ? "bg-slate-100 text-slate-700" : "bg-amber-50 text-amber-800"}`}>
            <span className={`size-1.5 shrink-0 rounded-full ${longStay.inspected ? "bg-slate-400" : "bg-amber-500"}`} aria-hidden />
            {longStay.inspected ? "Reservations paused" : "NoLSAF inspection pending"}
          </p>
        ) : (
          <p className={`m-0 inline-flex items-center gap-2 rounded px-2 py-1 text-xs font-semibold ${longStay.availableFrom ? "bg-[#edf6f2] text-[#02665e]" : "bg-slate-100 text-slate-600"}`}>
            <span className={`size-1.5 shrink-0 rounded-full ${longStay.availableFrom ? "bg-[#02665e]" : "bg-slate-400"}`} aria-hidden />
            {longStay.availableFrom ? (longStay.availableNow ? "Available now" : `Available from ${dayLabel(longStay.availableFrom)}`) : "Currently let"}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <h2 className="m-0 min-w-0 text-[clamp(1.6rem,4vw,2rem)] font-bold leading-tight tracking-tight text-slate-950 tabular-nums [overflow-wrap:anywhere]">{money(minimum?.monthlyRent ?? longStay.monthlyRent, longStay.currency)}</h2>
          <span className="text-sm text-slate-600">/ month</span>
        </div>
        {discount > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">Listed <s>{money(longStay.monthlyRent, longStay.currency)}</s></span>
            <span className="rounded-md bg-emerald-50 px-2 py-1 font-semibold text-[#02665e]">{discount}% off applied</span>
          </div>
        )}
        {minimum && longerOffers.length > 0 && (
          <p className="m-0 mt-1 text-xs font-medium text-[#02665e]">{longerOffers.map(o => o.percent + "% off for " + o.months + " months").join(" · ")}</p>
        )}

        {/* Key facts as one row of chips */}
        <ul className="m-0 mt-3 flex list-none flex-wrap gap-1.5 p-0 text-[12px] font-medium text-slate-700">
          <li className="inline-flex items-center gap-1.5 rounded border border-solid border-slate-200 px-2 py-1"><CalendarRange className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />{stayLength}</li>
          <li className="inline-flex items-center gap-1.5 rounded border border-solid border-slate-200 px-2 py-1"><Armchair className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />{FURNISHED[longStay.furnished]}</li>
          {longStay.inspected?.inspectedOn ? (() => {
            const checks = longStay.inspectionReport?.checks ?? [];
            const applicable = checks.filter((c) => c.result !== "NA");
            const score = applicable.length ? Math.round((applicable.filter((c) => c.result === "PASS").length / applicable.length) * 100) : null;
            return (
              <li>
                <a href="#long-stay-inspection" title={`Visited on ${dayLabel(longStay.inspected.inspectedOn)}`}
                  className="inline-flex items-center gap-1.5 rounded border border-solid border-[#cfe2da] bg-[#edf6f2] px-2 py-1 font-semibold text-[#02665e] no-underline hover:underline">
                  <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden />Inspected{score != null ? ` · ${score}/100` : " by NoLSAF"}
                </a>
              </li>
            );
          })() : null}
        </ul>
      </header>

      <div className="space-y-3 px-4 pb-4 sm:px-5">
        {minimum ? (
          <PaymentPlan price={minimum} months={longStay.minTermMonths} currency={longStay.currency}
            listedRent={longStay.monthlyRent} depositMonths={longStay.securityDepositMonths} customDepositAmount={longStay.securityDepositAmount} />
        ) : (
          <p className="m-0 text-xs text-slate-600">Listed rent only. The payment breakdown is temporarily unavailable.</p>
        )}

        {done?.kind === "reserved" ? (
          <div className="rounded-md border border-solid border-emerald-200 bg-emerald-50/60 p-3 text-[13px] text-emerald-900">
            <p role="status" className="m-0 flex items-center gap-2 font-semibold"><CheckCircle2 className="h-4 w-4" aria-hidden />Reservation requested</p>
            <p className="m-0 mt-1 text-emerald-800">The landlord confirms within 24 hours. After signing, you pay the first month and any service fee through NoLSAF. Nothing is charged yet.</p>
            <button type="button" onClick={() => router.push(`/account/bookings/long-stays/${encodeURIComponent(done.ref)}`)} className="mt-2 cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] hover:underline [font-family:inherit]">Open my reservation</button>
          </div>
        ) : done?.kind === "asked" ? (
          <div className="rounded-md border border-solid border-emerald-200 bg-emerald-50/60 p-3 text-[13px] text-emerald-900">
            <p className="m-0 flex items-center gap-2 font-semibold"><CheckCircle2 className="h-4 w-4" />Sent to NoLSAF</p>
            <p className="m-0 mt-1 text-emerald-800">{mode === "visit" ? "NoLSAF arranges the visit and a Sales Partner goes with you." : "NoLSAF answers, asking the landlord where needed."} You will get a notice in Long stays.</p>
          </div>
        ) : !longStay.open ? (
          longStay.inspected ? (
            <div className="rounded-md border border-solid border-slate-200 bg-slate-50 px-3 py-2.5">
              <p className="m-0 flex items-center gap-2 text-[13px] font-semibold text-slate-900"><Lock className="size-3.5 text-slate-500" aria-hidden />Reservations are paused for now</p>
              <p className="m-0 mt-1 text-xs leading-5 text-slate-600">This home passed NoLSAF&apos;s inspection. Ask NoLSAF when it opens again.</p>
            </div>
          ) : (
            /* Before the visit: show where the home is in NoLSAF's check, step by step */
            <div className="overflow-hidden rounded-md border border-solid border-amber-200">
              <div className="flex items-center gap-2 bg-amber-50 px-3 py-2">
                <BadgeCheck className="size-4 shrink-0 text-amber-700" aria-hidden />
                <p className="m-0 text-[13px] font-semibold text-amber-950">Waiting for NoLSAF&apos;s inspection</p>
              </div>
              <ol className="m-0 list-none space-y-2.5 bg-white p-3">
                {[
                  { label: "A Sales Partner visits the home", detail: "Checks it matches the listing, in person", state: longStay.inspectionReport?.status === "IN_REVIEW" ? "done" : "now" },
                  { label: "NoLSAF reviews the report", detail: "Photos, location and 12 checks", state: longStay.inspectionReport?.status === "IN_REVIEW" ? "now" : "next" },
                  { label: "Reservations open", detail: "You can reserve at the listed terms", state: "next" },
                ].map((s, i) => (
                  <li key={s.label} className="flex items-start gap-2.5">
                    <span className={`mt-px grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${s.state === "done" ? "bg-[#02665e] text-white" : s.state === "now" ? "border-2 border-solid border-amber-500 bg-white text-amber-700" : "bg-slate-100 text-slate-400"}`}>
                      {s.state === "done" ? <Check className="size-3" aria-hidden /> : i + 1}
                    </span>
                    <span className="min-w-0">
                      <span className={`block text-[12.5px] font-semibold ${s.state === "next" ? "text-slate-500" : "text-slate-900"}`}>{s.label}{s.state === "now" ? <span className="ml-1.5 rounded bg-amber-50 px-1 text-[10.5px] font-semibold text-amber-800">Now</span> : null}</span>
                      <span className="block text-[11.5px] text-slate-500">{s.detail}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <p className="m-0 border-0 border-t border-solid border-slate-100 bg-slate-50 px-3 py-2 text-[11.5px] leading-4 text-slate-600">Once a partner is assigned they have 5 days to visit. Check back here for the result.</p>
            </div>
          )
        ) : (
          <div>
            <div className="flex gap-1 rounded-md border border-solid border-slate-200 bg-slate-50 p-1" role="group" aria-label="What would you like to do?">
              {!reserved && tab("reserve", "Reserve", CalendarCheck)}
              {tab("ask", "Ask NoLSAF", MessageCircleQuestion)}
              {tab("visit", "Visit", Footprints)}
            </div>

            {mode === "reserve" ? reserved ? null : (
              <div className="mt-3 space-y-2">
                {canReserve ? (
                  <button type="button" aria-haspopup="dialog" disabled={busy} onClick={openReview} className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md border-0 bg-[#02665e] text-sm font-semibold text-white hover:bg-[#014e47] disabled:opacity-60 [font-family:inherit]">
                    <CalendarCheck className="size-4" aria-hidden />Reserve
                  </button>
                ) : (
                  <p className="m-0 rounded-md border border-solid border-slate-200 bg-slate-50 px-3 py-2 text-[12.5px] text-slate-600">{longStay.availableFrom && terms.length > 0 ? "Reservations can be made up to 60 days before move-in." : "There are no reservation options available yet."} Ask NoLSAF about availability.</p>
                )}
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="ls-ask" className="block text-[12.5px] font-semibold text-slate-700">{mode === "visit" ? "Who is coming, and anything to check" : "Your question to NoLSAF"}</label>
                  <textarea id="ls-ask" value={text} onChange={(event) => { setText(event.target.value); setError(""); }} maxLength={1000}
                    placeholder={mode === "visit" ? "Two of us; we want to see the water pressure and parking" : "Is there parking? Is the road passable in the rains?"}
                    className={`mt-1.5 block box-border min-h-20 w-full min-w-0 max-w-full resize-y rounded-sm border border-solid border-slate-300 px-3 py-2 text-sm outline-none [font-family:inherit] ${mode === "ask" ? "focus:border-sky-600" : "focus:border-[#02665e]"}`} />
                </div>
                {mode === "visit" ? (
                  <div>
                    <span className="block text-[12.5px] font-semibold text-slate-700">Times that suit you (up to 3, EAT)</span>
                    <div className="mt-1.5 space-y-2">
                      {slots.map((slot, index) => (
                        <div key={index} className="grid grid-cols-[minmax(0,1fr)_88px_auto] items-end gap-2">
                          <DatePickerField label={`Day ${index + 1}`} value={slot.day} min={addDays(1)} max={addDays(30)} size="sm" widthClassName="w-full"
                            onChangeAction={(iso) => setSlots((list) => list.map((s, i) => (i === index ? { ...s, day: String(iso).slice(0, 10) } : s)))} />
                          <select value={slot.time} aria-label={`Time ${index + 1}`} onChange={(event) => setSlots((list) => list.map((s, i) => (i === index ? { ...s, time: event.target.value } : s)))}
                            className="h-9 rounded-sm border border-solid border-slate-300 bg-white px-2 text-sm">
                            {TIMES.map((t) => <option key={t} value={t}>{t}</option>)}
                          </select>
                          {slots.length > 1 ? (
                            <button type="button" aria-label="Remove this time" onClick={() => setSlots((list) => list.filter((_, i) => i !== index))} className="grid h-9 w-9 cursor-pointer place-items-center rounded-sm border border-solid border-slate-200 bg-white text-slate-500 hover:bg-slate-50"><X className="h-4 w-4" /></button>
                          ) : <span className="w-9" />}
                        </div>
                      ))}
                    </div>
                    {slots.length < 3 ? (
                      <button type="button" onClick={() => setSlots((list) => [...list, { day: "", time: "10:00" }])} className="mt-1.5 inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[12.5px] font-semibold text-[#02665e] hover:underline [font-family:inherit]">
                        <Plus className="h-3.5 w-3.5" /> Add another time
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {error ? <p className="m-0 text-[13px] text-red-700">{error}</p> : null}
                <button type="button" disabled={busy} onClick={ask} className={`flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-sm border border-solid text-sm font-semibold disabled:opacity-60 [font-family:inherit] ${mode === "ask" ? "border-sky-800 bg-sky-800 text-white hover:border-sky-900 hover:bg-sky-900" : "border-[#02665e] bg-white text-[#02665e] hover:bg-[#02665e]/5"}`}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "visit" ? <Footprints className="h-4 w-4" /> : <MessageCircleQuestion className="h-4 w-4" />}
                  {mode === "visit" ? "Ask for a visit" : "Send to NoLSAF"}
                </button>
              </div>
            )}
          </div>
        )}

        {canReserve && mode === "reserve" && !done ? (
          <p className="m-0 flex items-start gap-1.5 text-xs leading-5 text-slate-600">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#02665e]" aria-hidden />
            Reserving is free. Pay the landlord on move-in day once you have the keys.
          </p>
        ) : null}
      </div>

      <div className="space-y-4 border-0 border-t border-solid border-slate-200 px-4 py-4 sm:px-5">
        <section aria-label="Utilities and bills">
          <h3 className="m-0 text-[15px] font-semibold tracking-tight text-slate-950">Utilities and bills</h3>
          {included.length ? (
            <div className="mt-2.5 flex items-start gap-2">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#02665e]" aria-hidden />
              <div className="min-w-0">
                <p className="m-0 text-xs font-semibold text-[#02665e]">Included in rent</p>
                <p className="m-0 mt-0.5 text-[13px] leading-5 text-slate-700">{included.join(", ")}</p>
              </div>
            </div>
          ) : <p className="m-0 mt-1 text-xs text-slate-600">No utilities included</p>}
          {tenantBills.length ? (
            <div className="mt-3 border-0 border-t border-solid border-slate-100 pt-2.5">
              <p className="m-0 text-xs font-semibold text-slate-600">Paid separately</p>
              <dl className="m-0 mt-1 divide-y divide-slate-100 text-[13px]">
                {tenantBills.map(({ key, label, estimate }) => (
                  <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
                    <dt className="text-slate-700">{label}</dt>
                    <dd className="m-0 font-semibold tabular-nums text-slate-900">{estimate ? <><span className="mr-1 text-xs font-normal text-slate-600">Est.</span>{estimate}<span className="ml-1 text-xs font-normal text-slate-600">/ mo</span></> : "Cost varies"}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </section>
        <section aria-label="Living rules" className="border-0 border-t border-solid border-slate-200 pt-3">
          <h3 className="m-0 text-[15px] font-semibold tracking-tight text-slate-950">Living rules</h3>
          <ul className="m-0 mt-2 flex list-none flex-wrap gap-x-3 gap-y-2 p-0 text-xs text-slate-700">
            <li className="inline-flex items-center gap-1.5"><Timer className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />{longStay.noticePeriodDays} days’ notice</li>
            {longStay.residencyRules ? (
              <>
                <li className="inline-flex items-center gap-1.5"><UsersRound className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />Up to {longStay.residencyRules.maxOccupants} {longStay.residencyRules.maxOccupants === 1 ? "occupant" : "occupants"}</li>
                <li className="inline-flex items-center gap-1.5"><PawPrint className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />{longStay.residencyRules.petsAllowed ? "Pets allowed" : "No pets"}</li>
              </>
            ) : null}
          </ul>
        </section>
      </div>
      {!reserved && <dialog ref={review} aria-labelledby={`${reviewId}-title`} aria-describedby={`${reviewId}-next`}
        onClose={() => { setReviewOpen(false); setError(""); }}
        onCancel={(event) => { if (submittingReservation.current) event.preventDefault(); }}
        className="fixed inset-0 m-auto box-border max-h-[90dvh] w-[calc(100%_-_1.5rem)] max-w-2xl overflow-visible rounded-lg border border-solid border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/55">
          <div className="flex max-h-[inherit] min-w-0 flex-col overflow-hidden rounded-[inherit]">
            <header className="flex shrink-0 items-start gap-3 border-0 border-b border-solid border-slate-200 bg-[#f2f7f5] px-4 py-3.5 sm:px-5">
              <span className="grid size-9 shrink-0 place-items-center rounded-md bg-[#02665e] text-white"><CalendarCheck className="size-4" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <h2 id={`${reviewId}-title`} className="m-0 text-lg font-semibold tracking-tight">Review your reservation</h2>
                <p className="m-0 mt-0.5 break-words text-sm text-slate-600">{propertyTitle}</p>
              </div>
              <button type="button" aria-label="Close reservation review" onClick={() => review.current?.close()} disabled={busy}
                className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-md border border-solid border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"><X className="size-4" aria-hidden /></button>
            </header>
            <div className="min-h-0 overflow-y-auto overscroll-y-contain px-4 py-4 sm:px-5">
              <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                <div className="min-w-0 space-y-4">
                  <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
                    <legend className="p-0 text-sm font-semibold text-slate-900">Lease length</legend>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {terms.map((months) => (
                        <button key={months} type="button" aria-pressed={term === months} onClick={() => {
                          if (term !== months) { setTerm(months); setMoveIn(""); setPricing(null); setError(""); }
                        }}
                          className={`inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-solid px-2 text-sm font-semibold [font-family:inherit] ${term === months ? "border-[#86b3a7] bg-[#edf6f2] text-[#215b50]" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
                          {term === months && <Check className="size-3.5 shrink-0" aria-hidden />}{months} months
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <div>
                    <p className="m-0 text-sm font-semibold text-slate-900">Move-in date</p>
                    {reviewOpen && <div className="mt-1.5">
                      <DatePickerField label={validMoveIn ? `Move-in date, ${dayLabel(moveIn)}` : "Move-in date"} value={moveIn}
                        allowedDays={allowedDays} min={allowedDays?.[0] ?? earliest} max={latest} allowPast={false} twoMonths={false} size="sm" widthClassName="box-border w-full"
                        strongBorder squared disabled={busy || allowedDays?.length === 0} portalContainerRef={review} descriptionId={`${reviewId}-dates`}
                        onChangeAction={(date) => { setMoveIn(date.slice(0, 10)); setError(""); }} />
                    </div>}
                    <p id={`${reviewId}-dates`} className="m-0 mt-1.5 text-xs leading-5 text-slate-600">{allowedDays?.length === 0 ? "No move-in dates fit this term in the next 60 days. Choose a shorter term or ask NoLSAF." : <>Choose an available date from {dayLabel(allowedDays?.[0] ?? earliest)} to {dayLabel(latest)}.</>}</p>
                    {moveIn && !validMoveIn && <p role="alert" className="m-0 mt-1 text-xs text-rose-800">Choose a date within the available range.</p>}
                  </div>
                </div>
                <section aria-label="Payment breakdown" className="min-w-0">
                  {quote ? (
                    <PaymentPlan price={quote} months={term} currency={quote.currency} listedRent={quote.listedRent}
                      depositMonths={longStay.securityDepositMonths} customDepositAmount={longStay.securityDepositAmount} discount={quote.discountPercent} />
                  ) : matchingPricing ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                      <p role="status" className="m-0">The payment breakdown is temporarily unavailable.</p>
                      <button type="button" onClick={() => { setPricing(null); setQuoteAttempt((current) => current + 1); }} className="cursor-pointer rounded-md border border-solid border-slate-300 bg-white px-2 py-1 font-semibold text-[#02665e]">Retry</button>
                    </div>
                  ) : <p role="status" className="m-0 flex items-center gap-1.5 text-xs text-slate-600"><Loader2 className="size-3.5 animate-spin" aria-hidden />Calculating your payment breakdown…</p>}
                </section>
              </div>
              <p id={`${reviewId}-next`} className="m-0 mt-4 flex items-start gap-2.5 rounded-md border border-solid border-[#d8e8e0] bg-[#f2f8f5] px-3 py-2.5 text-xs leading-5 text-slate-700">
                <span className="grid size-7 shrink-0 place-items-center rounded bg-[#e3f1eb] text-[#02665e]"><Lock className="size-3.5" aria-hidden /></span>
                <span><strong className="block text-slate-900">Nothing is charged now</strong>The landlord has 24 hours to confirm. You can then sign the lease and pay NoLSAF.</span>
              </p>
            </div>
            <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-0 border-t border-solid border-slate-200 px-4 py-3 sm:px-5">
              {error && <p role="alert" className="m-0 w-full rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
              <button type="button" onClick={() => review.current?.close()} disabled={busy} className="min-h-10 cursor-pointer rounded-md border border-solid border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
              <button type="button" onClick={confirmReservation} disabled={busy || !canReserve || !validMoveIn || !quote || !terms.includes(term)}
                className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-md border-0 bg-[#02665e] px-3.5 text-sm font-semibold text-white hover:bg-[#014e47] disabled:cursor-not-allowed disabled:opacity-50">
                {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}{busy ? "Sending request…" : "Confirm reservation"}
              </button>
            </footer>
          </div>
      </dialog>}
    </section>
  );
}

function PaymentPlan({ price, months, currency, listedRent, depositMonths, customDepositAmount, discount }: {
  price: LeasePrice; months: number; currency: string; listedRent: number; depositMonths: number; customDepositAmount?: number | null; discount?: number;
}) {
  const plan = leaseSummary(price, currency, listedRent, months, depositMonths, customDepositAmount);
  const format = (v: number) => money(v, currency);
  const steps = [
    { title: "NoLSAF · After signing", total: price.bookingAmount,
      lines: [["First month", format(price.monthlyRent)], ["Service fee", format(price.tenantFee)]] },
    { title: "Landlord · On move-in", total: plan.atMoveIn,
      lines: [
        ...(price.balanceDue ? [["Remaining prepaid rent", format(price.balanceDue)]] : []),
        ["Security deposit", plan.deposit ? format(plan.deposit) : "None"],
      ] },
  ];
  return (
    <div className="overflow-hidden rounded-xl border border-solid border-[#d6e7e3] bg-white text-xs tabular-nums">
      <div className="bg-[#f3faf8] px-3 py-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 font-semibold text-slate-900">
          <span>{months}-month rent</span><strong className="text-sm">{format(plan.termRent)}</strong>
        </div>
        {plan.saved > 0 && <p className="m-0 mt-0.5 font-medium text-[#02665e]">You save {format(plan.saved)}{discount ? " (" + discount + "%)" : ""}</p>}
      </div>
      <ol className="m-0 list-none px-3 py-3">
        {steps.map(({ title, total, lines }, i) => (
          <li key={title} className={i === 0 ? "relative pb-3 pl-7" : "relative pl-7"}>
            {i === 0 && <span aria-hidden className="absolute -bottom-1 left-[9px] top-4 w-0.5 bg-[#adddd2]" />}
            <span aria-hidden className="absolute left-0 top-0 grid size-5 place-items-center rounded-full bg-[#02665e] text-[11px] font-bold text-white">{i + 1}</span>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 font-semibold leading-5 text-slate-900">
              <span>{title}</span><strong className="text-[13px]">{total ? format(total) : "Nothing due"}</strong>
            </div>
            <dl className="m-0 mt-1 space-y-1">
              {lines.map(([label, value]) => <Row key={label} label={label} value={value} />)}
            </dl>
            {i === 1 && total > 0 && <p className="m-0 mt-1 text-[11px] text-slate-600">Pay after viewing the home.</p>}
          </li>
        ))}
      </ol>
      <div className="border-0 border-t border-solid border-[#d6e7e3] bg-[#f3faf8] px-3 py-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 font-semibold text-[#014f48]">
          <span>Total by move-in</span><strong className="text-[15px]">{format(plan.throughMoveIn)}</strong>
        </div>
        {plan.laterRent > 0 && <p className="m-0 mt-1 leading-4 text-slate-600">{price.upfrontMonths} {price.upfrontMonths === 1 ? "month" : "months"} of rent included. {format(plan.laterRent)} rent due later.</p>}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-slate-500">{label}</dt>
      <dd className="m-0 text-right font-medium tabular-nums text-slate-800">{value}</dd>
    </div>
  );
}
