import type { Prisma } from "@prisma/client";

/**
 * Finds a payout by its destination without giving the number away.
 *
 * Lists show only the last four digits. A "contains" search let anyone with the
 * list work out the rest one digit at a time, so only two questions are
 * answered: does it end in these four digits, or is it exactly this number.
 */
export function accountNumberSearch(q: string): Prisma.PayoutAccountWhereInput | null {
  const digits = q.replace(/[\s+()-]/g, "");
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 4) return { accountNumber: { endsWith: digits } };
  if (digits.length < 8) return null;
  const forms = [digits];
  if (/^0\d{9}$/.test(digits)) forms.push(`255${digits.slice(1)}`);
  if (/^255\d{9}$/.test(digits)) forms.push(`0${digits.slice(3)}`);
  return { accountNumber: { in: forms } };
}
