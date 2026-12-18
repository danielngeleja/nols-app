/**
 * Reconstructed history (docs/GOALS_AND_ROUTE.md section 15, decision 4).
 *
 * A forecast needs four sealed months, so on launch day nothing could be
 * forecast for four months. Reconstruction rebuilds past months from today's
 * books so the route, the signals' trends and the accuracy backtest can start
 * now. The rules that keep it honest:
 *
 * - Only months before the first real seal, and never the month the first
 *   real seal would be. A reconstruction can never stand in for a seal.
 * - Figures that only exist as of today (supply, partner-onboarded counts) are
 *   blanked, because today's count is not that month's count.
 * - Every reconstructed month is labelled reconstructed wherever it appears.
 * - Reconstructed months feed forecasts, trends and the backtest. They never
 *   meet a milestone, set a goal's baseline or settle a goal: only seals do.
 * - Built once and never changed, like a seal.
 */
import { FORECAST_HORIZON, TRACKED_FORECASTS, forecastAccuracy, type MetricAccuracy } from "./companyAdvice.js";
import { MONTH, eatMonthOf, shiftMonth, type MetricValue, type MonthFigures } from "./companyMetrics.js";
import { MIN_FORECAST_MONTHS, forecastSeries, type ForecastPoint } from "./companyRoute.js";

/** How far back a reconstruction may reach. */
export const MAX_RECONSTRUCTED_MONTHS = 24;

/** Figures counted as of today: a past month cannot have them. */
export const POINT_IN_TIME_METRICS = ["liveSupply", "partnerOnboarded"];

export type HistoryPoint = { month: string; values: Record<string, MetricValue>; reconstructed: boolean };

/**
 * The months that may be reconstructed: everything before the first real seal,
 * or, with no seal yet, everything before last month (which the first real
 * seal will be), going back at most MAX_RECONSTRUCTED_MONTHS.
 */
export function reconstructionWindow(now: Date, sealedMonths: string[]) {
  const first = [...sealedMonths].sort()[0];
  const latest = first ? shiftMonth(first, -1) : shiftMonth(eatMonthOf(now), -2);
  return { latest, earliest: shiftMonth(latest, -(MAX_RECONSTRUCTED_MONTHS - 1)) };
}

/** The months to build from `from` to the end of the window, oldest first, skipping ones already built. Throws a sentence when `from` is out of range. */
export function monthsToBuild(from: string, window: { latest: string; earliest: string }, built: string[]): string[] {
  if (!MONTH.test(from)) throw new Error("Pick the first month to rebuild.");
  if (from > window.latest) throw new Error(`Only months up to ${window.latest} can be rebuilt; later months are sealed for real.`);
  if (from < window.earliest) throw new Error(`Reconstruction reaches back ${MAX_RECONSTRUCTED_MONTHS} months, to ${window.earliest}.`);
  const have = new Set(built);
  const out: string[] = [];
  for (let m = from; m <= window.latest; m = shiftMonth(m, 1)) if (!have.has(m)) out.push(m);
  return out;
}

/** A month's figures as a reconstruction keeps them: today-only counts blanked, marked as rebuilt. */
export function asReconstructed(figures: MonthFigures, builtAt: Date): MonthFigures {
  const values: Record<string, MetricValue> = { ...figures.values };
  for (const key of POINT_IN_TIME_METRICS) {
    if (values[key]) values[key] = { value: null, basis: "MISSING", note: "Counted as of today, so it cannot be rebuilt for a past month" };
  }
  const quality = [
    { key: "reconstructed", detail: `Rebuilt on ${builtAt.toISOString().slice(0, 10)} from the books as they stood then, not sealed at the time.` },
    ...figures.quality,
  ];
  return { ...figures, live: false, values, quality };
}

/**
 * Sealed history with the reconstructed months in front of it, oldest first.
 * A reconstruction at or after the first real seal is ignored, whatever the
 * table holds, so a seal always wins.
 */
export function historyWith(reconstructed: Array<{ month: string; values: Record<string, MetricValue> }>, sealed: Array<{ month: string; values: Record<string, MetricValue> }>): HistoryPoint[] {
  const firstSeal = sealed.map((s) => s.month).sort()[0];
  const before = reconstructed.filter((r) => !firstSeal || r.month < firstSeal);
  return [
    ...before.map((r) => ({ month: r.month, values: r.values, reconstructed: true })),
    ...sealed.map((s) => ({ month: s.month, values: s.values, reconstructed: false })),
  ].sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Backtest: at every month with enough history before it, forecast the next
 * months the way a seal does, then score those forecasts against the months
 * that followed. This is accuracy data available now, from history, without
 * waiting for seals to store forecasts. Labelled a backtest, not a record.
 */
export function backtest(history: Array<{ month: string; values: Record<string, MetricValue> }>, metrics: string[] = TRACKED_FORECASTS): { points: number; metrics: MetricAccuracy[] } {
  const withForecasts = history.map((h, i) => {
    if (i + 1 < MIN_FORECAST_MONTHS || i === history.length - 1) return { ...h, forecasts: undefined };
    const upTo = history.slice(0, i + 1);
    const forecasts: Record<string, ForecastPoint[]> = {};
    for (const key of metrics) {
      const f = forecastSeries(upTo.map((p) => ({ month: p.month, value: p.values[key]?.value ?? null })), shiftMonth(h.month, FORECAST_HORIZON));
      if (f.ok) forecasts[key] = f.points;
    }
    return { ...h, forecasts };
  });
  const scored = forecastAccuracy(withForecasts);
  return { points: scored.reduce((a, m) => a + m.checked, 0), metrics: scored };
}
