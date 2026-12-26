import { easyName, plural } from "./lineDays";

export type BookingGroup = "leaving" | "arriving" | "missed" | "staying" | "coming" | "passed" | "left" | "cancelled";
export type OwnerBooking = {
  bookingReference: string;
  group: BookingGroup;
  guestName: string | null;
  home: string | null;
  room: string | null;
  rooms: number;
  checkIn: string;
  checkOut: string;
  share: number;
  bookedAt: string;
  paid: boolean;
  paidAt: string | null;
  codeAt: string | null;
  /** The check-out itself, when it is on record. */
  left?: { at: string; rating: number | null; note: string | null } | null;
  payout: { state: "none" | "opens" | "ready" | "hold" | "moving" | "paid"; at: string | null };
};

const EAT = "Africa/Dar_es_Salaam";
/** Whole days since 1970 for the Tanzania date of a moment. */
const dayOf = (at: string | number) => Math.round(Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: EAT }).format(new Date(at))) / 86_400_000);

/** Days from today in Tanzania: 0 is today, -1 yesterday. */
export const daysAway = (at: string, now: number) => dayOf(at) - dayOf(now);

/** "Tue 5 Jan", with the year only when it is another one. */
export function shortDay(at: string, now: number): string {
  const year = (d: string | number) => new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone: EAT }).format(new Date(d));
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: EAT, ...(year(at) === year(now) || Math.abs(dayOf(at) - dayOf(now)) < 60 ? {} : { year: "numeric" }) }).format(new Date(at)).replace(",", "");
}

/** How far a stay is, 0 at arrival and 1 at departure, and that in a few words. */
export function progress(b: OwnerBooking, now: number): { part: number; words: string } {
  const from = dayOf(b.checkIn), to = Math.max(from + 1, dayOf(b.checkOut)), today = dayOf(now);
  const nights = plural(to - from, "night", "nights");
  switch (b.group) {
    case "leaving": {
      const late = today - dayOf(b.checkOut);
      return { part: 1, words: late > 0 ? `Check-out is ${plural(late, "day", "days")} late` : "Checks out today" };
    }
    case "arriving": return { part: 0, words: `Arrives today, ${nights}` };
    case "missed": return { part: 0, words: today - from === 1 ? "Expected yesterday, no code yet" : `Expected ${today - from} days ago, no code yet` };
    case "staying": return { part: Math.max(0, Math.min(1, (today - from) / (to - from))), words: `Night ${Math.max(1, Math.min(to - from, today - from + 1))} of ${to - from}` };
    case "coming": return { part: 0, words: `${from - today === 1 ? "Tomorrow" : `In ${from - today} days`}, ${nights}` };
    case "passed": return { part: 0, words: "Dates passed, no code was checked" };
    case "left": return { part: 1, words: `Left, ${nights}` };
    default: return { part: 0, words: "Cancelled" };
  }
}

/** The next job for a row, and whether it belongs to today. */
export function nextJob(b: OwnerBooking): { label: string; href: string; now: boolean } {
  if (b.group === "leaving") return { label: "Check out", href: checkoutHref(b), now: true };
  if (b.group === "arriving") return { label: "Check code", href: "/owner/bookings/validate", now: true };
  if (b.group === "missed") return { label: "Check code", href: "/owner/bookings/validate", now: false };
  return { label: b.group === "staying" ? "Open stay" : "Details", href: detailsHref(b), now: false };
}

/** Departures, with this guest's check-out already open. */
export const checkoutHref = (b: Pick<OwnerBooking, "bookingReference">) => `/owner/bookings/check-out?stay=${encodeURIComponent(b.bookingReference)}`;

export const detailsHref = (b: OwnerBooking) => `/owner/bookings/checked-in/${encodeURIComponent(b.bookingReference)}`;

export type Step = { key: "booked" | "paid" | "code" | "left" | "money" | "cancelled"; label: string; done: boolean; note: string | null };

/** From the booking to the owner's pocket. A step is only done when it is on record. */
export function steps(b: OwnerBooking, now: number): Step[] {
  const day = (at: string | null) => (at ? shortDay(at, now) : null);
  const booked: Step = { key: "booked", label: "Booked", done: true, note: day(b.bookedAt) };
  const paid: Step = { key: "paid", label: "Guest paid", done: b.paid, note: day(b.paidAt) };
  if (b.group === "cancelled") return [booked, ...(b.paid ? [paid] : []), { key: "cancelled", label: "Cancelled", done: true, note: null }];
  const checked = b.group === "leaving" || b.group === "staying" || b.group === "left";
  const money: Record<OwnerBooking["payout"]["state"], string> = {
    none: "Paid to you", opens: "Money opens", ready: "Ready to withdraw", hold: "On hold", moving: "On its way", paid: "Paid to you",
  };
  return [
    booked, paid,
    { key: "code", label: "Code checked", done: checked, note: checked ? day(b.codeAt) : null },
    { key: "left", label: "Checked out", done: b.group === "left", note: day(b.left?.at ?? null) },
    { key: "money", label: money[b.payout.state], done: b.payout.state === "paid", note: day(b.payout.at) },
  ];
}

export function place(b: OwnerBooking): string {
  const room = b.room ? easyName(b.room, "") : b.rooms > 1 ? plural(b.rooms, "room", "rooms") : "";
  return [easyName(b.home, "Your home"), room].filter(Boolean).join(", ");
}

