/**
 * Turns whatever stopped a listing from being submitted into something the
 * person can act on: what is wrong, and the step (or the fix) that solves it.
 * Pure, so the wording and routing are tested without the wizard.
 */
export type MissingItem = { label: string; step: number };

export type ListingIssue =
  | { kind: "date"; date: string; late: boolean }
  | { kind: "line"; line: "STAYS" | "LONG_STAY" | "TOURS"; held: string[]; requested: string[] }
  | { kind: "missing"; items: MissingItem[] }
  | { kind: "step"; title: string; text: string; step: number; action: string }
  | { kind: "owner_switch"; title: string; text: string }
  /** Problems to fix on the step already open. */
  | { kind: "list"; title: string; text: string; items: string[] }
  | { kind: "upload"; count: number; signedOut: boolean }
  /** The saved listing did not open; carrying on could save blanks over it. */
  | { kind: "reload" }
  | { kind: "retry"; title: string; text: string }
  | { kind: "stop"; title: string; text: string };

export const STEP = { basics: 0, setup: 1, rooms: 2, services: 3, totals: 4, photos: 5 } as const;

/** Today in Dar es Salaam, YYYY-MM-DD: the day the server checks against. */
export function todayEat(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function firstOfNextMonth(day: string): string {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
}

export function yearAfter(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 365);
  return d.toISOString().slice(0, 10);
}

type StepFacts = {
  furnishingMissing: boolean;
  roomError: string | null;
  servicesDone: boolean;
  parkingPriceMissing: boolean;
  bathroomsMissing: boolean;
  guestsMissing: boolean;
  photoCount: number;
  /** Photos nobody has said the room of. */
  photosWithoutRoom: number;
};

export function photosWithoutRoomText(count: number): string {
  return count === 1 ? "1 photo has no room yet" : `${count} photos have no room yet`;
}

/** What stops someone moving from one step to a later one, or null when nothing does. */
export function stepBlocker(from: number, to: number, facts: StepFacts): ListingIssue | null {
  if (to > STEP.setup && facts.furnishingMissing) {
    const title = "Choose a furnishing level";
    const text = "Select Furnished, Semi-furnished, or Unfurnished for this monthly rental.";
    return from === STEP.setup
      ? { kind: "stop", title, text }
      : { kind: "step", title, text, step: STEP.setup, action: "Open listing setup" };
  }
  if (to > STEP.rooms && facts.roomError) {
    return from === STEP.rooms
      ? { kind: "stop", title: "Finish this step first", text: facts.roomError }
      : { kind: "step", title: "Rooms need a fix", text: facts.roomError, step: STEP.rooms, action: "Open rooms" };
  }
  if (from === STEP.services && !facts.servicesDone) {
    return facts.parkingPriceMissing
      ? { kind: "stop", title: "Add the parking price", text: "You chose paid parking. Enter what guests pay." }
      : { kind: "stop", title: "Nothing is selected yet", text: "Choose at least one service, or add one nearby place." };
  }
  if (from === STEP.totals) {
    const items = [facts.bathroomsMissing ? "Total bathrooms" : "", facts.guestsMissing ? "Maximum guests" : ""].filter(Boolean);
    if (items.length) return { kind: "list", title: items.length === 1 ? "One number is missing" : "Two numbers are missing", text: "Add this to continue.", items };
  }
  if (from === STEP.photos && facts.photoCount < 3) {
    const left = 3 - facts.photoCount;
    return { kind: "stop", title: `Add ${left} more ${left === 1 ? "photo" : "photos"}`, text: `You have ${facts.photoCount} of the 3 photos a listing needs.` };
  }
  if (to > STEP.photos && facts.photosWithoutRoom > 0) {
    return { kind: "step", title: photosWithoutRoomText(facts.photosWithoutRoom), text: "Say which room each photo shows before you go on.", step: STEP.photos, action: "Choose the rooms" };
  }
  return null;
}

/** Several photos can fail together; they make one message, not one each. */
export function addUploadFailure(current: ListingIssue | null, signedOut: boolean): ListingIssue {
  return current?.kind === "upload"
    ? { kind: "upload", count: current.count + 1, signedOut: current.signedOut || signedOut }
    : { kind: "upload", count: 1, signedOut };
}

const LINES = ["STAYS", "LONG_STAY", "TOURS"];

export function issueFrom(input: { status?: number; data?: any; availableFrom?: string }): ListingIssue {
  const { status, data } = input;
  const raw = data?.error;
  const text = typeof raw === "string" ? raw : "";
  const code = String(data?.code || "");

  if (!status) return { kind: "retry", title: "No connection", text: "Your work is still here. Check your internet, then try again." };
  if (status === 401) return { kind: "stop", title: "You were signed out", text: "Sign in again in another tab, then submit from here." };
  if (code === "SALES_LINE" && LINES.includes(data?.line)) {
    return { kind: "line", line: data.line, held: data?.lines?.held ?? [], requested: data?.lines?.requested ?? [] };
  }
  if (/^Available from (cannot be in the past|must be within)/i.test(text)) {
    return { kind: "date", date: input.availableFrom ?? "", late: /within/i.test(text) };
  }
  if (code === "PHOTO_AREAS") return { kind: "step", title: "Label your photos", text, step: STEP.photos, action: "Go to photos" };
  if (/long stays?/i.test(text) && /paused/i.test(text)) return { kind: "stop", title: "Long stay is paused", text };
  if (/long stays?/i.test(text) && /switched on|approv/i.test(text)) {
    return { kind: "owner_switch", title: "Long stay is not on yet", text: "NoLSAF switches it on for each owner. You can submit after that." };
  }
  if (code === "LOCATION_LOCKED") return { kind: "step", title: "The location is locked", text, step: STEP.basics, action: "Go to location" };
  if (code === "LONG_STAY") return { kind: "step", title: "Check the monthly terms", text, step: STEP.rooms, action: "Open rent and terms" };
  if (status === 429) return { kind: "retry", title: "Too many tries", text: "Wait a minute, then try again." };
  if (status >= 500) return { kind: "retry", title: "NoLSAF could not save this", text: "It is a problem on our side. Try again in a moment." };
  return { kind: "stop", title: "Could not submit", text: text || "Check your details and try again." };
}
