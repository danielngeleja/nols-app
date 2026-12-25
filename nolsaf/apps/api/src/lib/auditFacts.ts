import { activityDetails } from "./adminActivityFeed.js";
import { maskEmail } from "./ownerPendingEmail.js";

/** What a saved audit row says, in words. Secrets, contacts, links and row numbers never leave the server. */
export type AuditFact = { label: string; was: string | null; now: string | null };

const SECRET = /pass(word|code)|token|secret|otp|credential|cookie|signature|api_?key|(checkin|booking|backup|recovery|visible)_?code|^code$|codevisible|private/i;
/** Our own row numbers and fingerprints say nothing to a reader. */
const OURS = /(^id$|[a-z]Ids?$|_ids?$|[a-z]Key$|_key$|hash|fingerprint|checksum|useragent|^ua$)/i;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, LINK = /https?:\/\/\S+/gi, PHONE = /(?<![\w.])(?:\+\d|0[67]|255)[\d ]{7,14}(?!\w)/g, STAMP = /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/, WORD = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$|^[A-Z]{4,}$/;
const MOST = 14, LONGEST = 240;

export const safeText = (value: string) => value.replace(LINK, "a link").replace(EMAIL, (one) => maskEmail(one)).replace(PHONE, (one) => `•••${one.replace(/\D/g, "").slice(-3)}`);
const sentence = (value: string) => { const words = value.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_.-]+/g, " ").trim().toLowerCase(); return words.charAt(0).toUpperCase() + words.slice(1); };
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function say(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return value.toLocaleString("en-GB");
  if (Array.isArray(value)) return !value.length ? null : value.every((one) => typeof one !== "object") ? value.slice(0, 8).map(say).filter(Boolean).join(", ") : `${value.length} ${value.length === 1 ? "item" : "items"}`;
  if (typeof value !== "string") return null;
  if (STAMP.test(value)) {
    const whole = value.includes("T"), date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", year: "numeric", ...(whole ? { hour: "2-digit", minute: "2-digit" } : {}) });
  }
  const text = WORD.test(value) ? sentence(value) : safeText(value);
  return text.length > LONGEST ? `${text.slice(0, LONGEST)}...` : text;
}
/** One flat list, two levels deep: { reason, room: { price } } becomes reason, room price. */
function flat(value: Record<string, unknown>, above = ""): Array<[string, unknown]> {
  return Object.entries(value).flatMap(([key, one]): Array<[string, unknown]> => {
    if (SECRET.test(key)) return one == null || one === "" ? [] : [[`${above}${key}`, "Hidden"]];
    if (OURS.test(key)) return [];
    return isObject(one) ? (above ? [] : flat(one, `${key}_`)) : [[`${above}${key}`, one]];
  });
}

export function auditFacts(saved: { details?: unknown; before?: unknown; after?: unknown }): AuditFact[] {
  const before = new Map(flat(activityDetails(saved.before))), after = new Map([...flat(activityDetails(saved.details)), ...flat(activityDetails(saved.after))]), facts: AuditFact[] = [];
  // A sentence saved by itself is the whole story.
  if (typeof saved.details === "string" && !Object.keys(activityDetails(saved.details)).length && saved.details.trim()) facts.push({ label: "Note", was: null, now: say(saved.details.trim()) });
  // "fromStatus" and "toStatus" are one change, not two facts.
  for (const [key, value] of [...after]) {
    const to = /^(?:to|new|next)([A-Z]\w*)$/.exec(key)?.[1];
    if (!to) continue;
    const from = [`from${to}`, `old${to}`, `previous${to}`, `prev${to}`].find((one) => after.has(one));
    if (!from) continue;
    before.set(to, after.get(from)); after.set(to, value); after.delete(from); after.delete(key);
  }
  for (const key of new Set([...after.keys(), ...before.keys()])) {
    const was = say(before.get(key)), now = say(after.get(key));
    if ((was == null && now == null) || (was === now && was !== "Hidden")) { if (was !== now || now == null) continue; if (before.has(key) && after.has(key)) continue; }
    facts.push({ label: sentence(key), was: was === "Hidden" && now === "Hidden" ? null : was, now });
  }
  return facts.slice(0, MOST);
}
