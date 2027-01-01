/** How long an unpaid booking is still kept. Amber in the last hour. Null when it has no end or has passed. */
export function holdLeft(until: string | null | undefined, now = Date.now()): { text: string; soon: boolean } | null {
  const minutes = Math.ceil((Date.parse(until ?? "") - now) / 60_000);
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  const hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  return { text: days >= 2 ? `${days} days` : hours >= 1 ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`, soon: minutes <= 60 };
}
