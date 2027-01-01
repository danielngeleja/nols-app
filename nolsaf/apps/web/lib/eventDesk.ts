/**
 * What a scanning desk knows when it has no signal. It keeps marks of tickets,
 * never a code or a name, and the codes it scanned only until they are sent.
 */
export type Snapshot = { event: string; dates: string; desk: string; collecting: boolean; from: string; sold: number; used: number; mine: number; salt: string; open: string[]; done: string[] };
export type Scan = { result: "IN" | "GOOD"; name: string | null; shirt: string | null } | { result: "USED"; name: string | null; at: string | null; desk: string | null } | { result: "OFF" | "UNKNOWN" | "NOT_LISTED" };
/** A ticket scanned without signal. */
export type Waiting = { code: string; at: number };
/** Marks this phone let in itself since its last list, with when. */
export type Mine = Record<string, number>;

/** The code in a scanned ticket or in what was typed, or null. The API reads it the same way. */
export function ticketCode(text: string): string | null {
  const code = text.toUpperCase().replace(/^\s*NOLSAF-ENTRY:/, "").replace(/[\s-]/g, "");
  return /^[2-9A-HJ-NP-Z]{12}$/.test(code) ? code : null;
}
export async function codeMark(salt: string, code: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${code}`));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 14);
}
/** The answer from the list on the phone. A ticket this phone used is used, even before the list says so. */
export function judge(mark: string, list: Snapshot, mine: Mine): Scan {
  if (mine[mark]) return { result: "USED", name: null, at: new Date(mine[mark]).toISOString(), desk: list.desk };
  if (list.done.includes(mark)) return { result: "USED", name: null, at: null, desk: null };
  if (!list.open.includes(mark)) return { result: "NOT_LISTED" };
  return { result: list.collecting ? "IN" : "GOOD", name: null, shirt: null };
}
/** What is left to send once the server has answered. Scans made meanwhile stay. */
export const stillWaiting = (queue: Waiting[], sent: Waiting[]) => queue.filter((w) => !sent.some((s) => s.code === w.code && s.at === w.at));

export const KEY = /^[A-Za-z0-9_-]{43}$/;
