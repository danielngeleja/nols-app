"use client";

/**
 * Monthly rent and terms of a long-stay listing (docs/LONG_STAY_RENTALS.md
 * section 3.1). The card shows a summary; "Edit rent and terms" opens a popup
 * that works on a draft, like the nightly price. Money comes from the
 * server's fee calculator; the popup only adds up what the server returns and
 * the landlord's own estimates. The server validates every field again.
 */
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Banknote, CalendarCheck, CalendarRange, Check, Droplets, FileText, KeyRound, ScrollText,  Home, Info, Minus, Moon, Pencil, Percent, Plus, RotateCcw, ShieldCheck, Wallet, Wifi, X, Zap } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { FURNISHING_LABELS, type Furnishing } from "@/lib/listingInventory";
import DatePickerField from "@/components/DatePickerField";
import { useLongStayApiBase } from "@/components/longStay/longStayApiBase";
import payout from "@/components/owner-payouts/owner-payouts.module.css";
import { longStayDepositAmount, longStayDepositLabel } from "@nolsaf/shared";
import styles from "./LongStayTermsDialog.module.css";

type UtilityKey = "water" | "electricity" | "internet" | "security" | "serviceCharge";
type Num = number | "";

export type LongStayTermsDraft = {
  monthlyRent: Num;
  currency: "TZS" | "USD";
  minTermMonths: 3 | 6 | 12;
  maxTermMonths: 6 | 12 | 24 | null;
  upfrontMonths: number;
  /** null until the landlord chooses: these four are required and never pre-selected. */
  furnished: Furnishing | null;
  /** Each bill starts unchosen: in the rent or paid by the tenant is the landlord's decision. */
  utilities: Record<UtilityKey, "INCLUDED" | "TENANT" | null>;
  billEstimates: Partial<Record<UtilityKey, Num>>;
  discounts: { m6: Num; m12: Num };
  /** True once the landlord has said yes or no to a long-stay discount. */
  discountDecided: boolean;
  securityDepositMonths: 0 | 0.5 | 1 | 2 | null;
  securityDepositCustom: boolean;
  securityDepositAmount: Num;
  noticePeriodDays: 30 | 60 | 90 | null;
  balanceMethods: Array<"BANK" | "MOBILE_MONEY">;
  petsAllowed: boolean | null;
  maxOccupants: Num;
  useBedroomCapacity?: boolean;
  availableFrom: string;
};

type ListingOccupancy = { capacity: number | null; unitCapacity?: number | null };

export function longStayTermsWithOccupancy(t: LongStayTermsDraft, capacity: number | null): LongStayTermsDraft {
  if (capacity == null) {
    return { ...t, maxOccupants: t.useBedroomCapacity || Number(t.maxOccupants) > 30 ? "" : t.maxOccupants, useBedroomCapacity: false };
  }
  const manual = t.useBedroomCapacity !== true && Number(t.maxOccupants) > 0 && Number(t.maxOccupants) < capacity;
  return manual ? { ...t, useBedroomCapacity: false } : { ...t, maxOccupants: capacity, useBedroomCapacity: true };
}

export function longStayTermsForUnit(t: LongStayTermsDraft, capacity: number | null | undefined): LongStayTermsDraft {
  if (capacity == null || t.maxOccupants === "") return t;
  return { ...t, maxOccupants: t.useBedroomCapacity ? capacity : Math.min(t.maxOccupants, capacity) };
}

const UTILITIES: Array<[UtilityKey, string, typeof Droplets]> = [
  ["water", "Water", Droplets],
  ["electricity", "Electricity (LUKU)", Zap],
  ["internet", "Internet", Wifi],
  ["security", "Security guard", ShieldCheck],
  ["serviceCharge", "Service charge", Home],
];

export const EMPTY_LONG_STAY_TERMS: LongStayTermsDraft = {
  monthlyRent: "",
  currency: "TZS",
  minTermMonths: 6,
  maxTermMonths: null,
  upfrontMonths: 6,
  furnished: null,
  utilities: { water: null, electricity: null, internet: null, security: null, serviceCharge: null },
  billEstimates: {},
  discounts: { m6: "", m12: "" },
  discountDecided: false,
  securityDepositMonths: null,
  securityDepositCustom: false,
  securityDepositAmount: "",
  noticePeriodDays: null,
  balanceMethods: ["BANK", "MOBILE_MONEY"],
  petsAllowed: null,
  maxOccupants: "",
  availableFrom: "",
};

/** Mirrors the server's rules closely enough to know when the terms are worth sending. */
export function longStayTermsComplete(t: LongStayTermsDraft): boolean {
  const rent = Number(t.monthlyRent);
  const depositRent = Math.round(rent * (100 - discountFor(t, t.minTermMonths)) / 100);
  const wholeOk = t.currency === "TZS" && Number.isInteger(rent);
  const d6 = Number(t.discounts.m6) || 0;
  const d12 = Number(t.discounts.m12) || 0;
  return rent > 0 && wholeOk
    && t.upfrontMonths >= 1 && t.upfrontMonths <= t.minTermMonths
    && (t.maxTermMonths == null || t.maxTermMonths >= t.minTermMonths)
    && d6 <= 30 && d12 <= 30 && (!d6 || !d12 || d12 >= d6)
    && t.balanceMethods.length > 0
    && t.discountDecided && UTILITIES.every(([k]) => t.utilities[k] != null)
    && t.furnished != null && t.securityDepositMonths != null
    && (!t.securityDepositCustom || (Number.isInteger(Number(t.securityDepositAmount)) && Number(t.securityDepositAmount) > 0 && Number(t.securityDepositAmount) <= depositRent * 2))
    && t.noticePeriodDays != null && t.petsAllowed != null
    && Number.isSafeInteger(Number(t.maxOccupants)) && Number(t.maxOccupants) >= 1 && (t.useBedroomCapacity !== undefined || Number(t.maxOccupants) <= 30)
    && /^\d{4}-\d{2}-\d{2}$/.test(t.availableFrom);
}

/** The body the listing save sends as `longStay`. */
export function longStayTermsForServer(t: LongStayTermsDraft) {
  const estimates = Object.fromEntries(Object.entries(t.billEstimates).filter(([k, v]) => v !== "" && Number(v) > 0 && t.utilities[k as UtilityKey] === "TENANT").map(([k, v]) => [k, Number(v)]));
  const m6 = Number(t.discounts.m6) || null;
  const m12 = Number(t.discounts.m12) || null;
  return {
    monthlyRent: Number(t.monthlyRent),
    currency: t.currency,
    minTermMonths: t.minTermMonths,
    maxTermMonths: t.maxTermMonths,
    upfrontMonths: t.upfrontMonths,
    furnished: t.furnished,
    utilities: Object.fromEntries(UTILITIES.map(([k]) => [k, t.utilities[k] ?? "TENANT"])) as Record<UtilityKey, "INCLUDED" | "TENANT">,
    billEstimates: Object.keys(estimates).length ? estimates : null,
    discounts: m6 || m12 ? { m6, m12 } : null,
    securityDepositMonths: t.securityDepositCustom ? 0 : t.securityDepositMonths ?? 0,
    securityDepositAmount: t.securityDepositCustom ? Number(t.securityDepositAmount) : null,
    noticePeriodDays: t.noticePeriodDays ?? 30,
    balanceMethods: t.balanceMethods,
    residencyRules: {
      petsAllowed: Boolean(t.petsAllowed), maxOccupants: Number(t.maxOccupants),
      ...(t.useBedroomCapacity === undefined ? {} : { useBedroomCapacity: t.useBedroomCapacity }),
    },
    availableFrom: t.availableFrom,
  };
}

