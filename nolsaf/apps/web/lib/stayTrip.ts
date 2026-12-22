/** The dates and people of a stay search, as they travel in the address. */
export type StayTrip = { checkIn: string; checkOut: string; guests: number };
export const MAX_TRIP_GUESTS = 30;
export const TRIP_KEYS = ["checkIn", "checkOut", "guests"] as const;

/** Today where the stays are, so a guest abroad cannot pick a day that has passed in Tanzania. */
export const todayInTanzania = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam" }).format(now);

const time = (day: string) => Date.parse(`${day}T00:00:00Z`);
const isDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(time(day)) && new Date(time(day)).toISOString().startsWith(day);
export const dayAfter = (day: string) => new Date(time(day) + 86_400_000).toISOString().slice(0, 10);
/** The next days in order, today first. */
export function comingDays(count: number, today = todayInTanzania()) {
  const days = [today];
  while (days.length < count) days.push(dayAfter(days[days.length - 1]));
  return days;
}

/** Friday to Sunday of the weekend on or after this day; from today when it is already Saturday. */
export function weekendFrom(day: string): [string, string] {
  const weekday = new Date(time(day)).getUTCDay();
  if (weekday === 6) return [day, dayAfter(day)];
  let friday = day;
  for (let left = (5 - weekday + 7) % 7; left > 0; left--) friday = dayAfter(friday);
  return [friday, dayAfter(dayAfter(friday))];
}

export const tripNights = (checkIn: string, checkOut: string) => Math.round((time(checkOut) - time(checkIn)) / 86_400_000);

/** What an address asks for; dates that are past or cannot be a stay are dropped together. */
export function readTrip(params: { get(name: string): string | null }, today = todayInTanzania()): StayTrip {
  const checkIn = params.get("checkIn") ?? "", checkOut = params.get("checkOut") ?? "";
  const nights = isDay(checkIn) && isDay(checkOut) && checkIn >= today ? tripNights(checkIn, checkOut) : 0;
  const good = nights > 0 && nights <= 365;
  const guests = Number(params.get("guests"));
  return {
    checkIn: good ? checkIn : "",
    checkOut: good ? checkOut : "",
    guests: Number.isInteger(guests) && guests > 0 ? Math.min(guests, MAX_TRIP_GUESTS) : 0,
  };
}

export function writeTrip(params: URLSearchParams, trip: StayTrip) {
  for (const key of TRIP_KEYS) {
    if (trip[key]) params.set(key, String(trip[key]));
    else params.delete(key);
  }
  return params;
}

/** "12 to 15 Jan", or "30 Jan to 2 Feb" across months. */
export function tripDates(checkIn: string, checkOut: string) {
  const say = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(time(day));
  const last = say(checkOut, { day: "numeric", month: "short" });
  return `${say(checkIn, checkIn.slice(0, 7) === checkOut.slice(0, 7) ? { day: "numeric" } : { day: "numeric", month: "short" })} to ${last}`;
}
