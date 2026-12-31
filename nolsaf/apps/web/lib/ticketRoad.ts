/**
 * The stop of a runner's road that is next or now: 0 the hotel, 1 the race desk, 2 the start, 3 all behind them.
 * Days are plain days in Tanzania.
 */
export function roadStop(today: string, checkIn: string, startsOn: string | null | undefined, endsOn: string | null | undefined): 0 | 1 | 2 | 3 {
  if (startsOn && today > (endsOn ?? startsOn)) return 3;
  if (startsOn && today >= startsOn) return 2;
  return today < checkIn ? 0 : 1;
}

const near = (day: string, today: string) => Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
/** "38 days to go", "Tomorrow", "Today", "On now". Null while there is no date, and once it is over. */
export function toGo(today: string, startsOn: string | null | undefined, endsOn: string | null | undefined): string | null {
  if (!startsOn || today > (endsOn ?? startsOn)) return null;
  const days = near(startsOn, today);
  if (days > 1) return `${days.toLocaleString("en-US")} days to go`;
  return days === 1 ? "Tomorrow" : days === 0 && (!endsOn || endsOn === startsOn) ? "Today" : "On now";
}