/** Terms returned by GET /api/owner/properties/:id, back into the form. */
export function longStayTermsFromServer(value: any): LongStayTermsDraft | null {
  if (!value || typeof value !== "object") return null;
  const term = [3, 6, 12].includes(Number(value.minTermMonths)) ? (Number(value.minTermMonths) as 3 | 6 | 12) : 6;
  const max = [6, 12, 24].includes(Number(value.maxTermMonths)) ? (Number(value.maxTermMonths) as 6 | 12 | 24) : null;
  return {
    ...EMPTY_LONG_STAY_TERMS,
    monthlyRent: Number(value.monthlyRent) || "",
    currency: value.currency === "USD" ? "USD" : "TZS",
    minTermMonths: term,
    maxTermMonths: max && max >= term ? max : null,
    upfrontMonths: Math.min(term, Math.max(1, Number(value.upfrontMonths) || term)),
    furnished: ["FURNISHED", "SEMI", "UNFURNISHED"].includes(value.furnished) ? value.furnished : "FURNISHED",
    utilities: { ...EMPTY_LONG_STAY_TERMS.utilities, ...(value.utilities || {}) },
    billEstimates: Object.fromEntries(Object.entries(value.billEstimates || {}).map(([k, v]) => [k, Number(v) || ""])),
    discounts: { m6: Number(value.discounts?.m6) || "", m12: Number(value.discounts?.m12) || "" },
    discountDecided: true,
    securityDepositMonths: [0, 0.5, 1, 2].includes(Number(value.securityDepositMonths)) ? Number(value.securityDepositMonths) as 0 | 0.5 | 1 | 2 : 1,
    securityDepositCustom: value.securityDepositAmount != null,
    securityDepositAmount: value.securityDepositAmount == null ? "" : Number(value.securityDepositAmount),
    noticePeriodDays: [30, 60, 90].includes(Number(value.noticePeriodDays)) ? Number(value.noticePeriodDays) as 30 | 60 | 90 : 30,
    balanceMethods: Array.isArray(value.balanceMethods) ? value.balanceMethods.filter((m: string) => m === "BANK" || m === "MOBILE_MONEY") : ["BANK"],
    petsAllowed: Boolean(value.residencyRules?.petsAllowed),
    maxOccupants: Number(value.residencyRules?.maxOccupants) || "",
    useBedroomCapacity: typeof value.residencyRules?.useBedroomCapacity === "boolean" ? value.residencyRules.useBedroomCapacity : undefined,
    availableFrom: typeof value.availableFrom === "string" ? value.availableFrom.slice(0, 10) : "",
  };
}

type Quote = { monthlyRent: number; termRent: number; tenantFee: number; landlordCommission: number; bookingAmount: number; balanceDue: number; landlordPayout: number };

