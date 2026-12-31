/**
 * Joining a sponsored event programme (docs/SPONSORED_EVENTS_STRATEGY.md, phase 2):
 * when owners may join, the exact terms, and which payout account fits. Rules
 * only; nothing here reads the database or moves money.
 */
import { createHash } from "node:crypto";
import { azamPayProvidersMatch } from "../services/azampay/disbursement/providers.js";
import { type ProgrammeSettings, unsignedSponsorIn } from "./eventProgramme.js";
import { addDays, todayEat } from "./salesEvents.js";

/** Joining closes this long before the first event day, so a new account's security wait is over in time. */
export const JOIN_CLOSES_DAYS = 14;
export const TERMS_VERSION = 2;

export const dayOf = (value: Date | string | null | undefined): string | null => (value ? (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10) : null);
export const dateOf = (day: string) => new Date(`${day}T00:00:00.000Z`);
export const inWords = (day: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(dateOf(day));

/**
 * The first day owners may join (PROGRAMMES_JOIN_FROM). Unset: closed. It is set
 * only once payouts really follow the programme (phase 4) and 21 days after the
 * disbursement policy describes them.
 */
export function joinFrom(): string | null {
  const raw = String(process.env.PROGRAMMES_JOIN_FROM || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) && dayOf(new Date(`${raw}T00:00:00Z`)) === raw ? raw : null;
}

/** The same day some months later, or the last day of a shorter month. */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return dayOf(new Date(Date.UTC(year, month - 1 + months, Math.min(date, last))))!;
}

/** The nights an owner keeps: from the night before the first day to the night of the last. Null without dates. */
export function eventNights(event: { startsOn: Date | string | null; endsOn: Date | string | null }): { first: string; last: string; lastDay: string } | null {
  const start = dayOf(event.startsOn);
  if (!start) return null;
  const lastDay = dayOf(event.endsOn) ?? start;
  return { first: addDays(start, -1), last: lastDay, lastDay };
}

export type SignedSponsor = { name: string; role: string; provider: string | null; signedOn: Date | string | null; contractEndsOn?: Date | string | null };
/** Signed sponsors an owner can be paid through. */
export const payingSponsors = <S extends SignedSponsor>(sponsors: S[]): S[] => sponsors.filter((s) => s.signedOn && s.provider);

/** What must be true before owners can join, each with whether it is. */
export function joinChecks(input: { event: { startsOn: Date | string | null; endsOn: Date | string | null }; title: string; settings: ProgrammeSettings; joinBy: Date | string | null; sponsors: SignedSponsor[] }, today = todayEat()): Array<{ key: string; label: string; done: boolean }> {
  const { settings, sponsors } = input, nights = eventNights(input.event), start = dayOf(input.event.startsOn), joinBy = dayOf(input.joinBy), from = joinFrom();
  const paying = payingSponsors(sponsors), routeEnds = nights && addMonths(nights.lastDay, settings.routeMonths);
  return [
    { key: "dates", label: "The event has its exact dates", done: Boolean(nights) },
    { key: "contract", label: "A bank or wallet has signed", done: paying.length > 0 },
    { key: "covers", label: `The contract covers ${settings.routeMonths} ${settings.routeMonths === 1 ? "month" : "months"} after the event`, done: Boolean(routeEnds) && paying.length > 0 && paying.every((s) => (dayOf(s.contractEndsOn) ?? "") >= routeEnds!) },
    { key: "joinBy", label: `Joining closes at least ${JOIN_CLOSES_DAYS} days before the event`, done: Boolean(start && joinBy) && joinBy! >= today && joinBy! <= addDays(start!, -JOIN_CLOSES_DAYS) },
    { key: "title", label: "The title names only signed sponsors", done: !unsignedSponsorIn(input.title, sponsors) },
    { key: "organiser", label: "Who organises it is named", done: settings.organiser.kind === "NOLSAF" || Boolean(settings.organiser.name) },
    { key: "payouts", label: "Payouts to the sponsor are live, and the policy notice is over", done: Boolean(from) && from! <= today },
  ];
}

/** Whether a new owner can still agree. */
export const joinOpen = (programme: { status: string; joinBy: Date | string | null }, today = todayEat()) => {
  const from = joinFrom();
  return ["JOINING", "SELLING"].includes(programme.status) && Boolean(from) && from! <= today && (dayOf(programme.joinBy) ?? "") >= today;
};

