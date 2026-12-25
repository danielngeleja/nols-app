// The door of a stay in words: what the guest had, what the owner tried, and what to do next.

export type OwnerKind = "WRONG" | "LOCKED" | "EARLY" | "LATE" | "USED" | "CLOSED" | "NO_ROOM" | "READY" | "IN" | "OUT";
export type GuestKind = "PAID" | "CODE" | "SENT_AGAIN" | "WITH_NOLSAF" | "CANCELLED" | "UNPAID" | "PAYING" | "CHECK_PAYMENT";
export type DoorNeed = "LOCKED" | "NO_TRY" | "NOT_IN" | "NEVER_IN" | "OVERSTAY" | "CODE" | "PAYMENT";
export type OwnerStep = { kind: OwnerKind; at: string | null; by?: "NOLSAF" };
export type GuestStep = { kind: GuestKind; at: string | null };
export type Door = { guest: GuestStep[]; owner: OwnerStep[]; watched: boolean; need: DoorNeed | null };
export type DoorStay = { status: string; checkIn: string; checkOut: string; attemptState?: string | null; door?: Door | null };

const ZONE = { timeZone: "Africa/Dar_es_Salaam" } as const;
export const dayWords = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...ZONE });
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", ...ZONE });
const dayNumber = (at: string | number) => Math.floor((new Date(at).getTime() + 10_800_000) / 86_400_000);
/** Whole days from today, by the East African calendar. */
export const daysFrom = (iso: string, now = Date.now()) => dayNumber(iso) - dayNumber(now);
export const nightsOf = (stay: { checkIn: string; checkOut: string }) => Math.max(0, dayNumber(stay.checkOut) - dayNumber(stay.checkIn));

const BAD = new Set<string>(["WRONG", "LOCKED", "EARLY", "LATE", "USED", "CLOSED", "NO_ROOM"]);
export const isBad = (step: { kind: string }) => BAD.has(step.kind) || ["UNPAID", "CHECK_PAYMENT", "WITH_NOLSAF"].includes(step.kind);
const OWNER: Record<OwnerKind, string> = { WRONG: "Wrong code", LOCKED: "Wrong again, locked", EARLY: "Tried too early", LATE: "Tried after the stay", USED: "Code already used", CLOSED: "Code was closed", NO_ROOM: "No room chosen yet", READY: "Right code shown", IN: "Right code", OUT: "Checked out" };
const GUEST: Record<GuestKind, string> = { PAID: "Paid", CODE: "Code ready", SENT_AGAIN: "Code sent again", WITH_NOLSAF: "Asked for the code", CANCELLED: "Cancelled", UNPAID: "Did not pay", PAYING: "Not paid yet", CHECK_PAYMENT: "Payment to check" };
export const stepWords = (step: OwnerStep | GuestStep): string => ("by" in step && step.by ? "Let in by NoLSAF" : step.kind === "IN" && !step.at ? "Checked in" : (OWNER as Record<string, string>)[step.kind] ?? GUEST[step.kind as GuestKind]);

/** The three keys on a row: the last tries, true when it worked. */
export function keysOf(door?: Door | null): Array<boolean | null> {
  const tried = (door?.owner ?? []).filter((step) => step.kind !== "OUT").slice(-3).map((step) => !isBad(step));
  return [...tried, null, null, null].slice(0, 3);
}
export function keysInWords(door?: Door | null): string {
  const tried = (door?.owner ?? []).filter((step) => step.kind !== "OUT"), bad = tried.filter(isBad).length, good = tried.length - bad;
  if (!tried.length) return "No code tried";
  return [bad ? `${bad} did not work` : "", good ? `${good} worked` : ""].filter(Boolean).join(", ");
}

const ago = (days: number) => (days === 1 ? "yesterday" : `${days} days ago`);
const ORDER = ["first", "second", "third", "fourth", "fifth"];
function worked(door?: Door | null): string {
  if (!door?.watched || door.owner.some((step) => step.by)) return "";
  const bad = door.owner.filter(isBad).length;
  return bad < ORDER.length ? `, ${ORDER[bad]} try worked` : `, after ${bad} tries`;
}

