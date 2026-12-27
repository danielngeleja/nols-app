import { barNights, type StayBarState } from "./stayBar";

const dayAt = (day: string, add: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + add)).toISOString().slice(0, 10);
};

/** The days shown in the strip: from today, or around dates chosen further away. */
export function stripDays(today: string, checkIn: string, checkOut: string, count = 21): string[] {
  const last = dayAt(today, count - 1);
  const from = checkIn && (checkOut || checkIn) > last ? [dayAt(checkIn, -2), today].sort()[1] : today;
  return Array.from({ length: count }, (_, i) => dayAt(from, i));
}

/** Touching days: the first is the arrival, a later one the day of leaving, anything else starts again. */
export function touchDay(from: string, day: string): { from: string; to: string } {
  return from && day > from ? { from, to: day } : { from: day, to: "" };
}

/** What the days chosen mean, in a few words. */
export function freeWords(state: StayBarState, left: number | null | undefined, sells: "place" | "unit" | "room", checkIn: string, checkOut: string): string {
  const nights = state === "none" ? 0 : barNights(checkIn, checkOut);
  const these = nights === 1 ? "that night" : "these nights";
  if (state === "checking") return "Checking your nights";
  if (state === "unknown") return "We could not check. Try again";
  if (state === "taken") return sells === "place" ? `Taken on ${these}` : `No ${sells}s free on ${these}`;
  if (state === "free") return sells === "place" ? `Free on ${these}` : `${left} ${sells}${left === 1 ? "" : "s"} free on ${these}`;
  return "Touch the day you arrive";
}
