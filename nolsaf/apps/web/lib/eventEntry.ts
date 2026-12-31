/** A stay booked for a sponsored event: what the checkout may offer, and who is running. */
export type EventOffer = {
  key: string; slug: string; title: string; dates: string; fee: number; soldOut: boolean; left: number | null; organiser: string | null; sponsors: string[];
  refundWords: string; nameWords: string; stay: number; eventNights: number; shirts: string[];
};
export type EventOnBill = { title: string; entries: number; fee: number; amount: number; state: "HELD" | "LAPSED" | "PAID" | "FULL"; heldUntil: string; tickets: string | null };
export type Runner = { name: string; phone: string; emergencyPhone: string; shirt: string };
export const NOBODY: Runner = { name: "", phone: "", emergencyPhone: "", shirt: "" };
export const MOST_RUNNERS = 10;

const digits = (phone: string) => phone.replace(/\D/g, "");
/** What a phone box keeps of what is typed or pasted: digits, spaces, and one + at the front. */
export const phoneOnly = (typed: string) => {
  let left = 15;
  const kept = typed.replace(/[^\d+ ]/g, "").replace(/^ +/, "").replace(/(?!^)\+/g, "").replace(/ {2,}/g, " ");
  return kept.replace(/\d/g, (d) => (left-- > 0 ? d : ""));
};
/** A Tanzanian number has its exact length; one from another country has 9 to 15 digits. */
const isPhone = (phone: string) => /^(0\d{9}|255\d{9}|(?!0|255)\d{9,15})$/.test(digits(phone)) && !/[^\d\s+().-]/.test(phone);
/** What is still missing for one runner, in words, or null. The same rules as the server's. */
export function missingFor(runner: Runner): string | null {
  if (!/\p{L}{2}/u.test(runner.name) || runner.name.trim().length < 3) return "the full name";
  if (!isPhone(runner.phone)) return "a full phone number";
  if (!isPhone(runner.emergencyPhone)) return runner.emergencyPhone.trim() ? "the full phone number of someone to call" : "someone to call";
  if (digits(runner.phone).slice(-9) === digits(runner.emergencyPhone).slice(-9)) return "another person's phone to call";
  return runner.shirt ? null : "a shirt size";
}

type Store = Pick<Storage, "getItem" | "setItem">;
const box = (): Store | null => { try { return window.sessionStorage; } catch { return null; } };
const CAME = "nolsaf:for-event";
/** The event page a guest is choosing a stay on. Such a stay is for the event even when nobody in the group runs. */
export const noteForEvent = (slug: string, store: Store | null = box()) => { try { store?.setItem(CAME, slug); } catch { /* private mode: the entry can still be added by hand */ } };
export const cameForEvent = (slug: string, store: Store | null = box()) => { try { return store?.getItem(CAME) === slug; } catch { return false; } };

/** Runners typed so far, kept in this tab while the guest signs in. */
export function readRunners(key: string, store: Store | null = box()): Runner[] | null {
  try {
    const kept = JSON.parse(store?.getItem(`nolsaf:runners:${key}`) ?? "null");
    return Array.isArray(kept) ? kept.slice(0, MOST_RUNNERS).map((r) => ({ name: String(r?.name ?? ""), phone: String(r?.phone ?? ""), emergencyPhone: String(r?.emergencyPhone ?? ""), shirt: String(r?.shirt ?? "") })) : null;
  } catch { return null; }
}
export const keepRunners = (key: string, runners: Runner[], store: Store | null = box()) => { try { store?.setItem(`nolsaf:runners:${key}`, JSON.stringify(runners)); } catch { /* the form still works */ } };

export const entryWord = (count: number) => `${count} ${count === 1 ? "entry" : "entries"}`;
/** "12:04" left on the hold, or null once it is over. */
export function holdLeft(until: string, now: number): string | null {
  const seconds = Math.floor((Date.parse(until) - now) / 1000);
  return seconds > 0 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : null;
}
