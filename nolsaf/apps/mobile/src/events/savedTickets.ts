import AsyncStorage from "@react-native-async-storage/async-storage";

import { type SavedTickets, type TicketsPage, withSaved } from "./tickets";

/** Tickets as last seen, so a runner gets in where there is no internet. Kept for one account, and removed when it signs out. */
const KEY = "nolsaf.eventTickets.v1";
type Kept = { user: string; saved: SavedTickets[] };
/** Writes follow one another, so two tickets saved together are both kept. */
let last: Promise<unknown> = Promise.resolve();
let era = 0;
/** Goes up at every sign-out. Take it before asking the server, so an answer that comes after a sign-out is not kept. */
export const ticketsEra = () => era;

async function read(user: string): Promise<SavedTickets[]> {
  try {
    const kept = JSON.parse((await AsyncStorage.getItem(KEY)) ?? "null") as Kept | null;
    return kept?.user === user && Array.isArray(kept.saved) ? withSaved(kept.saved, null, Date.now()) : [];
  } catch {
    return [];
  }
}
export const savedTickets = (user: string | number) => last.then(() => read(String(user)));

export function saveTickets(user: string | number, order: string, page: TicketsPage, from: number): Promise<void> {
  const work = last.then(async () => {
    const id = String(user), saved = withSaved(await read(id), { order, at: Date.now(), page }, Date.now());
    if (from === era) await AsyncStorage.setItem(KEY, JSON.stringify({ user: id, saved } satisfies Kept));
  }).catch(() => undefined);
  last = work;
  return work;
}
export function clearSavedTickets(): Promise<void> {
  era++;
  const work = last.then(() => AsyncStorage.removeItem(KEY)).catch(() => undefined);
  last = work;
  return work;
}