/** The sponsor this payout account is with, or null. */
export const sponsorOfAccount = <S extends SignedSponsor>(account: { type: string; provider: string }, sponsors: S[]): S | null => payingSponsors(sponsors).find((s) =>
  s.role === "BANK" ? account.type === "BANK" && (account.provider.toUpperCase().match(/[A-Z0-9]+/g) as string[] | null ?? []).includes(s.provider!.toUpperCase())
    : account.type === "MOBILE_MONEY" && azamPayProvidersMatch(s.provider!, account.provider)) ?? null;

export type RoomPrice = { room: string; price: number };
/** Today's price of every room. The owner promises these or lower for the event nights. */
export function roomPrices(property: { roomsSpec?: unknown; basePrice?: unknown }): RoomPrice[] {
  const read = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : null; };
  let spec: any = property.roomsSpec;
  if (typeof spec === "string") { try { spec = JSON.parse(spec); } catch { spec = null; } }
  const list: any[] = Array.isArray(spec) ? spec : Array.isArray(spec?.rooms) ? spec.rooms : [];
  const rooms = list.flatMap((room, i) => { const price = read(room?.pricePerNight ?? room?.price); return price ? [{ room: String(room.roomType || room.name || `Room ${i + 1}`).slice(0, 120), price }] : []; });
  const base = read(property.basePrice);
  return rooms.length ? rooms : base ? [{ room: "Every room", price: base }] : [];
}

const GOES_TO = { EVENT: "the event's own budget", CAUSE: "the cause the sponsor chose for this event", NOLSAF: "NoLSAF" } as const;
const money = (value: number, currency: string) => `${currency === "TZS" ? "TSh" : currency} ${Math.round(value).toLocaleString("en-US")}`;

export type TermsInput = {
  title: string; property: string; settings: Pick<ProgrammeSettings, "routeMonths" | "contributionTo">; nights: { first: string; last: string };
  rooms: number; percent: number; prices: RoomPrice[]; currency: string; sponsor: string; account: string; routeEndsOn: string; waitHours: number;
  /** The place is paid through another event's sponsor already, and stays there until that ends. */
  follows?: boolean;
};
/** The terms, line by line, exactly as the owner reads and accepts them. */
export function termsFor(t: TermsInput): { heading: string; lines: string[]; body: string; hash: string } {
  const heading = `Hosting ${t.title} at ${t.property}`;
  const one = t.prices[0];
  const lines = [
    `I keep ${t.rooms} ${t.rooms === 1 ? "room" : "rooms"} open for guests of the event, sold only through NoLSAF, from the night of ${inWords(t.nights.first)} to the night of ${inWords(t.nights.last)}.`,
    `My price for those nights stays as it is today, or lower: ${t.prices.map((p) => `${p.room} ${money(p.price, t.currency)}`).join(", ")}.`,
    `I give ${t.percent}% of my price, only on stays booked for the event on those nights. At ${money(one.price, t.currency)} I receive ${money(one.price * (1 - t.percent / 100), t.currency)} a night. What I give goes to ${GOES_TO[t.settings.contributionTo]}. NoLSAF's commission does not change.`,
    t.follows
      ? `Payouts of this property stay on my account ${t.account} with ${t.sponsor} until ${inWords(t.routeEndsOn)}, as I agreed for an earlier event. This event does not change where I am paid.`
      : `Every payout of this property, not only event stays, goes to my account ${t.account} with ${t.sponsor}, from today until ${inWords(t.routeEndsOn)}. My other properties are paid as before.`,
    `My money is never kept back, and it is paid as fast as always. An account that is new, or that I was not using, waits ${t.waitHours} hours before its first payout, as for every owner.`,
    "If payouts through the sponsor stop working for 24 hours, NoLSAF pays me to my other verified account.",
    "I can leave at any time until tickets open. After that, stays already sold are honoured first. Once the event is over, the payout part stays until the day in line 4, then ends by itself.",
    "The payout part ends early if the event is cancelled, this property is sold or closed, or NoLSAF's contract with the sponsor ends.",
    "The sponsor sees totals only. NoLSAF never gives it my name with my earnings, my account number or my guests' details.",
  ];
  const body = [heading, ...lines.map((line, i) => `${i + 1}. ${line}`), `Terms version ${TERMS_VERSION}.`].join("\n");
  return { heading, lines, body, hash: createHash("sha256").update(body, "utf8").digest("hex") };
}
