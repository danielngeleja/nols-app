/**
 * What NRMS would cost a hotel in one month, by the same rule as the API (lib/nrmsBilling.ts):
 * each room, each night slept, is charged once; guests from NoLSAF and empty rooms add nothing.
 */
export type NrmsPrice = { currency: string; roomNight: number; freeDays: number; billAt: number; since: string };
export type NrmsHotel = { rooms: number; full: number; ours: number };
export type NrmsDay = { ours: number; paid: number; empty: number; cost: number; bill: boolean };

export const MONTH = 30;
/** A usual week, Monday first: weekends sleep more. Only the shape of the month, never its total. */
const WEEK = [0.82, 0.82, 0.88, 0.96, 1.14, 1.28, 1.1];

export function nrmsMonth({ rooms, full, ours }: NrmsHotel, price: Pick<NrmsPrice, "roomNight" | "billAt">) {
  const sold = Math.round((rooms * MONTH * full) / 100), fromUs = Math.round((sold * ours) / 100);

  // Share the sold nights over the days by weight, never more than the hotel has rooms.
  const nights: number[] = Array(MONTH).fill(0);
  const weight = WEEK.reduce((a, b) => a + b, 0) / WEEK.length;
  let left = sold;
  for (let i = 0; i < MONTH; i++) {
    nights[i] = Math.min(rooms, Math.floor(((sold / MONTH) * WEEK[i % 7]) / weight));
    left -= nights[i];
  }
  const busy = [...nights.keys()].sort((a, b) => WEEK[b % 7] - WEEK[a % 7] || a - b);
  while (left > 0) for (const i of busy) if (left > 0 && nights[i] < rooms) { nights[i]++; left--; }
  while (left < 0) for (const i of busy) if (left < 0 && nights[i] > 0) { nights[i]--; left++; }

  let soFar = 0, oursSoFar = 0, balance = 0;
  const days: NrmsDay[] = nights.map((slept) => {
    soFar += slept;
    const upTo = sold ? Math.round((soFar * fromUs) / sold) : 0, here = upTo - oursSoFar;
    oursSoFar = upTo;
    const cost = (slept - here) * price.roomNight;
    balance += cost;
    const bill = price.billAt > 0 && balance >= price.billAt;
    if (bill) balance = 0;
    return { ours: here, paid: slept - here, empty: rooms - slept, cost, bill };
  });
  const cost = (sold - fromUs) * price.roomNight;
  return { days, sold, ours: fromUs, paid: sold - fromUs, empty: rooms * MONTH - sold, cost, bills: days.filter((day) => day.bill).length };
}

/** A whole year at the same pace; the first one begins with the free days. */
export const nrmsYear = (monthCost: number, freeDays = 0) => Math.round((monthCost / MONTH) * Math.max(0, 365 - freeDays));
