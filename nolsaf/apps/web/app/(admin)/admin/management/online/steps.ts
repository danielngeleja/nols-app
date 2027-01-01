// Words and icons for the steps of a visit (apps/api/src/lib/visitSteps.ts).

import { BookOpen, Briefcase, Calculator, CircleCheck, CreditCard, FileText, House, KeyRound, LifeBuoy, LogIn, Hand, MapPinned, PartyPopper, PenLine, Search, Send, TriangleAlert, Users, UserRound, type LucideIcon } from "lucide-react";
import type { StepKey, Trouble } from "@/lib/visitSteps";

export type Step = { step: StepKey; subject: string | null };
export type Role = "visitors" | "users" | "drivers" | "owners" | "admins";
export type Person = { name: string | null; role: string; device: "PHONE" | "TABLET" | "COMPUTER" | "APP"; since: string; seen: string; visit: string | null; steps: Step[]; trouble: Trouble | null };
export type Online = { counts: Record<Role, number>; total: number; on: boolean; mayOpen: boolean; minutes: number; people: Person[] };
export type Visit = { name: string | null; phone: string | null; role: string; device: Person["device"]; steps: Array<Step & { at: string }>; earlier: Array<{ visit: string; at: string; steps: number }> };

const STEPS: Record<StepKey, { says: string; of?: string; Icon: LucideIcon }> = {
  HOME: { says: "Home page", Icon: House }, SEARCH: { says: "Looked at stays", of: "Searched", Icon: Search }, HOUSE: { says: "Opened a house", of: "Opened", Icon: House },
  LONG_STAYS: { says: "Looked at long stays", Icon: KeyRound }, TOURS: { says: "Looked at tours", Icon: MapPinned }, TOUR: { says: "Opened a tour", of: "Opened", Icon: MapPinned },
  EVENTS: { says: "Looked at events", Icon: PartyPopper }, EVENT: { says: "Opened an event", of: "Opened", Icon: PartyPopper }, GROUP_STAYS: { says: "Looked at group stays", Icon: Users },
  DETAILS: { says: "Gave their details", Icon: PenLine }, PAY: { says: "At payment", Icon: CreditCard }, TRY: { says: "Pressed pay", Icon: Hand }, PAID: { says: "Paid", Icon: CircleCheck }, TROUBLE: { says: "Something went wrong", Icon: TriangleAlert },
  SIGN_IN: { says: "Signing in", Icon: LogIn }, ACCOUNT: { says: "Their account", of: "Account,", Icon: UserRound }, HELP: { says: "Reading help", of: "Help,", Icon: LifeBuoy },
  POLICY: { says: "Reading a policy", Icon: FileText }, WORK: { says: "At work", of: "", Icon: Briefcase }, OTHER: { says: "Another page", of: "Page,", Icon: BookOpen },
  COST: { says: "Opened the trip calculator", Icon: Calculator }, SENT: { says: "Sent a request", Icon: Send },
};
/** What stood in the way, in the server's order. */
export const TROUBLES: Record<Trouble, { says: string }> = {
  NO_ANSWER: { says: "No answer on the phone" }, REFUSED: { says: "Payment refused" }, NOT_SENT: { says: "Payment request not sent" }, NOT_BOOKED: { says: "Booking or request not accepted" }, ROOM_GONE: { says: "Room just taken" },
  BROKE: { says: "The page broke" }, NOT_OPENED: { says: "A page did not open" }, ASKED_SIGN_IN: { says: "Asked to sign in" }, NOTHING_FOUND: { says: "Found no stay" },
  EXPIRED: { says: "Not approved in time" }, CANCELLED: { says: "Cancelled the payment" }, WAY_CLOSED: { says: "Way to pay was closed" }, SERVICE_DOWN: { says: "Payment service was down" }, NO_COST: { says: "Trip cost not worked out" },
};
export const TROUBLE_KEYS = Object.keys(TROUBLES) as Trouble[];
export type Group = { slot: number; lane: number; reached: number; trouble: number; here: boolean; visits: number };
/** People at the start of a candle, the most, the fewest, and at its end. */
export type Candle = [time: number, start: number, high: number, low: number, end: number];
/** `line`: older than 30 days, where only the visits of each day are known. */
export type Market = { size: number; line: boolean; candles: Candle[]; rows: Group[] };
export const LANES: Array<{ name: string; Icon: LucideIcon }> = [{ name: "Looked around", Icon: BookOpen }, { name: "Stays", Icon: House }, { name: "Long stays", Icon: KeyRound }, { name: "Tours", Icon: MapPinned }, { name: "Events", Icon: PartyPopper }, { name: "Groups", Icon: Users }, { name: "Trip cost", Icon: Calculator }];
/** In place of a trouble: they sent a request or got their trip cost, so they were not lost (SENT in the API). */
export const SENT = 99;
export const STOPS = ["Came in", "Looked", "Opened one", "Gave details", "Payment", "Paid"];
/** Where a visit ended, to follow "left". */
export const ENDED = ["after coming in", "after looking", "after opening one", "after giving details", "at payment"];

const capital = (text: string) => text.replace(/(^|\s)\p{Ll}/gu, (letter) => letter.toUpperCase());
/** Names are kept in small letters; a workspace page already reads well. */
export const stepSays = ({ step, subject }: Step) => { if (step === "TROUBLE") return TROUBLES[subject as Trouble]?.says ?? STEPS.TROUBLE.says; if (step === "SENT") return subject === "Trip cost" ? "Got their trip cost" : subject ? `Sent: ${subject.toLowerCase()}` : STEPS.SENT.says; if (step === "PAY" && subject && !["Stay", "Tour"].includes(subject)) return `Paying: ${subject.toLowerCase()}`; const { says, of } = STEPS[step] ?? STEPS.OTHER; return subject && of !== undefined ? `${of} ${step === "WORK" ? subject : ["HOUSE", "TOUR", "EVENT", "SEARCH"].includes(step) ? capital(subject) : subject}`.trim() : says; };
export const stepIcon = (step: StepKey): LucideIcon => (STEPS[step] ?? STEPS.OTHER).Icon;

export const roleKey = (person: { name: string | null; role: string }): Role => person.role === "VISITOR" ? "visitors" : person.role === "ADMIN" ? "admins" : person.role === "OWNER" ? "owners" : person.role === "DRIVER" ? "drivers" : "users";
const ROLE_NAMES: Record<string, string> = { VISITOR: "Visitor", ADMIN: "Admin", OWNER: "Owner", DRIVER: "Driver", AGENT: "Tour operator", NRMS_AGENT: "Agency" };
export const roleName = (role: string) => ROLE_NAMES[role] ?? "Customer";
export const whoIs = (person: { name: string | null; role: string }) => person.name ?? (person.role === "VISITOR" ? "Visitor, not signed in" : roleName(person.role));
export const DEVICES: Record<Person["device"], string> = { PHONE: "phone", TABLET: "tablet", COMPUTER: "computer", APP: "phone app" };

export function lasted(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
}