export function doorInWords(stay: DoorStay, now = Date.now()): string {
  const { door } = stay, status = stay.status.toUpperCase(), due = daysFrom(stay.checkIn, now), out = daysFrom(stay.checkOut, now), last = door?.owner[door.owner.length - 1];
  switch (door?.need) {
    case "LOCKED": return "Locked after 3 wrong codes";
    case "NO_TRY": return `Due ${ago(-due)}, no code entered`;
    case "NOT_IN": return `Due ${ago(-due)}, not checked in`;
    case "NEVER_IN": return "The stay ended, nobody was checked in";
    case "OVERSTAY": return `Should have left ${ago(-out)}`;
    case "CODE": return "Waiting for NoLSAF to send the code";
    case "PAYMENT": return "The payment needs a check";
  }
  if (status === "CHECKED_IN") return `In the room${worked(door)}`;
  if (status === "CHECKED_OUT") return `Left${worked(door)}`;
  if (status.startsWith("CANCEL")) return "Cancelled";
  if (status === "NEW") return stay.attemptState === "EXPIRED_UNPAID" ? "Not paid, the time ran out" : stay.attemptState === "PAYMENT_PROCESSING" ? "Payment on its way" : stay.attemptState === "ABANDONED" ? "Left before paying" : "Not paid yet";
  const tried = last?.kind === "READY" ? ", code shown" : last && isBad(last) ? (last.kind === "EARLY" ? ", tried too early" : last.kind === "NO_ROOM" ? ", no room chosen" : ", the code did not work") : "";
  return `${due <= 0 ? "Due today" : due === 1 ? "Arrives tomorrow" : `Arrives in ${due} days`}${tried}`;
}

/** Open only when the guest really went in. */
export function doorState(stay: DoorStay, now = Date.now()): { open: boolean; says: string } {
  const status = stay.status.toUpperCase(), owner = stay.door?.owner ?? [], at = (kind: OwnerKind) => owner.find((step) => step.kind === kind)?.at;
  if (status === "CHECKED_IN") { const time = at("IN"); return { open: true, says: time ? `In since ${dayWords(time)}, ${clock(time)}` : "In the room" }; }
  if (status === "CHECKED_OUT") { const time = at("OUT"); return { open: true, says: time ? `Left ${dayWords(time)}` : "Stayed" }; }
  if (status.startsWith("CANCEL")) return { open: false, says: "Cancelled" };
  if (status === "NEW") return { open: false, says: "No code yet" };
  if (stay.door?.need === "NO_TRY" || stay.door?.need === "NEVER_IN") return { open: false, says: "No one came?" };
  if (daysFrom(stay.checkIn, now) > 0) return { open: false, says: `Opens ${dayWords(stay.checkIn)}` };
  return { open: false, says: owner.some(isBad) ? "Still closed" : "Open for check-in today" };
}

export type NextStep = { text: string; call?: "guest" | "owner"; label?: string; href?: string };
export function nextStep(stay: DoorStay): NextStep | null {
  switch (stay.door?.need) {
    case "LOCKED": return { text: "The owner can try again after 5 minutes. The guest finds the right code in My Bookings.", call: "owner", label: "Call the owner" };
    case "NO_TRY": return { text: "Ask if the guest arrived. The owner is paid only after check-in.", call: "guest", label: "Call the guest" };
    case "NOT_IN": return { text: "The guest may be inside without a check-in. The owner is paid only after check-in.", call: "owner", label: "Call the owner" };
    case "NEVER_IN": return { text: "Ask the guest if they stayed. The owner is paid only after check-in.", call: "guest", label: "Call the guest" };
    case "OVERSTAY": return { text: "The owner has not checked the guest out.", call: "owner", label: "Call the owner" };
    case "CODE": return { text: "The owner asked for the code to be sent to the guest again. Check the guest first.", label: "Open the request", href: "/admin/payment-cases" };
    case "PAYMENT": return { text: "Money may have arrived without a confirmed stay.", label: "Check the payment", href: "/admin/payment-cases" };
  }
  if (stay.status.toUpperCase() === "NEW" && ["EXPIRED_UNPAID", "ABANDONED"].includes(stay.attemptState ?? "")) return { text: "The guest chose this place and did not finish paying.", call: "guest", label: "Help this guest" };
  return null;
}
