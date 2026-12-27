const darOffset = 3 * 60 * 60 * 1000;
const displayDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
const displayDeadline = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam"
});

export function darDay(now = new Date(), daysAhead = 0) {
  const day = new Date(now.getTime() + darOffset);
  day.setUTCDate(day.getUTCDate() + daysAhead);
  return day.toISOString().slice(0, 10);
}

export function isStayDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value);
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

export function formatStayDay(value: string) {
  const day = new Date(value);
  return Number.isFinite(day.getTime()) ? displayDate.format(day) : value;
}

export function formatStayDeadline(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? `${displayDeadline.format(date)} EAT` : value;
}

export function stayDateWindow(availableFrom: string, now = new Date()) {
  const first = darDay(now, 2);
  return { first: availableFrom > first ? availableFrom : first, last: darDay(now, 60) };
}

/** The day a lease ends. The same rule as the API: 31 January plus one month is the last day of February. */
export function leaseEnd(moveIn: string, months: number) {
  const [year, month, day] = moveIn.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target.toISOString().slice(0, 10);
}
