import { Banknote, CalendarCheck, DoorOpen, UserCheck, Wallet, type LucideIcon } from "lucide-react";
import { SOURCE_ICONS } from "@/components/admin/reports/sourceIcons";

/** Mirrors apps/api/src/lib/bookingHealth.ts. */
export type Kind = "stays" | "groupStays" | "tours" | "transport" | "longStays" | "eventHire";
export type Step = "booked" | "paid" | "assigned" | "served" | "paidOut";
export type CheckedBooking = {
  kind: Kind; code: string | null; title: string; who: string | null; createdAt: string; href: string; next: string;
  steps: Record<Step, { state: "done" | "now" | "next" | "ended" | "none"; says: string }>;
  problems: Array<{ code: string; step: Step; level: "wrong" | "late"; says: string; since: string | null }>;
};
export type HealthPage = {
  checkedAt: string; total: number; problems: number; found: number; page: number; capped: Kind[]; items: CheckedBooking[];
  kinds: Record<Kind, { total: number; problems: number }>;
  steps: Record<Step, { done: number; now: number; problems: number }>;
};

export const KINDS: Record<Kind, { name: string; Icon: LucideIcon }> = {
  stays: { name: "Property stays", Icon: SOURCE_ICONS.stays }, groupStays: { name: "Group stays", Icon: SOURCE_ICONS.groupStays }, tours: { name: "Tours", Icon: SOURCE_ICONS.tours },
  transport: { name: "Transport", Icon: SOURCE_ICONS.transport }, longStays: { name: "Long stays", Icon: SOURCE_ICONS.longStays }, eventHire: { name: "Event hire", Icon: SOURCE_ICONS.eventHire },
};
export const KIND_KEYS = Object.keys(KINDS) as Kind[];
export const STEPS: ReadonlyArray<{ key: Step; label: string; Icon: LucideIcon }> = [
  { key: "booked", label: "Booked", Icon: CalendarCheck }, { key: "paid", label: "Paid", Icon: Wallet }, { key: "assigned", label: "Assigned", Icon: UserCheck },
  { key: "served", label: "Served", Icon: DoorOpen }, { key: "paidOut", label: "Paid out", Icon: Banknote },
];

const EAT = { timeZone: "Africa/Dar_es_Salaam" } as const;
export const bookedOn = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { ...EAT, day: "numeric", month: "short", year: "numeric" });
export const checkedAt = (iso: string) => `${new Date(iso).toLocaleTimeString("en-GB", { ...EAT, hour: "2-digit", minute: "2-digit" })} EAT`;

/** The step a booking stands at: the first with a problem, else the one happening now, else the last one reached. */
export function standsAt(booking: CheckedBooking): Step {
  const keys = STEPS.map((step) => step.key);
  return keys.find((key) => booking.problems.some((problem) => problem.step === key))
    ?? keys.find((key) => booking.steps[key].state === "ended")
    ?? keys.find((key) => booking.steps[key].state === "now")
    ?? [...keys].reverse().find((key) => booking.steps[key].state === "done")
    ?? "booked";
}
