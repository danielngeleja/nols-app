/** The parts of a NoLScope preview needed to tell a trip day by day. */
export type DayEstimate = {
  totalAvg: number; totalMin: number; totalMax: number;
  route: Array<{ code: string; days: number }>;
  breakdown: {
    visa: { total: number };
    parkFees: { detail?: Array<{ destination: string; subtotal: number; rateCategory?: string }> };
    transport: { detail?: Array<{ from: string; to: string; type?: string; durationHours?: number; legCostAvg?: number; status?: string }> };
    accommodation: { detail?: Array<{ destination: string; subtotalAvg: number }> };
    tips: { total: number }; travelInsurance: { total: number }; governmentCharges?: { total: number };
  };
  dataFreshness?: { lastUpdatedAt?: string | null };
};
export type CostKind = "stay" | "park" | "road" | "trip";
export type TripCost = { kind: CostKind; label: string; amount: number };
export type TripDay = { says: string; move: string | null; code: string | null; costs: TripCost[]; total: number; note?: string };

const BY: Record<string, string> = { flight: "fly", ferry: "take the ferry", bus: "take the bus" };
const hours = (value?: number) => (value && value > 0 ? `, about ${value < 1 ? `${Math.round(value * 60)} minutes` : `${Math.round(value * 10) / 10} ${value === 1 ? "hour" : "hours"}`}` : "");

/**
 * Puts every cost on the day it happens. What belongs to the whole trip (tips,
 * insurance) stands on the last day, so the days always add up to the total.
 */
export function tripDays(estimate: DayEstimate, nameOf: (code: string) => string): TripDay[] {
  const { breakdown: b, route } = estimate, days: TripDay[] = [];
  const add = (day: Omit<TripDay, "total" | "costs">, costs: TripCost[]) => { const paid = costs.filter((cost) => cost.amount > 0); days.push({ ...day, costs: paid, total: paid.reduce((sum, cost) => sum + cost.amount, 0) }); };
  route.forEach((stop, at) => {
    const name = nameOf(stop.code), find = <T extends { destination: string }>(rows?: T[]) => rows?.find((row) => row.destination === stop.code);
    const stay = (find(b.accommodation.detail)?.subtotalAvg ?? 0) / stop.days, park = (find(b.parkFees.detail)?.subtotal ?? 0) / stop.days, leg = at ? b.transport.detail?.[at - 1] : undefined;
    for (let night = 0; night < stop.days; night += 1) {
      const every: TripCost[] = [{ kind: "stay", label: "Stay", amount: stay }, { kind: "park", label: "Park entry", amount: park }];
      if (night) add({ says: `A full day in ${name}`, move: null, code: stop.code }, every);
      else if (!at) add({ says: `You arrive in ${name}`, move: "arrive", code: stop.code }, [...every, { kind: "trip", label: "Visa", amount: b.visa.total }, { kind: "trip", label: "Government charges", amount: b.governmentCharges?.total ?? 0 }]);
      else add({ says: `You ${BY[leg?.type ?? ""] ?? "travel"} to ${name}${hours(leg?.durationHours)}`, move: leg?.type ?? "road", code: stop.code, ...(!leg || leg.status === "no-data" ? { note: "The fare is not known yet, so it is not counted" } : {}) }, [...every, { kind: "road", label: "Transfer", amount: leg?.legCostAvg ?? 0 }]);
    }
  });
  add({ says: "You travel home", move: "home", code: null, note: "These cover the whole trip" }, [
    { kind: "trip", label: "Tips", amount: b.tips.total }, { kind: "trip", label: "Insurance", amount: b.travelInsurance.total },
  ]);
  return days;
}
/** Where the walk through the days comes to rest. */
export const dearestDay = (days: TripDay[]) => days.reduce((best, day, i) => (day.total > days[best].total ? i : best), 0);
