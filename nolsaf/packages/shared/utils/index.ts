export const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

/** A fixed custom deposit overrides the rent-month choice. TZS is paid in whole shillings. */
export function longStayDepositAmount(monthlyRent: number, depositMonths: number, customAmount?: number | null): number {
  return customAmount == null ? Math.round(monthlyRent * depositMonths) : customAmount;
}

export function longStayDepositLabel(depositMonths: number, customAmount?: number | null): string {
  if (customAmount != null) return "Custom amount";
  if (depositMonths === 0.5) return "Half a month";
  return `${depositMonths} month${depositMonths === 1 ? "" : "s"}`;
}
