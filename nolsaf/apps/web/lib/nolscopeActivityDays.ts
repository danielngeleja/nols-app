/** NoLScope activities: how the chosen ones fill the days of each place. A guide only, it never changes a price. */
export const FULL_DAY = 10;

export type FilledDay = { hours: number; codes: string[] };

/** Hours of one activity. Anything over one day counts as whole days. Nothing saved counts as a short outing. */
export function activityHours(duration?: string): number {
  const text = (duration ?? "").toLowerCase().replace(/-/g, " "), count = Number(/\d+(\.\d+)?/.exec(text)?.[0] ?? 0);
  if (/full/.test(text)) return FULL_DAY;
  if (/half/.test(text)) return FULL_DAY / 2;
  if (/day/.test(text) && count > 0) return Math.ceil(count) * FULL_DAY;
  if (/night/.test(text) && count > 0) return (Math.ceil(count) + 1) * FULL_DAY;
  if (count > 14) return Math.ceil(count / 24) * FULL_DAY;
  return count > 0 ? Math.min(count, FULL_DAY) : 3;
}

export function durationText(duration?: string): string | undefined {
  const hours = Number(/^(\d+(?:\.\d+)?) hr$/.exec(duration ?? "")?.[1] ?? 0);
  if (hours > 14) { const days = Math.ceil(hours / 24); return days === 1 ? "1 day" : `${days} days`; }
  return hours ? `${hours} ${hours === 1 ? "hour" : "hours"}` : duration;
}

/** Each activity goes to the emptiest day that still has room, in the order it was chosen. One offered in two places is counted once. */
export function fillDays(places: { days: number; codes: string[] }[], chosen: { code: string; hours: number }[]) {
  const filled: FilledDay[][] = places.map((place) => Array.from({ length: place.days }, () => ({ hours: 0, codes: [] })));
  const unplaced: string[] = [];
  for (const one of chosen) {
    const placed = places.some((place, i) => {
      if (!place.codes.includes(one.code)) return false;
      const days = filled[i], span = one.hours / FULL_DAY;
      if (span > 1) {
        const from = days.findIndex((_, d) => d + span <= days.length && days.slice(d, d + span).every((day) => !day.hours));
        if (from < 0) return false;
        days.slice(from, from + span).forEach((day) => { day.hours = FULL_DAY; day.codes.push(one.code); });
        return true;
      }
      const room = days.filter((day) => day.hours + one.hours <= FULL_DAY).sort((a, b) => a.hours - b.hours)[0];
      if (!room) return false;
      room.hours += one.hours; room.codes.push(one.code);
      return true;
    });
    if (!placed) unplaced.push(one.code);
  }
  return { filled, unplaced };
}

const SEA = "#0b72a3", LAND = ["#02665e", "#b4561f", "#75539b", "#5c7a2e"];

/** One border colour for each place. Islands are sea blue, and two neighbours never share a colour. */
export function placeColours(kinds: string[]): string[] {
  let next = 0, before = "";
  return kinds.map((kind) => {
    before = /island|archipelago|zanzibar|pemba|mafia/i.test(kind) && before !== SEA ? SEA : LAND[next++ % LAND.length];
    return before;
  });
}
