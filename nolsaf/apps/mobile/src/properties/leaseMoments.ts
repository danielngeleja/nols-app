import type { LongStayDetails, LongStayUtility } from "./types";

type Terms = Pick<LongStayDetails, "monthlyRent" | "currency" | "minTermMonths" | "upfrontMonths" | "depositAmount" | "minimumLeasePrice" | "discounts" | "utilities" | "billEstimates">;

export const UTILITY_NAMES: Record<LongStayUtility, string> = {
  water: "Water",
  electricity: "Electricity",
  internet: "Internet",
  security: "Security",
  serviceCharge: "Service charge"
};

const plural = (value: number, one: string) => `${value} ${one}${value === 1 ? "" : "s"}`;

/** What a tenant pays for the shortest lease: to book, then at the keys. Added in cents, so no shilling is lost. */
export function leaseMoney(terms: Terms) {
  const quote = terms.minimumLeasePrice;
  const discount = terms.minTermMonths >= 12 ? terms.discounts?.m12 ?? terms.discounts?.m6
    : terms.minTermMonths >= 6 ? terms.discounts?.m6 : 0;
  const scale = terms.currency.toUpperCase() === "TZS" ? 1 : 100;
  const minor = (value: number) => Math.round(value * scale);
  const monthlyRent = quote?.monthlyRent ?? Math.round(minor(terms.monthlyRent) * (100 - (discount ?? 0)) / 100) / scale;
  const upfrontMonths = quote?.upfrontMonths ?? terms.upfrontMonths;
  const balance = quote?.balanceDue ?? minor(monthlyRent) * Math.max(0, upfrontMonths - 1) / scale;
  const booking = quote?.bookingAmount ?? monthlyRent;
  const deposit = terms.depositAmount;
  const landlord = deposit != null ? (minor(balance) + minor(deposit)) / scale : null;
  return {
    monthlyRent,
    upfrontMonths,
    booking,
    /** The NoLSAF service fee is already inside the booking amount and the total. */
    feeKnown: Boolean(quote),
    balance,
    deposit,
    landlord,
    total: upfrontMonths > 0 && landlord != null ? (minor(booking) + minor(landlord)) / scale : null,
    laterMonths: Math.max(0, terms.minTermMonths - Math.max(1, upfrontMonths))
  };
}

export type LeaseMoment = {
  key: "sign" | "keys" | "live";
  title: string;
  /** Empty when there is nothing to pay. */
  amount: number | null;
  each?: boolean;
  words: string;
  /** Months of rent paid once this moment has passed. */
  covered: number;
};

/** The same payments as three moments in the tenant's life: signing, the keys, and living there. */
export function leaseMoments(terms: Terms): LeaseMoment[] {
  const money = leaseMoney(terms);
  const later = Math.max(0, money.upfrontMonths - 1);
  const covered = Math.min(terms.minTermMonths, Math.max(1, money.upfrontMonths));
  const deposit = money.deposit ?? 0;
  const parts = [
    later > 0 ? `${plural(later, "more month")} of rent` : "",
    deposit > 0 ? `a deposit of ${deposit.toLocaleString("en-US")} ${terms.currency} that you get back when you leave the home in order` : ""
  ].filter(Boolean).join(" and ");
  const atKeys = money.balance + deposit;
  return [
    {
      key: "sign",
      title: "You sign",
      amount: money.booking,
      words: money.feeKnown ? "To NoLSAF, by card. Your first month and our service fee." : "To NoLSAF, by card. Your first month. Our service fee is added when you book.",
      covered: Math.min(1, terms.minTermMonths)
    },
    {
      key: "keys",
      title: "You get the keys",
      amount: atKeys > 0 ? atKeys : null,
      words: atKeys > 0
        ? `To the landlord, after you walk through the home: ${parts}.${money.deposit == null ? " Ask about a deposit." : ""}`
        : money.deposit == null ? "You walk through the home first. Ask about a deposit." : "You walk through the home and move in.",
      covered
    },
    {
      key: "live",
      title: "You live there",
      amount: money.laterMonths > 0 ? money.monthlyRent : null,
      each: money.laterMonths > 0,
      words: money.laterMonths > 0 ? `Rent for the other ${plural(money.laterMonths, "month")}, paid month by month.` : `Your ${terms.minTermMonths === 1 ? "month is" : `${terms.minTermMonths} months are`} covered.`,
      covered
    }
  ];
}

/** What a month costs with the bills the tenant pays apart from the rent. */
export function monthCost(terms: Terms) {
  const { monthlyRent } = leaseMoney(terms);
  const keys = Object.keys(UTILITY_NAMES) as LongStayUtility[];
  const extras = keys.filter((key) => terms.utilities?.[key] === "TENANT").map((key) => ({ key, name: UTILITY_NAMES[key], amount: terms.billEstimates?.[key] ?? null }));
  const known = extras.filter((item) => item.amount != null);
  return {
    rent: monthlyRent,
    inside: keys.filter((key) => terms.utilities?.[key] === "INCLUDED").map((key) => UTILITY_NAMES[key]),
    extras,
    total: known.length ? known.reduce((sum, item) => sum + (item.amount ?? 0), monthlyRent) : null,
    /** Every separate bill has an estimate. */
    complete: known.length === extras.length
  };
}
