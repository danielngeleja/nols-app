/** The shapes and small sums behind the graphs on the overview. */
export type Split = { key: string; label: string; people: number; paid: number };
type Money = { currency: string; amount: number };
export type InsightData = {
  from: string; to: string; step: number; cut: boolean; nights: number; /** Bookings, where steps count people. */ paidStays: number; value: Money[]; earned: Money[];
  steps: { visited: number; viewed: number; booked: number; paid: number; waiting: number; cancelled: number };
  line: Array<{ on: string; own: number; partners: number; paid: number }>;
  events: Split[]; sources: Split[]; partners: Split[]; cities: Split[]; stays: Split[];
  owners: { opened: number; started: number; asked: number; given: number; checked: number; joined: number; newPlaces: number; newOwners: number; invited: number };
};

/** An even, round top for the axis, so its half is a whole number too. */
export function axisTop(most: number): number {
  if (most <= 2) return 2;
  const size = 10 ** Math.floor(Math.log10(most));
  return [1, 2, 4, 6, 8, 10, 20].map((m) => m * size).find((top) => top >= most && top % 2 === 0)!;
}

/** A band over 400 by 100, one share (0 to 1) per step, narrowing smoothly between them. A share above zero stays visible. */
export function ribbon(shares: number[]): string {
  const width = 400 / shares.length, half = shares.map((s) => (s > 0 ? Math.max(1, s * 50) : 0));
  const side = (sign: 1 | -1, order: number[]) => order.map((i, at) => {
    const y = 50 + sign * half[i], a = i * width, b = (i + 1) * width, [enter, leave] = sign < 0 ? [a, b] : [b, a];
    // Level across most of the step, then a curve into the next one.
    const flat = width * 0.3, start = at === 0 ? enter : enter + (sign < 0 ? flat : -flat), end = at === order.length - 1 ? leave : leave - (sign < 0 ? flat : -flat);
    if (at === 0) return `${sign < 0 ? "M" : "L"}${start} ${y}L${end} ${y}`;
    const before = 50 + sign * half[order[at - 1]], middle = enter;
    return `C${middle} ${before} ${middle} ${y} ${start} ${y}L${end} ${y}`;
  }).join("");
  const steps = shares.map((_, i) => i);
  return `${side(-1, steps)}${side(1, [...steps].reverse())}Z`;
}

const NAMES: Record<string, string> = { whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", website: "Another website", search: "Search", copy: "Copied link", qr: "QR code", other: "Another place", direct: "Not known" };
export const sourceName = (source: string) => NAMES[source] ?? "Another place";
export const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
