const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The twelve months of the ring, from the month they move in. */
export function ringMonths(moveIn: string): string[] {
  const first = Number(moveIn.slice(5, 7)) - 1;
  return MONTHS.map((_, i) => MONTHS[(first + i) % 12]);
}

/**
 * The lease after touching one part of the ring. Touching the same month again
 * goes round once more (6 months, then 18) while the owner accepts it.
 */
export function touchMonth(part: number, now: number, min: number, max: number): number {
  const next = now % 12 === (part + 1) % 12 ? now + 12 : part + 1;
  if (next <= max && next >= min) return next;
  // Shorter than the owner accepts: the same month a year on, or the shortest lease.
  let again = part + 1;
  while (again < min) again += 12;
  return again <= max && next > max ? again : next < min ? min : max;
}

export type PartState = "free" | "on" | "twice" | "end" | "closed";

export function partState(part: number, term: number, max: number): PartState {
  if (part === (term - 1) % 12) return "end";
  if (part + 1 > max) return "closed";
  if (part < term - 12) return "twice";
  return part < term ? "on" : "free";
}

/** Which part of a square ring was touched, or null in the middle and in the corners. */
export function partAt(x: number, y: number, size: number, band: number): number | null {
  const dx = x - size / 2;
  const dy = y - size / 2;
  const far = Math.hypot(dx, dy);
  if (far > size / 2 + 6 || far < size / 2 - band - 14) return null;
  const turn = (Math.atan2(dx, -dy) + Math.PI * 2) % (Math.PI * 2);
  return Math.min(11, Math.floor((turn / (Math.PI * 2)) * 12));
}
