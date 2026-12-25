// The people behind booking insights, in words: shared by the line, the person and the list.

export type TryEnd = "LEFT" | "FAILED" | "UNPAID" | "PAYING" | "CHECK" | "CANCELLED" | "COMING" | "LATE" | "INSIDE" | "STAYED";
export type BookingTry = {
  ref: string; name: string | null; country: string | null; stay: string; spot: 0 | 1 | 2 | 3; end: TryEnd; method: string | null;
  /** How many times this guest tried in the window, and whether a later try was paid. */
  times: number; paidLater: boolean; createdAt: string; checkIn: string; nights: number; amount: number;
};

export type Mood = "stopped" | "busy" | "good" | "off";
export const moodOf = (end: TryEnd): Mood => (["LEFT", "FAILED", "UNPAID"].includes(end) ? "stopped" : ["PAYING", "CHECK"].includes(end) ? "busy" : end === "CANCELLED" ? "off" : "good");
/** Someone worth a call: they stopped, and did not come back and pay. */
export const needsHelp = (one: Pick<BookingTry, "end" | "paidLater">) => moodOf(one.end) === "stopped" && !one.paidLater;

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });
export const endInWords = (one: Pick<BookingTry, "end" | "checkIn">): string => ({
  LEFT: "Left before payment", FAILED: "Payment failed", UNPAID: "Did not finish paying", PAYING: "Paying now", CHECK: "Payment needs a check",
  CANCELLED: "Cancelled", COMING: `Arrives ${day(one.checkIn)}`, LATE: "Not checked in yet", INSIDE: "Checked in", STAYED: "Stayed",
})[one.end];

export const initials = (name: string | null) => (name ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join("") || "?";

/** The page's first line: what happened, and where guests are lost. `line`: started, at payment, paid, arrived. */
export function triesInWords(line: number[], tries: BookingTry[]): { said: string; lost: string | null } {
  const [started, reached, paid] = line;
  if (started === 1) return { said: "1 guest tried to book.", lost: paid ? null : { LEFT: "They left before payment.", FAILED: "Their payment failed.", UNPAID: "They did not finish paying." }[tries[0]?.end as string] ?? null };
  const early = started - reached, atPayment = reached - paid;
  const back = tries.filter((one) => one.spot === 2 && one.end === "CANCELLED").length;
  const said = `${started.toLocaleString("en-US")} tries, ${paid ? `${paid.toLocaleString("en-US")} paid${back ? `, ${back} of them cancelled` : ""}` : "none paid yet"}.`;
  if (!early && !atPayment) return { said, lost: null };
  return { said, lost: early === atPayment ? "As many stopped before payment as at payment." : early > atPayment ? "Most who stopped never reached payment." : "Most who stopped were already at payment." };
}

/** A phone as WhatsApp wants it. A local number is a Tanzanian one. */
export const whatsappPhone = (phone: string) => { const digits = phone.replace(/\D/g, "").replace(/^00/, ""); return digits.startsWith("0") ? `255${digits.slice(1)}` : digits; };
export const helpMessage = (one: Pick<BookingTry, "name" | "stay" | "end">) =>
  `Hello${one.name ? ` ${one.name.split(/\s+/)[0]}` : ""}, this is NoLSAF. Your booking at ${one.stay} ${one.end === "FAILED" ? "was not completed because the payment did not go through" : "was not completed"}. Would you like help to finish it? We will never ask for your PIN or password.`;
