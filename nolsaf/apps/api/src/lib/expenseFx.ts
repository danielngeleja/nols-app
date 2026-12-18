/**
 * The TZS value of an expense is locked when it is recorded (platform_expense
 * fxTzsPerUnit / tzsAmount), so every total agrees and a closed month never
 * moves when the exchange rate does. TZS bills lock at 1. A USD bill locks at
 * the rate the admin confirms (prefilled with the rate in force), which must be
 * a sane rate and within the drift band of the current one.
 */
import { BASE_CURRENCY, getFxRates, isRateSane, passesDriftBand } from "./fx.js";

const round2 = (x: number) => Math.round(x * 100) / 100;
const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

export class ExpenseRateError extends Error {}

export type LockedRate = { fxTzsPerUnit: number; tzsAmount: number; fxCapturedAt: Date };

export async function lockExpenseRate(amount: number, currency: string, requestedRate?: number | null, now = new Date()): Promise<LockedRate> {
  const code = String(currency || BASE_CURRENCY).toUpperCase();
  if (code === BASE_CURRENCY) return { fxTzsPerUnit: 1, tzsAmount: round2(amount), fxCapturedAt: now };
  const current = Number((await getFxRates()).tzsPerUnit?.[code]);
  let rate = current;
  if (requestedRate != null) {
    if (!isRateSane(code, requestedRate)) throw new ExpenseRateError(`That ${code} rate is outside the allowed range.`);
    if (Number.isFinite(current) && current > 0 && !passesDriftBand(current, requestedRate)) {
      throw new ExpenseRateError(`That rate is more than 20% away from today's ${code} rate of ${Math.round(current).toLocaleString("en-US")}. Check it.`);
    }
    rate = requestedRate;
  }
  if (!Number.isFinite(rate) || rate <= 0) throw new ExpenseRateError(`No ${code} rate is set. Set one in the currency settings first.`);
  return { fxTzsPerUnit: round6(rate), tzsAmount: round2(amount * rate), fxCapturedAt: now };
}

/** The TZS value of a stored row: the locked one, or the live rate for an old unlocked row. */
export function expenseTzs(row: { amount: unknown; currency?: string | null; tzsAmount?: unknown }, tzsPerUnit: Record<string, number>): { tzs: number; locked: boolean } {
  if (row.tzsAmount != null) return { tzs: Number(row.tzsAmount), locked: true };
  const code = String(row.currency || BASE_CURRENCY).toUpperCase();
  const amount = Number(row.amount) || 0;
  if (code === BASE_CURRENCY) return { tzs: amount, locked: true };
  const rate = Number(tzsPerUnit[code]);
  return { tzs: Number.isFinite(rate) && rate > 0 ? round2(amount * rate) : 0, locked: false };
}

/** Fields for a row booked in TZS by the platform (payroll, bonuses). */
export function tzsLock(amount: number, now = new Date()) {
  return { fxTzsPerUnit: 1, tzsAmount: round2(amount).toFixed(2), fxCapturedAt: now };
}
