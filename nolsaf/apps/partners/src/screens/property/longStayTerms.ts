export type UtilityKey = "water" | "electricity" | "internet" | "security" | "serviceCharge";
type Num = number | string;

export type LongStayTermsDraft = {
  monthlyRent: Num;
  currency: "TZS" | "USD";
  minTermMonths: 3 | 6 | 12;
  maxTermMonths: 6 | 12 | 24 | null;
  upfrontMonths: number;
  furnished: "FURNISHED" | "SEMI" | "UNFURNISHED";
  utilities: Record<UtilityKey, "INCLUDED" | "TENANT">;
  billEstimates: Partial<Record<UtilityKey, Num>>;
  discounts: { m6: Num; m12: Num };
  securityDepositMonths: 0 | 1 | 2;
  noticePeriodDays: 30 | 60 | 90;
  balanceMethods: Array<"BANK" | "MOBILE_MONEY">;
  petsAllowed: boolean;
  maxOccupants: Num;
  availableFrom: string;
};

export const EMPTY_LONG_STAY_TERMS: LongStayTermsDraft = {
  monthlyRent: "",
  currency: "TZS",
  minTermMonths: 6,
  maxTermMonths: null,
  upfrontMonths: 6,
  furnished: "FURNISHED",
  utilities: { water: "INCLUDED", electricity: "TENANT", internet: "TENANT", security: "INCLUDED", serviceCharge: "INCLUDED" },
  billEstimates: {},
  discounts: { m6: "", m12: "" },
  securityDepositMonths: 1,
  noticePeriodDays: 30,
  balanceMethods: ["BANK", "MOBILE_MONEY"],
  petsAllowed: false,
  maxOccupants: "",
  availableFrom: "",
};

/** Mirrors the server's rules closely enough to know when the terms are worth sending. */
export function longStayTermsComplete(t: LongStayTermsDraft): boolean {
  const rent = Number(t.monthlyRent);
  const wholeOk = t.currency === "TZS" ? Number.isInteger(rent) : Math.round(rent * 100) === rent * 100;
  const d6 = Number(t.discounts.m6) || 0;
  const d12 = Number(t.discounts.m12) || 0;
  return rent > 0 && wholeOk
    && Number.isInteger(t.upfrontMonths) && t.upfrontMonths >= 1 && t.upfrontMonths <= t.minTermMonths
    && (t.maxTermMonths == null || t.maxTermMonths >= t.minTermMonths)
    && Number.isFinite(d6) && Number.isFinite(d12) && Number.isInteger(d6) && Number.isInteger(d12) && d6 >= 0 && d12 >= 0 && d6 <= 30 && d12 <= 30 && (!d6 || !d12 || d12 >= d6)
    && t.balanceMethods.length > 0
    && Number.isInteger(Number(t.maxOccupants)) && Number(t.maxOccupants) >= 1 && Number(t.maxOccupants) <= 30
    && Object.entries(t.billEstimates).every(([key, value]) => t.utilities[key as UtilityKey] !== "TENANT" || value === "" || (Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100_000_000))
    && /^\d{4}-\d{2}-\d{2}$/.test(t.availableFrom) && !isNaN(Date.parse(t.availableFrom)) && new Date(t.availableFrom).toISOString().slice(0, 10) === t.availableFrom;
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
    utilities: t.utilities,
    billEstimates: Object.keys(estimates).length ? estimates : null,
    discounts: m6 || m12 ? { m6, m12 } : null,
    securityDepositMonths: t.securityDepositMonths,
    noticePeriodDays: t.noticePeriodDays,
    balanceMethods: t.balanceMethods,
    residencyRules: { petsAllowed: t.petsAllowed, maxOccupants: Number(t.maxOccupants) },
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
    securityDepositMonths: [0, 1, 2].includes(Number(value.securityDepositMonths)) ? Number(value.securityDepositMonths) as 0 | 1 | 2 : 1,
    noticePeriodDays: [30, 60, 90].includes(Number(value.noticePeriodDays)) ? Number(value.noticePeriodDays) as 30 | 60 | 90 : 30,
    balanceMethods: Array.isArray(value.balanceMethods) ? value.balanceMethods.filter((m: string) => m === "BANK" || m === "MOBILE_MONEY") : ["BANK"],
    petsAllowed: Boolean(value.residencyRules?.petsAllowed),
    maxOccupants: Number(value.residencyRules?.maxOccupants) || "",
    availableFrom: typeof value.availableFrom === "string" ? value.availableFrom.slice(0, 10) : "",
  };
}
