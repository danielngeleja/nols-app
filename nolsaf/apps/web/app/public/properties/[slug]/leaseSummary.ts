export type LeasePrice = {
  monthlyRent: number;
  upfrontMonths: number;
  tenantFee: number;
  bookingAmount: number;
  balanceDue: number;
};

// Only aggregate quoted amounts for display. Discounts, fees and their caps belong to the API.
export function leaseSummary(price: LeasePrice, currency: string, listedRent: number, months: number, depositMonths: number, customDepositAmount?: number | null) {
  const scale = currency === "TZS" ? 1 : 100;
  const minor = (amount: number) => Math.round(amount * scale);
  const rent = minor(price.monthlyRent);
  const deposit = customDepositAmount == null ? Math.round(rent * depositMonths) : minor(customDepositAmount);
  const atMoveIn = minor(price.balanceDue) + deposit;
  return {
    termRent: rent * months / scale,
    saved: Math.max(0, minor(listedRent) - rent) * months / scale,
    deposit: deposit / scale,
    atMoveIn: atMoveIn / scale,
    throughMoveIn: (minor(price.bookingAmount) + atMoveIn) / scale,
    laterRent: rent * (months - price.upfrontMonths) / scale,
  };
}

// Compare displayed rates only. Round down so the badge never overstates savings.
export function monthlySavingsPercent(nightlyTZS: number | null | undefined, rent: number, currency: string) {
  if (currency !== "TZS" || nightlyTZS == null || !Number.isFinite(nightlyTZS) || !Number.isFinite(rent)) return 0;
  const baseline = Math.round(nightlyTZS) * 30;
  const monthly = Math.round(rent);
  if (baseline <= 0 || monthly <= 0 || monthly >= baseline) return 0;
  return Math.floor((baseline - monthly) * 100 / baseline);
}

export function minimumDiscount(listing: {
  monthlyRent: number; minTermMonths: number; minimumLeasePrice?: LeasePrice | null;
  discounts?: { m6: number | null; m12: number | null } | null;
}) {
  if (!listing.minimumLeasePrice || listing.minimumLeasePrice.monthlyRent >= listing.monthlyRent) return 0;
  const { minTermMonths: months, discounts } = listing;
  return months >= 12 ? discounts?.m12 ?? discounts?.m6 ?? 0 : months >= 6 ? discounts?.m6 ?? 0 : 0;
}
