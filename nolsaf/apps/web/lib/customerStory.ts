// What the top of the admin customer page says: how far the customer got, one
// short line about now, and the best next action. Dates are East Africa Time.

export type StoryBooking = {
  status: string;
  attemptState?: string | null;
  attemptNeedsReview?: boolean;
  checkIn: string;
  createdAt: string;
  property?: { regionName?: string | null; city?: string | null } | null;
};
export type StoryActivity = { type: string; status: string };

export type StoryInput = {
  createdAt: string;
  contactConfirmed: boolean;
  suspendedAt?: string | null;
  disabled?: boolean;
  warnings: string[];
  downloadsLocked?: boolean;
  canCall: boolean;
  canEmail: boolean;
  bookings: StoryBooking[];
  activities: StoryActivity[];
  /** Every product together, attempts left out. */
  records: number;
  settled: number;
  canceled: number;
  /** Money of confirmed bookings only. Undefined when the API does not send it. */
  settledTzs?: number;
  now?: Date;
};

export type StoryAction = "restore" | "security" | "attempts" | "karibu" | "call" | "email";
export type StoryStep = { key: "joined" | "contact" | "started" | "confirmed" | "travelled"; label: string; done: boolean };
export type CustomerStory = {
  steps: StoryStep[];
  /** Where the customer got stuck, if anywhere. */
  stop: StoryStep["key"] | null;
  line: string;
  /** True when someone should look at it. */
  alert: boolean;
  action: StoryAction | null;
};
export type LandingTab = "stays" | "attempts" | "tours" | "transport" | "groups";

const TRAVEL_TYPES = ["TOUR_BOOKING", "TRANSPORT_BOOKING", "GROUP_BOOKING"];
const isAttempt = (b: StoryBooking) => b.status === "NEW";
const ended = (status: string) => /CHECKED_OUT|COMPLETED/i.test(status);

export function shortDay(value: string | Date, now = new Date()): string {
  const year = (d: Date) => d.toLocaleDateString("en-GB", { year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
  const date = new Date(value);
  return date.toLocaleDateString("en-GB", {
    day: "numeric", month: "short", ...(year(date) === year(now) ? {} : { year: "numeric" }), timeZone: "Africa/Dar_es_Salaam",
  });
}

export function shortTzs(amount: number): string {
  const cut = (n: number) => String(Math.floor(n * 10) / 10);
  if (amount >= 1e9) return `TSh ${cut(amount / 1e9)}B`;
  if (amount >= 1e6) return `TSh ${cut(amount / 1e6)}M`;
  return `TSh ${Math.round(amount).toLocaleString("en-US")}`;
}

const times = (n: number) => (n === 1 ? "once" : `${n} times`);

export function customerStory(input: StoryInput): CustomerStory {
  const now = input.now ?? new Date();
  const attempts = input.bookings.filter(isAttempt);
  const travelled = input.bookings.some((b) => ended(b.status)) || input.activities.some((a) => TRAVEL_TYPES.includes(a.type) && ended(a.status));
  const confirmed = input.settled > 0;
  const started = attempts.length > 0 || input.records > 0;

  const steps: StoryStep[] = [
    { key: "joined", label: `Joined ${shortDay(input.createdAt, now)}`, done: true },
    { key: "contact", label: input.contactConfirmed ? "Contact confirmed" : "No contact confirmed", done: input.contactConfirmed },
    { key: "started", label: started ? "Started a booking" : "No booking started", done: started },
    { key: "confirmed", label: confirmed ? "Booking confirmed" : "No booking confirmed", done: confirmed },
    { key: "travelled", label: travelled ? "Has travelled" : "Not travelled yet", done: travelled },
  ];

  const reach = input.canCall ? "call" : input.canEmail ? "email" : null;
  const stop: CustomerStory["stop"] = started && !confirmed ? "confirmed" : null;
  const say = (line: string, alert: boolean, action: StoryAction | null, at: CustomerStory["stop"] = stop): CustomerStory => ({ steps, stop: at, line, alert, action });

  if (input.suspendedAt) return say(`Suspended ${shortDay(input.suspendedAt, now)}. Cannot sign in.`, true, "restore");
  if (input.warnings.length) return say(`${input.warnings.join(". ")}.`, true, "security", input.contactConfirmed ? stop : "contact");
  if (input.disabled) return say("This account is disabled.", true, "security");
  if (attempts.some((b) => b.attemptNeedsReview || b.attemptState === "PAYMENT_REVIEW")) return say("A payment needs your review", true, "attempts", confirmed ? null : "confirmed");
  if (input.downloadsLocked) return say("Data downloads are locked", true, "karibu");

  if (confirmed) {
    const next = input.bookings
      .filter((b) => /CONFIRM|PAID/i.test(b.status) && new Date(b.checkIn).getTime() > now.getTime())
      .sort((a, b) => new Date(a.checkIn).getTime() - new Date(b.checkIn).getTime())[0];
    const place = next?.property?.city || next?.property?.regionName;
    const money = input.settledTzs ? `, ${shortTzs(input.settledTzs)}` : "";
    return say(`${input.settled} confirmed${money}${next ? `. Next: ${place ? `${place}, ` : ""}${shortDay(next.checkIn, now)}` : ""}`, false, reach);
  }
  if (attempts.length) {
    // An attempt without an invoice never reached the payment step.
    const tried = attempts.filter((b) => b.attemptState !== "ABANDONED");
    const list = tried.length ? tried : attempts;
    const last = list.reduce((a, b) => (new Date(b.createdAt) > new Date(a.createdAt) ? b : a));
    if (list.some((b) => b.attemptState === "PAYMENT_PROCESSING")) return say("A payment is going through now", false, "attempts", null);
    return say(`${tried.length ? "Tried to pay" : "Started to book"} ${times(list.length)}, ${list.length > 1 ? "last " : ""}${shortDay(last.createdAt, now)}`, true, reach);
  }
  if (input.records > 0) {
    return input.canceled >= input.records
      ? say(`${input.records} canceled, nothing confirmed`, true, reach)
      : say(`${input.records - input.canceled} waiting to be confirmed`, false, reach, null);
  }
  return say("Nothing booked yet", false, reach);
}

/** The page opens where there is something to see. */
export function landingTab(counts: Record<LandingTab, number>): LandingTab {
  return (["stays", "tours", "transport", "groups", "attempts"] as const).find((key) => counts[key] > 0) ?? "stays";
}
