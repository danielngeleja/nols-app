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
import { Armchair, CalendarCheck, CalendarRange, Check, CheckCircle2, Droplets, Footprints, Loader2, Lock, MessageCircleQuestion, PawPrint, Receipt, ShieldCheck, Timer, UsersRound, Wifi, X, Zap, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { readSalesPortfolioToken } from "@/lib/salesPortfolioToken";
import DatePickerField from "@/components/DatePickerField";
import LeasePayments, { money } from "./LeasePayments";
import { minimumDiscount, type LeasePrice } from "./leaseSummary";
import css from "./request-card.module.css";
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

const UTILITIES: Record<string, { label: string; Icon: LucideIcon }> = { water: { label: "Water", Icon: Droplets }, electricity: { label: "Electricity", Icon: Zap }, internet: { label: "Internet", Icon: Wifi }, security: { label: "Security", Icon: ShieldCheck }, serviceCharge: { label: "Service charge", Icon: Receipt } };
const utility = (key: string) => UTILITIES[key] ?? { label: key, Icon: Receipt };
/** Why nobody can book yet, by where the inspection stands. */
const WAITING = {
  PENDING: "NoLSAF visits this home and reviews the report first. Once a Sales Partner is assigned, they have 5 days to visit.",
  IN_REVIEW: "The visit is done. NoLSAF is reviewing the report now.",
  FOLLOW_UP: "NoLSAF needs one more visit before booking can open.",
  EXPIRED: "The last inspection is over a year old, so NoLSAF visits again first.",
  PASSED: "NoLSAF is opening this home for booking.",
} as const;
const FURNISHED = { FURNISHED: "Furnished", SEMI: "Semi-furnished", UNFURNISHED: "Unfurnished" } as const;
const TERMS = [3, 6, 12];
const TIMES = ["09:00", "10:00", "11:00", "12:00", "14:00", "15:00", "16:00", "17:00"];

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

export default function LongStayRequestCard({ propertySlug, propertyTitle, longStay, roomCode = null, home, homeAlways }: { /** The picked home, named again where the choice is far above. */ home?: string; /** Nothing above names it on a computer either. */ homeAlways?: boolean; propertySlug: string; propertyTitle: string; longStay: PublicLongStay; /** Monthly add-on: the unit type rented. */ roomCode?: string | null }) {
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

  const included = Object.entries(longStay.utilities).filter(([, v]) => v === "INCLUDED").map(([k]) => utility(k));
  const tenantBills = Object.entries(longStay.utilities).filter(([, v]) => v === "TENANT").map(([k]) => {
    const estimate = longStay.billEstimates?.[k];
    return { key: k, ...utility(k), estimate: estimate && estimate > 0 ? estimate : null };
  });
  const minimum = longStay.minimumLeasePrice;
  const discount = minimumDiscount(longStay);
  const rent = minimum?.monthlyRent ?? longStay.monthlyRent;
  const knownBills = tenantBills.flatMap(({ estimate }) => estimate ?? []);
  const realMonth = knownBills.length ? knownBills.reduce((sum, bill) => sum + Math.round(bill * 100), Math.round(rent * 100)) / 100 : null;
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

  /** Asking and visiting open under their button; the same button closes them again. */
  const choice = (key: "ask" | "visit", label: string, Icon: LucideIcon) => (
    <button type="button" aria-pressed={mode === key} onClick={() => { setMode(mode === key ? "reserve" : key); setError(""); }}><Icon aria-hidden />{label}</button>
  );
  const uninspected = !longStay.open && !longStay.inspected;
  const state = uninspected ? { tone: "wait", words: "Opens after our inspection" }
    : reserved ? { tone: "wait", words: "Reserved" }
    : !longStay.open ? { tone: "", words: "Booking is paused" }
    : !longStay.availableFrom ? { tone: "", words: "Currently let" }
    : { tone: "open", words: longStay.availableNow ? "Available now" : `Available from ${dayLabel(longStay.availableFrom)}` };
  const people = longStay.residencyRules?.maxOccupants;

  return (
    <section id="booking-card" aria-label="Long-stay terms and reservations" className={`stay-edge ${css.card}`}>
      <header>
        {home ? <h3 className={`${homeAlways ? "" : "lg:hidden"} ${css.which}`}>{home}</h3> : null}
        <p className={css.state} data-tone={state.tone || undefined}>{state.words}</p>
        <div className={css.rent}><h2>{money(rent, longStay.currency)}</h2><span>a month</span></div>
        {discount > 0 ? <p className={css.offer}><s>{money(longStay.monthlyRent, longStay.currency)}</s> <b>{discount}% off for {longStay.minTermMonths} months</b></p> : null}
        {minimum && longerOffers.length > 0 ? <p className={css.offer}>{longerOffers.map((offer, i) => <span key={offer.months}>{i ? ", " : ""}<b>{offer.percent}% off</b> for {offer.months} months</span>)}</p> : null}
      </header>

      {minimum ? (
        <LeasePayments price={minimum} months={longStay.minTermMonths} currency={longStay.currency}
          listedRent={longStay.monthlyRent} depositMonths={longStay.securityDepositMonths} customDepositAmount={longStay.securityDepositAmount} />
      ) : <p className={css.act}>This is the listed rent. The payment steps are not available right now.</p>}

      <div className={css.act}>
        {done?.kind === "reserved" ? (
          <div className={css.notice} data-tone="good" role="status"><CheckCircle2 aria-hidden /><div>
            <h3>Reservation requested</h3>
            <p>The landlord confirms within 24 hours. After signing, you pay the first month and any service fee through NoLSAF. Nothing is charged yet.</p>
            <button type="button" className={css.textlink} onClick={() => router.push(`/account/bookings/long-stays/${encodeURIComponent(done.ref)}`)}>Open my reservation</button>
          </div></div>
        ) : done?.kind === "asked" ? (
          <div className={css.notice} data-tone="good" role="status"><CheckCircle2 aria-hidden /><div>
            <h3>Sent to NoLSAF</h3>
            <p>{mode === "visit" ? "NoLSAF arranges the visit and a Sales Partner goes with you." : "NoLSAF answers, asking the landlord where needed."} You will get a notice in Long stays.</p>
          </div></div>
        ) : uninspected || (!longStay.open && !reserved) ? (
          !uninspected ? (
            <div className={css.notice}><Lock aria-hidden /><div><h3>Booking is paused for now</h3><p>This home passed our inspection. Ask NoLSAF when it opens again.</p></div></div>
          ) : (
            <div className={css.notice} data-tone="wait"><ShieldCheck aria-hidden /><div>
              <h3>You cannot book it yet</h3>
              <p>{WAITING[longStay.inspectionReport?.status ?? "PENDING"]}</p>
              <a href="#long-stay-inspection" className={css.textlink}>See the inspection</a>
            </div></div>
          )
        ) : (
          <>
            {reserved ? (
              <div className={css.notice} data-tone="wait" role="status"><Lock aria-hidden /><div>
                <h3>Another tenant reserved it</h3>
                <p>{nextAvailable ? <>Free again from <b>{dayLabel(nextAvailable)}</b>. Ask NoLSAF to keep you in mind.</> : "Ask NoLSAF when it may open again."}</p>
              </div></div>
            ) : canReserve ? (
              <>
                <button type="button" className={css.main} aria-haspopup="dialog" disabled={busy} onClick={openReview}><CalendarCheck aria-hidden />Reserve</button>
                <p className={css.free}>Reserving is free. You pay after you sign.</p>
              </>
            ) : (
              <div className={css.notice}><CalendarRange aria-hidden /><div><h3>No move-in dates yet</h3><p>{longStay.availableFrom && terms.length > 0 ? "You can reserve up to 60 days before you move in." : "There is nothing to reserve right now."} Ask NoLSAF about dates.</p></div></div>
            )}
            {/* Questions and visits only where NoLSAF takes them: the listing is open. */}
            {longStay.open ? (
              <div className={css.pair} role="group" aria-label="Before you reserve">
                {choice("ask", "Ask NoLSAF", MessageCircleQuestion)}
                {choice("visit", "Visit first", Footprints)}
              </div>
            ) : null}
            {longStay.open && mode !== "reserve" ? (
              <div className={css.form}>
                <div>
                  <label htmlFor="ls-ask">{mode === "visit" ? "Who is coming, and anything to check" : "Your question to NoLSAF"}</label>
                  <textarea id="ls-ask" value={text} onChange={(event) => { setText(event.target.value); setError(""); }} maxLength={1000}
                    placeholder={mode === "visit" ? "Two of us. We want to see the water pressure and parking" : "Is there parking? Is the road passable in the rains?"} />
                </div>
                {mode === "visit" ? (
                  <div>
                    <span className={css.label}>Times that suit you (up to 3, EAT)</span>
                    {slots.map((slot, index) => (
                      <div key={index} className={css.slot}>
                        <DatePickerField label={`Day ${index + 1}`} value={slot.day} min={addDays(1)} max={addDays(30)} size="sm" widthClassName="w-full"
                          onChangeAction={(iso) => setSlots((list) => list.map((s, i) => (i === index ? { ...s, day: String(iso).slice(0, 10) } : s)))} />
                        <select value={slot.time} aria-label={`Time ${index + 1}`} onChange={(event) => setSlots((list) => list.map((s, i) => (i === index ? { ...s, time: event.target.value } : s)))}>
                          {TIMES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                        {slots.length > 1 ? <button type="button" aria-label="Remove this time" onClick={() => setSlots((list) => list.filter((_, i) => i !== index))}><X aria-hidden /></button> : null}
                      </div>
                    ))}
                    {slots.length < 3 ? <button type="button" className={css.textlink} onClick={() => setSlots((list) => [...list, { day: "", time: "10:00" }])}>Add another time</button> : null}
                  </div>
                ) : null}
                {error ? <p className={css.bad} role="alert">{error}</p> : null}
                <button type="button" className={css.send} disabled={busy} onClick={ask}>
                  {busy ? <Loader2 className="animate-spin" aria-hidden /> : mode === "visit" ? <Footprints aria-hidden /> : <MessageCircleQuestion aria-hidden />}
                  {mode === "visit" ? "Ask for a visit" : "Send to NoLSAF"}
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>

      <section aria-label="Bills" className={css.bills}>
        <h3>Your monthly bills</h3>
        {included.length ? <><p className={css.sub} data-in>Already in the rent</p><ul className={css.inside}>{included.map(({ label, Icon }) => <li key={label}><i aria-hidden><Icon /></i>{label}</li>)}</ul></> : null}
        {tenantBills.length ? (
          <>
            <p className={css.sub} data-own>You pay these yourself</p>
            <ul className={css.own}>{tenantBills.map(({ key, label, Icon, estimate }) => <li key={key}><i aria-hidden><Icon /></i><span>{label}</span>{estimate ? <b>about {money(estimate, longStay.currency)}</b> : "Cost varies"}</li>)}</ul>
            {realMonth ? <p className={css.real}><span>{knownBills.length === tenantBills.length ? "Rent and bills, about" : "Rent and the bills we know, about"}</span><strong>{money(realMonth, longStay.currency)}</strong></p> : null}
          </>
        ) : null}
        {!included.length && !tenantBills.length ? <p className={css.sub}>Ask NoLSAF which bills you pay.</p> : null}
      </section>
      <section aria-label="Living rules" className={css.rules}>
        <ul className={css.facts}>
          <li><CalendarRange aria-hidden />{stayLength}</li>
          <li><Armchair aria-hidden />{FURNISHED[longStay.furnished]}</li>
          {people ? <li><UsersRound aria-hidden />{people === 1 ? "1 person" : `Up to ${people} people`}</li> : null}
          {longStay.residencyRules ? <li><PawPrint aria-hidden />{longStay.residencyRules.petsAllowed ? "Pets allowed" : "No pets"}</li> : null}
          <li><Timer aria-hidden />{longStay.noticePeriodDays} days’ notice</li>
        </ul>
      </section>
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
                <section aria-label="Payment breakdown" className="min-w-0 overflow-hidden rounded-lg border border-solid border-[#c6ddd5]">
                  {quote ? (
                    <LeasePayments price={quote} months={term} currency={quote.currency} listedRent={quote.listedRent}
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
