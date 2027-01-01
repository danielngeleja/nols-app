/** Entries bought with a stay: who runs, and the money. Same rules as the website and the server. */
export type EventOffer = {
  key: string; slug: string; title: string; dates: string; fee: number; soldOut: boolean; left: number | null;
  refundWords: string; nameWords: string;
  /** The whole stay at the event's price, in shillings. */
  stay: number;
  shirts: string[];
};
/** checkIn and checkOut: the event nights this place hosts. An older server does not send them. */
export type EventMark = { slug: string; title: string; dates: string; fee: number; soldOut: boolean; checkIn?: string; checkOut?: string };
type Nights = { checkIn: string; checkOut: string };
/** Any night of the event lets a guest add an entry. */
export const overlaps = (stay: Nights, event: Nights) => Boolean(stay.checkIn && stay.checkOut && stay.checkIn < event.checkOut && stay.checkOut > event.checkIn);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "6 to 8 Feb", or "30 Jan to 2 Feb" across months. */
export function nightsInWords({ checkIn, checkOut }: Nights): string {
  const day = (on: string) => String(Number(on.slice(8, 10))), month = (on: string) => MONTHS[Number(on.slice(5, 7)) - 1];
  return `${day(checkIn)}${checkIn.slice(0, 7) === checkOut.slice(0, 7) ? "" : ` ${month(checkIn)}`} to ${day(checkOut)} ${month(checkOut)}`;
}
/** The entries on a bill. HELD: kept for this guest until `heldUntil`. LAPSED: the time ran out. FULL: paid after the last one had gone. */
export type EventOnBill = { title: string; entries: number; fee: number; amount: number; state: "HELD" | "LAPSED" | "PAID" | "FULL"; heldUntil: string; tickets: string | null };
export type Runner = { name: string; phone: string; emergencyPhone: string; shirt: string };

export const NOBODY: Runner = { name: "", phone: "", emergencyPhone: "", shirt: "" };
export const MOST_RUNNERS = 10;
/** Entries wait this long for the payment. */
export const HOLD_MS = 30 * 60_000;

const digits = (phone: string) => phone.replace(/\D/g, "");
/** What a phone box keeps of what is typed or pasted: digits, spaces, and one + at the front. */
export function phoneOnly(typed: string): string {
  let left = 15;
  const kept = typed.replace(/[^\d+ ]/g, "").replace(/^ +/, "").replace(/(?!^)\+/g, "").replace(/ {2,}/g, " ");
  return kept.replace(/\d/g, (d) => (left-- > 0 ? d : ""));
}
/** A Tanzanian number has its exact length; one from another country has 9 to 15 digits. */
const isPhone = (phone: string) => /^(0\d{9}|255\d{9}|(?!0|255)\d{9,15})$/.test(digits(phone)) && !/[^\d\s+().-]/.test(phone);

export type RunnerField = "name" | "phone" | "emergencyPhone" | "shirt";
/** What is wrong with each answer for one runner, in the words that ask for it. An answer that is right is left out. */
export function runnerGaps(runner: Runner): Partial<Record<RunnerField, string>> {
  const gaps: Partial<Record<RunnerField, string>> = {};
  if (!/\p{L}{2}/u.test(runner.name) || runner.name.trim().length < 3 || /[<>]/.test(runner.name)) gaps.name = "the full name";
  if (!isPhone(runner.phone)) gaps.phone = "a full phone number";
  if (!isPhone(runner.emergencyPhone)) gaps.emergencyPhone = runner.emergencyPhone.trim() ? "the full phone number of someone to call" : "someone to call";
  else if (digits(runner.phone).slice(-9) === digits(runner.emergencyPhone).slice(-9)) gaps.emergencyPhone = "another person's phone to call";
  if (!runner.shirt) gaps.shirt = "a shirt size";
  return gaps;
}
const FIELDS: RunnerField[] = ["name", "phone", "emergencyPhone", "shirt"];
/** What is still missing for one runner: the first box, and the words for it. Null when nothing is. */
export function missingFor(runner: Runner): { field: RunnerField; words: string } | null {
  const gaps = runnerGaps(runner), field = FIELDS.find((one) => gaps[one]);
  return field ? { field, words: gaps[field]! } : null;
}

/** What is sent for a runner: no spaces around the name. */
export const readyRunner = (r: Runner): Runner => ({ ...r, name: r.name.trim().replace(/\s+/g, " "), phone: r.phone.trim(), emergencyPhone: r.emergencyPhone.trim() });
/** The most entries this booking may add now. */
export const mostRunners = (offer: Pick<EventOffer, "soldOut" | "left">) => (offer.soldOut ? 0 : Math.min(MOST_RUNNERS, offer.left ?? MOST_RUNNERS));
export const entryWord = (count: number) => `${count} ${count === 1 ? "entry" : "entries"}`;

/** The bill of a stay booked for an event. `subtotal` is the price without the event, which is never the lower one. */
export function eventBill(offer: Pick<EventOffer, "stay" | "fee">, subtotal: number, runners: number) {
  return { stay: offer.stay, saving: Math.max(0, Math.round((subtotal - offer.stay) * 100) / 100), entries: runners * offer.fee };
}

/** "12:04" left on the hold, or null once it is over. */
export function holdLeft(until: string, now: number): string | null {
  const seconds = Math.floor((Date.parse(until) - now) / 1000);
  return seconds > 0 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : null;
}