function money(value: number, currency: string) {
  const d = currency === "TZS" ? 0 : 2;
  return `${currency} ${value.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
}
// Editing a saved foreign-currency listing requires fresh prices, never a currency relabel.
function editableTerms(value: LongStayTermsDraft): LongStayTermsDraft {
  return value.currency === "TZS" ? value : { ...value, currency: "TZS", monthlyRent: "", billEstimates: {}, securityDepositAmount: "" };
}

export function readWholeTzs(event: ChangeEvent<HTMLInputElement>, update: (amount: Num) => void) {
  const input = event.currentTarget;
  const raw = input.value.trim();
  const digits = raw.replace(/[,\s]/g, "");
  // Typing into a grouped number shifts its commas until the next render.
  const edit = event.nativeEvent as InputEvent;
  const regrouping = edit.inputType?.startsWith("delete") || (edit.inputType === "insertText" && /^[0-9]$/.test(edit.data ?? ""));
  const valid = regrouping ? /^[0-9,\s]*$/.test(raw) : /^(?:[0-9]*|[0-9]{1,3}(?:[,\s][0-9]{3})+)$/.test(raw);
  if (!valid || digits.length > 12 || (raw && !digits)) {
    input.setCustomValidity("Enter whole Tanzanian shillings, for example 1,500,000.");
    input.reportValidity();
    input.setCustomValidity("");
    return;
  }
  update(digits ? Number(digits) : "");
}

/** The discount a lease of this length gets, as the server applies it. */
function discountFor(t: LongStayTermsDraft, months: number) {
  const m6 = Number(t.discounts.m6) || 0;
  const m12 = Number(t.discounts.m12) || 0;
  if (months >= 12) return m12 || m6;
  if (months >= 6) return m6;
  return 0;
}

/** Asks the server what a lease of the minimum term costs and pays. */
export function useLongStayQuote(t: LongStayTermsDraft, term: number = t.minTermMonths) {
  const [result, setResult] = useState<{ key: string; quote: Quote | null; error: string } | null>(null);
  const discount = discountFor(t, term);
  const apiBase = useLongStayApiBase();
  const key = JSON.stringify([apiBase, t.monthlyRent, term, t.upfrontMonths, t.currency, discount]);
  useEffect(() => {
    const rent = Number(t.monthlyRent);
    if (t.currency !== "TZS" || !Number.isSafeInteger(rent) || rent <= 0) return;
    let active = true;
    const timer = window.setTimeout(() => {
      apiClient.post<{ quote: Quote }>(`${apiBase}/quote`, {
        monthlyRent: rent, termMonths: term, upfrontMonths: Math.min(t.upfrontMonths, term), currency: t.currency, discountPercent: discount,
      }).then((response) => { if (active) setResult({ key, quote: response.data.quote, error: "" }); })
        .catch((e) => {
          if (active) setResult({ key, quote: null, error: e?.response?.data?.error || "The payment breakdown is temporarily unavailable." });
        });
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [t.monthlyRent, term, t.upfrontMonths, t.currency, discount, apiBase, key]);
  const current = result?.key === key ? result : null;
  if (t.currency !== "TZS") return { quote: null, error: "Set monthly rent in TZS to see the payment breakdown.", discount };
  return { quote: current?.quote ?? null, error: current?.error ?? "", discount };
}

/** Everything the summary and the popup show, from the server quote plus the landlord's own numbers. */
function totalsOf(t: LongStayTermsDraft, quote: Quote | null) {
  if (!quote) return null;
  const deposit = longStayDepositAmount(quote.monthlyRent, t.securityDepositMonths ?? 0, t.securityDepositCustom ? Number(t.securityDepositAmount) || 0 : null);
  const bills = UTILITIES.reduce((sum, [key]) => sum + (t.utilities[key] === "TENANT" ? Number(t.billEstimates[key]) || 0 : 0), 0);
  return {
    deposit,
    bills,
    moveInTotal: quote.bookingAmount + quote.balanceDue + deposit,
    monthlyCost: quote.monthlyRent + bills,
    youAtMoveIn: quote.balanceDue + deposit,
    youOverLease: quote.termRent - quote.landlordCommission,
  };
}

export function LongStayTermsCard({ value, onChange, unitLabel, layouts, selected = 0, onSelect, bookingsOpen, onPreviewLease, occupancy }: {
  value: LongStayTermsDraft;
  onChange: (next: LongStayTermsDraft) => void;
  unitLabel?: string;
  /** Saved layouts, when each has its own rent on shared terms. */
  layouts?: string[];
  selected?: number;
  onSelect?: (index: number) => void;
  bookingsOpen: boolean;
  occupancy?: ListingOccupancy;
  /** Opens the full lease built from these terms. */
  onPreviewLease?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { quote } = useLongStayQuote(value);
  const totals = totalsOf(value, quote);
  const complete = longStayTermsComplete(value);
  const unitOccupants = longStayTermsForUnit(value, occupancy?.unitCapacity).maxOccupants;
  const hasRent = Number(value.monthlyRent) > 0;
  const c = value.currency;
  const d6 = Number(value.discounts.m6) || 0;
  const d12 = Number(value.discounts.m12) || 0;
  const term = value.minTermMonths;
  const missing = <span className="ap-terms-missing">Not chosen</span>;

  return (
    <section id="listing-lease-terms" className="ap-card">
      <header className="ap-card-head">
        <span className="ap-card-head-no"><ScrollText className="h-3.5 w-3.5" aria-hidden /></span>
        <div className="ap-card-head-copy">
          <h3 className="ap-card-title">Lease terms</h3>
          <p className="ap-card-sub">{unitLabel ? "The same rules for every layout." : "Rent, lease length, deposit and bills."}</p>
        </div>
        {complete ? <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />Complete</span> : <span className="ap-card-tag is-todo">{hasRent ? "Not finished" : "Required"}</span>}
      </header>
      <div className="ap-rental-card ap-terms">
        <div className="ap-terms-top">
          <div className="min-w-0">
            {layouts && layouts.length > 1 && onSelect && (
              <div className="ap-terms-tabs" role="group" aria-label="Show the money for">
                {layouts.map((name, index) => <button key={`${name}:${index}`} type="button" aria-pressed={index === selected} onClick={() => onSelect(index)}>{name}</button>)}
              </div>
            )}
            <p className="ap-terms-rent">{hasRent ? <>{money(Number(value.monthlyRent), c)} <small>a month{unitLabel ? `, one ${unitLabel}` : ""}</small></> : <small>Set the rent to see what the tenant pays and when.</small>}</p>
            {hasRent && (d6 > 0 || d12 > 0) && <p className="ap-lease-discount">
              {[d6 ? `${d6}% off for 6+ months` : null, d12 ? `${d12}% off for 12+ months` : null].filter(Boolean).join(" · ")}
            </p>}
          </div>
          <div className="ap-lease-actions">
            {hasRent && onPreviewLease && <button type="button" onClick={onPreviewLease} className="ap-btn"><FileText className="h-4 w-4" aria-hidden /> Read the lease</button>}
            <button type="button" onClick={() => setOpen(true)} className="ap-btn is-primary">
              {hasRent ? <Pencil className="h-4 w-4" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
              {complete ? "Edit rent and terms" : "Set rent and terms"}
            </button>
          </div>
        </div>
        {hasRent && (
          <>
            <LeaseRoad value={value} />

            <dl className="ap-lease-facts">
              <Fact label="Lease">{term} months or more{value.maxTermMonths ? `, up to ${value.maxTermMonths}` : ""}</Fact>
              <Fact label="Paid up front">{value.upfrontMonths} {value.upfrontMonths === 1 ? "month" : "months"}</Fact>
              <Fact label="Deposit, held by you">{value.securityDepositMonths == null ? missing : value.securityDepositCustom ? (Number(value.securityDepositAmount) > 0 ? money(Number(value.securityDepositAmount), c) : missing) : value.securityDepositMonths ? `${longStayDepositLabel(value.securityDepositMonths)}${totals ? `, ${money(totals.deposit, c)}` : ""}` : "None"}</Fact>
              <Fact label="Available from">{value.availableFrom ? new Date(`${value.availableFrom}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : missing}</Fact>
              <Fact label="People">{unitOccupants ? `Up to ${unitOccupants}` : missing}</Fact>
              <Fact label="Pets">{value.petsAllowed == null ? missing : value.petsAllowed ? "Allowed" : "Not allowed"}</Fact>
              <Fact label="Notice to leave">{value.noticePeriodDays == null ? missing : `${value.noticePeriodDays} days`}</Fact>
            </dl>

            <LeaseBills value={value} />
          </>
        )}

        <p className="ap-terms-note">
          <Info aria-hidden />
          {bookingsOpen
            ? "You confirm each reservation within 24 hours."
            : "NoLSAF reviews long-stay listings now. They go on sale when tenant booking opens."}
        </p>
      </div>
      <LongStayTermsDialog open={open} value={value} occupancy={occupancy} furnishingFromSetup onClose={() => setOpen(false)} onSave={(next) => { onChange(next); setOpen(false); }} />
    </section>
  );
}

/** When the money moves in the shortest lease, from the server's quote. Shown with the terms and again in Review. */
export function LeaseRoad({ value }: { value: LongStayTermsDraft }) {
  const { quote, error } = useLongStayQuote(value);
  const totals = totalsOf(value, quote);
  const c = value.currency;
  const term = value.minTermMonths;
  // Rent already paid up front can cover the whole shortest lease; the monthly rent then starts only if they stay.
  const coversLease = value.upfrontMonths >= term;
  const atMoveIn = [
    value.upfrontMonths > 1 ? `${value.upfrontMonths - 1} more ${value.upfrontMonths === 2 ? "month" : "months"}` : null,
    value.securityDepositMonths || value.securityDepositCustom ? "deposit" : null,
  ].filter(Boolean).join(" and ");
  return (
    <>
      <ol className="ap-terms-road" aria-label={`Money for a ${term}-month lease`}>
        <Stop Icon={CalendarCheck} when="To reserve" amount={quote ? money(quote.bookingAmount, c) : "-"} text="First month and fee, through NoLSAF" />
        <Stop Icon={KeyRound} when="On move-in day" amount={!totals ? "-" : totals.youAtMoveIn ? money(totals.youAtMoveIn, c) : "Nothing more"}
          text={atMoveIn ? `${atMoveIn[0].toUpperCase()}${atMoveIn.slice(1)}, paid to you` : "The first month is already paid"} />
        <Stop Icon={CalendarRange} when={coversLease ? "If they stay longer" : `From month ${value.upfrontMonths + 1}`} amount={totals ? `${money(totals.monthlyCost, c)}${totals.bills ? " approx." : ""}` : "-"} text={totals?.bills ? "A month, with their bills" : "A month"} />
        <Stop Icon={Wallet} when="You receive" amount={totals ? money(totals.youOverLease, c) : "-"} text={`Rent for ${term} months, less commission`} yours />
      </ol>
      {error && <p className="ap-income-warning">{error}</p>}
    </>
  );
}

