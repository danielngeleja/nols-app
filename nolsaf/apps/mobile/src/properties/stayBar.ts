export type StayBarState = "none" | "checking" | "free" | "taken" | "unknown";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const utc = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

/** "2027-01-08" as "Fri 8 Jan", the same day in every time zone. */
export function barDay(day: string): string {
  const date = utc(day);
  if (!day || Number.isNaN(date.getTime())) return "Add date";
  return `${DAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

export function barNights(checkIn: string, checkOut: string): number {
  return Math.max(1, Math.round((utc(checkOut).getTime() - utc(checkIn).getTime()) / 86_400_000));
}

/** `left`: undefined while not asked, null when the answer did not come. */
export function stayBarState(checkIn: string, checkOut: string, loading: boolean, left: number | null | undefined): StayBarState {
  if (!checkIn || !checkOut) return "none";
  if (loading || left === undefined) return "checking";
  if (left === null) return "unknown";
  return left > 0 ? "free" : "taken";
}

/** What the middle of the line says. A whole place is free or not; rooms and units are counted. */
export function barWords(state: StayBarState, nights: number, left: number | null | undefined, wholePlace: boolean): string {
  const stay = `${nights} ${nights === 1 ? "night" : "nights"}`;
  if (state === "none") return "Nights";
  if (state === "taken") return "Taken";
  if (state === "unknown") return "Not checked";
  return state === "free" ? `${stay}, ${wholePlace ? "free" : `${left} left`}` : stay;
}