export const GROUP_WORDS: Record<BookingGroup, { title: string; note: string }> = {
  leaving: { title: "Today", note: "needs you" },
  arriving: { title: "Today", note: "needs you" },
  missed: { title: "Today", note: "needs you" },
  staying: { title: "Staying", note: "in the house now" },
  coming: { title: "Coming", note: "soonest first" },
  passed: { title: "Dates passed", note: "the guest was never checked in" },
  left: { title: "Finished", note: "newest first" },
  cancelled: { title: "Cancelled", note: "newest first" },
};

/** "1 to check out, 2 arriving, 1 still expected", or a quiet day. */
export function dayWordsFor(t: { leaving: number; arriving: number; missed: number }): string {
  const parts = [t.leaving && `${t.leaving} to check out`, t.arriving && `${t.arriving} arriving`, t.missed && `${t.missed} still expected`].filter(Boolean);
  return parts.length ? `${parts.join(", ")}.` : "Nothing needs you today.";
}

/** Page numbers with gaps (0) so the bar stays short: 1 ... 4 5 6 ... 12. */
export function pageList(current: number, total: number): number[] {
  const near = [...new Set([1, total, current - 1, current, current + 1])].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  return near.flatMap((p, i) => (i && p - near[i - 1] > 1 ? [0, p] : [p]));
}

/** Where a booking stands, the same way the list sorts it. Null while it is unpaid. */
export function groupOf(status: string, checkIn: string, checkOut: string, now: number): BookingGroup | null {
  const arrives = daysAway(checkIn, now), leaves = daysAway(checkOut, now);
  switch (status.toUpperCase()) {
    case "CHECKED_IN": return leaves <= 0 ? "leaving" : "staying";
    case "CHECKED_OUT": return "left";
    case "CANCELED":
    case "CANCELLED": return "cancelled";
    case "CONFIRMED": return arrives === 0 ? "arriving" : arrives > 0 ? "coming" : leaves >= 0 ? "missed" : "passed";
    default: return null;
  }
}

/** One sentence on how a stay stands and what the owner can expect. */
export function standing(b: OwnerBooking, now: number): string {
  const nights = plural(Math.max(1, dayOf(b.checkOut) - dayOf(b.checkIn)), "night", "nights");
  const money: Record<OwnerBooking["payout"]["state"], string> = {
    none: "The payout has not started yet.",
    opens: b.payout.at ? `The money opens ${shortDay(b.payout.at, now)}.` : "The money opens soon.",
    ready: "The money is ready to withdraw.",
    hold: "The payout is on hold while NoLSAF checks it.",
    moving: "The money is on its way to you.",
    paid: "The money was paid to you.",
  };
  switch (b.group) {
    case "arriving": return "Paid, and arriving today. Ask for the booking code at the door.";
    case "coming": return "Paid and confirmed. Ask for the booking code when they arrive.";
    case "missed": return "Paid, but no code has been checked yet. You can still check them in.";
    case "passed": return "The dates passed and no code was checked, so no payout started.";
    case "cancelled": return "This booking was cancelled. There is nothing to do here.";
    case "left": return `Stayed ${nights} and left. ${money[b.payout.state]}`;
    default: return `In the house now. ${money[b.payout.state]}`;
  }
}

/** Two letters for a guest's round mark. */
export const initialsOf = (name: string | null | undefined) =>
  easyName(name).split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase();

/** How many days ahead have their own stop on the leaving line. */
export const LEAVE_DAYS = 5;

/** Which stop of the leaving line a check-out stands on: "late", 0 (today) to 4, or "later". */
export function leaveStop(checkOut: string, now: number): "late" | "later" | number {
  const days = daysAway(checkOut, now);
  return days < 0 ? "late" : days >= LEAVE_DAYS ? "later" : days;
}

const clock = (at: string | number) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: EAT }).format(new Date(at));

/** "45 min", "2 h 15 min". */
function span(ms: number): string {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 && hours < 12 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}

export type Due = "late" | "soon" | "today";
export const DUE_WORDS: Record<Due, string> = { late: "Past check-out", soon: "Within the hour", today: "Later today" };

/** Which stop of the departures line a guest stands on. */
export function dueStop(checkOut: string, now: number): Due {
  const left = Date.parse(checkOut) - now;
  return left < 0 ? "late" : left <= 3_600_000 ? "soon" : "today";
}

/** "Leaves at 10:00, in 2 h 15 min" or "Was due 10:00, 3 h ago". Tanzania time. */
export function dueWords(checkOut: string, now: number): string {
  const left = Date.parse(checkOut) - now, days = daysAway(checkOut, now);
  if (left >= 0) return `Leaves at ${clock(checkOut)}${days ? " tomorrow" : ""}, in ${span(left)}`;
  return days ? `Was due ${shortDay(checkOut, now)}, ${plural(-days, "day", "days")} ago` : `Was due ${clock(checkOut)}, ${span(left)} ago`;
}

/** What is known about the end of a finished stay. Never guesses a time. */
export function leftWords(b: OwnerBooking, now: number): string {
  if (!b.left) return progress(b, now).words;
  const off = dayOf(b.left.at) - dayOf(b.checkOut);
  const when = `Checked out ${off ? shortDay(b.left.at, now) : "on the day"}, ${clock(b.left.at)}`;
  return off > 0 ? `${when}, ${plural(off, "day", "days")} late` : off < 0 ? `${when}, ${plural(-off, "day", "days")} early` : when;
}

/** The owner's money for a finished stay, in two or three words. */
export const MONEY_WORDS: Record<OwnerBooking["payout"]["state"], string> = {
  none: "Not started", opens: "Being checked", ready: "Ready", hold: "On hold", moving: "On its way", paid: "Paid to you",
};

export const RATING_WORDS = ["", "Serious trouble", "Some trouble", "Fine", "Good guest", "Great guest"];
