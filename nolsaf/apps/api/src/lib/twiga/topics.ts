import type { Lang, PlaceAnswer } from "./placeAnswers";

/** One question inside a bigger subject: what asks it, and what Twiga says. */
export type Detail<Facts> = {
  asked: RegExp;
  /** Answered even when another entry matched the message exactly, such as "what is the cancellation policy?". */
  say: (facts: Facts, lang: Lang) => string;
  links?: (lang: Lang) => PlaceAnswer["links"];
};

export const detailFor = <Facts>(details: Array<Detail<Facts>>, text: string) => details.find((detail) => detail.asked.test(text)) ?? null;

/** Answers that belong to the visitor's account or safety, never to a subject. */
export const NEVER_TAKE = new Set(["emergency", "human-handoff", "payment-failed", "code-missing", "booking-code", "booking-status", "booked-without-account", "forgot-password", "how-to-sign-in", "account-login", "delete-account", "become-driver", "invoices-receipts", "goodbye"]);
/** Entries whose question means something different inside a subject: "is it safe?" while renting a home. */
const SHARED = new Set(["cancellation-refund", "payment-methods", "trust-safety", "which-id", "pricing", "how-to-book", "commission", "become-owner", "too-short", "check-in-out", "amenities", "connectivity", "food", "properties", "long-stay", "event-hire", "event-stays", "group-stay", "money"]);
const GENERAL = /^(so |and |ok(ay)? )?(how (do|does|can) (it|this|that|they|i (start|book|apply|rent|hire|reserve))|how it works|tell me more|(what are the )?(steps|process)|explain|inafanyaje|hatua|nawezaje)\b/;

/** Does a question that names no subject still belong to the one being talked about? */
export const carriesOn = (text: string, found: { entryId: string | null; confidence: number }, general: boolean) =>
  general ? GENERAL.test(text) : found.confidence < 1 || !found.entryId || SHARED.has(found.entryId);

export const CHAT = new Set(["greeting", "festive-greeting", "who-is-twiga", "about-nolsaf"]);
