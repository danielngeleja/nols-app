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
import { Banknote, CalendarRange, Check, Droplets, FileText, Home, Info, Minus, Moon, Pencil, Plus, RotateCcw, ShieldCheck, Wallet, Wifi, X, Zap } from "lucide-react";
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

export function LongStayTermsCard({ value, onChange, unitLabel, bookingsOpen, onPreviewLease, occupancy }: {
  value: LongStayTermsDraft;
  onChange: (next: LongStayTermsDraft) => void;
  unitLabel?: string;
  bookingsOpen: boolean;
  occupancy?: ListingOccupancy;
  /** Opens the full lease built from these terms. */
  onPreviewLease?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { quote, error } = useLongStayQuote(value);
  const totals = totalsOf(value, quote);
  const complete = longStayTermsComplete(value);
  const unitOccupants = longStayTermsForUnit(value, occupancy?.unitCapacity).maxOccupants;
  const hasRent = Number(value.monthlyRent) > 0;
  const c = value.currency;
  const d6 = Number(value.discounts.m6) || 0;
  const d12 = Number(value.discounts.m12) || 0;
  const tenantBills = UTILITIES.filter(([k]) => value.utilities[k] === "TENANT");
  const included = UTILITIES.filter(([k]) => value.utilities[k] === "INCLUDED");

  return (
    <section id="listing-lease-terms" className={`${payout.card} ap-rental-card ap-lease-card`}>
      <header className={payout.lead}>
        <div>
          <h3 className="ap-money-title">Monthly rent and terms</h3>
          {unitLabel && <p className="ap-lease-unit">{unitLabel}</p>}
          {hasRent ? (
            <p className={`${payout.big} ap-income-total`}>{money(Number(value.monthlyRent), c)} <span>/ month</span></p>
          ) : <p className={payout.soft}>Set the rent, lease length, deposit and bills.</p>}
          {unitLabel && <p className={payout.soft}>Rent is shown for one unit. Lease rules apply to all layouts.</p>}
          {hasRent && (d6 > 0 || d12 > 0) && <p className="ap-lease-discount">
            {[d6 ? `${d6}% off for 6+ months` : null, d12 ? `${d12}% off for 12+ months` : null].filter(Boolean).join(" · ")}
          </p>}
        </div>
        <div className="ap-lease-actions">
          {hasRent && onPreviewLease && <button type="button" onClick={onPreviewLease} className={payout.ghost}><FileText aria-hidden /> Read the lease</button>}
          <button type="button" onClick={() => setOpen(true)} className={payout.go}>
            {hasRent ? <Pencil aria-hidden /> : <Plus aria-hidden />}
            {complete ? "Edit rent and terms" : "Set rent and terms"}
          </button>
        </div>
      </header>
      <div className={`${payout.part} ap-lease-details`}>
        {hasRent && (
          <>
            <dl className="ap-lease-facts">
              <Fact label="Lease">{value.minTermMonths} months min{value.maxTermMonths ? `, up to ${value.maxTermMonths}` : ""}; {value.upfrontMonths} paid up front</Fact>
              <Fact label="Available from">{value.availableFrom ? new Date(`${value.availableFrom}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : <span className="text-amber-300">Not set</span>}</Fact>
              <Fact label="Deposit (to you)">{value.securityDepositMonths == null ? <span className="text-amber-300">Not chosen</span> : value.securityDepositCustom ? `Custom amount${Number(value.securityDepositAmount) > 0 ? `, ${money(Number(value.securityDepositAmount), c)}` : " not set"}` : value.securityDepositMonths ? `${longStayDepositLabel(value.securityDepositMonths)}${totals ? `, ${money(totals.deposit, c)}` : ""}` : "None"}</Fact>
              <Fact label="In the rent">{included.length ? included.map(([, l]) => l.replace(" (LUKU)", "")).join(", ") : "No bills"}</Fact>
              <Fact label="Tenant pays">{tenantBills.length ? tenantBills.map(([k, l]) => `${l.replace(" (LUKU)", "")}${Number(value.billEstimates[k]) ? ` ~${money(Number(value.billEstimates[k]), c)}` : ""}`).join(", ") : "Nothing extra"}</Fact>
              <Fact label="Rules">{unitOccupants ? `Up to ${unitOccupants}` : <span className="text-amber-300">Occupants not set</span>}, pets {value.petsAllowed == null ? <span className="text-amber-300">not chosen</span> : value.petsAllowed ? "allowed" : "no"}, {value.noticePeriodDays == null ? <span className="text-amber-300">notice not chosen</span> : `${value.noticePeriodDays} days notice`}</Fact>
            </dl>

            <div className="ap-lease-totals">
              <Total label={`Tenant pays at move-in (${value.minTermMonths}-month lease)`} value={totals ? money(totals.moveInTotal, c) : "-"} />
              <Total label="Tenant's monthly cost after" value={totals ? `${money(totals.monthlyCost, c)}${totals.bills ? " approx." : ""}` : "-"} />
              <Total label="You receive over the lease" value={totals ? money(totals.youOverLease, c) : "-"} strong />
            </div>
            {error && <p className="ap-income-warning">{error}</p>}
          </>
        )}

        <p className={payout.say}>
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {bookingsOpen
            ? "Tenants reserve at these terms and you confirm within 24 hours. Only the first month passes through NoLSAF; the rest is paid to you on move-in day."
            : "NoLSAF reviews long-stay listings now. They go on sale when tenant booking opens."}
        </p>
      </div>
      <LongStayTermsDialog open={open} value={value} occupancy={occupancy} furnishingFromSetup onClose={() => setOpen(false)} onSave={(next) => { onChange(next); setOpen(false); }} />
    </section>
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

function Total({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div data-strong={strong || undefined}>
      <p>{label}</p>
      <strong>{value}</strong>
    </div>
  );
}

// ---------- The popup ----------

const TERM_CHOICES = [3, 6, 12, 24] as const;

/** One unit type's own monthly rent, when a home has several types on shared terms. */
export type UnitRent = { code: string; label: string; rent: Num };

const TERM_SECTIONS = ["Rent", "Lease", "Discount", "Bills", "Deposit", "Home and rules"];

export function LongStayTermsDialog({ open, value, onClose, onSave, subtitle, units, live, occupancy, furnishingFromSetup = false }: {
  open: boolean; value: LongStayTermsDraft; onClose: () => void; onSave: (next: LongStayTermsDraft, rents: Record<string, number>) => void; subtitle?: string;
  units?: UnitRent[];
  occupancy?: ListingOccupancy;
  furnishingFromSetup?: boolean;
  /** Editing terms that are already saved: Save waits for a real, complete change and reports back here. */
  live?: { saving: boolean; error: string; note: string; saveLabel: string; more?: React.ReactNode; occupancyChanged?: boolean };
}) {
  const several = (units?.length ?? 0) > 1;
  const [unitRents, setUnitRents] = useState<Record<string, Num>>({});
  const [unitCode, setUnitCode] = useState("");
  const [baseline, setBaseline] = useState("");
  const [section, setSection] = useState(0);
  const formRef = useRef<HTMLDivElement>(null);
  const [sectionRequest, setSectionRequest] = useState<{ index: number } | null>(null);
  const busy = Boolean(live?.saving);
  const [draft, setDraft] = useState<LongStayTermsDraft>(() => editableTerms(value));
  // null = not decided yet (required), false = no discount, true = offers one.
  const [offerDiscount, setOfferDiscount] = useState<boolean | null>(null);
  const [previewTerm, setPreviewTerm] = useState<number>(value.minTermMonths);
  // Phones show one pane at a time: the form or the totals.
  const [pane, setPane] = useState<"terms" | "totals">("terms");
  useEffect(() => {
    if (open) {
      const start = editableTerms(value);
      const rents = Object.fromEntries((units ?? []).map((u) => [u.code, value.currency === "TZS" ? u.rent : ""] as [string, Num]));
      setDraft(several ? { ...start, monthlyRent: rents[units![0].code] } : start);
      setUnitRents(rents);
      setUnitCode(units?.[0]?.code ?? "");
      setBaseline(JSON.stringify([{ ...start, monthlyRent: several ? "" : start.monthlyRent }, rents]));
      setSection(0);
      setPane("terms");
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
    if (!open || !sectionRequest) return;
    const form = formRef.current;
    const target = form?.querySelector<HTMLElement>(`[data-terms-section="${sectionRequest.index + 1}"]`);
    if (!form || !target) return;
    target.focus({ preventScroll: true });
    setSection(sectionRequest.index);
    form.scrollTo({
      top: form.scrollTop + target.getBoundingClientRect().top - form.getBoundingClientRect().top,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
    setSectionRequest(null);
  }, [open, sectionRequest]);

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
  const jump = (index: number) => {
    setPane("terms");
    setSectionRequest({ index });
  };
  const onFormScroll = () => {
    const form = formRef.current;
    if (!form) return;
    const formTop = form.getBoundingClientRect().top;
    const sections = Array.from(form.querySelectorAll<HTMLElement>("[data-terms-section]"));
    const maxScroll = form.scrollHeight - form.clientHeight;
    if (maxScroll > 2 && form.scrollTop >= maxScroll - 2) {
      const focused = sections.findIndex((el) => el === document.activeElement && el.getBoundingClientRect().top >= formTop - 2);
      setSection(focused >= 0 ? focused : sections.length - 1);
      return;
    }
    setSection(Math.max(0, sections.filter((el) => el.getBoundingClientRect().top <= formTop + 2).length - 1));
  };

  return createPortal(
    <div className="np-backdrop ls-terms-backdrop" onMouseDown={() => { if (!busy) onClose(); }}>
      {/* Phones: a full-screen sheet; larger screens: the centered two-column popup. */}
      <style>{`@media (max-width: 767px) { .ls-terms-backdrop { padding: 0 !important; align-items: stretch !important; } .ls-terms-card { height: 100dvh !important; max-height: 100dvh !important; border-radius: 0 !important; } }`}</style>
      <div role="dialog" aria-modal="true" aria-labelledby="ls-dialog-title" className="np-card ls-terms-card" style={{ maxWidth: "62rem", height: "min(52rem, calc(100dvh - 2rem))" }} onMouseDown={(event) => event.stopPropagation()}>
        <header className="flex shrink-0 items-center gap-3 border-0 border-b border-solid border-slate-200 px-4 py-3 md:px-5 md:py-3.5">
          <span className="hidden h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#02665e]/10 text-[#02665e] sm:grid"><CalendarRange className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 id="ls-dialog-title" className="m-0 text-[16px] font-bold text-slate-900 md:text-[17px]">Monthly rent and terms</h2>
            <p className="m-0 hidden text-[12.5px] text-slate-500 sm:block">{subtitle ?? "The whole home, rented for months. Everything here goes into the lease."}</p>
          </div>
          {rent > 0 ? <span className="hidden rounded-full bg-[#02665e] px-3 py-1 text-[13px] font-bold text-white tabular-nums sm:inline">{m(rent)} / month</span> : null}
          <button type="button" className="np-close" disabled={busy} onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </header>

        {/* Phones: switch between the form and the totals */}
        <div className="flex shrink-0 gap-1 border-0 border-b border-solid border-slate-200 bg-white p-2 md:hidden" role="tablist" aria-label="Terms or totals">
          {([["terms", "Terms", missing.length ? `${missing.length} to fill` : "All set"], ["totals", "Totals", totals ? `${m(totals.moveInTotal)} to move in` : "Add the rent first"]] as const).map(([key, label, sub]) => (
            <button key={key} type="button" role="tab" aria-selected={pane === key} onClick={() => setPane(key)}
              className={`flex h-12 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center rounded-lg border-0 px-2 [font-family:inherit] ${pane === key ? "bg-[#02665e] text-white" : "bg-slate-100 text-slate-600"}`}>
              <span className="text-[13.5px] font-bold leading-tight">{label}</span>
              <span className={`max-w-full truncate text-[11px] leading-tight tabular-nums ${pane === key ? "text-white/80" : key === "terms" && missing.length ? "text-amber-700" : "text-slate-500"}`}>{sub}</span>
            </button>
          ))}
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[minmax(0,1fr)_clamp(17rem,33vw,21rem)] md:grid-rows-[minmax(0,1fr)]">
          {/* Form */}
          <div className={`${pane === "terms" ? "flex" : "hidden"} min-h-0 min-w-0 flex-1 flex-col md:flex`}>
          <nav aria-label="Lease sections" className={styles.navigation}>
            {TERM_SECTIONS.map((label, index) => (
              <button key={label} type="button" aria-current={section === index ? "location" : undefined} aria-controls={`ls-terms-section-${index + 1}`} onClick={() => jump(index)} className={styles.navItem}>
                {ready[index] ? <Check className="h-3.5 w-3.5 shrink-0 text-[#02665e]" aria-hidden /> : <span className={styles.pending} aria-hidden />}
                {label}<span className="sr-only">{ready[index] ? ", complete" : ", incomplete"}</span>
              </button>
            ))}
          </nav>
          <div ref={formRef} onScroll={onFormScroll} className={`${styles.form} @container`} data-current-section={section + 1}>
            <Block n={1} complete={ready[0]} title="Monthly rent" sub={several ? "Each unit type has its own rent. The terms below are shared." : "Enter whole Tanzanian shillings before discounts."}>
              <div className="grid gap-2">
                {several ? (
                  <div role="radiogroup" aria-label="Unit type" className="flex flex-wrap gap-2">
                    {units!.map((u) => (
                      <button key={u.code} type="button" role="radio" aria-checked={u.code === unitCode} onClick={() => pickUnit(u.code)}
                        className={`cursor-pointer rounded-lg border border-solid px-3 py-2 text-left [font-family:inherit] ${u.code === unitCode ? "border-[#02665e] bg-[#02665e]/[0.06]" : "border-slate-200 bg-white hover:border-[#02665e]/50"}`}>
                        <span className="block text-[13px] font-semibold text-slate-900">{u.label}</span>
                        <span className={`block text-[12px] tabular-nums ${Number(unitRents[u.code]) > 0 ? "text-slate-600" : "font-semibold text-amber-800"}`}>{Number(unitRents[u.code]) > 0 ? m(Number(unitRents[u.code])) : "Set rent"}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className={`np-money is-big${draft.monthlyRent !== "" && !(rent > 0) ? " is-bad" : ""}`}>
                  <span>{c}</span>
                  <input autoFocus inputMode="numeric" aria-label="Monthly rent in TZS" placeholder="1,500,000"
                    value={draft.monthlyRent === "" ? "" : Number(draft.monthlyRent).toLocaleString("en-US")}
                    onChange={(e) => readWholeTzs(e, setRent)} />
                </div>
                {value.currency !== "TZS" && <p className="m-0 text-xs text-amber-800">Enter new rent and bill estimates in TZS. Existing leases keep their original amounts.</p>}
              </div>
            </Block>

            <Block n={2} complete={ready[1]} title="Lease" sub="How long tenants can sign for, what they pay before moving in, and from when.">
              <div className="space-y-5">
                {/* Length */}
                <div>
                  <div className="grid gap-3 @min-[28rem]:grid-cols-2">
                    <Field label="From">
                      <Seg value={String(draft.minTermMonths)} options={[["3", "3 months"], ["6", "6 months"], ["12", "12 months"]]}
                        onChange={(x) => { const mm = Number(x) as 3 | 6 | 12; setDraft((d) => ({ ...d, minTermMonths: mm, upfrontMonths: d.upfrontMonths === d.minTermMonths ? mm : Math.min(d.upfrontMonths, mm), maxTermMonths: d.maxTermMonths && d.maxTermMonths < mm ? null : d.maxTermMonths })); setPreviewTerm(mm); }} />
                    </Field>
                    <Field label="Up to">
                      <Seg value={String(draft.maxTermMonths ?? "none")} options={([["12", "12 months"], ["24", "24 months"], ["none", "Any"]] as Array<[string, string]>).filter(([k]) => k === "none" || Number(k) >= draft.minTermMonths)}
                        onChange={(x) => set("maxTermMonths", x === "none" ? null : (Number(x) as 12 | 24))} />
                    </Field>
                  </div>
                  <p className="m-0 mt-2 flex items-center gap-1.5 text-[12.5px] text-slate-600">
                    <CalendarRange className="h-3.5 w-3.5 text-[#02665e]" />
                    <span>Tenants can sign for <b className="text-slate-900">{draft.maxTermMonths === draft.minTermMonths ? `${draft.minTermMonths} months` : `${draft.minTermMonths} ${draft.maxTermMonths ? `to ${draft.maxTermMonths} months` : "months or longer"}`}</b>.</span>
                  </p>
                </div>

                {/* Up front, as a row of months */}
                <div>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <p className="m-0 text-[12.5px] font-semibold text-slate-700">Paid before move-in</p>
                    <p className="m-0 text-[12.5px] text-slate-600"><b className="text-slate-900">{draft.upfrontMonths}</b> of {draft.minTermMonths} months</p>
                  </div>
                  <div className="flex gap-0.5 overflow-hidden rounded-lg" role="radiogroup" aria-label="Months paid before move-in">
                    {Array.from({ length: draft.minTermMonths }, (_, i) => i + 1).map((n) => {
                      const tone = n === 1 ? "bg-[#02665e] text-white" : n <= draft.upfrontMonths ? "bg-[#cde4df] text-[#02665e] hover:bg-[#b9d9d2]" : "bg-slate-100 text-slate-500 hover:bg-slate-200";
                      return (
                        <button key={n} type="button" role="radio" aria-checked={draft.upfrontMonths === n} aria-label={`${n} month${n === 1 ? "" : "s"} before move-in`} onClick={() => set("upfrontMonths", n)}
                          className={`grid h-10 min-w-0 flex-1 cursor-pointer place-items-center border-0 text-[13.5px] font-bold tabular-nums focus-visible:outline-2 focus-visible:-outline-offset-2 [font-family:inherit] ${tone}`}>
                          {n}
                        </button>
                      );
                    })}
                  </div>
                  <ul className="m-0 mt-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[12px] text-slate-600">
                    <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#02665e]" />Month 1 at booking, through NoLSAF</li>
                    {draft.upfrontMonths > 1 ? <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#cde4df]" />{draft.upfrontMonths === 2 ? "Month 2" : `Months 2 to ${draft.upfrontMonths}`} to you on move-in day</li> : null}
                    {draft.upfrontMonths < draft.minTermMonths ? <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-slate-200" />The rest monthly, to you</li> : null}
                  </ul>
                </div>

                {/* Available from */}
                <div>
                  <p className="m-0 mb-1.5 text-[12.5px] font-semibold text-slate-700">Available from</p>
                  {(() => {
                    const now = today;
                    const d = new Date(`${now}T00:00:00Z`);
                    const firstNext = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
                    const quick = draft.availableFrom === now ? "now" : draft.availableFrom === firstNext ? "next" : draft.availableFrom ? "date" : "";
                    return (
                      <div className="grid items-start gap-2 @min-[28rem]:grid-cols-2">
                        <Seg value={quick || "none"} options={[["now", "Now"], ["next", `1 ${new Date(`${firstNext}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}`], ["date", "Pick a date"]]}
                          onChange={(x) => { if (x === "now") set("availableFrom", now); else if (x === "next") set("availableFrom", firstNext); else if (!draft.availableFrom || quick !== "date") set("availableFrom", ""); }} />
                        <DatePickerField label="Available from" value={draft.availableFrom} min={today} max={yearOut} size="sm" squared strongBorder widthClassName="w-full" onChangeAction={(iso) => set("availableFrom", String(iso).slice(0, 10))} />
                      </div>
                    );
                  })()}
                  <p className="m-0 mt-1.5 text-[12px] text-slate-500">
                    {pastStart ? <span className="font-medium text-amber-800">This date has passed. Choose Now or a future date to save your changes.</span> : draft.availableFrom ? <>Tenants can move in from <b className="text-slate-800">{new Date(`${draft.availableFrom}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</b>, and choose a date up to 60 days ahead.</> : "The earliest day a tenant can move in."}
                  </p>
                </div>
              </div>
            </Block>

            <Block n={3} title="Discount for longer stays" required done={discountDone} sub="Will tenants who sign for longer pay less each month?"
              info={<InfoList items={[
                ["What it does", "A lower monthly rent for tenants who sign for 6 months or more, or 12 months or more. Up to 30%."],
                ["Why offer one", "Longer leases mean fewer empty months between tenants and fewer handovers."],
                ["How it applies", "The discount applies to every month of a qualifying lease, including what is paid up front and the deposit, which is counted from the discounted rent."],
                ["Rule", "The 12-month discount cannot be smaller than the 6-month one."],
                ["No discount", "Every lease pays the full rent, whatever its length."],
              ]} />}
              aside={
              <Seg value={offerDiscount == null ? "" : offerDiscount ? "on" : "off"} options={[["off", "None"], ["on", "Offer"]]} onChange={(x) => { setOfferDiscount(x === "on"); if (x === "off") set("discounts", { m6: "", m12: "" }); }} small />
            }>
              {offerDiscount ? (
                <div className="grid gap-2 @min-[30rem]:grid-cols-2">
                  {([["m6", "6 months or longer"], ["m12", "12 months or longer"]] as const).map(([key, label]) => {
                    const pct = Number(draft.discounts[key]) || 0;
                    return (
                      <div key={key} className="flex items-center gap-3 rounded-md border border-solid border-slate-200 bg-white p-2.5">
                        <div className="np-money" style={{ width: "5.5rem", height: 38 }}>
                          <input inputMode="numeric" aria-label={`Discount for ${label}`} placeholder="0" value={draft.discounts[key] === "" ? "" : String(draft.discounts[key])}
                            onChange={(e) => { const raw = e.target.value.replace(/\D/g, "").slice(0, 2); set("discounts", { ...draft.discounts, [key]: raw === "" ? "" : Number(raw) }); }} />
                          <span>%</span>
                        </div>
                        <div className="min-w-0 text-[12.5px]">
                          <p className="m-0 font-semibold text-slate-800">{label}</p>
                          <p className="m-0 text-slate-500">{pct && rent ? <>Tenant pays <b className="text-[#02665e]">{m(discounted(pct))}</b> a month</> : "Up to 30%"}</p>
                        </div>
                      </div>
                    );
                  })}
                  {discountBad ? <p className="np-error col-span-full">Up to 30%, and the 12-month discount cannot be smaller than the 6-month one.</p> : null}
                </div>
              ) : offerDiscount === false ? (
                <SmartHint show>Every lease pays the full rent{rent ? <>, <b>{m(rent)}</b> a month</> : null}, whatever its length.</SmartHint>
              ) : <p className="m-0 text-[12.5px] text-slate-500">Choose None or Offer.</p>}
              {offerDiscount && (d6 || d12) && !discountBad && rent ? (
                <SmartHint show>
                  {d12 ? <>A 12-month tenant pays <b>{m(discounted(d12))}</b> a month, saving <b>{m((rent - discounted(d12)) * 12)}</b> over the year.</> : <>A 6-month tenant pays <b>{m(discounted(d6))}</b> a month.</>}
                </SmartHint>
              ) : null}
            </Block>

            <Block n={4} title="Bills" required done={billsDone} sub={billsDone ? "What the rent covers. Estimates help tenants plan." : `Decide each bill: ${billsOpen} still to choose.`}
              info={<InfoList items={[
                ["In the rent", "You pay this bill. Tenants see it as included and pay nothing extra for it."],
                ["Tenant pays", "The tenant pays this bill themselves, for example LUKU tokens or their own internet."],
                ["Estimates", "For bills the tenant pays, a typical monthly amount helps them compare homes. It is a guide, not a charge."],
                ["Where it shows", "On the listing, in the tenant's monthly cost, and written into the lease."],
              ]} />}>
              <ul className="m-0 list-none divide-y divide-slate-100 overflow-hidden rounded-md border border-solid border-slate-200 bg-white p-0">
                {UTILITIES.map(([key, label, Icon]) => {
                  const tenant = draft.utilities[key] === "TENANT";
                  return (
                    <li key={key} className="grid items-center gap-2 px-3 py-2 @min-[32rem]:grid-cols-[minmax(0,1fr)_minmax(10rem,1.2fr)_minmax(7.5rem,.85fr)]">
                      <span className="flex items-center gap-2 text-[13px] font-medium text-slate-800"><Icon className="h-4 w-4 text-[#02665e]" />{label}<RequiredMark required done={draft.utilities[key] != null} /></span>
                      <Seg value={draft.utilities[key] ?? ""} options={[["INCLUDED", "In the rent"], ["TENANT", "Tenant pays"]]} onChange={(v) => set("utilities", { ...draft.utilities, [key]: v as "INCLUDED" | "TENANT" })} small />
                      {draft.utilities[key] == null ? (
                        <span className="hidden text-right text-[12px] font-medium text-red-600 @min-[32rem]:block">Choose</span>
                      ) : tenant ? (
                        <div className="np-money" style={{ height: 32 }}>
                          <span>~{c}</span>
                          <input inputMode="numeric" aria-label={label + " monthly estimate in TZS"} placeholder="50,000"
                            value={typeof draft.billEstimates[key] === "number" ? Number(draft.billEstimates[key]).toLocaleString("en-US") : ""}
                            onChange={(e) => readWholeTzs(e, (v) => set("billEstimates", { ...draft.billEstimates, [key]: v }))} />
                        </div>
                      ) : <span className="hidden text-right text-[12px] text-emerald-700 @min-[32rem]:block">Included</span>}
                    </li>
                  );
                })}
              </ul>
            </Block>

            <Block n={5} title="Security deposit" required done={depositDone} sub="Paid to you at move-in and held by you, never by NoLSAF."
              info={<InfoList items={[
                ["Who collects it", "You do, directly. It never passes through NoLSAF and NoLSAF takes no fee on it."],
                ["When", "On move-in day, together with the rest of the rent paid up front, when you hand over the keys."],
                ["How much", "Choose none, half a month, one or two months of the rent the tenant actually pays after a discount, or enter a fixed amount in TZS. A custom amount can be no more than two months of rent."],
                ["Giving it back", "Within 14 days of move-out, less damage you can show. The move-in and move-out condition photos in the app are the record both sides rely on."],
                ["What tenants see", "The deposit amount is on the listing and in the lease before they reserve, so there are no surprises at the door."],
              ]} />}>
              <Seg wrap value={draft.securityDepositCustom ? "CUSTOM" : draft.securityDepositMonths == null ? "" : String(draft.securityDepositMonths)}
                options={[["0", "None"], ["0.5", "½ month"], ["1", "1 month"], ["2", "2 months"], ["CUSTOM", "Custom TZS"]]}
                onChange={(x) => setDraft((current) => ({ ...current, securityDepositCustom: x === "CUSTOM", securityDepositMonths: x === "CUSTOM" ? 0 : Number(x) as 0 | 0.5 | 1 | 2, securityDepositAmount: x === "CUSTOM" ? current.securityDepositAmount : "" }))} />
              {draft.securityDepositCustom && <label className="mt-3 block text-[12.5px] font-semibold text-slate-700">
                Deposit amount in TZS
                <div className="np-money mt-1" style={{ height: 38 }}>
                  <span>TZS</span>
                  <input inputMode="numeric" aria-label="Custom security deposit in TZS" placeholder="400,000"
                    value={draft.securityDepositAmount === "" ? "" : Number(draft.securityDepositAmount).toLocaleString("en-US")}
                    onChange={(e) => readWholeTzs(e, (amount) => set("securityDepositAmount", amount))} />
                </div>
                <span className={`mt-1 block text-[11.5px] ${draft.securityDepositAmount !== "" && !depositDone ? "text-red-700" : "text-slate-500"}`}>Enter more than TZS 0, up to {m(depositMax)}.</span>
              </label>}
              <SmartHint show={depositDone}>
                {draft.securityDepositCustom || draft.securityDepositMonths
                  ? <>The tenant pays you <b>{draft.securityDepositCustom ? m(customDeposit) : quote ? m(longStayDepositAmount(quote.monthlyRent, draft.securityDepositMonths ?? 0)) : `${longStayDepositLabel(draft.securityDepositMonths ?? 0)} of rent`}</b> on move-in day. You return it within 14 days of move-out, less documented damage.</>
                  : <>No deposit makes the home easier to rent. Condition photos are still taken at move-in and move-out.</>}
              </SmartHint>
            </Block>

            <Block n={6} title="Home and rules" required done={ready[5]}>
              <div className={styles.homeSummary}>
                {furnishingFromSetup ? (
                  <Field label="Furnishing">
                    <span className={styles.furnishingValue}>{draft.furnished ? FURNISHING_LABELS[draft.furnished] : "Choose in Listing setup"}</span>
                  </Field>
                ) : <Field label="Furnishing" required done={draft.furnished != null}
                  info={<InfoList items={[
                    ["Furnished", "Ready to live in: beds, seating, a working kitchen and the basics."],
                    ["Semi", "Only the beds and items you list are supplied. Beds can be omitted."],
                    ["Unfurnished", "No beds supplied. The tenant brings their furniture; list any fixed fittings."],
                    ["Why it matters", "It shows on the listing and in the lease, and the inspection checks the home matches it."],
                  ]} />}>
                  <Seg value={draft.furnished ?? ""} options={[["FURNISHED", "Furnished"], ["SEMI", "Semi"], ["UNFURNISHED", "Unfurnished"]]} onChange={(x) => set("furnished", x as LongStayTermsDraft["furnished"])} />
                </Field>}
                <Field label="Maximum occupants" required={!occupancyDone} action={bedroomCapacity != null && bedroomCapacity > 1 && (
                  <button type="button" className={styles.occupancyAction} onClick={() => setDraft(current => ({
                    ...current,
                    useBedroomCapacity: !automaticOccupancy,
                    maxOccupants: automaticOccupancy ? Math.max(1, (shownCapacity ?? bedroomCapacity) - 1) : bedroomCapacity,
                  }))}>
                    {automaticOccupancy ? <Pencil aria-hidden /> : <RotateCcw aria-hidden />}
                    {automaticOccupancy ? "Set a lower limit" : "Use listing capacity"}
                  </button>
                )}>
                  <div className={styles.occupancyControls}>
                    {automaticOccupancy ? (
                      <strong className={styles.occupancyValue} aria-live="polite">{shownCapacity} <span>{shownCapacity === 1 ? "person" : "people"} per unit</span></strong>
                    ) : (
                      <Stepper value={Number(draft.maxOccupants) || 0} min={1} max={manualMaximum} onChange={(n) => set("maxOccupants", n)} unit="person" plural="people" />
                    )}
                  </div>
                  {occupancyHint && <p className={styles.occupancyHint} aria-live="polite">{occupancyHint}</p>}
                </Field>
              </div>
              <div className={styles.leaseChoices}>
                <Field label="Notice to end early" required done={draft.noticePeriodDays != null}
                  info={<InfoList items={[
                    ["What it is", "How far ahead the tenant must tell you, in the app, that they will leave before the lease ends."],
                    ["Shorter", "30 days is easier for tenants and helps the home rent faster."],
                    ["Longer", "90 days gives you more time to find the next tenant."],
                    ["Where it goes", "Written into the lease both of you accept."],
                  ]} />}>
                  <Seg label="Notice period" value={draft.noticePeriodDays == null ? "" : String(draft.noticePeriodDays)} options={[["30", "30 days"], ["60", "60 days"], ["90", "90 days"]]} onChange={(x) => set("noticePeriodDays", Number(x) as 30 | 60 | 90)} />
                </Field>
                <Field label="Pets" required done={draft.petsAllowed != null}
                  info={<InfoList items={[
                    ["What it does", "Shown on the listing and written into the lease, so tenants know before they reserve."],
                    ["Allowed", "Damage a pet causes is handled like any other damage at move-out, against the condition photos."],
                  ]} />}>
                  <Seg label="Pet policy" value={draft.petsAllowed == null ? "" : draft.petsAllowed ? "yes" : "no"} options={[["no", "Not allowed"], ["yes", "Allowed"]]} onChange={(x) => set("petsAllowed", x === "yes")} />
                </Field>
                <div className={styles.balanceChoice}>
                <Field label="Balance payment methods" hint="Choose one or both" required done={draft.balanceMethods.length > 0}>
                  <div className={styles.paymentMethods}>
                    {([["BANK", "Bank transfer"], ["MOBILE_MONEY", "Mobile money"]] as const).map(([key, label]) => {
                      const selected = draft.balanceMethods.includes(key);
                      return (
                        <button key={key} type="button" aria-pressed={selected} onClick={() => set("balanceMethods", selected ? draft.balanceMethods.filter((method) => method !== key) : [...draft.balanceMethods, key])}>
                          <span className={styles.paymentMethodMark} aria-hidden>{selected && <Check className="h-3 w-3" />}</span>
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </Field>
                </div>
              </div>
            </Block>
          </div>
          </div>

          {/* Summary */}
          <aside aria-label="Payment preview" className={`${pane === "totals" ? "block" : "hidden"} ${styles.preview} min-h-0 flex-1 overflow-y-auto md:block`}>
            <div className={styles.previewHeader}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                <h3 className="m-0 text-sm font-bold text-[#073b36]">Payment preview</h3>
                <p className="m-0 text-xs text-slate-600">Lease length</p>
              </div>
              <div className="mt-2 flex gap-1" role="radiogroup" aria-label="Lease length to preview">
                {terms.map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={term === t} onClick={() => setPreviewTerm(t)}
                    className={`h-8 flex-1 cursor-pointer rounded-md border-0 text-[12.5px] font-semibold [font-family:inherit] ${term === t ? "bg-[#02665e] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>{t} months</button>
                ))}
              </div>
            </div>

            {quote && totals ? (() => {
              const n = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 0 });
              const disc = discountFor(draft, term);
              const later = upfront < term ? quote.monthlyRent * (term - upfront) : 0;
              const direct = quote.balanceDue + totals.deposit;
              const keepPct = quote.termRent ? (totals.youOverLease / quote.termRent) * 100 : 100;
              const parts = [
                { key: "now", value: quote.bookingAmount, cls: "bg-amber-400" },
                { key: "in", value: direct, cls: "bg-[#5fb3aa]" },
              ].filter((x) => x.value > 0);
              const directItems: Array<[string, string]> = [];
              if (quote.balanceDue) directItems.push([upfront > 2 ? `Rent, months 2 to ${upfront}` : "Rent, month 2", n(quote.balanceDue)]);
              if (totals.deposit) directItems.push(["Deposit (refundable)", n(totals.deposit)]);
              return (
                <div className={styles.previewBody}>
                  {/* What the owner earns, from the server's own figures */}
                  <div className={styles.earnings}>
                    <p className="m-0 text-[12.5px] font-semibold text-[#9fd8cc]">You keep over {term} months</p>
                    <p className="m-0 mt-1 text-[26px] font-bold leading-none tracking-tight tabular-nums"><span className="mr-1.5 text-[13px] font-semibold text-white/70">{c}</span>{n(totals.youOverLease)}</p>
                    <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
                      <span className="bg-[#5eead4]" style={{ width: `${keepPct}%` }} /><span className="min-w-1 flex-1 bg-amber-400" />
                    </div>
                    <p className="m-0 mt-2 flex items-center justify-between gap-2 text-[12px] text-white/80"><span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-400" />NoLSAF commission, once</span><span className="font-semibold tabular-nums text-white">{n(quote.landlordCommission)}</span></p>
                    {totals.deposit ? <p className="m-0 mt-1 flex items-center justify-between gap-2 text-[12px] text-white/80"><span className="flex items-center gap-1.5"><ShieldCheck className="h-3 w-3 text-[#5eead4]" aria-hidden />Deposit you hold</span><span className="font-semibold tabular-nums text-white">{n(totals.deposit)}</span></p> : null}
                  </div>

                  {/* What moving in costs, and when it is paid */}
                  <div className={styles.moveIn}>
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="m-0 text-[13px] font-semibold text-slate-700">Tenant pays to move in</p>
                      <p className="m-0 text-[17px] font-bold text-slate-900 tabular-nums">{n(totals.moveInTotal)}</p>
                    </div>
                    <p className="m-0 text-[12px] text-slate-500">
                      {n(quote.monthlyRent)} a month{disc ? <span className="font-semibold text-[#02665e]"> ({disc}% off {n(rent)})</span> : null}
                    </p>
                    <div className="mt-2.5 flex h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                      {parts.map((x) => <span key={x.key} className={x.cls} style={{ width: `${(x.value / totals.moveInTotal) * 100}%` }} />)}
                    </div>
                    <ol className={styles.timeline} aria-label="Payment schedule">
                      <Step dot="bg-amber-400" when="At booking" title="Tenant pays NoLSAF" amount={n(quote.bookingAmount)}
                        items={[["First month", n(quote.monthlyRent)], ["Tenant's service fee", n(quote.tenantFee)]]} />
                      {directItems.length ? (
                        <Step dot="bg-[#5fb3aa]" when="Move-in day" title="Tenant pays you directly" amount={n(direct)} items={directItems} />
                      ) : null}
                      <Step dot="bg-[#02665e]" when="After move-in" title="NoLSAF pays you month 1" amount={n(quote.landlordPayout)}
                        items={[["First month", n(quote.monthlyRent)], ["Commission", `-${n(quote.landlordCommission)}`]]} />
                      {upfront < term ? (
                        <Step dot="bg-slate-300" when={`Months ${upfront + 1} to ${term}`} title="Monthly rent to you" amount={`${n(quote.monthlyRent)} /mo`}
                          items={[[`${term - upfront} month${term - upfront === 1 ? "" : "s"} in all`, n(later)]]} />
                      ) : null}
                    </ol>
                  </div>

                  {/* Bills */}
                  {tenantBills.length ? (
                    <div className={styles.tenantBills}>
                      <p className="m-0 flex items-baseline justify-between text-[12px] font-semibold text-slate-700">Bills the tenant pays <span className="tabular-nums text-slate-900">{totals.bills ? `~${n(totals.bills)} /mo` : "not estimated"}</span></p>
                      <p className="m-0 mt-0.5 text-[11.5px] text-slate-600">{tenantBills.map(([k, l]) => `${l.replace(" (LUKU)", "")}${Number(draft.billEstimates[k]) ? ` ${n(Number(draft.billEstimates[k]))}` : ""}`).join(" · ")}</p>
                    </div>
                  ) : null}

                  <p className="m-0 text-[11.5px] leading-4 text-slate-500">NoLSAF takes nothing from the deposit, later months or bills. All amounts in {c}.</p>
                </div>
              );
            })() : (
              <div className="px-4 py-8 text-center" role="status">
                <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-[#e0f0eb] text-[#02665e]"><Wallet className="h-5 w-5" aria-hidden /></span>
                <p className="m-0 mt-2 text-[13px] font-semibold text-slate-700">{error ? "Payment preview unavailable" : rent > 0 ? "Calculating payment totals" : "Your totals appear here"}</p>
                {error || !rent ? <p className="m-0 mt-0.5 text-[12.5px] text-slate-600">{error || "Enter the monthly rent to see what the tenant pays and what you receive."}</p> : null}
              </div>
            )}
          </aside>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center gap-2 border-0 border-t border-solid border-slate-200 bg-white px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] md:flex-wrap md:px-5 md:py-3">
          {missing.length ? (
            <>
              <span className="mr-auto hidden flex-wrap items-center gap-1.5 text-[12px] text-slate-500 md:flex">
                Still to fill {missing.map(({ index, label }) => <button key={label} type="button" onClick={() => jump(index)} className={styles.outstanding}>{label}</button>)}
              </span>
              <button type="button" onClick={() => jump(missing[0].index)} className="mr-auto min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[12px] font-semibold text-amber-800 [font-family:inherit] md:hidden">
                Still to fill {missing[0].label}{missing.length > 1 ? ` +${missing.length - 1}` : ""}
              </button>
            </>
          ) : live ? <span role={live.error ? "alert" : undefined} className={`mr-auto min-w-0 flex-1 basis-full text-[12.5px] md:basis-0 ${live.error ? "font-semibold text-red-700" : "text-slate-600"}`}>{live.error || (changed ? live.note : "No changes yet")}</span>
            : <span className="mr-auto flex items-center gap-1.5 text-[12px] font-semibold text-emerald-700"><Check className="h-3.5 w-3.5" />Ready for the lease</span>}
          {live?.more}
          <button type="button" className="np-btn max-md:!hidden" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="np-btn is-primary max-md:ml-auto" disabled={!(rent > 0) || discountBad || pastStart || busy || Boolean(live && (missing.length || !changed))} onClick={() => onSave({ ...draft, ...(several && Number.isFinite(lowest) ? { monthlyRent: lowest } : {}), discounts: offerDiscount ? draft.discounts : { m6: "", m12: "" }, discountDecided: discountDone }, several ? Object.fromEntries(Object.entries(unitRents).map(([code, amount]) => [code, Number(amount)])) : {})}>
            <Check className="h-4 w-4" /> {busy ? "Saving" : live?.saveLabel ?? "Save terms"}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/** A red star while a required choice is open; a green tick once it is made. */
function RequiredMark({ required, done }: { required?: boolean; done?: boolean }) {
  if (!required) return null;
  return done
    ? <span className="ml-1 inline-grid h-4 w-4 place-items-center rounded-full bg-emerald-100 align-middle text-emerald-700" title="Done"><Check className="h-3 w-3" aria-hidden /><span className="sr-only">done</span></span>
    : <span className="ml-0.5 text-red-600" title="Required" aria-hidden>*</span>;
}

/** The (i) button: opens a short, complete explanation under the title. */
function InfoToggle({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} aria-label={`How ${label.toLowerCase()} works`} title="How this works"
      className={`ml-1.5 inline-grid h-5 w-5 cursor-pointer place-items-center rounded-full border-0 align-middle transition [font-family:inherit] ${open ? "bg-[#02665e] text-white" : "bg-slate-100 text-slate-500 hover:bg-[#02665e]/10 hover:text-[#02665e]"}`}>
      <Info className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}

function InfoPanel({ children }: { children: React.ReactNode }) {
  return <div className="mb-3 rounded-lg border border-solid border-[#02665e]/15 bg-[#02665e]/[0.04] p-3">{children}</div>;
}

export function InfoList({ items }: { items: Array<[string, string]> }) {
  return (
    <dl className="m-0 space-y-2">
      {items.map(([k, v]) => (
        <div key={k} className="grid gap-0.5 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-3">
          <dt className="text-[12px] font-bold text-[#02665e]">{k}</dt>
          <dd className="m-0 text-[12.5px] leading-5 text-slate-700">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What the choice just made means, in one line; appears once something is chosen. */
function SmartHint({ show, children }: { show: boolean; children: React.ReactNode }) {
  if (!show) return null;
  return (
    <p className="m-0 mt-2 flex items-start gap-2 rounded-md bg-slate-50 px-2.5 py-2 text-[12.5px] leading-5 text-slate-700 [&_b]:text-slate-900">
      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#02665e]" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

function Block({ n, title, sub, aside, required, done, complete = done, info, children }: { n: number; title: string; sub?: string; aside?: React.ReactNode; required?: boolean; done?: boolean; complete?: boolean; info?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section id={`ls-terms-section-${n}`} aria-labelledby={`ls-terms-heading-${n}`} tabIndex={-1} data-terms-section={n} className={styles.section}>
      <span className={styles.marker} data-complete={complete || undefined} aria-hidden>{complete ? <Check className="h-3.5 w-3.5" /> : n}</span>
      <div className={styles.sectionHeader}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center">
            <h3 id={`ls-terms-heading-${n}`} className="m-0 text-[15px] font-bold text-[#073b36]">{title}{done ? null : <RequiredMark required={required} />}</h3>
            {info ? <InfoToggle open={open} onToggle={() => setOpen((v) => !v)} label={title} /> : null}
          </div>
          {sub ? <p className="m-0 mt-0.5 text-[12.5px] text-slate-600">{sub}</p> : null}
        </div>
        {aside ? <div className="w-40 max-w-full shrink-0">{aside}</div> : null}
      </div>
      {info && open ? <InfoPanel>{info}</InfoPanel> : null}
      {children}
    </section>
  );
}

function Field({ label, hint, required, done, info, action, children }: { label: string; hint?: string; required?: boolean; done?: boolean; info?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.field}>
      <div className={action ? `${styles.fieldLabel} ${styles.fieldLabelWithAction}` : styles.fieldLabel}>
        <p className="m-0 text-[12.5px] font-semibold text-slate-700">
          {label}<RequiredMark required={required} done={done} />
          {info ? <InfoToggle open={open} onToggle={() => setOpen((v) => !v)} label={label} /> : null}
        </p>
        {hint ? <p className="m-0 mt-1 text-[11.5px] text-slate-600">{hint}</p> : null}
        {action}
      </div>
      <div className="min-w-0">{children}</div>
      {info && open ? <div className={styles.fieldInfo}><InfoPanel>{info}</InfoPanel></div> : null}
    </div>
  );
}

/** One segmented control used everywhere in the popup, so every choice looks the same. */
function Seg({ value, options, onChange, small, tall, wrap, label }: { value: string; options: Array<[string, string]>; onChange: (v: string) => void; small?: boolean; tall?: boolean; wrap?: boolean; label?: string }) {
  return (
    <div className={`${wrap ? "grid grid-cols-2 gap-1 @min-[25rem]:grid-cols-3 @min-[33rem]:grid-cols-5" : "flex flex-wrap"} rounded-lg bg-slate-100 p-1`} role="radiogroup" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}
          className={`flex-1 cursor-pointer whitespace-nowrap rounded-md border-0 px-2 font-semibold [font-family:inherit] ${tall ? "h-11 text-[14px]" : small ? "h-7 text-[12px]" : "h-8 text-[13px]"} ${value === k ? "bg-white text-[#02665e] shadow-sm ring-1 ring-[#02665e]/30" : "bg-transparent text-slate-500 hover:text-slate-800"}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

function Step({ dot, when, title, amount, items }: { dot: string; when: string; title: string; amount: string; items: Array<[string, string]> }) {
  return (
    <li className={styles.paymentStep}>
      <span className={`${styles.paymentDot} ${dot}`} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[11.5px] font-semibold text-slate-500">{when}</p>
        <div className="flex items-baseline justify-between gap-2">
          <p className="m-0 text-[13px] font-semibold text-slate-900">{title}</p>
          <p className="m-0 shrink-0 text-[13px] font-bold tabular-nums text-slate-900">{amount}</p>
        </div>
        {items.map(([l, v]) => (
          <div key={l} className="flex items-baseline justify-between gap-2 text-[11.5px] text-slate-500">
            <span>{l}</span><span className="shrink-0 tabular-nums">{v}</span>
          </div>
        ))}
      </div>
    </li>
  );
}

function SummaryGroup({ icon: Icon, title, children }: { icon: typeof Wallet; title: string; children: React.ReactNode }) {
  return (
    <section>
      <p className="m-0 mb-1 flex items-center gap-1.5 text-[12.5px] font-bold text-slate-800"><Icon className="h-3.5 w-3.5 text-[#02665e]" />{title}</p>
      <div className="rounded-lg border border-solid border-slate-100 px-3 py-1">{children}</div>
    </section>
  );
}

function Stepper({ value, min, max, onChange, unit, plural }: { value: number; min: number; max: number; onChange: (n: number) => void; unit: string; plural?: string }) {
  const shown = value || min;
  return (
    <div className={styles.occupancyStepper}>
      <button type="button" aria-label={`Fewer ${plural ?? `${unit}s`}`} disabled={shown <= min} onClick={() => onChange(Math.max(min, shown - 1))}><Minus aria-hidden /></button>
      <span aria-live="polite">{value ? `${value} ${value === 1 ? unit : plural ?? `${unit}s`}` : "Choose"}</span>
      <button type="button" aria-label={`More ${plural ?? `${unit}s`}`} disabled={value > 0 && shown >= max} onClick={() => onChange(value ? Math.min(max, value + 1) : min)}><Plus aria-hidden /></button>
    </div>
  );
}

function Line({ label, value, strong, muted, heading, sub }: { label: string; value: string; strong?: boolean; muted?: boolean; heading?: boolean; sub?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 text-[12.5px] ${
      strong ? "mt-0.5 border-0 border-t border-solid border-slate-200 py-1.5 pt-2 text-[13.5px] font-bold text-slate-900"
      : heading ? "mt-1 py-1.5 font-semibold text-slate-800"
      : sub ? "py-0.5 pl-3 text-[12px] text-slate-500"
      : muted ? "py-1.5 text-slate-400" : "py-1.5 text-slate-600"}`}>
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 whitespace-nowrap tabular-nums">{value}</span>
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
