/**
 * The passenger list of a group request, kept while the guest signs in or registers. The rest of the form is in the
 * saved draft, which never holds names. The list stays in this browser tab only, for two hours, and is read once.
 */
import { MAX_PEOPLE, type Passenger } from "./passengerList";

const STORE = "nolsaf:group-list";
const KEEP_MS = 2 * 60 * 60 * 1000;
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const tab = (): Store | null => { try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; } };

export function keepGroupList(people: Passenger[], store = tab(), now = Date.now()) {
  try { store?.setItem(STORE, JSON.stringify({ at: now, people })); } catch { /* storage blocked: the names are added again */ }
}

/** The list left behind for sign in, also when it was empty; null when the guest did not leave for that. */
export function takeGroupList(store = tab(), now = Date.now()): Passenger[] | null {
  try {
    const kept = JSON.parse(store?.getItem(STORE) ?? "null") as { at: number; people: Passenger[] } | null;
    store?.removeItem(STORE);
    if (!kept || !(now - kept.at >= 0 && now - kept.at < KEEP_MS) || !Array.isArray(kept.people)) return null;
    return kept.people.filter((p) => p && typeof p === "object").slice(0, MAX_PEOPLE);
  } catch { return null; }
}