export function LeaseBills({ value }: { value: LongStayTermsDraft }) {
  const c = value.currency;
  return (
    <div className="ap-terms-bills">
      <span>Bills</span>
      <ul>{UTILITIES.map(([key, label, Icon]) => {
        const who = value.utilities[key];
        const guess = who === "TENANT" ? Number(value.billEstimates[key]) || 0 : 0;
        return <li key={key} data-who={who ?? "open"}><Icon aria-hidden /><b>{label.replace(" (LUKU)", "")}</b><small>{who === "INCLUDED" ? "in the rent" : who === "TENANT" ? `tenant pays${guess ? ` about ${money(guess, c)}` : ""}` : "not chosen"}</small></li>;
      })}</ul>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** One moment money moves in the lease, in the order it happens. The last stop is the landlord's own. */
function Stop({ Icon, when, amount, text, yours }: { Icon: typeof Wallet; when: string; amount: string; text: string; yours?: boolean }) {
  return <li data-yours={yours || undefined}><i aria-hidden><Icon /></i><p><span>{when}</span><strong>{amount}</strong><small>{text}</small></p></li>;
}

// ---------- The popup ----------

const TERM_CHOICES = [3, 6, 12, 24] as const;

/** One unit type's own monthly rent, when a home has several types on shared terms. */
export type UnitRent = { code: string; label: string; rent: Num };

/** The lines of the lease, in order. The last one is the result, not a question. */
const TOPICS = ["Rent", "Lease", "Discount", "Bills", "Deposit", "Home and rules", "You receive"];
const RESULT = TOPICS.length - 1;

export function LongStayTermsDialog({ open, value, onClose, onSave, subtitle, units, live, occupancy, furnishingFromSetup = false, nightlyToo = false }: {
  open: boolean; value: LongStayTermsDraft; onClose: () => void; onSave: (next: LongStayTermsDraft, rents: Record<string, number>) => void; subtitle?: string;
  units?: UnitRent[];
  occupancy?: ListingOccupancy;
  furnishingFromSetup?: boolean;
  /** Nightly guests stay here too, so the home is never let empty. */
  nightlyToo?: boolean;
  /** Editing terms that are already saved: Save waits for a real, complete change and reports back here. */
  live?: { saving: boolean; error: string; note: string; saveLabel: string; more?: React.ReactNode; occupancyChanged?: boolean };
}) {
  const several = (units?.length ?? 0) > 1;
  const [unitRents, setUnitRents] = useState<Record<string, Num>>({});
  const [unitCode, setUnitCode] = useState("");
  const [baseline, setBaseline] = useState("");
  const [section, setSection] = useState(0);
  const topicsRef = useRef<HTMLDivElement>(null);
  // Set when a button elsewhere opened the topic, so focus follows it there.
  const [moveTo, setMoveTo] = useState<number | null>(null);
  const busy = Boolean(live?.saving);
  const [draft, setDraft] = useState<LongStayTermsDraft>(() => editableTerms(value));
  // null = not decided yet (required), false = no discount, true = offers one.
  const [offerDiscount, setOfferDiscount] = useState<boolean | null>(null);
  const [previewTerm, setPreviewTerm] = useState<number>(value.minTermMonths);
  useEffect(() => {
    if (open) {
      const start = editableTerms(value);
      const rents = Object.fromEntries((units ?? []).map((u) => [u.code, value.currency === "TZS" ? u.rent : ""] as [string, Num]));
      setDraft(several ? { ...start, monthlyRent: rents[units![0].code] } : start);
      setUnitRents(rents);
      setUnitCode(units?.[0]?.code ?? "");
      setBaseline(JSON.stringify([{ ...start, monthlyRent: several ? "" : start.monthlyRent }, rents]));
      setSection(0);
      setOfferDiscount(Number(value.discounts.m6) || Number(value.discounts.m12) ? true : value.discountDecided ? false : null);
      setPreviewTerm(value.minTermMonths);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) onClose(); };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [open, onClose, busy]);

  useEffect(() => {
    if (!open || moveTo == null) return;
    const panel = topicsRef.current?.querySelector<HTMLElement>(`#ls-topic-${moveTo}`);
    setMoveTo(null);
    if (!panel) return;
    panel.focus({ preventScroll: true });
    // Phones list the topics one under another: bring the opened line to the top.
    if (window.matchMedia("(max-width: 767px)").matches) panel.previousElementSibling?.scrollIntoView({ block: "start" });
  }, [open, moveTo]);

  // The preview term follows the lease limits as they change.
  const maxTerm = draft.maxTermMonths ?? 24;
  const terms = TERM_CHOICES.filter((m) => m >= draft.minTermMonths && m <= maxTerm);
  const term = terms.includes(previewTerm as any) ? previewTerm : draft.minTermMonths;
  const { quote, error } = useLongStayQuote(draft, term);
  const totals = totalsOf(draft, quote);
  const c = "TZS";
  const rent = Number(draft.monthlyRent) || 0;
  // Calendar limits and the Now shortcut must use the same day as the API (EAT).
  const eatNow = Date.now() + 3 * 3_600_000;
  const today = new Date(eatNow).toISOString().slice(0, 10);
  const yearOut = new Date(eatNow + 365 * 86_400_000).toISOString().slice(0, 10);
  const pastStart = Boolean(draft.availableFrom && draft.availableFrom < today);
  const d6 = Number(draft.discounts.m6) || 0;
  const d12 = Number(draft.discounts.m12) || 0;
  const discountBad = d6 > 30 || d12 > 30 || Boolean(d6 && d12 && d12 < d6);
  const discounted = (pct: number) => Math.round((rent * (100 - pct)) / 100);
  const upfront = Math.min(draft.upfrontMonths, term);
  const discountDone = offerDiscount === false || (offerDiscount === true && (d6 > 0 || d12 > 0) && !discountBad);
  const billsOpen = UTILITIES.filter(([k]) => draft.utilities[k] == null).length;
  const billsDone = billsOpen === 0;
  const lowest = Math.min(...Object.values(unitRents).map(Number).filter((x) => x > 0));
  const customDeposit = Number(draft.securityDepositAmount);
  const depositRent = several && Number.isFinite(lowest) ? lowest : rent;
  const depositMax = Math.round(depositRent * (100 - discountFor(draft, draft.minTermMonths)) / 100) * 2;
  const depositDone = draft.securityDepositMonths != null && (!draft.securityDepositCustom || (Number.isInteger(customDeposit) && customDeposit > 0 && customDeposit <= depositMax));
  const bedroomCapacity = occupancy?.capacity ?? null;
  const shownCapacity = occupancy?.unitCapacity ?? bedroomCapacity;
  const automaticOccupancy = bedroomCapacity != null && draft.useBedroomCapacity;
  const occupancyHint = !occupancy ? undefined : bedroomCapacity == null ? "Set a limit where capacity is missing"
    : draft.useBedroomCapacity ? undefined : "Applies across layouts";
  const manualMaximum = bedroomCapacity == null ? 30 : Math.max(1, bedroomCapacity - 1);
  const occupancyDone = Number.isInteger(draft.maxOccupants) && Number(draft.maxOccupants) >= 1
    && Number(draft.maxOccupants) <= (draft.useBedroomCapacity ? bedroomCapacity ?? 0 : manualMaximum);
  const missingBySection = [
    [!(rent > 0) || (several && units!.some((u) => !(Number(unitRents[u.code]) > 0))) ? "Rent" : null],
    [!draft.availableFrom || pastStart ? "Available from" : null],
    [!discountDone ? "Discount" : null],
    [!billsDone ? "Bills" : null],
    [!depositDone ? "Deposit" : null],
    [
      draft.furnished == null ? "Furnishing" : null,
      draft.noticePeriodDays == null ? "Notice" : null,
      !occupancyDone ? "Maximum occupants" : null,
      draft.petsAllowed == null ? "Pets" : null,
      !draft.balanceMethods.length ? "Payment method" : null,
    ],
  ];
  const missing = missingBySection.flatMap((labels, index) => labels.flatMap((label) => label ? [{ index, label }] : []));
  const ready = missingBySection.map((labels) => labels.every((label) => label == null));

  if (!open || typeof document === "undefined") return null;
  const set = <K extends keyof LongStayTermsDraft>(key: K, next: LongStayTermsDraft[K]) => setDraft((d) => ({ ...d, [key]: next }));
  const m = (n: number) => money(n, c);
  const tenantBills = UTILITIES.filter(([k]) => draft.utilities[k] === "TENANT");
  const setRent = (next: Num) => { set("monthlyRent", next); if (several) setUnitRents((all) => ({ ...all, [unitCode]: next })); };
  const pickUnit = (code: string) => { setUnitCode(code); set("monthlyRent", unitRents[code] ?? ""); };
  const changed = live?.occupancyChanged || JSON.stringify([{ ...draft, monthlyRent: several ? "" : draft.monthlyRent }, unitRents]) !== baseline;
  const go = (index: number) => { setSection(index); setMoveTo(index); };
  const day = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
  const leaseLength = draft.maxTermMonths === draft.minTermMonths ? `${draft.minTermMonths} months` : draft.maxTermMonths ? `${draft.minTermMonths} to ${draft.maxTermMonths} months` : `${draft.minTermMonths} months or longer`;
  const rents = several ? Object.values(unitRents).map(Number).filter((x) => x > 0) : [];
  const highest = Math.max(...rents);
  const inRent = UTILITIES.filter(([k]) => draft.utilities[k] === "INCLUDED").length;
  const people = automaticOccupancy ? shownCapacity : Number(draft.maxOccupants) || null;
  // What the lease says so far, one line for each topic.
  const answers = [
    !ready[0] ? null : several ? (lowest === highest ? m(lowest) : `${m(lowest)} to ${highest.toLocaleString("en-US")}`) : rent > 0 ? m(rent) : null,
    draft.availableFrom && !pastStart ? `${leaseLength}, from ${day(draft.availableFrom, { day: "numeric", month: "short" })}` : null,
    discountDone ? (offerDiscount ? [d6 ? `${d6}% from 6 months` : null, d12 ? `${d12}% from 12` : null].filter(Boolean).join(", ") : "None") : null,
    billsDone ? (tenantBills.length === 0 ? "All in the rent" : inRent === 0 ? "Tenant pays them all" : `${inRent} in the rent, ${tenantBills.length} not`) : null,
    depositDone ? (draft.securityDepositCustom ? m(customDeposit) : draft.securityDepositMonths ? longStayDepositLabel(draft.securityDepositMonths) : "None") : null,
    ready[5] ? `${people} ${people === 1 ? "person" : "people"}, ${draft.petsAllowed ? "pets allowed" : "no pets"}` : null,
    totals ? m(totals.youOverLease) : null,
  ];
  const topic = (index: number) => ({
    index, label: index === RESULT && totals ? `You receive over ${term} months` : TOPICS[index], answer: answers[index], open: section === index, onOpen: () => go(index),
    todo: index === RESULT ? "Needs the rent" : index === 0 && several ? `${units!.find((u) => !(Number(unitRents[u.code]) > 0))?.label ?? "Rent"} not set` : missingBySection[index].filter(Boolean).length > 1 ? `${missingBySection[index].filter(Boolean).length} to choose` : missingBySection[index].find(Boolean) === TOPICS[index] ? "Not set" : `${missingBySection[index].find(Boolean) ?? ""} not set`,
  });
  const amount = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 0 });

  return createPortal(
    <div className={`np-backdrop ${styles.backdrop}`} onMouseDown={() => { if (!busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="ls-dialog-title" className={`np-card ${styles.card}`} onMouseDown={(event) => event.stopPropagation()}>
        <header className={styles.head}>
          <div>
            <h2 id="ls-dialog-title">Rent and terms</h2>
            <p>{subtitle ?? "What your tenant agrees to and signs."}</p>
          </div>
          <button type="button" className="np-close" disabled={busy} onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </header>

        <div ref={topicsRef} className={styles.topics}>
          <Topic {...topic(0)} Icon={Banknote} title="How much is the rent each month?" sub={several ? "Each unit type has its own rent. Everything else is shared." : "Before any discount."}>
            {several ? (
              <div role="radiogroup" aria-label="Unit type" className={styles.units}>
                {units!.map((u) => (
                  <button key={u.code} type="button" role="radio" aria-checked={u.code === unitCode} onClick={() => pickUnit(u.code)}>
                    <strong>{u.label}</strong>
                    <small data-missing={!(Number(unitRents[u.code]) > 0) || undefined}>{Number(unitRents[u.code]) > 0 ? m(Number(unitRents[u.code])) : "Not set"}</small>
                  </button>
                ))}
              </div>
            ) : null}
            <label className={styles.rent} data-bad={(draft.monthlyRent !== "" && !(rent > 0)) || undefined}>
              <span>{c}</span>
              <input autoFocus data-field-focus="" inputMode="numeric" aria-label="Monthly rent in TZS" placeholder="1,500,000"
                value={draft.monthlyRent === "" ? "" : Number(draft.monthlyRent).toLocaleString("en-US")}
                onChange={(e) => readWholeTzs(e, setRent)} />
              <small>a month</small>
            </label>
            {value.currency !== "TZS" && <p className={styles.warn}>Enter new rent and bill estimates in TZS. Existing leases keep their original amounts.</p>}
            {quote && totals ? (
              <div className={styles.sum} aria-live="polite">
                <p><small>Rent for {term} months</small><b>{amount(quote.termRent)}</b></p>
                <i aria-hidden>−</i>
                <p><small>NoLSAF commission, once</small><b>{amount(quote.landlordCommission)}</b></p>
                <i aria-hidden>=</i>
                <p data-yours><small>You receive</small><b>{amount(totals.youOverLease)}</b></p>
              </div>
            ) : error && rent > 0 ? <p className={styles.warn}>{error}</p> : null}
          </Topic>

          <Topic {...topic(1)} Icon={CalendarRange} title="How long, and from when?" sub={`Tenants can sign for ${leaseLength}.`}>
            <Row label="Shortest lease">
              <Seg label="Shortest lease" value={String(draft.minTermMonths)} options={[["3", "3 months"], ["6", "6 months"], ["12", "12 months"]]}
                onChange={(x) => { const mm = Number(x) as 3 | 6 | 12; setDraft((d) => ({ ...d, minTermMonths: mm, upfrontMonths: d.upfrontMonths === d.minTermMonths ? mm : Math.min(d.upfrontMonths, mm), maxTermMonths: d.maxTermMonths && d.maxTermMonths < mm ? null : d.maxTermMonths })); setPreviewTerm(mm); }} />
            </Row>
            <Row label="Longest lease">
              <Seg label="Longest lease" value={String(draft.maxTermMonths ?? "none")} options={([["12", "12 months"], ["24", "24 months"], ["none", "No limit"]] as Array<[string, string]>).filter(([k]) => k === "none" || Number(k) >= draft.minTermMonths)}
                onChange={(x) => set("maxTermMonths", x === "none" ? null : (Number(x) as 12 | 24))} />
            </Row>
            <Row label="Paid before move-in" hint={`${draft.upfrontMonths} of ${draft.minTermMonths} months`}>
              <div className={styles.months} role="radiogroup" aria-label="Months paid before move-in">
                {Array.from({ length: draft.minTermMonths }, (_, i) => i + 1).map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={draft.upfrontMonths === n} aria-label={`${n} month${n === 1 ? "" : "s"} before move-in`}
                    data-paid={n === 1 ? "booking" : n <= draft.upfrontMonths ? "move-in" : undefined} onClick={() => set("upfrontMonths", n)}>{n}</button>
                ))}
              </div>
              <ul className={styles.key}>
                <li><i data-paid="booking" />Month 1 to reserve, through NoLSAF</li>
                {draft.upfrontMonths > 1 ? <li><i data-paid="move-in" />{draft.upfrontMonths === 2 ? "Month 2" : `Months 2 to ${draft.upfrontMonths}`} to you on move-in day</li> : null}
                {draft.upfrontMonths < draft.minTermMonths ? <li><i />The rest to you, month by month</li> : null}
              </ul>
            </Row>
            <Row label="Available from" missing={!draft.availableFrom || pastStart}>
              {(() => {
                const d = new Date(`${today}T00:00:00Z`);
                const firstNext = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
                const quick = draft.availableFrom === today ? "now" : draft.availableFrom === firstNext ? "next" : "";
                return (
                  <div className={styles.dates}>
                    <Seg label="Available from" value={quick} options={[["now", "Now"], ["next", day(firstNext, { day: "numeric", month: "short" })]]} onChange={(x) => set("availableFrom", x === "now" ? today : firstNext)} />
                    <DatePickerField label="Available from" value={draft.availableFrom} min={today} max={yearOut} size="sm" squared strongBorder widthClassName="w-full" onChangeAction={(iso) => set("availableFrom", String(iso).slice(0, 10))} />
                  </div>
                );
              })()}
              {pastStart ? <p className={styles.warn}>This date has passed. Choose today or later.</p> : <p className={styles.note}>Tenants can then pick a move-in day up to 60 days ahead.</p>}
            </Row>
          </Topic>

          <Topic {...topic(2)} Icon={Percent} title="Do longer leases pay less?" sub="Up to 30% off every month of the lease."
            info={<InfoList items={[
              ["What it does", "A lower monthly rent for tenants who sign for 6 months or more, or 12 months or more."],
              ["Why offer one", "Longer leases mean fewer empty months between tenants and fewer handovers."],
              ["How it applies", "To every month of a qualifying lease, including what is paid up front. The deposit is counted from the discounted rent."],
              ["Rule", "The 12-month discount cannot be smaller than the 6-month one."],
            ]} />}>
            <Seg label="Discount for longer leases" value={offerDiscount == null ? "" : offerDiscount ? "on" : "off"} options={[["off", "No, same rent"], ["on", "Yes, offer a discount"]]} onChange={(x) => { setOfferDiscount(x === "on"); if (x === "off") set("discounts", { m6: "", m12: "" }); }} />
            {offerDiscount ? (
              <div className={styles.after}>
                {([["m6", "6 months or longer"], ["m12", "12 months or longer"]] as const).map(([key, label]) => {
                  const pct = Number(draft.discounts[key]) || 0;
                  return (
                    <Row key={key} label={label}>
                      <div className={styles.percent}>
                        <div className="np-money">
                          <input inputMode="numeric" aria-label={`Discount for ${label}`} placeholder="0" value={draft.discounts[key] === "" ? "" : String(draft.discounts[key])}
                            onChange={(e) => { const raw = e.target.value.replace(/\D/g, "").slice(0, 2); set("discounts", { ...draft.discounts, [key]: raw === "" ? "" : Number(raw) }); }} />
                          <span>%</span>
                        </div>
                        {pct && rent && !discountBad ? <p>Tenant pays <b>{m(discounted(pct))}</b> a month</p> : null}
                      </div>
                    </Row>
                  );
                })}
                {discountBad ? <p className={styles.warn}>Up to 30%, and the 12-month discount cannot be smaller than the 6-month one.</p> : null}
              </div>
            ) : offerDiscount === false && rent ? <p className={styles.note}>Every lease pays {m(rent)} a month, whatever its length.</p> : null}
          </Topic>

          <Topic {...topic(3)} Icon={Zap} title="Who pays each bill?" sub="Estimates help tenants plan. They are not a charge."
            info={<InfoList items={[
              ["In the rent", "You pay this bill. Tenants pay nothing extra for it."],
              ["Tenant pays", "The tenant pays it themselves, for example LUKU tokens or their own internet."],
              ["Where it shows", "On the listing, in the tenant's monthly cost, and in the lease."],
            ]} />}>
            {billsOpen === UTILITIES.length ? (
              <div className={styles.shortcuts}>
                {([["INCLUDED", "All in the rent"], ["TENANT", "Tenant pays them all"]] as const).map(([who, label]) => (
                  <button key={who} type="button" onClick={() => set("utilities", Object.fromEntries(UTILITIES.map(([k]) => [k, who])) as LongStayTermsDraft["utilities"])}>{label}</button>
                ))}
              </div>
            ) : null}
            {UTILITIES.map(([key, label, Icon]) => (
              <Row key={key} label={<><Icon aria-hidden />{label}</>} missing={draft.utilities[key] == null}>
                <div className={styles.bill}>
                  <Seg label={label} value={draft.utilities[key] ?? ""} options={[["INCLUDED", "In the rent"], ["TENANT", "Tenant pays"]]} onChange={(v) => set("utilities", { ...draft.utilities, [key]: v as "INCLUDED" | "TENANT" })} />
                  {draft.utilities[key] === "TENANT" ? (
                    <div className="np-money">
                      <span>About</span>
                      <input inputMode="numeric" aria-label={label + " monthly estimate in TZS"} placeholder="50,000"
                        value={typeof draft.billEstimates[key] === "number" ? Number(draft.billEstimates[key]).toLocaleString("en-US") : ""}
                        onChange={(e) => readWholeTzs(e, (v) => set("billEstimates", { ...draft.billEstimates, [key]: v }))} />
                    </div>
                  ) : null}
                </div>
              </Row>
            ))}
          </Topic>

          <Topic {...topic(4)} Icon={ShieldCheck} title="How much is the deposit?" sub="Paid to you at move-in and held by you, never by NoLSAF."
            info={<InfoList items={[
              ["Who collects it", "You do, directly. NoLSAF takes no fee on it."],
              ["How much", "Counted from the rent the tenant pays after a discount. A custom amount can be at most two months of rent."],
              ["Giving it back", "Within 14 days of move-out, less damage you can show. The condition photos taken at move-in and move-out are the record."],
              ["What tenants see", "The amount is on the listing and in the lease before they reserve."],
            ]} />}>
            <Seg label="Deposit" value={draft.securityDepositCustom ? "CUSTOM" : draft.securityDepositMonths == null ? "" : String(draft.securityDepositMonths)}
              options={[["0", "None"], ["0.5", "½ month"], ["1", "1 month"], ["2", "2 months"], ["CUSTOM", "Other amount"]]}
              onChange={(x) => setDraft((current) => ({ ...current, securityDepositCustom: x === "CUSTOM", securityDepositMonths: x === "CUSTOM" ? 0 : Number(x) as 0 | 0.5 | 1 | 2, securityDepositAmount: x === "CUSTOM" ? current.securityDepositAmount : "" }))} />
            {draft.securityDepositCustom && (
              <div className={styles.after}>
                <label className={styles.rent} data-bad={(draft.securityDepositAmount !== "" && !depositDone) || undefined}>
                  <span>TZS</span>
                  <input data-field-focus="" inputMode="numeric" aria-label="Custom security deposit in TZS" placeholder="400,000"
                    value={draft.securityDepositAmount === "" ? "" : Number(draft.securityDepositAmount).toLocaleString("en-US")}
                    onChange={(e) => readWholeTzs(e, (next) => set("securityDepositAmount", next))} />
                </label>
                <p className={draft.securityDepositAmount !== "" && !depositDone ? styles.warn : styles.note}>{depositMax > 0 ? `Up to ${m(depositMax)}.` : "Set the rent first: the limit is two months of rent."}</p>
              </div>
            )}
            {depositDone ? (draft.securityDepositCustom || draft.securityDepositMonths ? (
              <ol className={styles.path}>
                <li><i aria-hidden><KeyRound /></i><p><strong>{draft.securityDepositCustom ? m(customDeposit) : quote ? m(longStayDepositAmount(quote.monthlyRent, draft.securityDepositMonths ?? 0)) : `${longStayDepositLabel(draft.securityDepositMonths ?? 0)} of rent`}</strong><small>Tenant pays you on move-in day</small></p></li>
                <li><i aria-hidden><RotateCcw /></i><p><strong>Within 14 days of move-out</strong><small>You return it, less damage you can show</small></p></li>
              </ol>
            ) : <p className={styles.note}>No deposit makes the home easier to rent. Condition photos are still taken at move-in and move-out.</p>) : null}
          </Topic>

          <Topic {...topic(5)} Icon={Home} title="Who can live here, and how?">
            {furnishingFromSetup ? (
              <Row label="Furnishing" missing={draft.furnished == null}><p className={styles.fixed}><strong>{draft.furnished ? FURNISHING_LABELS[draft.furnished] : "Not chosen"}</strong><small>{draft.furnished ? "Set in Listing setup" : "Choose it in Listing setup"}</small></p></Row>
            ) : (
              <Row label="Furnishing" missing={draft.furnished == null}
                info={<InfoList items={[
                  ["Furnished", "Ready to live in: a bed in every bedroom, seating, and a stove if there is a kitchen."],
                  ["Semi", "Only the beds and items you list are supplied."],
                  nightlyToo ? ["Unfurnished", "Not possible: nightly guests stay here too."] : ["Unfurnished", "Fixed fittings only. The tenant brings the rest."],
                ]} />}>
                <Seg label="Furnishing" value={draft.furnished ?? ""} options={[["FURNISHED", "Furnished"], ["SEMI", "Semi"], ...(nightlyToo ? [] : [["UNFURNISHED", "Unfurnished"] as [string, string]])]} onChange={(x) => set("furnished", x as LongStayTermsDraft["furnished"])} />
              </Row>
            )}
            <Row label="Most people" missing={!occupancyDone} hint={occupancyHint}>
              <div className={styles.people}>
                {automaticOccupancy ? <p className={styles.fixed} aria-live="polite"><strong>{shownCapacity} per unit</strong><small>From the bedrooms you listed</small></p>
                  : <Stepper value={Number(draft.maxOccupants) || 0} min={1} max={manualMaximum} onChange={(n) => set("maxOccupants", n)} unit="person" plural="people" />}
                {bedroomCapacity != null && bedroomCapacity > 1 && (
                  <button type="button" className={styles.link} onClick={() => setDraft(current => ({
                    ...current,
                    useBedroomCapacity: !automaticOccupancy,
                    maxOccupants: automaticOccupancy ? Math.max(1, (shownCapacity ?? bedroomCapacity) - 1) : bedroomCapacity,
                  }))}>{automaticOccupancy ? "Set a lower limit" : "Use the bedrooms instead"}</button>
                )}
              </div>
            </Row>
            <Row label="Notice to end early" missing={draft.noticePeriodDays == null}
              info={<InfoList items={[
                ["What it is", "How far ahead the tenant must tell you, in the app, that they will leave before the lease ends."],
                ["Shorter", "Easier for tenants, so the home rents faster."],
                ["Longer", "More time for you to find the next tenant."],
              ]} />}>
              <Seg label="Notice period" value={draft.noticePeriodDays == null ? "" : String(draft.noticePeriodDays)} options={[["30", "30 days"], ["60", "60 days"], ["90", "90 days"]]} onChange={(x) => set("noticePeriodDays", Number(x) as 30 | 60 | 90)} />
            </Row>
            <Row label="Pets" missing={draft.petsAllowed == null}>
              <Seg label="Pet policy" value={draft.petsAllowed == null ? "" : draft.petsAllowed ? "yes" : "no"} options={[["no", "Not allowed"], ["yes", "Allowed"]]} onChange={(x) => set("petsAllowed", x === "yes")} />
            </Row>
            <Row label="How they pay you" hint="One or both" missing={!draft.balanceMethods.length}>
              <div className={styles.seg}>
                {([["BANK", "Bank transfer"], ["MOBILE_MONEY", "Mobile money"]] as const).map(([key, label]) => {
                  const selected = draft.balanceMethods.includes(key);
                  return (
                    <button key={key} type="button" aria-pressed={selected} onClick={() => set("balanceMethods", selected ? draft.balanceMethods.filter((method) => method !== key) : [...draft.balanceMethods, key])}>
                      {selected && <Check aria-hidden />}{label}
                    </button>
                  );
                })}
              </div>
            </Row>
          </Topic>

          <Topic {...topic(RESULT)} Icon={Wallet} result title="What is paid, and when?" sub={`${several ? `One unit of ${units!.find((u) => u.code === unitCode)?.label ?? "this type"}. ` : ""}All amounts in ${c}.`}>
            <Row label="Lease length">
              <Seg label="Lease length to preview" value={String(term)} options={terms.map((months) => [String(months), `${months} months`] as [string, string])} onChange={(x) => setPreviewTerm(Number(x))} />
            </Row>
            {quote && totals ? (
              <>
                <div className={styles.results}>
                  <p data-yours><small>You receive over {term} months</small><b>{amount(totals.youOverLease)}</b><span>After NoLSAF commission of {amount(quote.landlordCommission)}, taken once</span></p>
                  <p><small>Tenant pays to move in</small><b>{amount(totals.moveInTotal)}</b><span>{amount(quote.monthlyRent)} a month{discountFor(draft, term) ? `, with ${discountFor(draft, term)}% off` : ""}</span></p>
                </div>
                <ol className={styles.schedule} aria-label="Payment schedule">
                  <Paid when="To reserve" title="Tenant pays NoLSAF" amount={amount(quote.bookingAmount)} detail={`First month ${amount(quote.monthlyRent)}, service fee ${amount(quote.tenantFee)}`} />
                  {quote.balanceDue + totals.deposit > 0 ? <Paid yours when="Move-in day" title="Tenant pays you" amount={amount(quote.balanceDue + totals.deposit)}
                    detail={[quote.balanceDue ? `${upfront > 2 ? `Months 2 to ${upfront}` : "Month 2"}: ${amount(quote.balanceDue)}` : null, totals.deposit ? `deposit: ${amount(totals.deposit)}, returned later` : null].filter(Boolean).join(", ").replace(/^d/, "D")} /> : null}
                  <Paid yours when="After move-in" title="NoLSAF pays you month 1" amount={amount(quote.landlordPayout)} detail={`${amount(quote.monthlyRent)} less commission ${amount(quote.landlordCommission)}`} />
                  {upfront < term ? <Paid yours when={upfront + 1 === term ? `Month ${term}` : `Months ${upfront + 1} to ${term}`} title="Tenant pays you each month" amount={amount(quote.monthlyRent)} detail={`${amount(quote.monthlyRent * (term - upfront))} in all`} /> : null}
                </ol>
                {tenantBills.length ? <p className={styles.note}>The tenant also pays {new Intl.ListFormat("en-GB").format(tenantBills.map(([k, l]) => `${l.replace(" (LUKU)", "").toLowerCase()}${Number(draft.billEstimates[k]) ? ` (about ${amount(Number(draft.billEstimates[k]))})` : ""}`))} each month.</p> : null}
              </>
            ) : <p className={error ? styles.warn : styles.note} role="status">{error || (rent > 0 ? "Working out the payments" : "Set the monthly rent to see the payments.")}</p>}
          </Topic>
        </div>

        <footer className={styles.foot}>
          {missing.length ? (
            <p className={styles.left}>
              <span>Still to fill</span>
              {missing.slice(0, 3).map(({ index, label }) => <button key={label} type="button" onClick={() => go(index)}>{label}</button>)}
              {missing.length > 3 ? <span>and {missing.length - 3} more</span> : null}
            </p>
          ) : live ? <p role={live.error ? "alert" : undefined} className={styles.left} data-bad={live.error || undefined}>{live.error || (changed ? live.note : "No changes yet")}</p>
            : <p className={styles.left} data-ready><Check aria-hidden />Ready for the lease</p>}
          {live?.more}
          {section < RESULT ? <button type="button" className="np-btn" disabled={busy} onClick={() => go(section + 1)}>Next: {TOPICS[section + 1]}</button> : null}
          <button type="button" className="np-btn is-primary" disabled={!(rent > 0) || discountBad || pastStart || busy || Boolean(live && (missing.length || !changed))} onClick={() => onSave({ ...draft, ...(several && Number.isFinite(lowest) ? { monthlyRent: lowest } : {}), discounts: offerDiscount ? draft.discounts : { m6: "", m12: "" }, discountDecided: discountDone }, several ? Object.fromEntries(Object.entries(unitRents).map(([code, unitRent]) => [code, Number(unitRent)])) : {})}>
            <Check className="h-4 w-4" aria-hidden /> {busy ? "Saving" : live?.saveLabel ?? "Save terms"}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/** The (i) button: opens a short explanation under the title. */
function InfoToggle({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" className={styles.info} onClick={onToggle} aria-expanded={open} aria-label={`About: ${label}`} title="How this works"><Info aria-hidden /></button>
  );
}

function InfoList({ items }: { items: Array<[string, string]> }) {
  return <dl className={styles.infoList}>{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

/**
 * One line of the lease and, when open, the question behind it. Wide screens
 * keep the lines on the left and the question on the right; phones open the
 * question under its own line. Same markup, placed by the stylesheet.
 */
function Topic({ index, label, answer, todo, open, onOpen, Icon, result, title, sub, info, children }: {
  index: number; label: string; answer: string | null; todo: string; open: boolean; onOpen: () => void;
  Icon: typeof Wallet; result?: boolean; title: string; sub?: string; info?: React.ReactNode; children: React.ReactNode;
}) {
  const [help, setHelp] = useState(false);
  return (
    <>
      <button type="button" className={styles.line} data-open={open || undefined} data-result={result || undefined} aria-expanded={open} aria-controls={open ? `ls-topic-${index}` : undefined} onClick={onOpen}>
        <Icon aria-hidden />
        <span><small>{label}</small><strong data-missing={answer == null || undefined}>{answer ?? todo}</strong></span>
      </button>
      {open ? (
        <section id={`ls-topic-${index}`} aria-labelledby={`ls-topic-title-${index}`} tabIndex={-1} className={styles.panel}>
          <header>
            <h3 id={`ls-topic-title-${index}`}>{title}{info ? <InfoToggle open={help} onToggle={() => setHelp((v) => !v)} label={label} /> : null}</h3>
            {sub ? <p>{sub}</p> : null}
          </header>
          {info && help ? info : null}
          {children}
        </section>
      ) : null}
    </>
  );
}

/** A question inside a topic: its name on the left, the answer on the right. */
function Row({ label, hint, missing, info, children }: { label: React.ReactNode; hint?: string; missing?: boolean; info?: React.ReactNode; children: React.ReactNode }) {
  const [help, setHelp] = useState(false);
  return (
    <div className={styles.row}>
      <div className={styles.rowName}>
        <p>{label}{info ? <InfoToggle open={help} onToggle={() => setHelp((v) => !v)} label={typeof label === "string" ? label : "this"} /> : null}</p>
        {missing ? <small data-missing>Choose</small> : hint ? <small>{hint}</small> : null}
      </div>
      <div className="min-w-0">{children}{info && help ? info : null}</div>
    </div>
  );
}

/** One set of choices used everywhere in the popup, so every choice looks the same. */
function Seg({ value, options, onChange, label }: { value: string; options: Array<[string, string]>; onChange: (v: string) => void; label?: string }) {
  return (
    <div className={styles.seg} role="radiogroup" aria-label={label}>
      {options.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  );
}

/** One payment. Solid marks are paid to the owner, open ones to NoLSAF. */
function Paid({ when, title, amount, detail, yours }: { when: string; title: string; amount: string; detail: string; yours?: boolean }) {
  return <li data-yours={yours || undefined}><i aria-hidden /><span>{when}</span><p><strong>{title}</strong><small>{detail}</small></p><b>{amount}</b></li>;
}

function Stepper({ value, min, max, onChange, unit, plural }: { value: number; min: number; max: number; onChange: (n: number) => void; unit: string; plural?: string }) {
  const shown = value || min;
  return (
    <div className={styles.stepper}>
      <button type="button" aria-label={`Fewer ${plural ?? `${unit}s`}`} disabled={shown <= min} onClick={() => onChange(Math.max(min, shown - 1))}><Minus aria-hidden /></button>
      <span aria-live="polite">{value ? `${value} ${value === 1 ? unit : plural ?? `${unit}s`}` : "Choose"}</span>
      <button type="button" aria-label={`More ${plural ?? `${unit}s`}`} disabled={value > 0 && shown >= max} onClick={() => onChange(value ? Math.min(max, value + 1) : min)}><Plus aria-hidden /></button>
    </div>
  );
}

export function RentalModeSwitch({ value, onChange, lockedReason }: {
  value: "NIGHTLY" | "LONG_STAY";
  onChange: (next: "NIGHTLY" | "LONG_STAY") => void;
  lockedReason: string | null;
}) {
  return (
    <div className="ap-setup-rental">
        <div className="ap-setup-rental-options" role="radiogroup" aria-label="How you rent it">
          {([["NIGHTLY", "Nightly stays"], ["LONG_STAY", "Monthly rental"]] as const).map(([key, label]) => (
            <button key={key} type="button" role="radio" aria-checked={value === key} disabled={key === "LONG_STAY" && Boolean(lockedReason) && value !== "LONG_STAY"}
              className={`ap-setup-choice${value === key ? " is-selected" : ""}`} onClick={() => onChange(key)}>
              <span className="ap-setup-icon">{key === "LONG_STAY" ? <CalendarRange aria-hidden /> : <Moon aria-hidden />}</span>
              <span className="ap-setup-choice-copy ap-setup-copy"><strong>{label}</strong><small>{key === "LONG_STAY" ? "3, 6 or 12 months" : "Priced per night"}</small></span>
              <span className="ap-setup-radio" aria-hidden>{value === key ? <Check /> : null}</span>
            </button>
          ))}
        </div>
      {lockedReason ? (
        <p className="ap-setup-note">
          <Info className="h-3.5 w-3.5" aria-hidden />
          {lockedReason}
        </p>
      ) : null}
    </div>
  );
}
