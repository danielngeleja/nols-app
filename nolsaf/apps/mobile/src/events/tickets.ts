import type { Backer } from "./types";

/** VALID opens the race desk. OWED: its money is on the way back. REFUNDED: it was sent. */
export type Ticket = { code: string; name: string; shirt: string; state: "VALID" | "OWED" | "REFUNDED"; why: string | null; reference: string | null; qr: string | null };
export type TicketsPage = {
  event: { title: string; dates: string; /** Plain days. A copy saved by an older version has neither. */ startsOn?: string | null; endsOn?: string | null; organiser: string | null; slug: string | null; calledOff: string | null };
  stay: { title: string; area: string; checkIn: string; checkOut: string; cancelled: boolean };
  backers?: Backer[];
  /** The one looking is the one who booked, so they may change things. */
  mine: boolean; fee: number; shirts: string[];
  /** The last days, in words. Null once the day is gone. */
  returnUntil: string | null; nameUntil: string | null;
  tickets: Ticket[];
};
export type SavedTickets = { order: string; at: number; page: TicketsPage };

/** The order inside a tickets link of our own site, or null for anything else. */
export const orderIn = (link: string | null | undefined): string | null => /^\/public\/entries\/([A-Za-z0-9_-]{32})$/.exec(link ?? "")?.[1] ?? null;
/** Twelve letters are read out in fours. */
export const spoken = (code: string) => code.replace(/(.{4})(?=.)/g, "$1 ");
export const validIn = (page: Pick<TicketsPage, "tickets">) => page.tickets.filter((t) => t.state === "VALID").length;

/**
 * The stop of a runner's road that is next or now: 0 the hotel, 1 the race desk, 2 the start, 3 all behind them.
 * Days are plain days in Tanzania.
 */
export function roadStop(today: string, checkIn: string, startsOn: string | null | undefined, endsOn: string | null | undefined): 0 | 1 | 2 | 3 {
  if (startsOn && today > (endsOn ?? startsOn)) return 3;
  if (startsOn && today >= startsOn) return 2;
  return today < checkIn ? 0 : 1;
}

const WHY: Record<string, string> = {
  GUEST: "You gave this entry back.", STAY: "It was cancelled with your stay.", FULL: "The last entries had gone when your payment arrived.",
  CALLED_OFF: "The event will not happen.", CHARGEBACK: "The bank took the payment back."
};
/** What became of an entry that is not valid any more. */
export function ticketEnd(ticket: Ticket, money: string): { title: string; note: string } {
  const title = ticket.why === "CHARGEBACK" ? "Not paid" : ticket.state === "OWED" ? `${money} is coming back` : `${money} was sent back`;
  return { title, note: [WHY[ticket.why ?? ""], ticket.reference && ticket.why !== "CHARGEBACK" ? `Reference ${ticket.reference}.` : null].filter(Boolean).join(" ") };
}

const DAY = 86_400_000;
/** Kept on the phone this long after the stay ends, as a runner may collect the number late. */
const KEEP = 14 * DAY;
/** A saved copy older than this is asked for again when the list opens. */
export const STALE = 6 * 3_600_000;

/** Adds one saved page, newest first, and lets go of those long over. */
export function withSaved(saved: SavedTickets[], next: SavedTickets | null, now: number): SavedTickets[] {
  const all = next ? [next, ...saved.filter((s) => s.order !== next.order)] : saved;
  return all.filter((s) => !(Date.parse(s.page.stay.checkOut) + KEEP < now)).slice(0, 12);
}
/** Saved tickets that still open a door and are not shown by one of these stays. */
export const savedBeside = (saved: SavedTickets[], links: Array<string | null | undefined>) => {
  const shown = new Set(links.map(orderIn));
  return saved.filter((s) => !shown.has(s.order) && validIn(s.page) > 0 && !s.page.event.calledOff);
};
